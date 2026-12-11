import pool from '../config/database.js';
import { effectiveCompensationAgreement } from './employmentAgreementPolicy.service.js';
import { isStudentIntern } from '../utils/studentIntern.js';
export { isStudentIntern } from '../utils/studentIntern.js';

export async function loadMeetingPayIdentity(userId, db = pool) {
  const [rows] = await db.execute('SELECT role, credential, title, employment_type FROM users WHERE id = ? LIMIT 1', [userId]);
  return rows[0] || {};
}
export async function cpaPayIdentity({agencyId,userId,asOfDate}, db = pool) {
  const current=await loadMeetingPayIdentity(userId,db);
  const agreement=await effectiveCompensationAgreement({agencyId,userId,asOfDate},db);
  const employee=agreement?.data?.employee;
  if (Number(employee?.userId)===Number(userId) && (employee.title || employee.credential || employee.employmentType==='intern')) {
    return {role:employee.role || (isStudentIntern({role:current.role}) ? '' : current.role),title:employee.title || '',credential:employee.credential || '',
      employment_type:employee.employmentType || '',classificationSource:'Effective compensation agreement',effectiveOn:agreement.effectiveOn};
  }
  return {...current,classificationSource:'Current staff profile',effectiveOn:null};
}

export async function isUnpaidInternActivity(claim, db = pool) {
  const p = claim?.payload || {};
  if (p.unpaidIndirect === true) return true;
  if (!['meeting_compensation_auto','supervision_session_finalize','supervision_payroll_correction','provider_update','onboarding_portal','schedule_event_training_flag'].includes(p.source)) return false;
  if (p.source === 'meeting_compensation_auto' && p.meetingType==='CPA Meeting' && claim.agency_id && claim.claim_date) {
    return isStudentIntern(await cpaPayIdentity({agencyId:claim.agency_id,userId:claim.user_id,asOfDate:claim.claim_date},db));
  }
  return isStudentIntern(await loadMeetingPayIdentity(claim.user_id, db));
}
