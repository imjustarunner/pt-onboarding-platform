import {createHash} from 'node:crypto';
import {schoolReconciliationIdentity,looksLikeInitialsOnly,isSchoolChart,validBirthDate} from '../utils/clientNameDuplicate.js';
import {encryptDemographicsPayload,decryptDemographicsPayload} from './demographicsImport.service.js';
import {encryptFamilyBilling,decryptFamilyBilling} from './familyBillingEncryption.service.js';
import {chartRecordContext} from './clientChartRecordRead.service.js';
import {clinicalTables} from './clientClinicalMerge.service.js';
import {schoolPaperworkPlan,schoolPaperworkSummary} from './schoolPaperworkMerge.service.js';
import { planSchoolYearDispositions } from './schoolYearDispositionMerge.service.js';
import {CLIENT_MERGE_FIELDS,isEmptyValue} from '../utils/identityHygiene.js';
import {schoolOverlapSummary,schoolProtectedEvidence} from './schoolMergeOverlap.service.js';

const fail=message=>Object.assign(new Error(message),{status:409});
const object=value=>{const parsed=typeof value==='string'?JSON.parse(value):value;return parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?parsed:{};};
const has=value=>value!==null&&value!==undefined&&value!=='';
const time=value=>Number.isFinite(+new Date(value||''))?+new Date(value):Infinity;
const canonical=value=>value instanceof Date?value.toISOString():Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const digest=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');

function inactiveSchoolLifecycle(row) {
  return ['archived', 'inactive', 'terminated', 'discharged', 'closed'].includes(String(row.status || '').toLowerCase())
    || ['archived', 'inactive', 'terminated', 'discharged', 'closed'].includes(String(row.client_status_key || '').toLowerCase());
}

export const SCHOOL_CARE_FIELDS=['status','client_status_id','client_type','organization_id','provider_id','service_day','school_year',
  'submission_date',
  'source','document_status','paperwork_status_id','staff_onboarding_completed_at','roi_expires_at','paper_packet_staff_roi_pending',
  'default_office_location_id','default_service_location_id','default_place_of_service','waitlist_started_at','first_service_at',
  'compliance_archived_at'];
const UPDATE_FIELDS=['full_name','initials','date_of_birth','gender','grade','email','contact_phone','address_street','address_apt',
  'address_city','address_state','address_zip','preferred_language','primary_parent_language','insurance_type_id','primary_insurer_name',
  'demographics_phi_enc','demographics_imported_at','adaptive_intake_meta_json'];

export function schoolFieldUnavailable(key, row, records) {
  if (key === 'full_name' && looksLikeInitialsOnly(row.full_name, row.initials)) return 'Use a recorded legal name.';
  if (key === 'date_of_birth' && !validBirthDate(row.date_of_birth)) return 'Use a recorded birth date.';
  if (key === 'status' && inactiveSchoolLifecycle(row) && records.some(other => !inactiveSchoolLifecycle(other))) {
    return 'Manage closure or archival after the merge in the chart lifecycle controls.';
  }
  if (key === 'identifier_code' && !/^\d{6}$/.test(String(row.identifier_code || ''))) return 'Only a valid six-digit identifier can be retained.';
  return null;
}

