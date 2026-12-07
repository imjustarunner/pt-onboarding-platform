import {it,expect,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()},onTableWrite:vi.fn()}));
import {createClinicalDraftReview} from '../clinicalDraftReview.service.js';
const reference={id:11,user_id:21,agency_id:2,client_id:7};
function fixture({supervisor={credential:'MA, LPC'},draft={}}={}) {
 const db={execute:vi.fn(async sql=>sql.includes('supervisor_assignments')?[supervisor?[supervisor]:[]]:sql.startsWith('SELECT *')?[[{...reference,output_json:JSON.stringify({sections:{Subjective:'Saved clinical content'},meta:{structuredChart:{diagnoses:[{code:'F41.1',justification:'Reviewed'}]}}}),...draft}]]:[[reference]])};
 const clientAccess=vi.fn(async()=>{});return {db,clientAccess,review:createClinicalDraftReview({db,clientAccess,decrypt:value=>value})};
}
it('allows the actual assigned licensed supervisor to read the saved copy without author impersonation or writes',async()=>{
 const f=fixture();const user={id:99,role:'supervisor'};const result=await f.review({draftId:11,user});expect(f.clientAccess).toHaveBeenCalledWith(user,2,7);expect(result).toMatchObject({readOnly:true,signed:false,authorUserId:21,sections:{Subjective:'Saved clinical content'}});expect(result).not.toHaveProperty('input_text');expect(f.db.execute.mock.calls.find(([sql])=>sql.includes('supervisor_assignments'))[1]).toEqual([2,21,99]);expect(f.db.execute.mock.calls.every(([sql])=>sql.startsWith('SELECT'))).toBe(true);
});
it.each([null,{credential:'Unlicensed Masters'}])('denies another clinician before loading content: %j',async supervisor=>{const f=fixture({supervisor});await expect(f.review({draftId:11,user:{id:77}})).rejects.toMatchObject({status:403});expect(f.db.execute.mock.calls.some(([sql])=>sql.startsWith('SELECT *'))).toBe(false);});
it('checks client authorization before any supervisor or content lookup',async()=>{const f=fixture();f.clientAccess.mockRejectedValue(Object.assign(new Error('Denied'),{status:403}));await expect(f.review({draftId:11,user:{id:99}})).rejects.toMatchObject({status:403});expect(f.db.execute).toHaveBeenCalledTimes(1);});
it('allows the author to inspect the saved draft and refuses restricted content',async()=>{const f=fixture();expect((await f.review({draftId:11,user:{id:21}})).authorUserId).toBe(21);expect(f.db.execute.mock.calls.some(([sql])=>sql.includes('supervisor_assignments'))).toBe(false);const restricted=fixture({draft:{output_json:JSON.stringify({meta:{privatePsychotherapyNote:true}})}});await expect(restricted.review({draftId:11,user:{id:21}})).rejects.toMatchObject({status:403});});
