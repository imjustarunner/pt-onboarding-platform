import pool from '../config/database.js';
import { hiringWorkspaceCompanies } from './hiringWorkspace.service.js';
import { STAFF_ROLES } from '../utils/staffEligibility.js';
const fail=(status,message)=>Object.assign(new Error(message),{status});
// This is a read projection for assembling a hire's packet, not access to the
// administrator's general library or employee-specific signed documents.
const templateFields='dt.id,dt.name,dt.description,dt.agency_id,dt.document_type,dt.document_stage,dt.document_action_type,dt.lifecycle_item_key,dt.template_type,dt.is_active';
const eligibleTemplate=`dt.agency_id=? AND dt.organization_id IS NULL AND COALESCE(dt.is_user_specific,0)=0 AND dt.user_id IS NULL
  AND dt.is_active=1 AND COALESCE(dt.is_archived,0)=0
  AND (dt.document_stage IN ('pre_hire','onboarding') OR
    (dt.document_stage IS NULL AND dt.document_type IN ('administrative','agreement','acknowledgment','authorization','compliance','disclosure')))`;
export async function authorize({actorUserId,agencyId,companyId},dependencies){
  if(!Number.isSafeInteger(Number(agencyId))||Number(agencyId)<1)throw fail(400,'Choose a company.');
  if(companyId&&Number(companyId)!==Number(agencyId))throw fail(403,'Choose the current company.');
  const companies=await(dependencies.companies||hiringWorkspaceCompanies)(actorUserId,dependencies);
  if(!companies.some(company=>Number(company.id)===Number(agencyId)))throw fail(403,'Hiring access is required for this company.');
}
export async function loadHiringSetupLibrary(input,dependencies={}){
  await authorize(input,dependencies);const db=dependencies.db||pool;
  const [packages]=await db.execute(`SELECT id,name,description,agency_id,package_type,is_active,lifecycle_item_keys FROM onboarding_packages
    WHERE agency_id=? AND is_active=1 AND package_type IN ('pre_hire','onboarding') ORDER BY name`,[input.agencyId]);
  const [templates]=await db.execute(`SELECT ${templateFields} FROM document_templates dt WHERE ${eligibleTemplate} ORDER BY dt.name`,[input.agencyId]);
  const [staff]=await db.execute(`SELECT u.id,u.first_name,u.last_name,COALESCE(p.effective_role,ua.agency_role,u.role) AS role,
    COALESCE(JSON_EXTRACT(p.effective_permissions,'$.has_supervisor_privileges')=TRUE,u.has_supervisor_privileges,0) AS has_supervisor_privileges
    FROM users u JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=? AND COALESCE(ua.is_active,1)=1
    LEFT JOIN user_agency_access_profiles p ON p.user_id=u.id AND p.agency_id=ua.agency_id
    WHERE u.is_active=1 AND COALESCE(u.is_archived,0)=0 AND COALESCE(u.is_assistant_account,0)=0
      AND u.status IN ('ACTIVE','ACTIVE_EMPLOYEE','COMPLETED') AND u.role IN (${STAFF_ROLES.map(()=>'?').join(',')})
    ORDER BY u.last_name,u.first_name`,[input.agencyId,...STAFF_ROLES]);
  return {packages,templates,staff};
}
export async function loadHiringSetupCollection(input,dependencies={}){
  await authorize(input,dependencies);const db=dependencies.db||pool;
  if(!Number.isSafeInteger(Number(input.packageId))||Number(input.packageId)<1)throw fail(400,'Choose a collection.');
  const [[pkg]]=await db.execute(`SELECT id,name,description,agency_id,package_type,is_active,lifecycle_item_keys FROM onboarding_packages
    WHERE id=? AND agency_id=? AND is_active=1 AND package_type IN ('pre_hire','onboarding')`,[input.packageId,input.agencyId]);
  if(!pkg)throw fail(404,'Collection not available in this company.');
  const [documents]=await db.execute(`SELECT opd.document_template_id,opd.order_index,dt.name AS document_name,dt.description AS document_description,
    dt.lifecycle_item_key,dt.document_action_type,COALESCE(opd.action_type,dt.document_action_type) AS action_type,CASE WHEN ${eligibleTemplate} THEN 1 ELSE 0 END AS available
    FROM onboarding_package_documents opd LEFT JOIN document_templates dt ON dt.id=opd.document_template_id
    WHERE opd.package_id=? ORDER BY opd.order_index,opd.document_template_id`,[input.agencyId,input.packageId]);
  if(documents.some(doc=>!Number(doc.available)))throw fail(409,'This collection contains an unavailable or restricted document. Have a company administrator review the collection before assigning it.');
  return {...pkg,documents:documents.map(({available,...document})=>document)};
}
