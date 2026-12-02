import {createHash} from 'node:crypto';
import {isStaffAccount} from '../utils/staffEligibility.js';
import pool from '../config/database.js';
import {authorize,loadHiringSetupLibrary,loadHiringSetupCollection} from './hiringSetupLibrary.service.js';
import {onboardingTrainingCatalog,reviewedOnboardingTraining} from './onboardingTrainingReview.service.js';
import {onboardingStandardDocuments} from './onboardingStandardDocuments.service.js';
import {sanitizeHireTraining} from '../utils/hireTrainingDefaults.js';
import {validateJobHireDefaults} from './hireJobDefaults.service.js';
import {jsonObject} from '../utils/hirePortalWorkflow.js';
const revision=ids=>createHash('sha256').update(JSON.stringify(ids||[])).digest('hex');
const fail=(status,message)=>Object.assign(new Error(message),{status});
export async function onboardingWorkbench(input,d={}){
 const db=d.db||pool,library=await loadHiringSetupLibrary(input,d);
 const [[agency]]=await db.execute('SELECT id,name,slug,prehire_settings FROM agencies WHERE id=?',[input.agencyId]);
 const settings=jsonObject(agency.prehire_settings),training=await onboardingTrainingCatalog(input.agencyId,db);
 if(training.reviewRequired){
  const [moduleLinks]=await db.execute('SELECT pm.package_id,pm.module_id FROM onboarding_package_modules pm JOIN onboarding_packages p ON p.id=pm.package_id WHERE p.agency_id=? AND p.is_active=1',[input.agencyId]);
  const [trackLinks]=await db.execute('SELECT pt.package_id,pt.track_id FROM onboarding_package_training_focuses pt JOIN onboarding_packages p ON p.id=pt.package_id WHERE p.agency_id=? AND p.is_active=1',[input.agencyId]);
  for(const pkg of library.packages)pkg.trainingNeedsReview=[...moduleLinks.filter(l=>Number(l.package_id)===Number(pkg.id)).map(l=>['module',l.module_id]),...trackLinks.filter(l=>Number(l.package_id)===Number(pkg.id)).map(l=>['track',l.track_id])].some(([kind,id])=>!training.items.some(item=>item.kind===kind&&Number(item.id)===Number(id)&&item.ready));
 }
 const standardDocuments=await onboardingStandardDocuments(input.agencyId,settings.standard_onboarding_document_ids||[],db);
 const [heldDocuments]=await db.execute("SELECT id,name,description FROM document_templates WHERE agency_id=? AND organization_id IS NULL AND is_user_specific=0 AND user_id IS NULL AND document_stage='onboarding' AND is_active=0 AND COALESCE(is_archived,0)=0 ORDER BY name",[input.agencyId]);
 return {...library,heldDocuments,agency:{id:agency.id,name:agency.name,slug:agency.slug},standardDocuments,training,
  standardsRevision:revision(settings.standard_onboarding_document_ids),defaultPackageId:settings.default_onboarding_package_id||null};
}
export async function onboardingCollection(input,d={}){
 const db=d.db||pool,pkg=await loadHiringSetupCollection(input,d);
 const [moduleRows]=await db.execute('SELECT pm.module_id,CASE WHEN m.agency_id=? OR m.agency_id IS NULL THEN m.title END AS module_title,CASE WHEN (m.agency_id=? OR m.agency_id IS NULL) AND m.is_active=1 AND COALESCE(m.is_archived,0)=0 THEN 1 ELSE 0 END AS available FROM onboarding_package_modules pm LEFT JOIN modules m ON m.id=pm.module_id WHERE pm.package_id=?',[input.agencyId,input.agencyId,input.packageId]);
 const [trackRows]=await db.execute('SELECT pt.track_id,CASE WHEN t.agency_id=? OR t.agency_id IS NULL THEN t.name END AS track_name,CASE WHEN (t.agency_id=? OR t.agency_id IS NULL) AND t.is_active=1 AND COALESCE(t.is_archived,0)=0 THEN 1 ELSE 0 END AS available FROM onboarding_package_training_focuses pt LEFT JOIN training_tracks t ON t.id=pt.track_id WHERE pt.package_id=?',[input.agencyId,input.agencyId,input.packageId]);
 const [checklistRows]=await db.execute('SELECT c.id AS checklist_item_id,CASE WHEN c.agency_id=? OR c.agency_id IS NULL THEN c.item_label END AS item_label,CASE WHEN c.id IS NOT NULL AND (c.agency_id=? OR c.agency_id IS NULL) THEN 1 ELSE 0 END AS available FROM onboarding_package_checklist_items pc LEFT JOIN custom_checklist_items c ON c.id=pc.checklist_item_id WHERE pc.package_id=? ORDER BY pc.order_index',[input.agencyId,input.agencyId,input.packageId]);
 const [intakeRows]=await db.execute(`SELECT il.id AS intake_link_id,CASE WHEN il.scope_type='agency' AND il.organization_id=? THEN il.title END AS title,CASE WHEN il.scope_type='agency' AND il.organization_id=? AND il.is_active=1 THEN 1 ELSE 0 END AS available FROM onboarding_package_intake_links pi LEFT JOIN intake_links il ON il.id=pi.intake_link_id WHERE pi.package_id=? ORDER BY pi.order_index,pi.id`,[input.agencyId,input.agencyId,input.packageId]);
 if([...moduleRows,...trackRows,...checklistRows,...intakeRows].some(row=>!Number(row.available)))throw fail(409,'This packet contains an unavailable or restricted item. Review it before assigning.');
 const clean=rows=>rows.map(({available,...row})=>row),modules=clean(moduleRows),trainingFocuses=clean(trackRows);
 const review=await onboardingTrainingCatalog(input.agencyId,db);
 const pending=[...modules.map(m=>['module',m.module_id]),...trainingFocuses.map(t=>['track',t.track_id])].filter(([kind,id])=>!review.items.some(item=>item.kind===kind&&Number(item.id)===Number(id)&&item.ready));
 const result={...pkg,modules,trainingFocuses,checklistItems:clean(checklistRows),intakeLinks:clean(intakeRows),trainingNeedsReview:review.reviewRequired?pending.length:0};
 result.revision=revision({name:result.name,description:result.description,documents:result.documents,modules,trainingFocuses,checklistItems:result.checklistItems,intakeLinks:result.intakeLinks});return result;
}
export async function createOnboardingCollection(input,d={}){
 await authorize(input,d);
 if(input.packageId!=null&&(!Number.isSafeInteger(input.packageId)||input.packageId<1))throw fail(400,'Choose a valid onboarding packet.');
 const name=String(input.name||'').trim(),ids=Array.isArray(input.documentIds)?[...new Set(input.documentIds)].map(Number):[];
 if(!Array.isArray(input.documentIds)||!name||name.length>255||ids.length>80||ids.some(id=>!Number.isSafeInteger(id)||id<1))throw fail(400,'Enter a packet name and choose valid documents.');
 const training=sanitizeHireTraining(input.training),db=await(d.db||pool).getConnection();
 try{await db.beginTransaction();
  await validateJobHireDefaults({onboardingTraining:training},input.agencyId,db);
  await onboardingStandardDocuments(input.agencyId,ids,db);
  await reviewedOnboardingTraining({agencyId:input.agencyId,training},db);
  if(!ids.length&&!(training.moduleIds.length||training.trackIds.length))throw fail(400,'Choose at least one form, document or reviewed training item.');
  let pkg,previous=null;
  if(Number.isSafeInteger(input.packageId)&&input.packageId>0){
   const [[owned]]=await db.execute("SELECT id FROM onboarding_packages WHERE id=? AND agency_id=? AND package_type='onboarding' AND is_active=1 FOR UPDATE",[input.packageId,input.agencyId]);
   if(!owned)throw fail(404,'Choose an active onboarding packet in this company.');
   previous=await onboardingCollection(input,{...d,db});
   if(input.revision!==previous.revision)throw fail(409,'This packet changed. Reopen it before saving.');
   await db.execute('UPDATE onboarding_packages SET name=?,description=? WHERE id=? AND agency_id=?',[name,String(input.description||'').slice(0,2000),input.packageId,input.agencyId]);
   for(const table of ['onboarding_package_documents','onboarding_package_modules','onboarding_package_training_focuses'])await db.execute(`DELETE FROM ${table} WHERE package_id=?`,[input.packageId]);
   pkg={insertId:input.packageId};
  }else{
   [pkg]=await db.execute(`INSERT INTO onboarding_packages(name,description,agency_id,package_type,is_active,created_by_user_id) VALUES (?,?,?,'onboarding',1,?)`,[name,String(input.description||'').slice(0,2000),input.agencyId,input.actorUserId]);
  }
  for(const [order,id]of ids.entries())await db.execute(`INSERT INTO onboarding_package_documents(package_id,document_template_id,order_index,action_type)
    SELECT ?,id,?,document_action_type FROM document_templates WHERE id=? AND agency_id=?`,[pkg.insertId,order,id,input.agencyId]);
  for(const [kind,table,column]of [['moduleIds','onboarding_package_modules','module_id'],['trackIds','onboarding_package_training_focuses','track_id']])for(const [order,id]of(training[kind]||[]).entries())await db.execute(`INSERT INTO ${table}(package_id,${column},order_index) VALUES (?,?,?)`,[pkg.insertId,id,order]);
  await db.execute("INSERT INTO user_activity_log(action_type,user_id,agency_id,metadata) VALUES (?,?,?,?)",[previous?'onboarding_packet_updated':'onboarding_packet_created',input.actorUserId,input.agencyId,JSON.stringify({packageId:pkg.insertId,name,documentIds:ids,training,previousRevision:previous?.revision||null,existingAssignmentsChanged:0})]);
  await db.commit();return{id:pkg.insertId,name};
 }catch(e){await db.rollback();throw e;}finally{db.release();}
}
export async function saveStandardPacket(input,d={}){
 await authorize(input,d);const db=await(d.db||pool).getConnection();
 try{await db.beginTransaction();const [[agency]]=await db.execute('SELECT prehire_settings FROM agencies WHERE id=? FOR UPDATE',[input.agencyId]);
  const settings=jsonObject(agency?.prehire_settings);
  if(input.revision!==revision(settings.standard_onboarding_document_ids))throw fail(409,'Required documents changed. Refresh the library before saving.');
  const documents=await onboardingStandardDocuments(input.agencyId,input.documentIds,db);
  settings.standard_onboarding_document_ids=documents.map(doc=>doc.id);
  await db.execute('UPDATE agencies SET prehire_settings=? WHERE id=?',[JSON.stringify(settings),input.agencyId]);
  await db.execute("INSERT INTO user_activity_log(action_type,user_id,agency_id,metadata) VALUES ('standard_onboarding_packet_updated',?,?,?)",[input.actorUserId,input.agencyId,JSON.stringify({documentIds:settings.standard_onboarding_document_ids})]);
  await db.commit();return{documents};
 }catch(e){await db.rollback();throw e;}finally{db.release();}
}

