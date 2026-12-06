import {expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));vi.mock('../../config/clinicalDatabase.js',()=>({default:{}}));
import {createClinicalSessionNoteReview} from '../clinicalSessionNoteReview.service.js';
function setup({assignment=true,note=null,draft=null,access=true}={}){
 const clinical={execute:vi.fn(async sql=>sql.includes('FROM clinical_sessions')?[[{id:12,agency_id:2,client_id:5,provider_user_id:9}]]:[note?[note]:[]])};
 const db={execute:vi.fn(async sql=>sql.includes('supervisor_assignments')?[assignment?[{id:1}]:[]]:sql.includes('FROM users')?[[{first_name:'Assigned',last_name:'Provider'}]]:[draft?[draft]:[]])};
 const deps={db,clinical,agencyAccess:vi.fn(async()=>{}),clientAccess:vi.fn(async()=>({ok:access})),decrypt:v=>v};
 return {review:createClinicalSessionNoteReview(deps),...deps};
}
const input={actor:{id:7,role:'supervisor'},sessionId:12,agencyId:2};
it('reviews the assigned provider’s exact draft read-only with no authoring mutations',async()=>{
 const s=setup({draft:{id:3,input_text:'Provider source',output_json:{sections:{Assessment:'Draft assessment'}}}});
 expect(await s.review(input)).toMatchObject({providerUserId:9,relationship:'supervisor',readOnly:true,canAuthor:false,draft:{id:3,inputText:'Provider source'}});
 expect(s.db.execute.mock.calls.at(-1)[1]).toEqual([12,2,5,9]);
 expect([...s.db.execute.mock.calls,...s.clinical.execute.mock.calls].every(([sql])=>sql.trim().startsWith('SELECT'))).toBe(true);
});
it('opens an existing signed note and never falls back to an unrelated writer',async()=>{
 const s=setup({note:{id:22,title:'Signed visit',provider_signed_at:'2026-12-01'}});
 expect(await s.review({...input,actor:{id:7,role:'admin'}})).toMatchObject({relationship:'supervisor',note:{id:22,signed:true},draft:null});
 expect(s.db.execute.mock.calls.some(([sql])=>sql.includes('clinical_note_drafts'))).toBe(false);
});
it('allows authorized admin review without a supervision assignment and rejects an unrelated provider',async()=>{
 const s=setup({assignment:false});expect(await s.review({...input,actor:{id:7,role:'super_admin'}})).toMatchObject({relationship:'administrator',readOnly:true});
 await expect(s.review({...input,actor:{id:7,role:'provider'}})).rejects.toHaveProperty('status',403);
});
it('fails closed for client, agency and privacy restrictions',async()=>{
 await expect(setup({access:false}).review(input)).rejects.toHaveProperty('status',403);
 const s=setup();s.agencyAccess.mockRejectedValue(Object.assign(new Error('No agency'),{status:403}));await expect(s.review(input)).rejects.toHaveProperty('status',403);expect(s.clinical.execute).not.toHaveBeenCalled();
 await expect(setup({note:{id:22,metadata_json:{restricted:true}}}).review(input)).rejects.toHaveProperty('status',403);
 await expect(setup({draft:{id:3,output_json:{meta:{privatePsychotherapyNote:true}}}}).review(input)).rejects.toHaveProperty('status',403);
});
it('treats clinical supervision as an additional read permission without changing the provider’s job role',async()=>{
 const s=setup({access:false});const client={id:5,agency_id:2};s.clientAccess.mockResolvedValue({ok:false,status:403,client});
 const careAccess=vi.fn(async()=>true);const review=createClinicalSessionNoteReview({...s,careAccess});
 expect(await review({...input,actor:{id:7,role:'provider'}})).toMatchObject({relationship:'supervisor',readOnly:true,canAuthor:false});
 expect(careAccess).toHaveBeenCalledWith({userId:7,role:'provider',client});
});