export function buildSchoolReconciliation(records,keepId,{updateSourceId=null,fieldChoices={}}={}){
  const identity=schoolReconciliationIdentity(records);
  if(!identity)throw fail('School reconciliation requires matching initials and birth date, or an initials-only chart at the same school with no conflicting birth date. Different complete legal names must be corrected first.');
  const origin=row=>object(row.onboarding_docs_json).schoolCareOrigin||{clientId:row.id,submissionDate:row.submission_date,createdAt:row.created_at};
  const ordered=[...records].sort((a,b)=>time(origin(a).submissionDate)-time(origin(b).submissionDate)||time(origin(a).createdAt)-time(origin(b).createdAt)||Number(origin(a).clientId)-Number(origin(b).clientId));
  const care=ordered.find(isSchoolChart);
  const ranked=[...records].sort((a,b)=>Number(object(b.onboarding_docs_json).recordsImport?.status==='complete')-Number(object(a.onboarding_docs_json).recordsImport?.status==='complete')
    ||Number(!looksLikeInitialsOnly(b.full_name,b.initials))-Number(!looksLikeInitialsOnly(a.full_name,a.initials))
    ||Number(!!b.demographics_phi_enc)-Number(!!a.demographics_phi_enc)||time(b.updated_at)-time(a.updated_at)||Number(b.id)-Number(a.id));
  const updates=updateSourceId==null?ranked[0]:records.find(row=>Number(row.id)===Number(updateSourceId));
  if(!updates)throw fail('Choose an update source from the two reviewed charts.');
  const keep=records.find(row=>Number(row.id)===Number(keepId));
  if(!keep)throw fail('Choose one of these charts to keep.');
  const activeCare = ordered.find(row => !inactiveSchoolLifecycle(row) && (
    ['being_seen', 'current', 'active_services'].includes(String(row.client_status_key || '').toLowerCase())
    || Boolean(row.first_service_at)
  ));
  const selectedStatus = records.find(row => Number(row.id) === Number(fieldChoices?.status));
  const lifecycle = selectedStatus && !schoolFieldUnavailable('status', selectedStatus, records)
    ? selectedStatus : inactiveSchoolLifecycle(care) ? (activeCare || ordered.find(row => !inactiveSchoolLifecycle(row)) || care) : care;
  const patch={};
  for(const key of SCHOOL_CARE_FIELDS)if(key in care)patch[key]=care[key];
  if (lifecycle !== care) {
    for (const key of ['status', 'client_status_id', 'first_service_at', 'compliance_archived_at']) {
      if (key in lifecycle) patch[key] = lifecycle[key];
    }
  }
  for(const key of UPDATE_FIELDS){
    const donor=[updates,keep,...records].find(row=>has(row[key]));
    if(donor)patch[key]=donor[key];
  }
  const legal=[updates,keep,...records].find(row=>row.full_name&&!looksLikeInitialsOnly(row.full_name,row.initials));
  if(legal)patch.full_name=legal.full_name;
  if(identity.birthDate)patch.date_of_birth=identity.birthDate;
  for (const {key, label} of CLIENT_MERGE_FIELDS) {
    if (!Object.hasOwn(fieldChoices || {}, key)) continue;
    const selected = records.find(row => Number(row.id) === Number(fieldChoices[key]));
    if (!selected) throw fail(`Choose ${label.toLowerCase()} from the reviewed charts.`);
    const unavailable = schoolFieldUnavailable(key, selected, records);
    if (unavailable) throw fail(unavailable);
    patch[key] = key === 'date_of_birth' ? validBirthDate(selected[key]) : selected[key] ?? null;
  }
  const defaults = {
    status: lifecycle.id,
    school_year: care.id,
    full_name: legal?.id,
    date_of_birth: records.find(row => validBirthDate(row.date_of_birth))?.id
  };
  for (const key of UPDATE_FIELDS) {
    defaults[key] ??= [updates, keep, ...records].find(row => !isEmptyValue(row[key]))?.id;
  }
  return {records,keep,care,lifecycle,updates,identity,patch,defaults};
}

/** Missing optional tables have no records to lose; operational SQL errors must propagate. */
export async function optionalRows(db,sql,params=[]){
  try{return (await db.execute(sql,params))[0];}
  catch(error){if(error.code==='ER_NO_SUCH_TABLE')return [];throw error;}
}

