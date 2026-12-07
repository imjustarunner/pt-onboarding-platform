import {beforeEach,expect,it,vi} from 'vitest';
import {createHash} from 'node:crypto';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()}}));
vi.mock('../../models/UserCommunicationContact.model.js',()=>({default:{isBlocked:vi.fn(),findByEmail:vi.fn()}}));
import pool from '../../config/database.js';
import Contact from '../../models/UserCommunicationContact.model.js';
import {classifyInboundSender,applySenderClassificationToConversation} from '../senderTrust.service.js';
beforeEach(()=>{vi.resetAllMocks();pool.execute.mockResolvedValue([[]]);Contact.isBlocked.mockResolvedValue(null);Contact.findByEmail.mockResolvedValue(null);});
const classify=opts=>classifyInboundSender({agencyId:2,ownerUserId:5,fromEmail:'sender@example.test',...opts});
it('binds every app-user identity lookup to this tenant or an enrolled guardian relationship',async()=>{
 expect(await classify()).toMatchObject({agencyId:2,trust:'unknown',isUnknownSender:true});
 const [sql,params]=pool.execute.mock.calls.find(([sql])=>sql.includes('FROM users u'));
 expect(sql).toContain('AND (EXISTS (SELECT 1 FROM user_agencies ua WHERE ua.user_id=u.id AND ua.agency_id=?)');
 expect(sql).toContain('ca.agency_id=? AND ca.is_active=1');
 expect(params).toEqual([2,'sender@example.test','sender@example.test','sender@example.test',2,2,2]);
});
it('does not guess a known user when the same address matches several tenant identities',async()=>{
 pool.execute.mockResolvedValueOnce([[{id:1,role:'staff'},{id:2,role:'client_guardian'}]]);
 expect(await classify()).toMatchObject({isUnknownSender:true,reason:'ambiguous_identity'});expect(pool.execute).toHaveBeenCalledTimes(1);
});
it('does not bind a guardian with several enrolled children to the first chart',async()=>{
 pool.execute.mockResolvedValueOnce([[{id:8,role:'client_guardian'}]]).mockResolvedValueOnce([[{client_id:7},{client_id:9}]]);
 expect(await classify()).toMatchObject({trust:'guardian',isUnknownSender:false,linkedClientId:null});
 expect(pool.execute.mock.calls[1][1]).toEqual([8,2,2]);
});
it('scopes school contacts, groups, app mailboxes and school-site mailboxes',async()=>{
 await classify();
 const calls=pool.execute.mock.calls;
 expect(calls.find(([sql])=>sql.includes('FROM school_contacts'))[1]).toEqual(['sender@example.test',2,2]);
 expect(calls.find(([sql])=>sql.includes('FROM managed_workspace_groups'))[1]).toEqual([2,'sender@example.test']);
 expect(calls.find(([sql])=>sql.includes('FROM communication_inboxes'))[1]).toEqual([2,'sender@example.test']);
 expect(calls.find(([sql])=>sql.includes('FROM school_profiles'))[1]).toEqual(['sender@example.test',2,2]);
});
it('does not treat matching a sending domain as a known individual',async()=>{
 expect(await classify({fromEmail:'unregistered@agency.example.test'})).toMatchObject({trust:'unknown',isUnknownSender:true});
 expect(pool.execute.mock.calls.some(([sql])=>sql.includes('SUBSTRING_INDEX'))).toBe(false);
});
it('keeps personal contact trust limited to the actual mailbox owner and agency',async()=>{
 await classify();expect(Contact.findByEmail).toHaveBeenCalledWith({ownerUserId:5,agencyId:2,email:'sender@example.test'});
 const [sql,params]=pool.execute.mock.calls.find(([sql])=>sql.includes('FROM agency_contacts ac'));
 expect(sql).toContain('ac.share_with_all=TRUE OR (? > 0');expect(params).toEqual([2,5,5,5,5,'sender@example.test','sender@example.test']);
});
it('does not allow ownerless shared mail to inherit a private address-book entry',async()=>{
 await classify({ownerUserId:null});expect(Contact.findByEmail).not.toHaveBeenCalled();
 const [,params]=pool.execute.mock.calls.find(([sql])=>sql.includes('FROM agency_contacts ac'));
 expect(params.slice(0,5)).toEqual([2,0,0,0,0]);
});
it('retains an explicit support review for future mail without exposing private contact links',async()=>{
 pool.execute.mockImplementation(async(sql)=>sql.includes('FROM communication_sender_review_events')?[[{id:88}]]:[[]]);
 expect(await classify({ownerUserId:null})).toMatchObject({trust:'contact',isUnknownSender:false,linkedUserId:null,linkedClientId:null,displayName:'sender@example.test'});
 const [,params]=pool.execute.mock.calls.find(([sql])=>sql.includes('FROM communication_sender_review_events'));
 expect(params).toEqual([2,createHash('sha256').update('sender@example.test').digest('hex')]);
});
it('applies a classification only within its established agency',async()=>{
 pool.execute.mockResolvedValue([{affectedRows:1}]);
 await applySenderClassificationToConversation(44,{agencyId:2,trust:'contact',isUnknownSender:false});
 const [sql,params]=pool.execute.mock.calls[0];expect(sql).toContain('WHERE id = ? AND agency_id = ?');expect(params.slice(-2)).toEqual([44,2]);
 await expect(applySenderClassificationToConversation(44,{trust:'staff',isUnknownSender:false})).rejects.toMatchObject({status:400});
});
