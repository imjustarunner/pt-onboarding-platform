import {createHash} from 'node:crypto';
import pool from '../config/database.js';
import {trainingDefinitionsFor} from './documentTrainingContent.js';
import {jsonObject} from '../utils/hirePortalWorkflow.js';
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fail=(status,message)=>Object.assign(new Error(message),{status});
export async function onboardingTrainingCatalog(agencyId,db=pool){
 const [[agency]]=await db.execute('SELECT id,name,slug,prehire_settings FROM agencies WHERE id=?',[agencyId]);
 if(!agency)throw fail(404,'Company not found.');
 const settings=jsonObject(agency.prehire_settings),approvals=settings.onboarding_content_reviews||{};
 const [modules]=await db.execute(`SELECT id,title,description,agency_id,publish_status,is_active,is_archived,updated_at FROM modules
  WHERE (agency_id=? OR agency_id IS NULL) AND is_active=1 AND COALESCE(is_archived,0)=0 ORDER BY title`,[agencyId]);
 const items=[];
 for(const module of modules){
  const [content]=await db.execute('SELECT * FROM module_content WHERE module_id=? ORDER BY order_index,id',[module.id]);
  const legacySetup=/(?:^provider info core|^clinical credentialing|^clinical profile|^marketing.*directory profile|^initial job hire form|^important documents$|^new hire packet\b|^next level up pre.?onboarding|^(?:nlu )?new employee onboarding.*profile setup)/i.test(module.title||'');
  const fingerprint=hash([module,content]),approval=approvals['module:'+module.id];
  items.push({...module,kind:'module',key:'module:'+module.id,fingerprint,lessonCount:content.length,
   legacySetup,ready:!legacySetup&&module.publish_status==='published'&&content.length>0&&approval?.status==='approved'&&approval.fingerprint===fingerprint,
   review:approval?.fingerprint===fingerprint?approval:null,canApprove:!legacySetup&&module.publish_status==='published'&&content.length>0});
 }
 const [tracks]=await db.execute(`SELECT id,name,description,agency_id,is_active,is_archived FROM training_tracks
  WHERE (agency_id=? OR agency_id IS NULL) AND is_active=1 AND COALESCE(is_archived,0)=0 ORDER BY name`,[agencyId]);
 for(const track of tracks){
  const [links]=await db.execute('SELECT m.id AS module_id,COALESCE(tm.order_index,m.order_index) AS order_index FROM modules m LEFT JOIN track_modules tm ON tm.module_id=m.id AND tm.track_id=? WHERE tm.track_id=? OR m.track_id=? ORDER BY order_index,module_id',[track.id,track.id,track.id]);
  const children=links.map(link=>items.find(m=>m.kind==='module'&&Number(m.id)===Number(link.module_id)));
  const fingerprint=hash([track,links,children.map(m=>m?.fingerprint||'unavailable')]),approval=approvals['track:'+track.id];
  const complete=children.length>0&&children.every(m=>m?.ready);
  items.push({...track,title:track.name,kind:'track',key:'track:'+track.id,fingerprint,lessonCount:children.length,canApprove:complete,
   ready:complete&&approval?.status==='approved'&&approval.fingerprint===fingerprint,review:approval?.fingerprint===fingerprint?approval:null});
 }
 for(const guide of trainingDefinitionsFor(agency)){
  const {documentTrainingCourse}=await import('./companyDocumentLearning.service.js');
  const course=await documentTrainingCourse(agency,guide.documentKey,db);
  const fingerprint=hash([guide,course.revision,course.sourceRevision,course.book]),key='guide:'+guide.documentKey,approval=approvals[key],canApprove=['ready','beta'].includes(course.status);
  items.push({id:guide.documentKey,key,kind:'guide',title:guide.title,fingerprint,canApprove,ready:canApprove&&approval?.status==='approved'&&approval.fingerprint===fingerprint,review:approval?.fingerprint===fingerprint?approval:null});
 }
 return {reviewRequired:settings.onboarding_training_review_required===true,items};
}
export async function saveOnboardingTrainingReview({agencyId,actorUserId,key,fingerprint,approved,reviewed},db=pool){
 if(reviewed!==true)throw fail(400,'Confirm that you reviewed this exact training content.');
 const conn=await db.getConnection();try{await conn.beginTransaction();
  const [[agency]]=await conn.execute('SELECT prehire_settings FROM agencies WHERE id=? FOR UPDATE',[agencyId]);
  const catalog=await onboardingTrainingCatalog(agencyId,conn),item=catalog.items.find(row=>row.key===key);
  if(!item||item.fingerprint!==fingerprint)throw fail(409,'The content changed. Refresh, preview and review the current version.');
  if(approved&&!item.canApprove)throw fail(400,'Publish and complete the lesson content first. Training collections require reviewed lessons.');
  const settings=jsonObject(agency.prehire_settings),review={status:approved?'approved':'needs_review',fingerprint,actorUserId,reviewedAt:new Date().toISOString()};
  settings.onboarding_content_reviews={...settings.onboarding_content_reviews,[key]:review};settings.onboarding_training_review_required=true;
  await conn.execute('UPDATE agencies SET prehire_settings=? WHERE id=?',[JSON.stringify(settings),agencyId]);
  await conn.execute("INSERT INTO user_activity_log(action_type,user_id,agency_id,metadata) VALUES ('onboarding_training_reviewed',?,?,?)",[actorUserId,agencyId,JSON.stringify({key,...review})]);
  await conn.commit();return review;
 }catch(e){await conn.rollback();throw e;}finally{conn.release();}
}
export async function reviewedOnboardingTraining({agencyId,packageId,training},db=pool){
 const [[agency]]=await db.execute('SELECT prehire_settings FROM agencies WHERE id=?',[agencyId]);
 if(jsonObject(agency?.prehire_settings).onboarding_training_review_required!==true)return training;
 const catalog=await onboardingTrainingCatalog(agencyId,db);
 const selected={...training,guideRequirements:{...training.guideRequirements}};
 const [moduleLinks]=packageId?await db.execute('SELECT module_id FROM onboarding_package_modules WHERE package_id=?',[packageId]):[[]];
 const [trackLinks]=packageId?await db.execute('SELECT track_id FROM onboarding_package_training_focuses WHERE package_id=?',[packageId]):[[]];
 for(const [kind,ids]of [['module',[...(training.moduleIds||[]),...moduleLinks.map(m=>m.module_id)]],['track',[...(training.trackIds||[]),...trackLinks.map(m=>m.track_id)]]])for(const id of ids){
  if(!catalog.items.some(item=>item.kind===kind&&Number(item.id)===Number(id)&&item.ready))throw fail(409,'This packet includes training that still needs review. Choose reviewed training or remove it from the new-hire packet.');
 }
 for(const guide of catalog.items.filter(item=>item.kind==='guide')){
  if(!guide.ready&&selected.guideRequirements[guide.id]===true)throw fail(409,'A selected company guide still needs review.');
  if(!guide.ready)selected.guideRequirements[guide.id]=false;
 }
 return selected;
}