export async function schoolReconciliationSnapshot(db,plan,{lock=false,clinicalDb=db}={}){
  const ids=plan.records.map(row=>Number(row.id)).sort((a,b)=>a-b),marks=ids.map(()=>'?').join(','),suffix=lock?' FOR UPDATE':'';
  const snapshot={clients:[...plan.records].sort((a,b)=>Number(a.id)-Number(b.id))};
  for(const [name,table,order] of [['providers','client_provider_assignments','client_id,id'],['services','client_service_enrollments','client_id,id'],
    ['schools','client_organization_assignments','client_id,organization_id'],['imports','client_chart_import_records','client_id,section_key,owner_user_id'],
    ['guardians','client_guardians','client_id,guardian_user_id'],['memberships','client_agency_assignments','client_id,agency_id'],
    ['paperworkItems','client_paperwork_items','client_id,paperwork_status_id'],['roiAccess','client_school_staff_roi_access','client_id,id'],
    ['yearDispositions','client_year_dispositions','client_id,school_year']]){
    snapshot[name]=await optionalRows(db,`SELECT * FROM ${table} WHERE client_id IN (${marks}) ORDER BY ${order}${suffix}`,ids);
  }
  Object.assign(snapshot,await schoolProtectedEvidence(db,ids,{lock,clinicalDb}));
  const paperworkIds=[...new Set(snapshot.paperworkItems.map(row=>Number(row.paperwork_status_id)))];
  snapshot.paperworkStatuses=paperworkIds.length?(await db.execute(`SELECT id,agency_id,status_key,label FROM paperwork_statuses
    WHERE id IN (${paperworkIds.map(()=>'?').join(',')}) OR (agency_id=? AND status_key='completed') ORDER BY id${suffix}`,
    [...paperworkIds,Number(plan.keep.agency_id)]))[0]:[];
  schoolPaperworkPlan(plan,snapshot); // Fail closed on foreign/missing categories.
  if([...snapshot.services,...snapshot.imports,...snapshot.memberships,...snapshot.yearDispositions].some(row=>Number(row.agency_id)!==Number(plan.keep.agency_id))){
    throw fail('These charts include another agency’s service records. Review those agency chart links before a school merge.');
  }
  return {snapshot,token:digest({keepId:Number(plan.keep.id),updateSourceId:Number(plan.updates.id),...snapshot})};
}

export function schoolReconciliationSummary(plan,snapshot,token){
  const chart=row=>({id:Number(row.id),status: String(row.status).toUpperCase() === 'ARCHIVED' ? 'Inactive' : row.client_status_label||row.client_status_key||row.status,
    provider:row.provider_name||null,school:row.organization_name||null});
  return {careSource:chart(plan.care),lifecycleSource:chart(plan.lifecycle || plan.care),
    yearDispositions:planSchoolYearDispositions(snapshot.yearDispositions || [],plan).map(year=>({
      schoolYear:year.schoolYear,springSourceId:Number(year.spring.client_id),fallSourceId:Number(year.fall.client_id)
    })),updateSource:{id:Number(plan.updates.id),complete:object(plan.updates.onboarding_docs_json).recordsImport?.status==='complete'},
    updateOptions:plan.records.map(row=>({id:Number(row.id),complete:object(row.onboarding_docs_json).recordsImport?.status==='complete'})),
    identity:plan.identity,previewToken:token,paperwork:schoolPaperworkSummary(plan,snapshot),...schoolOverlapSummary(plan,snapshot),
    counts:{schoolAssignments:snapshot.schools.filter(row=>Number(row.is_active)===1).length,
      providerAssignments:snapshot.providers.filter(row=>Number(row.is_active)===1).length,updateRecords:snapshot.imports.length}};
}

/** Use one transaction across both schemas. A two-server partial merge cannot be accepted. */
export async function atomicSchoolClinicalConnection(main,clinical){
  const [[mainInfo]]=await main.execute('SELECT @@server_uuid AS server_uuid,DATABASE() AS database_name');
  const [[careInfo]]=await clinical.execute('SELECT @@server_uuid AS server_uuid,DATABASE() AS database_name');
  if(!mainInfo?.server_uuid||mainInfo.server_uuid!==careInfo?.server_uuid||!/^[a-zA-Z0-9_]+$/.test(careInfo.database_name||'')){
    throw fail('School reconciliation needs both chart stores on the same database server for an atomic merge. No records were changed.');
  }
  const schema=`\`${careInfo.database_name}\``;
  return {execute:(sql,params)=>{
    // Inventory metadata must describe the clinical schema even though the
    // physical connection remains in main for this single atomic transaction.
    const scoped=sql.replace(/\bTABLE_SCHEMA\s*=\s*DATABASE\(\)/gi,`TABLE_SCHEMA='${careInfo.database_name}'`)
      .replace(/\b(FROM|JOIN|UPDATE|INTO)\s+([a-zA-Z0-9_]+)\b/g,(match,verb,table)=>
        table.startsWith('clinical_')||Object.hasOwn(clinicalTables,table)?`${verb} ${schema}.${table}`:match);
    return main.execute(scoped,params);
  },
    beginTransaction:async()=>{},commit:async()=>{},rollback:async()=>{},release:()=>{}};
}

