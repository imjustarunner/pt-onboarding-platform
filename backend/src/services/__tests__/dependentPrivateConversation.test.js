import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),context:vi.fn(),clinical:vi.fn(),audit:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute,getConnection:async()=>({execute:m.execute,beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn()})},onTableWrite:()=>()=>{}}));
vi.mock('../dependentPortal.service.js',()=>({personalContext:m.context}));
vi.mock('../guardianClinicalAccess.service.js',async original=>({...await original(),requireClinicalScope:m.clinical}));
vi.mock('../secureMessageBoundary.service.js',()=>({recordSecureMessageEvent:m.audit}));
import {privateConversationEligible,privateThreadAccess,openPrivateConversation} from '../dependentPrivateConversation.service.js';
const row={thread_id:22,user_id:4,client_id:8,agency_id:2,service_id:5,provider_user_id:9};
const context=()=>({clientId:8,agencyId:2,serviceId:5,selected:{relationship_type:'self',date_of_birth:'2010-01-01',permissions_json:{},service:{provider_user_id:9,provider_name:'Synthetic Provider',service_kind:'counseling'}}});
beforeEach(()=>{vi.clearAllMocks();m.context.mockResolvedValue(context());m.execute.mockImplementation(async(sql,args=[])=>{
 if(sql.startsWith('SELECT * FROM dependent_private'))return [[row]];
 if(sql.startsWith('SELECT thread_id FROM dependent_private'))return [[]];
 if(sql.includes('FROM client_service_enrollments'))return [[{provider_user_id:9,is_active:1}]];
 if(sql.includes('FROM chat_thread_participants'))return [[{user_id:4},{user_id:9}]];
 if(sql.includes('FROM users u JOIN user_agencies'))return [[{id:9}]];
 if(sql.startsWith('INSERT INTO chat_threads'))return [{insertId:22}];
 return [[]];
 });});
it.each([3,10])('denies guardian or unrelated staff %s before reading the private client context',async userId=>{await expect(privateThreadAccess(userId,22)).rejects.toMatchObject({status:403});expect(m.context).not.toHaveBeenCalled();});
it.each([4,9])('allows only the recorded client/provider %s',async userId=>{expect(await privateThreadAccess(userId,22,{forSend:true})).toMatchObject({...row,private:true});expect(m.clinical).toHaveBeenCalledWith({userId:4,clientId:8,agencyId:2,scope:'clinical_messages'});});
it('blocks sends after provider reassignment while retaining the original private audience',async()=>{m.execute.mockImplementation(async(sql,args=[])=>sql.includes('FROM client_service_enrollments')?[[{provider_user_id:10,is_active:1}]]:sql.includes('FROM dependent_private')?[[row]]:sql.includes('FROM chat_thread_participants')?[[{user_id:4},{user_id:9}]]:sql.includes('FROM users u JOIN user_agencies')?[[{id:9}]]:[[]]);await expect(privateThreadAccess(4,22,{forSend:true})).rejects.toMatchObject({status:409});expect(m.execute.mock.calls.some(([sql])=>/DELETE|UPDATE chat_thread_participants/.test(sql))).toBe(false);});
it('respects revoked personal or clinical access',async()=>{m.context.mockRejectedValue(Object.assign(new Error('Revoked'),{status:403}));await expect(privateThreadAccess(4,22)).rejects.toMatchObject({status:403});});
it('requires an own login, known age at least 12, and current messaging permission',()=>{for(const value of [null,'2016-01-01'])expect(privateConversationEligible({selected:{...context().selected,date_of_birth:value}})).toBe(false);expect(privateConversationEligible({selected:{...context().selected,relationship_type:'parent'}})).toBe(false);expect(privateConversationEligible({selected:{...context().selected,permissions_json:{canMessage:false}}})).toBe(false);expect(privateConversationEligible(context())).toBe(true);});
it('creates a distinct private thread containing only client and provider, never changing shared history',async()=>{const result=await openPrivateConversation(4,{agencyId:2,serviceId:5});expect(result).toMatchObject({threadId:22,private:true,shared:false});expect(result.participants.map(p=>p.id)).toEqual([4,9]);expect(m.execute.mock.calls.find(([sql])=>sql.startsWith('INSERT INTO chat_thread_participants'))[1]).toEqual([22,4,22,9]);expect(m.execute.mock.calls.some(([sql])=>/UPDATE.*family_shared|DELETE/.test(sql))).toBe(false);});

it('fails closed before reading or notifying if a third participant was added to a private thread',async()=>{const execute=m.execute.getMockImplementation();m.execute.mockImplementation((sql,args)=>sql.includes('FROM chat_thread_participants')?Promise.resolve([[{user_id:4},{user_id:9},{user_id:3}]]):execute(sql,args));await expect(privateThreadAccess(4,22,{forSend:true})).rejects.toMatchObject({status:403});});

it('enables private messaging on the twelfth birthday', () => {
  const client = context();
  client.selected.date_of_birth = '2014-11-29';
  expect(privateConversationEligible(client, '2026-11-28')).toBe(false);
  expect(privateConversationEligible(client, '2026-11-29')).toBe(true);
});
