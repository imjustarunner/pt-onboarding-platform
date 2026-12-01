import {AGENCY_ACCESS_FIELDS,resolveAgencyAccess,jsonAccess} from '../utils/agencyAccessPolicy.js';

export const STAFF_ACCESS_REPAIR_REQUEST='owner-20261201-haley-peopleops-katie-billing-four-companies';
const finance=new Set(['has_payroll_access','has_billing_access','has_department_access','can_manage_credentialing','is_marketing_contact']);
const targets=[{id:3,email:'haley@plottwistco.com',first:'Haley',last:'Inyart',role:'staff',grant:'has_hiring_access'},
 {id:539,email:'kaitlyn@plottwistco.com',first:'Kaitlyn',last:"O'Connell",role:'support',grant:'has_billing_access'}];
const companySlugs=[['plottwistco','plottwist','plot-twist-co'],['itsco'],['nlu','nextlevelup','next-level-up','nextleveluplcc'],['tisi','inner-strength','innerstrength','theinnerstrengthinstitute','the-inner-strength-institute']];
const fail=message=>{throw new Error(message);};

// Operational correction, deliberately separate from human-admin authentication.
// This fixed allowlist is not a general permission API and accepts no actor ID,
// target-user override, credential, agency override or caller-selected grant.
export async function repairPeopleOpsBillingAccess({db,apply=false}) {
 const [[principal]]=await db.execute('SELECT CURRENT_USER() AS principal,DATABASE() AS database_name');
 const [people]=await db.execute(`SELECT id,email,first_name,last_name,role,status,is_active,is_archived,${AGENCY_ACCESS_FIELDS.filter(f=>!finance.has(f.key)).map(f=>f.key).join(',')} FROM users WHERE id IN (3,539)`);
 for(const target of targets){const person=people.find(p=>Number(p.id)===target.id);if(!person||String(person.email).toLowerCase()!==target.email||person.first_name!==target.first||person.last_name!==target.last||!person.is_active||person.is_archived||!['ACTIVE','ACTIVE_EMPLOYEE','COMPLETED'].includes(String(person.status).toUpperCase()))fail('Requested staff identity or active status did not match. No changes applied.');if(person.role==='super_admin')fail('A target still has global superadmin. Review that discrepancy before this scoped repair.');}
 const aliases=companySlugs.flat();
 const [companies]=await db.execute(`SELECT id,name,slug,is_active,is_archived FROM agencies WHERE LOWER(slug) IN (${aliases.map(()=>'?').join(',')})`,aliases);
 if(companies.length!==4||companySlugs.some(slugs=>companies.filter(a=>slugs.includes(String(a.slug).toLowerCase())).length!==1)||companies.some(a=>!a.is_active||a.is_archived))fail('The four requested active companies were not uniquely identified.');
 if(!companies.some(a=>a.id===1&&companySlugs[0].includes(a.slug))||!companies.some(a=>a.id===2&&a.slug==='itsco')||!companies.some(a=>a.id===6&&companySlugs[2].includes(a.slug)))fail('Known company IDs did not match the approved scope.');
 const [memberships]=await db.execute('SELECT * FROM user_agencies WHERE user_id IN (3,539) AND agency_id IN (?,?,?,?)',companies.map(a=>a.id));
 const [profiles]=await db.execute('SELECT * FROM user_agency_access_profiles WHERE user_id IN (3,539) AND agency_id IN (?,?,?,?)',companies.map(a=>a.id));
 const [defaults]=await db.execute('SELECT * FROM user_platform_access_defaults WHERE user_id IN (3,539)');
 const missingPlatformAffiliation=targets.filter(target=>!memberships.some(m=>m.user_id===target.id&&m.agency_id===1&&m.is_active!==0)).map(target=>target.id);
 // Creating the explicitly requested PT affiliation must not silently activate
 // dormant platform-wide defaults. Such a conflict needs a separate review.
 if(apply&&missingPlatformAffiliation.some(userId=>defaults.some(d=>d.user_id===userId&&d.enabled)))fail('A new PlotTwistCo affiliation would activate existing platform-wide defaults; no changes applied.');
 const [previousRuns]=await db.execute("SELECT user_id,agency_id FROM user_agency_access_audit WHERE scope='owner_scoped_repair' AND JSON_UNQUOTE(JSON_EXTRACT(after_json,'$.automationActor.requestId'))=?",[STAFF_ACCESS_REPAIR_REQUEST]);
 const plan=[];
 for(const target of targets)for(const agency of companies){
  const person=people.find(p=>p.id===target.id),membership=memberships.find(m=>m.user_id===target.id&&m.agency_id===agency.id)||null;
  const stored=profiles.find(p=>p.user_id===target.id&&p.agency_id===agency.id)||null;
  const baseline=Object.fromEntries(AGENCY_ACCESS_FIELDS.map(({key})=>[key,!!(membership&&(finance.has(key)?membership[key]:person[key]))]));
  const profile=stored||{role_baseline:membership?.agency_role||person.role,permissions_baseline:baseline,permissions_overrides:{},revision:0};
  const override={...jsonAccess(profile.permissions_overrides),[target.grant]:true};
  // A billing-only company role must not gain hiring just from support's defaults.
  if(target.grant==='has_billing_access'&&!stored&&!Object.hasOwn(override,'has_hiring_access'))override.has_hiring_access=false;
  const updated={...profile,role_override:target.role,permissions_overrides:override};
  const platform=defaults.find(d=>d.user_id===target.id);const inherited=platform?{...platform,enabled:!!platform.enabled,permissions_json:jsonAccess(platform.permissions_json)}:null;
  const effective=resolveAgencyAccess(updated,inherited);
  plan.push({userId:target.id,agencyId:agency.id,company:agency.name,grant:target.grant,role:target.role,
   alreadyApplied:previousRuns.some(r=>r.user_id===target.id&&r.agency_id===agency.id),before:{membership,profile:stored},profile,effective,override});
 }
 if(!apply)return {requestId:STAFF_ACCESS_REPAIR_REQUEST,actor:{kind:'codex_scoped_operation',databasePrincipal:principal.principal},database:principal.database_name,writes:0,missingPlatformAffiliation,dormantDefaultsWouldActivate:missingPlatformAffiliation.filter(userId=>defaults.some(d=>d.user_id===userId&&d.enabled)),plan:plan.map(({userId,agencyId,company,grant,role,alreadyApplied,before,effective})=>({userId,agencyId,company,grant,role,alreadyApplied,membershipPresent:!!before.membership,beforeRole:before.profile?.effective_role||before.membership?.agency_role||null,beforeGrant:jsonAccess(before.profile?.effective_permissions)[grant]??before.membership?.[grant]??false,afterGrant:effective.permissions[grant]}))};
 await db.beginTransaction();
 try {
  // Lock and verify the exact preflight state; concurrent edits require a fresh run.
  const [lockedUsers]=await db.execute(`SELECT id,email,first_name,last_name,role,status,is_active,is_archived,${AGENCY_ACCESS_FIELDS.filter(f=>!finance.has(f.key)).map(f=>f.key).join(',')} FROM users WHERE id IN (3,539) FOR UPDATE`);
  const ordered=rows=>[...rows].sort((a,b)=>(a.user_id||a.id)-(b.user_id||b.id)||(a.agency_id||0)-(b.agency_id||0));
  if(JSON.stringify(ordered(lockedUsers))!==JSON.stringify(ordered(people)))fail('Staff state changed; run the check again.');
  const [lockedMemberships]=await db.execute('SELECT * FROM user_agencies WHERE user_id IN (3,539) AND agency_id IN (?,?,?,?) FOR UPDATE',companies.map(a=>a.id));
  const [lockedDefaults]=await db.execute('SELECT * FROM user_platform_access_defaults WHERE user_id IN (3,539) FOR UPDATE');
  const [lockedCompanies]=await db.execute(`SELECT id,name,slug,is_active,is_archived FROM agencies WHERE LOWER(slug) IN (${aliases.map(()=>'?').join(',')}) FOR UPDATE`,aliases);
  if(JSON.stringify(ordered(lockedMemberships))!==JSON.stringify(ordered(memberships))||JSON.stringify(ordered(lockedDefaults))!==JSON.stringify(ordered(defaults))||JSON.stringify(ordered(lockedCompanies))!==JSON.stringify(ordered(companies)))fail('Company affiliations or inherited permissions changed; run the check again.');
  const receipts=[];
  for(const item of plan){
   if(item.alreadyApplied){receipts.push({userId:item.userId,agencyId:item.agencyId,status:'already_applied'});continue;}
   const [[current]]=await db.execute('SELECT * FROM user_agency_access_profiles WHERE user_id=? AND agency_id=? FOR UPDATE',[item.userId,item.agencyId]);
   if(JSON.stringify(current||null)!==JSON.stringify(item.before.profile))fail('Company permissions changed; run the check again.');
   await db.execute(`INSERT INTO user_agencies(user_id,agency_id,agency_role,is_active) VALUES (?,?,?,1)
    ON DUPLICATE KEY UPDATE agency_role=VALUES(agency_role),is_active=1`,[item.userId,item.agencyId,item.role]);
   await db.execute(`INSERT INTO user_agency_access_profiles(user_id,agency_id,role_baseline,permissions_baseline,role_override,permissions_overrides,effective_role,effective_permissions)
     VALUES (?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE role_override=VALUES(role_override),permissions_overrides=VALUES(permissions_overrides),effective_role=VALUES(effective_role),effective_permissions=VALUES(effective_permissions),revision=revision+1`,
    [item.userId,item.agencyId,item.profile.role_baseline,JSON.stringify(jsonAccess(item.profile.permissions_baseline)),item.role,JSON.stringify(item.override),item.effective.role,JSON.stringify(item.effective.permissions)]);
   await db.execute(`UPDATE user_agencies SET has_payroll_access=?,has_billing_access=?,has_department_access=?,can_manage_credentialing=?,is_marketing_contact=? WHERE user_id=? AND agency_id=?`,[...finance].map(key=>item.effective.permissions[key]?1:0).concat([item.userId,item.agencyId]));
   const automationActor={kind:'codex_scoped_operation',requestId:STAFF_ACCESS_REPAIR_REQUEST,databasePrincipal:principal.principal,approvedBy:'explicit_owner_request_2026-12-01',actorUserId:null};
   const [audit]=await db.execute(`INSERT INTO user_agency_access_audit(user_id,agency_id,actor_user_id,scope,before_json,after_json) VALUES (?,?,0,'owner_scoped_repair',?,?)`,[item.userId,item.agencyId,JSON.stringify(item.before),JSON.stringify({...item.effective,automationActor})]);
   const [activity]=await db.execute(`INSERT INTO user_activity_log(action_type,user_id,agency_id,metadata) VALUES ('scoped_staff_access_repair',NULL,?,?)`,[item.agencyId,JSON.stringify({automationActor,targetUserId:item.userId,grant:item.grant,role:item.role})]);
   receipts.push({userId:item.userId,agencyId:item.agencyId,status:'updated',role:item.role,grant:item.grant,auditId:audit.insertId,activityId:activity.insertId});
  }
  await db.commit();
  return {requestId:STAFF_ACCESS_REPAIR_REQUEST,actor:{kind:'codex_scoped_operation',databasePrincipal:principal.principal},recordsChanged:receipts.filter(r=>r.status==='updated').length,receipts,globalRolesChanged:0,messagesSent:0,temporaryAccessIssued:0};
 }catch(error){await db.rollback();throw error;}
}