export async function applySchoolUpdateRecords(db,plan,{actorUserId,now=new Date().toISOString(),encrypt=encryptDemographicsPayload,decrypt=decryptDemographicsPayload}={}){
  const {keep,care,updates}=plan,agencyId=Number(keep.agency_id),keepId=Number(keep.id);
  const docs={...object(care.onboarding_docs_json)};
  docs.schoolCareOrigin=object(care.onboarding_docs_json).schoolCareOrigin||{clientId:Number(care.id),submissionDate:care.submission_date||null,createdAt:care.created_at||null};
  const importState=object(updates.onboarding_docs_json).recordsImport;
  if(importState)docs.recordsImport=importState;
  docs.schoolReconciliations=[...(object(keep.onboarding_docs_json).schoolReconciliations||[]),{
    sourceClientIds:plan.records.filter(row=>Number(row.id)!==keepId).map(row=>Number(row.id)),careSourceId:Number(care.id),updateSourceId:Number(updates.id),previousSurvivorSubmissionDate:keep.submission_date||null,at:now,actorUserId:Number(actorUserId)}];
  const patch={...plan.patch,onboarding_docs_json:JSON.stringify(docs)};
  const insuranceDonor=[updates,keep,...plan.records].find(row=>has(row.billing_insurance_payload));
  if(insuranceDonor&&Number(insuranceDonor.id)!==keepId){
    const value=decryptFamilyBilling(insuranceDonor.billing_insurance_payload,`client-insurance:${agencyId}:${insuranceDonor.id}`);
    patch.billing_insurance_payload=encryptFamilyBilling(value,`client-insurance:${agencyId}:${keepId}`);
  }
  const imports=await optionalRows(db,'SELECT * FROM client_chart_import_records WHERE agency_id=? AND client_id IN (?,?) ORDER BY client_id,section_key,owner_user_id FOR UPDATE',[agencyId,...plan.records.map(row=>Number(row.id))]);
  const winners=new Map();
  for(const row of imports){
    const key=`${row.section_key}:${row.owner_user_id}`,prior=winners.get(key);
    if(!prior||Number(row.client_id)===Number(updates.id)||Number(prior.client_id)!==Number(updates.id)&&Number(row.client_id)===keepId)winners.set(key,row);
  }
  for(const row of winners.values()){
    if(Number(row.client_id)===keepId)continue;
    const payload=decrypt(row.payload_enc),owner=Number(row.owner_user_id);
    if(payload?.context!==chartRecordContext({agencyId,clientId:row.client_id},row.section_key,owner))throw fail('An imported record has a different chart context. Review that source before merging.');
    const encoded=encrypt({...payload,context:chartRecordContext({agencyId,clientId:keepId},row.section_key,owner)});
    await db.execute(`INSERT INTO client_chart_import_records(agency_id,client_id,section_key,owner_user_id,payload_enc,revision,updated_by_user_id)
      VALUES(?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE payload_enc=VALUES(payload_enc),revision=revision+1,updated_by_user_id=VALUES(updated_by_user_id)`,
    [agencyId,keepId,row.section_key,owner,JSON.stringify(encoded),Number(row.revision)||1,actorUserId]);
  }
  // Only columns present on these fully loaded records are eligible for the update.
  const fields=Object.keys(patch).filter(key=>key in keep);
  const parameter=value=>value&&typeof value==='object'&&!(value instanceof Date)&&!Buffer.isBuffer(value)?JSON.stringify(value):value;
  await db.execute(`UPDATE clients SET ${fields.map(key=>`${key}=?`).join(',')},updated_by_user_id=? WHERE id=? AND agency_id=?`,[...fields.map(key=>parameter(patch[key])),actorUserId,keepId,agencyId]);
  const membershipColumns=await optionalRows(db,"SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='client_agency_assignments' AND COLUMN_NAME IN ('default_office_location_id','default_service_location_id','default_place_of_service')");
  const defaults=membershipColumns.map(row=>row.COLUMN_NAME).filter(key=>key in care);
  if(defaults.length)await db.execute(`UPDATE client_agency_assignments SET ${defaults.map(key=>`${key}=?`).join(',')} WHERE client_id=? AND agency_id=?`,[...defaults.map(key=>care[key]),keepId,agencyId]);
  return {careSourceId:Number(care.id),updateSourceId:Number(updates.id),updateRecordsRetained:imports.length};
}

