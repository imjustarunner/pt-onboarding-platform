import{beforeEach,describe,it,expect,vi}from'vitest';
vi.mock('../../config/database.js',()=>({default:{}}));
const imported = vi.hoisted(() => ({ definitions: [], course: null }));
vi.mock('../companyDocumentLearning.service.js', () => ({
 availableTrainingDefinitions: async () => imported.definitions,
 documentTrainingCourse: async () => imported.course
}));
import{onboardingTrainingCatalog,reviewedOnboardingTraining,saveOnboardingTrainingReview}from'../onboardingTrainingReview.service.js';
let db,settings,modules,content,tracks,links;
beforeEach(()=>{
 imported.definitions=[];imported.course=null;
 settings={onboarding_training_review_required:true};modules=[{id:10,agency_id:2,title:'Completed orientation',publish_status:'published',is_active:1}];content=[{id:3,title:'Welcome',content_data:'A complete lesson',order_index:0}];tracks=[];links=[];
 db={getConnection:vi.fn(async()=>db),beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn(),execute:vi.fn(async(sql,params)=>{
 if(sql.includes('FROM agencies'))return [[{id:2,slug:'itsco',name:'ITSCO',prehire_settings:settings}]];
 if(sql.includes('FROM module_content'))return [content];if(sql.includes('FROM training_tracks'))return [tracks];
 if(sql.includes('LEFT JOIN track_modules'))return [links];if(sql.includes('FROM modules'))return [modules];
 if(sql.startsWith('UPDATE agencies'))settings=JSON.parse(params[0]);return [[]];})};
});
const item=async()=> (await onboardingTrainingCatalog(2,db)).items[0];
const approve=async row=>saveOnboardingTrainingReview({agencyId:2,actorUserId:3,key:row.key,fingerprint:row.fingerprint,approved:true,reviewed:true},db);
describe('review before new onboarding training assignments',()=>{
 it('reviews a published import for onboarding and requires review again for its next edition', async () => {
  imported.definitions = [{ documentKey: 'imported-course', title: 'Imported course', packageRef: { packageVersion: '1.0.0' } }];
  imported.course = { title: 'Imported course', status: 'ready', revision: 'first-edition', book: { version: { id: 0 }, sections: [] } };
  const guide = (await onboardingTrainingCatalog(2, db)).items.find(row => row.id === 'imported-course');
  expect(guide).toMatchObject({ title: 'Imported course', ready: false, canApprove: true });
  const training = { guideRequirements: { 'imported-course': true } };
  await expect(reviewedOnboardingTraining({ agencyId: 2, training }, db)).rejects.toMatchObject({ status: 409 });
  await approve(guide);
  await expect(reviewedOnboardingTraining({ agencyId: 2, training }, db)).resolves.toMatchObject(training);
  imported.course.revision = 'second-edition';
  expect((await onboardingTrainingCatalog(2, db)).items.find(row => row.id === 'imported-course').ready).toBe(false);
  await expect(reviewedOnboardingTraining({ agencyId: 2, training }, db)).rejects.toMatchObject({ status: 409 });
  expect(db.execute.mock.calls.some(([sql]) => /UPDATE tasks|UPDATE company_document_learning|DELETE/.test(sql))).toBe(false);
 });

 it('keeps active, published legacy training out until the exact source is reviewed',async()=>{const row=await item();expect(row.ready).toBe(false);expect(row.canApprove).toBe(true);await expect(reviewedOnboardingTraining({agencyId:2,training:{moduleIds:[10]}},db)).rejects.toMatchObject({status:409});await approve(row);expect((await item()).ready).toBe(true);await expect(reviewedOnboardingTraining({agencyId:2,training:{moduleIds:[10]}},db)).resolves.toMatchObject({moduleIds:[10]});expect(db.execute.mock.calls.some(([sql])=>/UPDATE tasks|DELETE|UPDATE user_progress/.test(sql))).toBe(false);});
 it('keeps known legacy employee setup forms separate from training',async()=>{modules[0].title='NLU New Employee Onboarding & Profile Setup';const row=await item();expect(row.legacySetup).toBe(true);expect(row.canApprove).toBe(false);await expect(approve(row)).rejects.toMatchObject({status:400});modules[0].title='Professional profile writing workshop';expect((await item()).canApprove).toBe(true);});
 it('invalidates approval if lesson content changes',async()=>{await approve(await item());content[0].content_data='A revised lesson';expect((await item()).ready).toBe(false);await expect(reviewedOnboardingTraining({agencyId:2,training:{moduleIds:[10]}},db)).rejects.toMatchObject({status:409});});
 it('rejects stale review submissions without writing a new approval',async()=>{const row=await item();content.push({id:4,title:'New lesson'});await expect(approve(row)).rejects.toMatchObject({status:409});expect(db.rollback).toHaveBeenCalled();expect(settings.onboarding_content_reviews).toBeUndefined();});
 it.each(['draft','empty'])('requires a published lesson with content (%s)',async mode=>{if(mode==='draft')modules[0].publish_status='draft';else content=[];const row=await item();expect(row.canApprove).toBe(false);await expect(approve(row)).rejects.toMatchObject({status:400});});
 it('requires explicit reviewer confirmation and records attributed approval',async()=>{const row=await item();await expect(saveOnboardingTrainingReview({agencyId:2,actorUserId:3,key:row.key,fingerprint:row.fingerprint,approved:true},db)).rejects.toMatchObject({status:400});await approve(row);expect(settings.onboarding_content_reviews['module:10']).toMatchObject({status:'approved',actorUserId:3});expect(db.execute.mock.calls.some(([sql])=>sql.includes('onboarding_training_reviewed'))).toBe(true);});
 it('supports returning an approved source to review without changing completed assignments',async()=>{await approve(await item());const row=await item();await saveOnboardingTrainingReview({agencyId:2,actorUserId:3,key:row.key,fingerprint:row.fingerprint,approved:false,reviewed:true},db);expect((await item()).ready).toBe(false);expect(db.execute.mock.calls.some(([sql])=>/UPDATE tasks|DELETE/.test(sql))).toBe(false);});
 it('requires reviewed lessons before a collection can be approved',async()=>{tracks=[{id:20,name:'Orientation',agency_id:2}];links=[{module_id:10,order_index:0}];let track=(await onboardingTrainingCatalog(2,db)).items.find(i=>i.kind==='track');expect(track.canApprove).toBe(false);await approve(await item());track=(await onboardingTrainingCatalog(2,db)).items.find(i=>i.kind==='track');expect(track.canApprove).toBe(true);await approve(track);expect((await onboardingTrainingCatalog(2,db)).items.find(i=>i.kind==='track').ready).toBe(true);content[0].content_data='Changed';expect((await onboardingTrainingCatalog(2,db)).items.find(i=>i.kind==='track').ready).toBe(false);});
 it('leaves companies that have not enabled the gate unchanged',async()=>{settings={};const training={moduleIds:[10]};expect(await reviewedOnboardingTraining({agencyId:2,training},db)).toBe(training);expect(db.execute).toHaveBeenCalledTimes(1);});
 it('queries only the selected company and shared active, nonarchived content',async()=>{await item();for(const[sql,params]of db.execute.mock.calls.filter(([sql])=>sql.includes('WHERE (agency_id=?'))){expect(params).toEqual([2]);expect(sql).toContain('is_active=1');expect(sql).toContain('COALESCE(is_archived,0)=0');}});
});
