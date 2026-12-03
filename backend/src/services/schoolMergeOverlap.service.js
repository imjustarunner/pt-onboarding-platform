const levels=['packet','limited','roi','roi_docs'];
const roiKey=row=>`${row.school_organization_id}:${row.school_staff_user_id}`;
export async function schoolProtectedEvidence(db,ids,{lock=false,clinicalDb=db}={}){
  const marks=ids.map(()=>'?').join(','),suffix=lock?' FOR UPDATE':'';
  const read=async(store,sql)=>{try{return (await store.execute(sql,ids))[0];}catch(error){if(error.code==='ER_NO_SUCH_TABLE')return [];throw error;}};
  const notes=`SELECT id,client_id FROM clinical_notes WHERE client_id IN (${marks}) AND provider_signed_at IS NOT NULL AND COALESCE(is_deleted,0)=0 ORDER BY client_id,id${suffix}`;
  return {
    schoolAppointments:await read(db,`SELECT appointment_id,client_id FROM school_schedule_appointment_links WHERE client_id IN (${marks}) ORDER BY client_id,appointment_id${suffix}`),
    finalIntakes:await read(db,`SELECT id,client_id FROM client_intake_note_drafts WHERE client_id IN (${marks}) AND status='final' ORDER BY client_id,id${suffix}`),
    signedMainNotes:await read(db,notes),signedClinicalNotes:await read(clinicalDb,notes),
    mainClaims:await read(db,`SELECT id,client_id FROM clinical_claims WHERE client_id IN (${marks}) ORDER BY client_id,id${suffix}`),
    clinicalClaims:await read(clinicalDb,`SELECT id,client_id FROM clinical_claims WHERE client_id IN (${marks}) ORDER BY client_id,id${suffix}`)
  };
}
export function schoolRoiPlan(rows=[]){
  const groups=new Map();
  for(const row of rows){const key=roiKey(row);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);}
  return [...groups.values()].map(original=>{
    if(original.some(row=>!levels.includes(row.access_level)))throw Object.assign(new Error('A school staff access level needs review before merging.'),{status:409});
    const ordered=[...original].sort((a,b)=>Number(a.is_active)-Number(b.is_active)||levels.indexOf(a.access_level)-levels.indexOf(b.access_level)||Number(a.id)-Number(b.id));
    return {original,chosen:{...ordered[0],is_active:original.every(row=>Number(row.is_active)===1)?1:0,
      access_level:levels[Math.min(...original.map(row=>levels.indexOf(row.access_level)))]}};
  });
}
export function schoolKeeperRequirement(snapshot){
  const evidence=new Map();
  for(const [key,reason] of [['schoolAppointments','school appointments'],['finalIntakes','finalized intake records'],['signedMainNotes','signed clinical notes'],['signedClinicalNotes','signed clinical notes'],['mainClaims','clinical claims'],['clinicalClaims','clinical claims']]){
    for(const row of snapshot[key]||[]){const id=Number(row.client_id);if(!evidence.has(id))evidence.set(id,new Set());evidence.get(id).add(reason);}
  }
  const charts=[...evidence].map(([clientId,reasons])=>({clientId,reasons:[...reasons]}));
  return {requiredKeepId:charts.length===1?charts[0].clientId:null,blocked:charts.length>1,charts};
}
export function schoolOverlapSummary(plan,snapshot){
  const roi=schoolRoiPlan(snapshot.roiAccess);
  return {keeper:schoolKeeperRequirement(snapshot),staffAccess:{overlaps:roi.filter(item=>item.original.length>1).length,
    items:roi.filter(item=>item.original.length>1).map(({chosen})=>({schoolId:Number(chosen.school_organization_id),staffId:Number(chosen.school_staff_user_id),level:chosen.access_level,active:Number(chosen.is_active)===1}))},
    serviceSourceId:Number(plan.care.id)};
}
export async function reconcileSchoolStaffAccess(db,keepId,sourceId,snapshot,{actorUserId}={}){
  for(const {original,chosen} of schoolRoiPlan(snapshot.roiAccess)){
    const source=original.find(row=>Number(row.client_id)===Number(sourceId));if(!source)continue;
    const target=original.find(row=>Number(row.client_id)===Number(keepId));
    if(!target){await db.execute('UPDATE client_school_staff_roi_access SET client_id=? WHERE id=?',[keepId,source.id]);continue;}
    await db.execute(`INSERT INTO client_status_history(client_id,changed_by_user_id,field_changed,from_value,to_value,note)
      VALUES (?,?,'school_staff_roi_merge',?,?,?)`,[keepId,actorUserId,JSON.stringify(original),JSON.stringify({targetId:target.id,sourceId:source.id,accessLevel:chosen.access_level,active:chosen.is_active}),
      'Reviewed school merge: overlapping staff access retains the narrower level and any revocation. Original grant/revocation attribution retained; no new consent granted.']);
    const fields=['access_level','is_active','granted_by_user_id','granted_at','revoked_by_user_id','revoked_at','last_packet_uploaded_by_user_id','last_packet_uploaded_at'].filter(key=>key in chosen);
    await db.execute(`UPDATE client_school_staff_roi_access SET ${fields.map(key=>`${key}=?`).join(',')} WHERE id=?`,[...fields.map(key=>chosen[key]),target.id]);
    // The source row remains on the retained source chart as grant evidence.
  }
}
