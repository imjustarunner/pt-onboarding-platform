import {it,expect,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));
vi.mock('../clientTextConsent.service.js',()=>({CLIENT_TEXT_CONSENT_VERSION:'current',clientTextPrograms:vi.fn(),clientTextDisclosure:()=> 'Both services, optional.',recordAffirmativeClientTexts:vi.fn()}));
import {transitionTextContext,confirmTransitionTexts,createTransitionTextLink} from '../portalTransitionTexts.service.js';
import {transitionHash} from '../portalTransitionCampaignPolicy.js';
const token='a'.repeat(64);
const link=()=>({token_hash:transitionHash(token),queue_id:9,agency_id:2,client_id:44,guardian_user_id:12,
  phone:'+13035550100',phone_hash:transitionHash('+13035550100'),email:'family@example.test',recipient_hash:transitionHash('family@example.test'),
  access_enabled:1,permissions_json:{}});
const programs={reminders:{scope:'campaign:one',phone_number:'+13035550101'},care:{scope:'campaign:one',phone_number:'+13035550102'}};
it('GET reads a private capability without writing anything',async()=>{
  const db={execute:vi.fn(async()=>[[link()]])};
  const c=await transitionTextContext(token,{db,loadPrograms:async()=>programs});
  expect(c.phone).toBe('+13035550100');expect(db.execute.mock.calls.every(([sql])=>sql.startsWith('SELECT'))).toBe(true);
});
it.each([{phone:'+13035550109'},{email:'changed@example.test'},{access_enabled:0},{permissions_json:{noContact:true}}])('rejects stale contact/access %j',async patch=>{
  const db={execute:async()=>[[{...link(),...patch}]]};
  await expect(transitionTextContext(token,{db,loadPrograms:async()=>programs})).rejects.toHaveProperty('status',410);
});
it('rejects expired or invalid capabilities before any enrollment',async()=>{
  await expect(transitionTextContext('bad')).rejects.toHaveProperty('status',404);
  await expect(transitionTextContext(token,{db:{execute:async()=>[[]]}})).rejects.toHaveProperty('status',410);
});
it('stores only a hashed token and contact hashes',async()=>{
  const db={execute:vi.fn()};
  const url=await createTransitionTextLink({id:9,agency_id:2,client_id:44,guardian_user_id:12,recipient_hash:link().recipient_hash},link(),db);
  const capability=url.split('/').pop();expect(capability).toMatch(/^[a-f0-9]{64}$/);
  expect(db.execute.mock.calls[0][1][0]).toBe(transitionHash(capability));expect(JSON.stringify(db.execute.mock.calls)).not.toContain(capability);
});
const current=()=>({link:link(),phone:link().phone,version:'current',revision:'revision',disclosure:'Both services, optional.'});
const input={confirm:'yes',version:'current',revision:'revision'};
it('explicit POST enrolls both services across authorized dependents without changing email preferences',async()=>{
  const db={execute:vi.fn()},record=vi.fn(async()=>({activated:true}));
  await confirmTransitionTexts({token,input},{db,context:async()=>current(),record});
  const [evidence,options]=record.mock.calls[0];
  expect(evidence).toMatchObject({purposes:['reminders','care'],source:'email_confirmation',guardianAccountScope:true,restoreCategories:true,
    recipientUserId:12,phone:'+13035550100'});
  await options.beforeRecord(db);
  expect(db.execute).toHaveBeenCalledTimes(1);expect(db.execute.mock.calls[0][0]).toContain('UPDATE portal_transition_text_links SET consent_at');
  expect(JSON.stringify(db.execute.mock.calls)).not.toMatch(/family_notification_choices|UPDATE users|client_session_notification_preferences/);
});
it.each([{confirm:'no'},{version:'old'},{revision:'stale'}])('refuses nonaffirmative/stale submission %j',async patch=>{
  const record=vi.fn();await expect(confirmTransitionTexts({token,input:{...input,...patch}},{context:async()=>current(),record})).rejects.toHaveProperty('status');
  expect(record).not.toHaveBeenCalled();
});
it('a used link never reenrolls a category the recipient later stopped',async()=>{
  const record=vi.fn();expect(await confirmTransitionTexts({token,input},{context:async()=>({...current(),link:{...link(),consent_at:new Date()}}),record})).toEqual({alreadySaved:true});
  expect(record).not.toHaveBeenCalled();
});
it('rechecks the capability under the same transaction as recorded consent',async()=>{
  const context=vi.fn().mockResolvedValueOnce(current()).mockResolvedValue({...current(),revision:'changed'}),record=vi.fn(async()=>({}));
  await confirmTransitionTexts({token,input},{context,record});
  const connection={execute:vi.fn()};await expect(record.mock.calls[0][1].beforeRecord(connection)).rejects.toHaveProperty('status');
  expect(connection.execute).not.toHaveBeenCalled();
});
it('propagates a carrier STOP block instead of bypassing it',async()=>{
  const record=vi.fn(async()=>{throw Object.assign(Error('Send START first'),{status:409});});
  await expect(confirmTransitionTexts({token,input},{context:async()=>current(),record})).rejects.toThrow('Send START first');
});
