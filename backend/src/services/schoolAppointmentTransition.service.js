import crypto from 'node:crypto';
import pool from '../config/database.js';
import Agency from '../models/Agency.model.js';
import User from '../models/User.model.js';
import OrganizationAffiliation from '../models/OrganizationAffiliation.model.js';
import AgencySchool from '../models/AgencySchool.model.js';
import { clientSessionBookingAccess } from './clientSessionBookingRollout.service.js';
import { updateAppointment } from './appointment.service.js';
import { readAppointmentRecord } from './appointmentRecord.service.js';
import { occurrenceTime } from './auricwell/schedulingTime.js';
import { createSchoolDayClosures } from './schoolDayClosures.service.js';
import { addDaysYmd } from '../utils/scheduleRecurrence.js';
import { clientProviderCaseloadSql } from '../utils/clientProviderCaseloadSql.js';
import { utcDateToZonedYmd, utcMysqlToIso, utcMysqlToZonedWallMysql, wallMysqlToUtcMysql, isValidTimeZone } from '../utils/zonedWallTime.util.js';

const fail = (status,message) => Object.assign(new Error(message),{status});
const staffRoles = new Set(['admin','support','super_admin','superadmin']);
const providers = new Set(['provider','provider_plus','intern','intern_plus','clinical_practice_assistant']);
const schoolWeekdays = ['Monday','Tuesday','Wednesday','Thursday','Friday'];
const identityTriggerBody = `UPDATE school_schedule_appointment_links SET slot_id=NULL
WHERE slot_id=OLD.id AND (
  NOT (OLD.client_id <=> NEW.client_id)
  OR OLD.school_organization_id<>NEW.school_organization_id
  OR OLD.provider_user_id<>NEW.provider_user_id
  OR OLD.weekday<>NEW.weekday
)`;
const normalizedSql=value=>String(value||'').replace(/`/g,'').replace(/\s+/g,'').toLowerCase();
export function schoolTransitionSchemaError(error) {
  if (error?.code === 'ER_NO_SUCH_TABLE' && /school_schedule_(transitions|appointment_links)/.test(error.message || ''))
    return fail(503,'Apply database migration 1786 before school appointment transition is available.');
  return error;
}
function positive(value,label) {
  const id=Number(value);
  if(!Number.isSafeInteger(id)||id<1) throw fail(400,`Choose a valid ${label}.`);
  return id;
}
export function schoolTransitionDate(value) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) throw fail(400,'Choose a valid date.');
  const date=new Date(`${value}T12:00:00Z`);
  if(!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10)!==value) throw fail(400,'Choose a valid date.');
  return value;
}
const iso=value=>value instanceof Date?value.toISOString():utcMysqlToIso(value);
export const schoolAppointmentFingerprint = row => crypto.createHash('sha256').update(JSON.stringify([
  Number(row.id),Number(row.provider_user_id),iso(row.start_at),iso(row.end_at),row.status
])).digest('hex');

export async function schoolTransitionAccess({actor,schoolId,providerId,manage=false,db=pool}) {
  const sid=positive(schoolId,'school'),pid=positive(providerId,'provider');
  const role=String(actor?.role||'').toLowerCase();
  if(!Number(actor?.id) || (manage && !staffRoles.has(role))) throw fail(403,'Practice scheduling staff must review this transition.');
  const school=await Agency.findById(sid);
  if(!school || school.organization_type!=='school') throw fail(404,'School not found.');
  const agencyId=Number(await OrganizationAffiliation.getActiveAgencyIdForOrganization(sid) || await AgencySchool.getActiveAgencyIdForSchool(sid));
  if(!agencyId) throw fail(409,'Connect this school to its practice first.');
  const memberships=['super_admin','superadmin'].includes(role)?[]:await User.getAgencies(actor.id);
  if(!['super_admin','superadmin'].includes(role)) {
    if(role==='school_staff') {
      if(manage || !memberships.some(row=>Number(row.id)===sid)) throw fail(403,'You do not have access to this school.');
    } else if(!memberships.some(row=>Number(row.id)===agencyId) || (!staffRoles.has(role) && !(providers.has(role)&&Number(actor.id)===pid))) {
      throw fail(403,'You do not have scheduling access to this provider.');
    }
  }
  const [assigned]=await db.execute(`SELECT psa.id,u.first_name,u.last_name FROM provider_school_assignments psa JOIN users u ON u.id=psa.provider_user_id WHERE psa.school_organization_id=? AND psa.provider_user_id=? AND psa.is_active=TRUE LIMIT 1`,[sid,pid]);
  if(!assigned.length) throw fail(403,'This provider is not assigned to this school.');
  const agency=await Agency.findById(agencyId);
  const timeZone=isValidTimeZone(agency?.timezone)?agency.timezone:'America/Denver';
  return {agencyId,schoolId:sid,providerId:pid,timeZone,schoolName:school.name,providerName:[assigned[0].first_name,assigned[0].last_name].filter(Boolean).join(' '),canManage:staffRoles.has(role),canMove:true};
}

export async function readSchoolTransition({agencyId,schoolId,providerId,db=pool}) {
  try {
    const [[row]]=await db.execute(`SELECT effective_date,revision FROM school_schedule_transitions WHERE agency_id=? AND school_organization_id=? AND provider_user_id=?`,[agencyId,schoolId,providerId]);
    return row?{effectiveDate:row.effective_date instanceof Date?row.effective_date.toISOString().slice(0,10):String(row.effective_date).slice(0,10),revision:Number(row.revision)}:null;
  } catch(error){throw schoolTransitionSchemaError(error);}
}

/** A partial DDL application must never enable a school transition. */
export async function requireSchoolTransitionSchema({db=pool}={}) {
  try {
    await db.execute(`SELECT agency_id,school_organization_id,provider_user_id,effective_date,revision,created_by_user_id,updated_by_user_id FROM school_schedule_transitions LIMIT 0`);
    await db.execute(`SELECT appointment_id,slot_id,planning_weekday,agency_id,school_organization_id,provider_user_id,client_id,series_key,created_by_user_id FROM school_schedule_appointment_links LIMIT 0`);
    const [[trigger]]=await db.execute(`SELECT EVENT_MANIPULATION,ACTION_TIMING,EVENT_OBJECT_TABLE,ACTION_STATEMENT FROM information_schema.TRIGGERS
      WHERE TRIGGER_SCHEMA=DATABASE() AND TRIGGER_NAME='school_schedule_slot_identity_detach'`);
    if(!trigger || trigger.EVENT_MANIPULATION!=='UPDATE' || trigger.ACTION_TIMING!=='BEFORE' || trigger.EVENT_OBJECT_TABLE!=='soft_schedule_slots'
      || normalizedSql(trigger.ACTION_STATEMENT)!==normalizedSql(identityTriggerBody))
      throw fail(503,'The school schedule safety trigger is not ready. Apply and verify database migration 1786 before activating the transition.');
    return true;
  }catch(error){
    if(['ER_NO_SUCH_TABLE','ER_BAD_FIELD_ERROR'].includes(error.code)) throw fail(503,'Apply and verify database migration 1786 before activating the school appointment transition.');
    throw error;
  }
}

export async function saveSchoolTransition({context,actorUserId,input,dbPool=pool}) {
  const effectiveDate=schoolTransitionDate(input.effectiveDate);
  if(input.reviewed!==true) throw fail(400,'Review the school appointment transition before saving.');
  const db=await dbPool.getConnection();
  try {
    await db.beginTransaction();
    await requireSchoolTransitionSchema({db});
    await db.execute('SELECT id FROM agencies WHERE id=? FOR UPDATE',[context.agencyId]);
    const current=await readSchoolTransition({...context,db});
    if(Number(input.revision)!==Number(current?.revision||0)) throw fail(409,'The transition changed. Refresh before saving.');
    const rollout=await clientSessionBookingAccess(context.agencyId,context.providerId,db,{actorUserId});
    if(!rollout.enabled) throw fail(409,rollout.reason);
    const [[earliest]]=await db.execute(`SELECT MIN(a.start_at) first_start FROM school_schedule_appointment_links l JOIN appointments a ON a.id=l.appointment_id
      WHERE l.agency_id=? AND l.school_organization_id=? AND l.provider_user_id=?`,[context.agencyId,context.schoolId,context.providerId]);
    if(earliest?.first_start && effectiveDate>utcDateToZonedYmd(new Date(iso(earliest.first_start)),context.timeZone))
      throw fail(409,'The effective date must retain already linked school appointments.');
    await db.execute(`INSERT INTO school_schedule_transitions (agency_id,school_organization_id,provider_user_id,effective_date,revision,created_by_user_id,updated_by_user_id)
      VALUES (?,?,?,?,1,?,?) ON DUPLICATE KEY UPDATE effective_date=VALUES(effective_date),revision=revision+1,updated_by_user_id=VALUES(updated_by_user_id)`,
      [context.agencyId,context.schoolId,context.providerId,effectiveDate,actorUserId,actorUserId]);
    await db.commit();
    return {effectiveDate,revision:Number(current?.revision||0)+1};
  } catch(error){await db.rollback();throw schoolTransitionSchemaError(error);} finally{db.release();}
}

/** Source identity is explicit: names and same-day appointments never establish a link. */
export async function schoolAgendaLinkContext({db=pool,agencyId,providerId,clientId,date,schoolId,slotId=null,lock=false,actorUserId,startTime=null,endTime=null,allowImportSetup=false,requireExistingSchoolAffiliation=false}) {
  const aid=positive(agencyId,'practice'),sid=positive(schoolId,'school'),pid=positive(providerId,'provider'),cid=positive(clientId,'client');
  schoolTransitionDate(date);
  await requireSchoolTransitionSchema({db});
  const transition=await readSchoolTransition({agencyId:aid,schoolId:sid,providerId:pid,db});
  const needsTransitionSetup=!transition || date<transition.effectiveDate;
  if(needsTransitionSetup && !allowImportSetup) throw fail(409,'This provider’s school schedule is not connected on this date. In EHR Transition, review and save the school transition date for this provider and school.');
  const rollout=await clientSessionBookingAccess(aid,pid,db,{actorUserId});
  if(!rollout.enabled) throw fail(409,rollout.reason);
  // Verify identity and affiliations independently of the optional planning grid.
  // Service-enrollment assignments must work exactly as they do in the caseload.
  const caseload=clientProviderCaseloadSql({agencyId:aid,providerId:pid});
  if(allowImportSetup) {
    const [[school]]=await db.execute(`SELECT a.id FROM agencies a WHERE a.id=? AND a.organization_type='school'
      AND (EXISTS(SELECT 1 FROM organization_affiliations oa WHERE oa.organization_id=a.id AND oa.agency_id=? AND oa.is_active=TRUE)
        OR EXISTS(SELECT 1 FROM agency_schools legacy_school WHERE legacy_school.school_organization_id=a.id AND legacy_school.agency_id=? AND legacy_school.is_active=TRUE))`,[sid,aid,aid]);
    if(!school) throw fail(403,'Choose a school actively affiliated with this practice.');
  }
  const [[client]]=await db.execute(`SELECT c.id,c.service_day,c.organization_id,c.provider_id,
    EXISTS(SELECT 1 FROM client_organization_assignments coa WHERE coa.client_id=c.id AND coa.organization_id=? AND coa.is_active=TRUE) AS school_affiliated FROM clients c
    WHERE c.id=? AND ${caseload.sql} AND c.compliance_archived_at IS NULL
    AND UPPER(COALESCE(c.status,'')) NOT IN ('ARCHIVED','INACTIVE','TERMINATED')
    ${allowImportSetup?'':'AND (EXISTS(SELECT 1 FROM client_organization_assignments coa WHERE coa.client_id=c.id AND coa.organization_id=? AND coa.is_active=TRUE) OR c.organization_id=?)'}`,[sid,cid,...caseload.params,...(allowImportSetup?[]:[sid,sid])]);
  if(!client || (requireExistingSchoolAffiliation && !Number(client.school_affiliated) && Number(client.organization_id)!==sid)) throw fail(409,'Confirm that this active client is assigned to this provider and school before booking.');
  const [days]=await db.execute(`SELECT day_of_week,slots_total FROM provider_school_assignments
    WHERE school_organization_id=? AND provider_user_id=? AND is_active=TRUE${lock?' FOR UPDATE':''}`,[sid,pid]);
  const [slots]=await db.execute(`SELECT s.id,s.weekday,s.client_id,s.start_time,s.end_time,s.slot_index
    FROM soft_schedule_slots s WHERE s.school_organization_id=? AND s.provider_user_id=?
    AND (s.client_id=? OR s.client_id IS NULL) ${slotId?'AND s.id=?':''} ORDER BY s.slot_index,s.id${lock?' FOR UPDATE':''}`,[sid,pid,cid,...(slotId?[positive(slotId,'school place')]:[])]);
  const weekday=new Intl.DateTimeFormat('en-US',{weekday:'long',timeZone:'UTC'}).format(new Date(`${date}T12:00:00Z`));
  const requestedSlot=slotId?slots.find(slot=>Number(slot.id)===positive(slotId,'school place')):null;
  if(slotId&&!requestedSlot) throw fail(409,'The selected school place belongs to another client or school, or was removed. Refresh before linking.');
  const planningWeekday=requestedSlot?.weekday||weekday;
  const day=days.find(day=>day.day_of_week===planningWeekday);
  if(!schoolWeekdays.includes(planningWeekday)) throw fail(400,'Choose a school weekday.');
  if(!day && !allowImportSetup) throw fail(409,`This provider is not assigned to this school on ${planningWeekday}. Review the provider’s school day assignment.`);
  const sameDay=slots.filter(slot=>slot.weekday===weekday);
  const assigned=sameDay.filter(slot=>Number(slot.client_id)===cid);
  const otherDay=slots.some(slot=>Number(slot.client_id)===cid&&slot.weekday!==weekday);
  // A one-off time change does not change a standing school placement. A day
  // reassignment remains an explicit roster action, never an inferred move.
  if(!allowImportSetup && !slotId && !assigned.length && otherDay) throw fail(409,'This client has a standing place on another school day. Review that day assignment, or select its existing slot for a one-off visit.');
  const [assignments]=await db.execute(`SELECT service_day FROM client_provider_assignments WHERE client_id=? AND organization_id=? AND provider_user_id=? AND is_active=TRUE AND service_day IS NOT NULL`,[cid,sid,pid]);
  const assignedDays=assignments.map(row=>row.service_day).filter(Boolean);
  const hasDayAssignment=assignedDays.includes(planningWeekday);
  if(!assignedDays.length&&Number(client.organization_id)===sid&&Number(client.provider_id)===pid&&client.service_day) assignedDays.push(client.service_day);
  if(!allowImportSetup&&!slotId&&!assigned.length&&assignedDays.length&&!assignedDays.includes(weekday)) throw fail(409,'Review this client’s standing day assignment before reserving a different school day.');
  const candidates=slotId?[requestedSlot]:
    assigned.length?assigned:sameDay.filter(slot=>!slot.client_id);
  const clock=value=>String(value||'').slice(0,5);
  const exact=candidates.filter(slot=>startTime&&endTime&&clock(slot.start_time)===clock(startTime)&&clock(slot.end_time)===clock(endTime));
  const selected=[...(exact.length?exact:candidates)].sort((a,b)=>Number(a.slot_index||0)-Number(b.slot_index||0)||Number(a.id)-Number(b.id))[0];
  const capacity=(!selected?.client_id&&!assignedDays.includes(planningWeekday))
    ?(await readSchoolStandingCapacity({context:{schoolId:sid,providerId:pid},db})).find(day=>day.weekday===planningWeekday):null;
  // A missing legacy row is not a missing school affiliation. Materialize an
  // untimed day placement on commit; actual appointment times are never copied.
  return {slotId:selected?Number(selected.id):null,planningWeekday,needsAssignment:!selected?.client_id,hasDayAssignment,
    needsTransitionSetup,needsProviderDaySetup:!day,needsSchoolAffiliation:!Number(client.school_affiliated),
    schoolId:sid,agencyId:aid,providerId:pid,clientId:cid,effectiveDate:needsTransitionSetup?date:transition.effectiveDate,
    capacityWarning:capacity?.available===0?'This assigned client can be booked, but this school day has no recorded openings. Review the school’s capacity; no other client’s place will be removed.':null};
}

async function completeImportedSchoolSetup({db,context:c,actorUserId}) {
  const actions=[];
  if(c.needsTransitionSetup) {
    await db.execute(`INSERT INTO school_schedule_transitions (agency_id,school_organization_id,provider_user_id,effective_date,revision,created_by_user_id,updated_by_user_id)
      VALUES (?,?,?,?,1,?,?) ON DUPLICATE KEY UPDATE effective_date=LEAST(effective_date,VALUES(effective_date)),revision=revision+1,updated_by_user_id=VALUES(updated_by_user_id)`,
      [c.agencyId,c.schoolId,c.providerId,c.effectiveDate,actorUserId,actorUserId]);
    actions.push(`School appointment transition effective ${c.effectiveDate}`);
  }
  if(c.needsProviderDaySetup) {
    await db.execute(`INSERT INTO provider_school_assignments (provider_user_id,school_organization_id,day_of_week,slots_total,slots_available,is_active)
      VALUES (?,?,?,0,0,TRUE) ON DUPLICATE KEY UPDATE is_active=TRUE`,[c.providerId,c.schoolId,c.planningWeekday]);
    actions.push(`Provider assigned on ${c.planningWeekday}; new-day capacity requires review`);
  }
  // Keep the school portal's day roster in sync with the canonical assignment.
  await db.execute(`INSERT INTO school_day_schedules (school_organization_id,weekday,is_active,created_by_user_id) VALUES (?,?,TRUE,?) ON DUPLICATE KEY UPDATE is_active=TRUE`,[c.schoolId,c.planningWeekday,actorUserId]);
  await db.execute(`INSERT INTO school_day_provider_assignments (school_organization_id,weekday,provider_user_id,is_active,created_by_user_id) VALUES (?,?,?,TRUE,?) ON DUPLICATE KEY UPDATE is_active=TRUE`,[c.schoolId,c.planningWeekday,c.providerId,actorUserId]);
  const [[membership]]=await db.execute('SELECT is_active FROM user_agencies WHERE user_id=? AND agency_id=?',[c.providerId,c.schoolId]);
  await db.execute(`INSERT INTO user_agencies (user_id,agency_id,is_active) VALUES (?,?,TRUE) ON DUPLICATE KEY UPDATE is_active=TRUE`,[c.providerId,c.schoolId]);
  if(!Number(membership?.is_active))actions.push('Provider school affiliation added');
  if(c.needsSchoolAffiliation) {
    await db.execute(`INSERT INTO client_organization_assignments (client_id,organization_id,is_active) VALUES (?,?,TRUE) ON DUPLICATE KEY UPDATE is_active=TRUE`,[c.clientId,c.schoolId]);
    actions.push('Client school affiliation added');
  }
  if(!c.hasDayAssignment)actions.push(`Client assigned on ${c.planningWeekday}; other day assignments retained`);
  if(actions.length) await db.execute(`INSERT INTO client_status_history (client_id,changed_by_user_id,field_changed,from_value,to_value,note)
    VALUES (?,?,'school_import_setup',NULL,?,'School setup applied from the confirmed EHR schedule import')`,
    [c.clientId,actorUserId,JSON.stringify({schoolId:c.schoolId,providerId:c.providerId,actions})]);
}

export async function linkSchoolAppointment({db=pool,agencyId,schoolId,slotId,appointmentId,actorUserId,seriesKey=null,allowImportSetup=false,requireExistingSchoolAffiliation=false}) {
  if(db===pool) {
    const connection=await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute('SELECT id FROM agencies WHERE id=? FOR UPDATE',[agencyId]);
      const result=await linkSchoolAppointment({db:connection,agencyId,schoolId,slotId,appointmentId,actorUserId,seriesKey,allowImportSetup,requireExistingSchoolAffiliation});
      await connection.commit();return result;
    }catch(error){await connection.rollback();throw error;}finally{connection.release();}
  }
  const id=positive(appointmentId,'appointment');
  const [[appointment]]=await db.execute(`SELECT a.*,sl.school_organization_id FROM appointments a
    LEFT JOIN agency_service_locations sl ON sl.id=a.service_location_id AND sl.agency_id=a.agency_id WHERE a.id=? AND a.agency_id=? FOR UPDATE`,[id,agencyId]);
  if(!appointment || Number(appointment.school_organization_id)!==Number(schoolId)) throw fail(409,'The appointment must use this school’s service location.');
  const [participants]=await db.execute('SELECT client_id FROM appointment_participants WHERE appointment_id=? AND client_id IS NOT NULL FOR UPDATE',[id]);
  if(participants.length!==1) throw fail(409,'Link individual school appointments with exactly one client.');
  const context=await schoolAgendaLinkContext({db,agencyId,schoolId,slotId,actorUserId,lock:true,allowImportSetup,requireExistingSchoolAffiliation,providerId:appointment.provider_user_id,clientId:participants[0].client_id,
    date:utcDateToZonedYmd(new Date(iso(appointment.start_at)),appointment.source_timezone||'America/Denver'),
    startTime:utcMysqlToZonedWallMysql(appointment.start_at,appointment.source_timezone||'America/Denver')?.slice(11,16),
    endTime:utcMysqlToZonedWallMysql(appointment.end_at,appointment.source_timezone||'America/Denver')?.slice(11,16)});
  // Confirmed import or own-caseload bulk booking authorizes this setup. Public/manual link routes never
  // forward this internal option. All writes share the appointment-link transaction.
  if(allowImportSetup) await completeImportedSchoolSetup({db,context,actorUserId});
  const [[existing]]=await db.execute('SELECT slot_id,planning_weekday,agency_id,school_organization_id,provider_user_id,client_id FROM school_schedule_appointment_links WHERE appointment_id=? FOR UPDATE',[id]);
  if(existing) {
    if((slotId&&Number(existing.slot_id)!==Number(slotId)) || Number(existing.agency_id)!==context.agencyId || Number(existing.school_organization_id)!==context.schoolId || Number(existing.provider_user_id)!==context.providerId || Number(existing.client_id)!==context.clientId)
      throw fail(409,'This appointment is already linked to a different school slot.');
    return {appointmentId:id,slotId:existing.slot_id?Number(existing.slot_id):null,alreadyLinked:true};
  }
  if(context.needsAssignment) {
    if(context.slotId) {
      const [claimed]=await db.execute(`UPDATE soft_schedule_slots SET client_id=?,updated_by_user_id=? WHERE id=? AND school_organization_id=? AND provider_user_id=? AND client_id IS NULL`,
        [context.clientId,actorUserId,context.slotId,context.schoolId,context.providerId]);
      if(Number(claimed.affectedRows)!==1) throw fail(409,'The school place changed. Refresh before linking.');
    } else {
      const [[last]]=await db.execute(`SELECT COALESCE(MAX(slot_index),0) AS last_index FROM soft_schedule_slots WHERE school_organization_id=? AND provider_user_id=? AND weekday=?`,[context.schoolId,context.providerId,context.planningWeekday]);
      const [created]=await db.execute(`INSERT INTO soft_schedule_slots (school_organization_id,provider_user_id,weekday,slot_index,client_id,created_by_user_id,updated_by_user_id)
        VALUES (?,?,?,?,?,?,?)`,[context.schoolId,context.providerId,context.planningWeekday,Number(last.last_index)+1,context.clientId,actorUserId,actorUserId]);
      context.slotId=Number(created.insertId);
    }
    await db.execute(`INSERT INTO client_status_history (client_id,changed_by_user_id,field_changed,from_value,to_value,note)
      VALUES (?,?,'school_day_place',NULL,?,'Standing school place reserved from a booked appointment; cancellations retain this place')`,
      [context.clientId,actorUserId,`${context.schoolId}:${context.providerId}:${context.planningWeekday}:${context.slotId}`]);
  }
  if(!context.hasDayAssignment) await db.execute(`UPDATE client_provider_assignments SET service_day=?,updated_by_user_id=? WHERE client_id=? AND organization_id=? AND provider_user_id=? AND is_active=TRUE AND (service_day IS NULL OR service_day='') LIMIT 1`,
    [context.planningWeekday,actorUserId,context.clientId,context.schoolId,context.providerId]);
  await db.execute(`INSERT INTO client_provider_assignments (client_id,organization_id,provider_user_id,service_day,is_active,created_by_user_id,updated_by_user_id)
    SELECT ?,?,?,?,TRUE,?,? WHERE NOT EXISTS(SELECT 1 FROM client_provider_assignments WHERE client_id=? AND organization_id=? AND provider_user_id=? AND service_day=? AND is_active=TRUE)
    ON DUPLICATE KEY UPDATE is_active=TRUE,updated_by_user_id=VALUES(updated_by_user_id)`,
    [context.clientId,context.schoolId,context.providerId,context.planningWeekday,actorUserId,actorUserId,context.clientId,context.schoolId,context.providerId,context.planningWeekday]);
  await db.execute(`UPDATE clients SET service_day=?,updated_by_user_id=? WHERE id=? AND organization_id=? AND provider_id=? AND (service_day IS NULL OR service_day='')`,
    [context.planningWeekday,actorUserId,context.clientId,context.schoolId,context.providerId]);
  const capacity=(await readSchoolStandingCapacity({context,db})).find(day=>day.weekday===context.planningWeekday);
  await db.execute(`UPDATE provider_school_assignments SET slots_available=? WHERE school_organization_id=? AND provider_user_id=? AND day_of_week COLLATE utf8mb4_unicode_ci=? COLLATE utf8mb4_unicode_ci AND is_active=TRUE`,
    [capacity?.available??0,context.schoolId,context.providerId,context.planningWeekday]);
  await db.execute(`INSERT INTO school_schedule_appointment_links (appointment_id,slot_id,planning_weekday,agency_id,school_organization_id,provider_user_id,client_id,series_key,created_by_user_id)
    VALUES (?,?,?,?,?,?,?,?,?)`,[id,context.slotId,context.planningWeekday,context.agencyId,context.schoolId,context.providerId,context.clientId,seriesKey?String(seriesKey).slice(0,100):null,actorUserId]);
  return {appointmentId:id,slotId:context.slotId,alreadyLinked:false};
}

/** Standing places survive appointment cancellations and count each assigned client once. */
export async function readSchoolStandingCapacity({context,db=pool}) {
  const [rows]=await db.execute(`SELECT psa.day_of_week AS weekday,MAX(psa.slots_total) AS total,
      COUNT(DISTINCT ss.client_id) AS used
    FROM provider_school_assignments psa LEFT JOIN (
      SELECT school_organization_id,provider_user_id,weekday COLLATE utf8mb4_unicode_ci AS weekday,client_id FROM soft_schedule_slots WHERE client_id IS NOT NULL
      UNION
      SELECT organization_id,provider_user_id,service_day COLLATE utf8mb4_unicode_ci,client_id FROM client_provider_assignments WHERE is_active=TRUE AND service_day IS NOT NULL
    ) ss
      ON ss.provider_user_id=psa.provider_user_id AND ss.school_organization_id=psa.school_organization_id AND ss.weekday COLLATE utf8mb4_unicode_ci=psa.day_of_week COLLATE utf8mb4_unicode_ci
    WHERE psa.school_organization_id=? AND psa.provider_user_id=? AND psa.is_active=TRUE
    GROUP BY psa.day_of_week ORDER BY FIELD(psa.day_of_week,'Monday','Tuesday','Wednesday','Thursday','Friday')`,[context.schoolId,context.providerId]);
  return rows.map(day=>({weekday:day.weekday,total:day.total==null?null:Number(day.total),used:Number(day.used),available:day.total==null?null:Math.max(0,Number(day.total)-Number(day.used))}));
}

/** Canonical times are read live, so provider recurrence edits need no copied schedule. */
export async function listSchoolBookedSessions({context,startDate,endDate,db=pool}) {
  schoolTransitionDate(startDate);schoolTransitionDate(endDate);
  if(endDate<=startDate || (Date.parse(`${endDate}T12:00Z`)-Date.parse(`${startDate}T12:00Z`))/86400000>32) throw fail(400,'Choose a date range of up to 32 days.');
  const transition=await readSchoolTransition({...context,db});
  if(!transition) return {transition:null,appointments:[],timeZone:context.timeZone};
  const caseload=clientProviderCaseloadSql({agencyId:context.agencyId,providerId:context.providerId});
  const [rows]=await db.execute(`SELECT a.id,a.provider_user_id,a.start_at,a.end_at,a.status,a.product_origin,a.source_timezone,
    l.slot_id,ap.client_id,l.series_key,l.planning_weekday,c.full_name,c.initials
    FROM appointments a
    JOIN appointment_participants ap ON ap.appointment_id=a.id AND ap.client_id IS NOT NULL
    JOIN clients c ON c.id=ap.client_id
    JOIN agency_service_locations sl ON sl.id=a.service_location_id AND sl.agency_id=a.agency_id
    LEFT JOIN school_schedule_appointment_links l ON l.appointment_id=a.id
      AND l.agency_id=a.agency_id AND l.provider_user_id=a.provider_user_id AND l.client_id=ap.client_id
    WHERE a.agency_id=? AND sl.school_organization_id=? AND a.provider_user_id=? AND a.start_at<? AND a.end_at>? AND a.start_at>=?
      AND a.status NOT IN ('draft','voided','rescheduled')
      AND (EXISTS (SELECT 1 FROM client_organization_assignments coa WHERE coa.client_id=c.id AND coa.organization_id=sl.school_organization_id AND coa.is_active=TRUE) OR c.organization_id=sl.school_organization_id)
      AND ${caseload.sql}
    ORDER BY a.start_at,a.id LIMIT 1001`,[context.agencyId,context.schoolId,context.providerId,wallMysqlToUtcMysql(`${endDate} 00:00:00`,context.timeZone),wallMysqlToUtcMysql(`${startDate} 00:00:00`,context.timeZone),wallMysqlToUtcMysql(`${transition.effectiveDate} 00:00:00`,context.timeZone),...caseload.params]);
  if(rows.length>1000) throw fail(422,'Choose a shorter school schedule range.');
  return {transition,timeZone:context.timeZone,appointments:rows.map(row=>({id:Number(row.id),slotId:row.slot_id?Number(row.slot_id):null,clientId:Number(row.client_id),
    clientLabel:row.full_name||row.initials||'Student',startAt:iso(row.start_at),endAt:iso(row.end_at),durationMinutes:Math.max(0,Math.round((Date.parse(iso(row.end_at))-Date.parse(iso(row.start_at)))/60000)),status:row.status,
    planningWeekday:row.planning_weekday,seriesKey:row.series_key||null,fingerprint:schoolAppointmentFingerprint(row),
    canMove:!!row.slot_id&&['scheduled','confirmed'].includes(row.status)&&Date.parse(iso(row.start_at))>Date.now()&&row.product_origin!=='auricwell_ehr'}))};
}

export async function moveSchoolBookedSession({context,appointmentId,actorUserId,input,db=pool,move=updateAppointment}) {
  const date=schoolTransitionDate(input.date),start=String(input.startTime||''),end=String(input.endTime||'');
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(end)||end<=start) throw fail(400,'Choose valid start and end times on the same day.');
  const day=new Intl.DateTimeFormat('en-US',{weekday:'long',timeZone:'UTC'}).format(new Date(`${date}T12:00:00Z`));
  if(['Saturday','Sunday'].includes(day)) throw fail(400,'School appointments must be on a school weekday.');
  const transition=await readSchoolTransition({...context,db});
  if(!transition||date<transition.effectiveDate) throw fail(409,'This date is before the school appointment transition.');
  // The reviewed occurrence helper rejects missing and repeated DST wall times.
  const timing=occurrenceTime(`${date}T${start}`,0,(Number(end.slice(0,2))*60+Number(end.slice(3)))-(Number(start.slice(0,2))*60+Number(start.slice(3))),context.timeZone);
  if(Date.parse(timing.start)<=Date.now()) throw fail(409,'Only future school appointments can be moved.');
  const closures=await createSchoolDayClosures({db}).listProviderSchoolDayClosures({providerId:context.providerId,agencyIds:[context.agencyId],startDate:date,endDate:addDaysYmd(date,1)});
  if(closures.some(row=>Number(row.schoolOrgId)===Number(context.schoolId)&&row.date===date)) throw fail(409,'School is closed or sessions are prohibited on this date.');
  const [hours]=await db.execute(`SELECT start_time,end_time FROM provider_school_assignments WHERE school_organization_id=? AND provider_user_id=? AND day_of_week=? AND is_active=TRUE`,[context.schoolId,context.providerId,day]);
  if(!hours.some(row=>(!row.start_time||start>=String(row.start_time).slice(0,5))&&(!row.end_time||end<=String(row.end_time).slice(0,5)))) throw fail(409,'Choose a time within the provider’s assigned school hours.');
  const caseload=clientProviderCaseloadSql({agencyId:context.agencyId,providerId:context.providerId});
  const [[row]]=await db.execute(`SELECT a.*,l.client_id school_link_client_id FROM school_schedule_appointment_links l JOIN appointments a ON a.id=l.appointment_id
    JOIN agency_service_locations sl ON sl.id=a.service_location_id AND sl.agency_id=a.agency_id AND sl.school_organization_id=l.school_organization_id
    JOIN appointment_participants ap ON ap.appointment_id=a.id AND ap.client_id=l.client_id
    JOIN clients c ON c.id=l.client_id
    WHERE l.appointment_id=? AND l.agency_id=? AND l.school_organization_id=? AND l.provider_user_id=? AND a.agency_id=l.agency_id AND a.provider_user_id=l.provider_user_id
      AND (EXISTS(SELECT 1 FROM client_organization_assignments coa WHERE coa.client_id=c.id AND coa.organization_id=l.school_organization_id AND coa.is_active=TRUE) OR c.organization_id=l.school_organization_id)
      AND ${caseload.sql}`,
    [positive(appointmentId,'appointment'),context.agencyId,context.schoolId,context.providerId,...caseload.params]);
  if(!row) throw fail(404,'Linked school appointment not found.');
  if(schoolAppointmentFingerprint(row)!==input.fingerprint) throw fail(409,'The appointment changed. Refresh the school schedule before saving.');
  if(!['scheduled','confirmed','client_confirmed'].includes(row.status)||Date.parse(iso(row.start_at))<=Date.now()) throw fail(409,'Preserve past, completed and canceled school appointments.');
  // Only time fields cross this school-specific boundary. No role elevation,
  // clinical/billing payload, participant or provider change is accepted.
  const expected=await readAppointmentRecord(context.agencyId,row.id,db);
  await move(row.id,{startAt:timing.start,endAt:timing.end,timeZone:context.timeZone},{actorUserId,expectedScheduleFingerprint:expected.fingerprint,expectedParticipantClientId:Number(row.school_link_client_id)});
  return {ok:true,appointmentId:Number(row.id)};
}

export async function annotateSchoolSlotLinks({schoolId,providerId,slots,db=pool}) {
  try {
    const [rows]=await db.execute(`SELECT DISTINCT l.slot_id FROM school_schedule_appointment_links l JOIN school_schedule_transitions t
      ON t.agency_id=l.agency_id AND t.school_organization_id=l.school_organization_id AND t.provider_user_id=l.provider_user_id
      JOIN soft_schedule_slots s ON s.id=l.slot_id AND s.client_id=l.client_id AND s.provider_user_id=l.provider_user_id
      WHERE l.school_organization_id=? AND l.provider_user_id=?`,[schoolId,providerId]);
    const linked=new Set(rows.map(row=>Number(row.slot_id)));
    return slots.map(slot=>({...slot,appointment_linked:linked.has(Number(slot.id))}));
  } catch(error) { if(error.code==='ER_NO_SUCH_TABLE') return slots;throw error; }
}

export async function assertLinkedSchoolSlotPlanningEdits({schoolId,providerId,weekday,slots,db=pool}) {
  if(!schoolWeekdays.includes(weekday)) throw fail(400,'Choose a school weekday before saving planning slots.');
  const [existing]=await db.execute(`SELECT s.id,s.client_id,s.start_time,s.end_time FROM soft_schedule_slots s
    JOIN school_schedule_appointment_links l ON l.slot_id=s.id WHERE s.school_organization_id=? AND s.provider_user_id=? AND s.weekday=? GROUP BY s.id`,[schoolId,providerId,weekday]);
  for(const saved of existing) {
    const proposed=slots.find(slot=>Number(slot.id)===Number(saved.id));
    const clock=value=>value?String(value).slice(0,5):'';
    if(!proposed || Number(saved.client_id||0)!==Number(proposed.client_id||0) || clock(saved.start_time)!==clock(proposed.start_time) || clock(saved.end_time)!==clock(proposed.end_time))
      throw fail(409,'This slot has booked school appointments. Change the actual appointment in Booked school sessions; its clinical history and capacity are retained.');
  }
}