export async function preserveSchoolMergeReferences(db,keepId,sourceId,{agencyId,actorUserId}={}){
  // Ciphertext and signatures stay byte-for-byte intact. Save the original AAD identity
  // before the authorized document link changes to the combined chart.
  await db.execute(`UPDATE client_phi_documents SET encryption_source_client_id=COALESCE(encryption_source_client_id,client_id)
    WHERE client_id=? AND agency_id=? AND is_encrypted=1 AND document_type IN ('private_client_medical_history','session_supporting_material')`,[sourceId,agencyId]);
  // Providers, service enrollments and staff access have dedicated reconciliation
  // steps. A second bulk move here would collide with their retained source rows.
  for(const table of ['client_paper_packet_disclosures','client_renewals','client_agency_clearances','client_fall_confirmations','client_spring_updates','soft_schedule_slots',
    'client_onboarding_tasks']){
    const columns=await optionalRows(db,'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',[table,'client_id']);
    if(!columns.length)continue;
    try{await db.execute(`UPDATE ${table} SET client_id=? WHERE client_id=?`,[keepId,sourceId]);}
    catch(error){if(error.code==='ER_DUP_ENTRY')throw fail(`Both charts contain overlapping ${table.replace(/^client_/,'').replaceAll('_',' ')}. Resolve that overlap before merging; no records were changed.`);throw error;}
  }
  const [yearsTable]=await db.execute("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='client_school_years' AND COLUMN_NAME='client_id'");
  if(yearsTable.length)await db.execute(`INSERT INTO client_school_years(client_id,agency_id,school_year,grade,source,added_by_user_id)
    SELECT ?,source_years.agency_id,source_years.school_year,source_years.grade,'reviewed_school_merge',? FROM client_school_years AS source_years WHERE source_years.client_id=?
    ON DUPLICATE KEY UPDATE grade=COALESCE(client_school_years.grade,VALUES(grade))`,[keepId,actorUserId,sourceId]);
  for(const table of ['referral_packet_upload_drafts'])await db.execute(`UPDATE ${table} SET created_client_id=? WHERE created_client_id=? AND agency_id=?`,[keepId,sourceId,agencyId]);
  // Task metadata also contains nulls and non-client references. Compare JSON
  // values directly: casting those values to integers aborts strict-mode merges.
  // Retain support for both numeric IDs and legacy canonical string IDs.
  await db.execute(`UPDATE tasks SET metadata=JSON_SET(metadata,'$.clientId',?),updated_at=CURRENT_TIMESTAMP
    WHERE assigned_to_agency_id=? AND JSON_EXTRACT(IF(JSON_VALID(metadata),metadata,NULL),'$.clientId')
      IN (CAST(? AS JSON),CAST(? AS JSON))`,[keepId,agencyId,JSON.stringify(Number(sourceId)),JSON.stringify(String(sourceId))]);
  await db.execute(`INSERT INTO client_status_history(client_id,changed_by_user_id,field_changed,from_value,to_value,note)
    VALUES (?,?,'school_client_reconciliation',?,?,?)`,[keepId,actorUserId,String(sourceId),String(keepId),'Reviewed school merge; older care status and assignments retained; imported update work preserved. Original source chart and audit events retained.']);
}

export async function assertSchoolMergeSourceCanMove(db,sourceIds){
  for(const id of sourceIds){
    const immutable=await optionalRows(db,'SELECT appointment_id FROM school_schedule_appointment_links WHERE client_id=? LIMIT 1 FOR UPDATE',[id]);
    if(immutable.length)throw fail('Keep the chart with existing school appointments as the combined chart. School appointment evidence cannot be reassigned; the older school care status and newer update work will still be retained.');
    const signedIntakes=await optionalRows(db,"SELECT id FROM client_intake_note_drafts WHERE client_id=? AND status='final' LIMIT 1 FOR UPDATE",[id]);
    if(signedIntakes.length)throw fail('Keep the chart containing finalized intake records. Their original client identity must be preserved.');
  }
}
