import {beforeEach,it,expect,vi} from 'vitest';
import crypto from 'node:crypto';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn(),getConnection:vi.fn()}}));
vi.mock('../bookedTutoringRoom.service.js',()=>({linkedSession:vi.fn(),lockAppointment:vi.fn(),bookedTutoringWorkspace:vi.fn()}));
vi.mock('../clinicalNoteCrypto.service.js',()=>({maybeEncryptNotePayload:v=>v,maybeDecryptNotePayload:v=>v}));
vi.mock('../inPersonTutoring.service.js',()=>({getInPersonMaterialFile:vi.fn(),createInPersonMaterial:vi.fn()}));
vi.mock('../clinicalSessionAudit.service.js',()=>({clinicalAudit:vi.fn()}));
vi.mock('../../models/TutoringSessionLearning.model.js',()=>({TutoringSessionNote:{findBySession:vi.fn()},AcademicSkillEvidence:{create:vi.fn()}}));
vi.mock('../tutoringBookingContext.service.js',()=>({resolveTutoringTrack:vi.fn(async()=>null)}));
vi.mock('../tutoringAiDraft.service.js',()=>({callTutoringAiJson:vi.fn()}));
import pool from '../../config/database.js';
import {linkedSession} from '../bookedTutoringRoom.service.js';
import {getInPersonMaterialFile} from '../inPersonTutoring.service.js';
import {TutoringSessionNote} from '../../models/TutoringSessionLearning.model.js';
import {materialSession,getDefinition,materialFile,saveAttempt,approveDefinition,listAttempts,reviewAttempt} from '../tutoringMaterials.service.js';
const definition={instructions:'Practice',questions:[{id:'q1',page:1,x:10,y:20,width:50,height:10,prompt:'2+2?',type:'numeric',options:[],answerKey:'4',skill:'Addition',grade:'2'}]};
const ctx={hubV2:true,host:true,actor:'user-1496',clientId:2547,appointment:{id:481,agencyId:453,status:'in_progress'},req:{user:{id:1496}}};
let shared,admitted,version,prior,db;
beforeEach(()=>{vi.clearAllMocks();shared=true;admitted=true;prior=null;version={id:9,session_id:600,session_material_id:3,client_id:2547,status:'approved',version_number:1,source_hash:crypto.createHash('sha256').update('source').digest('hex'),definition_envelope:JSON.stringify(definition)};linkedSession.mockResolvedValue({id:600,status:'live',actual_started_at:'2026-11-21 18:00:00'});TutoringSessionNote.findBySession.mockResolvedValue(null);getInPersonMaterialFile.mockResolvedValue({buffer:Buffer.from('source'),contentType:'application/pdf'});db={beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn(),execute:vi.fn(async(sql)=>{if(sql.includes('FROM tutoring_session_visits'))return [admitted?[{id:1}]:[]];if(sql.includes('FROM tutoring_material_versions'))return [version?[version]:[]];if(sql.includes('FROM tutoring_material_shares'))return [shared?[{id:1}]:[]];if(sql.includes('FROM tutoring_material_attempts'))return [prior?[prior]:[]];return [{insertId:11,affectedRows:1}];})};pool.execute.mockImplementation((...a)=>db.execute(...a));pool.getConnection.mockResolvedValue(db);});
it('keeps preparation inaccessible to a meeting guest',async()=>{await expect(approveDefinition({...ctx,host:false},9)).rejects.toMatchObject({status:403});expect(db.rollback).toHaveBeenCalled();});
it('requires current admission before any learner material read',async()=>{admitted=false;await expect(getDefinition({...ctx,host:false},9)).rejects.toMatchObject({status:403});});
it('returns keys to the tutor and strips them from the learner projection',async()=>{expect((await getDefinition(ctx,9)).definition.questions[0].answerKey).toBe('4');expect((await getDefinition({...ctx,host:false},9)).definition.questions[0]).not.toHaveProperty('answerKey');});
it('revokes future worksheet and source access when sharing is removed',async()=>{shared=false;await expect(getDefinition({...ctx,host:false},9)).rejects.toMatchObject({status:403});await expect(materialFile({...ctx,host:false},9)).rejects.toMatchObject({status:403});expect(getInPersonMaterialFile).not.toHaveBeenCalled();});
it('rejects source mutation under an approved version',async()=>{getInPersonMaterialFile.mockResolvedValue({buffer:Buffer.from('changed')});await expect(materialFile(ctx,9)).rejects.toMatchObject({status:409});});
it('withholds versions that are outside the exact session and student query',async()=>{version=null;await expect(getDefinition(ctx,9)).rejects.toMatchObject({status:404});expect(db.execute.mock.calls.find(([sql])=>sql.includes('FROM tutoring_material_versions'))[1]).toEqual([9,600,453,2547]);});
it('keeps an ended or signed session immutable',async()=>{linkedSession.mockResolvedValue({id:600,status:'ended'});await expect(materialSession(ctx,{write:true})).rejects.toMatchObject({status:409});linkedSession.mockResolvedValue({id:600,status:'live',actual_started_at:'2026-11-21 18:00:00'});TutoringSessionNote.findBySession.mockResolvedValue({status:'signed'});await expect(materialSession(ctx,{write:true})).rejects.toMatchObject({status:409});});
it('deduplicates a retried submit without replacing original answers',async()=>{prior={id:11,status:'submitted',revision:1,responses_envelope:'{"q1":"4"}'};const result=await saveAttempt(ctx,9,{requestId:'11111111-2222-4333-8444-555555555555',answers:{q1:'5'},submit:true});expect(result.results[0].correct).toBe(true);expect(db.execute.mock.calls.some(([sql])=>sql.startsWith('UPDATE tutoring_material_attempts'))).toBe(false);});
it('rejects stale draft replacements instead of losing another saved edit',async()=>{prior={id:11,status:'draft',revision:2};await expect(saveAttempt(ctx,9,{requestId:'11111111-2222-4333-8444-555555555555',revision:1,answers:{q1:'4'}})).rejects.toMatchObject({status:409});});
it('labels tutor-assisted input as the real tutor actor in the stored attempt',async()=>{await saveAttempt(ctx,9,{requestId:'11111111-2222-4333-8444-555555555555',answers:{q1:'4'},submit:true});const insert=db.execute.mock.calls.find(([sql])=>sql.startsWith('INSERT INTO tutoring_material_attempts'));expect(insert[1]).toContain('user-1496');expect(insert[1]).not.toContain('guest:forged');});
it('returns only this actor’s attempts to an invited family participant',async()=>{await listAttempts({...ctx,host:false,actor:'guest:one'},9);expect(db.execute.mock.calls.find(([sql])=>sql.includes('FROM tutoring_material_attempts'))[1]).toEqual([9,600,2547,'guest:one']);});
it('does not duplicate a previously reviewed observation',async()=>{prior={id:11,status:'reviewed'};expect(await reviewAttempt(ctx,9,11,{})).toEqual({ok:true,alreadyReviewed:true});expect(db.execute.mock.calls.some(([sql])=>sql.startsWith('UPDATE tutoring_material_attempts'))).toBe(false);});

it('preserves a worksheet attempt when its goal needs to be relinked before rating', async () => {
 prior = {id:11,status:'submitted'};
 version.definition_envelope = JSON.stringify({
  ...definition, questions:[{...definition.questions[0],goalId:17}]
 });
 await expect(reviewAttempt(ctx,9,11,{review:{q1:{rating:'secure'}}})).rejects.toMatchObject({status:409});
 expect(db.execute.mock.calls.some(([sql]) => sql.startsWith('UPDATE tutoring_material_attempts'))).toBe(false);
 expect(db.rollback).toHaveBeenCalledOnce();
});