export async function onboardingTrainingPreview(input,d={}) {
 await authorize(input,d);const db=d.db||pool,catalog=await onboardingTrainingCatalog(input.agencyId,db),item=catalog.items.find(row=>row.key===input.key);
 if(!item)throw fail(404,'Training is not available in this company.');
 if(item.kind==='guide') {
  const [[agency]]=await db.execute('SELECT id,name,slug FROM agencies WHERE id=?',[input.agencyId]);
  const {documentTrainingCourse}=await import('./companyDocumentLearning.service.js');
  return{item,course:await documentTrainingCourse(agency,item.id,db)};
 }
 if(item.kind==='track') {
  const [lessons]=await db.execute('SELECT m.id,m.title FROM modules m LEFT JOIN track_modules tm ON tm.module_id=m.id AND tm.track_id=? WHERE (tm.track_id=? OR m.track_id=?) AND (m.agency_id=? OR m.agency_id IS NULL) ORDER BY COALESCE(tm.order_index,m.order_index),m.id',[item.id,item.id,item.id,input.agencyId]);
  return{item,lessons};
 }
 const [content]=await db.execute('SELECT id,title,content_type,content_data FROM module_content WHERE module_id=? ORDER BY order_index,id',[item.id]);
 return{item,content};
}

export async function candidateOnboardingReadiness(input,d={}){
 await authorize(input,d);const db=d.db||pool;
 const [[user]]=await db.execute('SELECT u.id,u.role,u.status,u.work_email,u.is_assistant_account FROM users u JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=? AND COALESCE(ua.is_active,1)=1 WHERE u.id=? AND u.is_active=1 AND COALESCE(u.is_archived,0)=0',[input.agencyId,input.userId]);
 if(!user||!isStaffAccount(user)||!['PENDING_SETUP','PREHIRE_OPEN','PREHIRE_REVIEW'].includes(user.status))throw fail(404,'Open pre-hire for a staff candidate in this company.');
 const guideCatalog=d.guideCatalog||(await import('./companyDocumentLearning.service.js')).guideLearningCatalog;
 return{workspaceEmail:user.work_email||'',workUsernameReady:!!user.work_email,guideSetup:await guideCatalog(input.agencyId,user.id,db)};
}
