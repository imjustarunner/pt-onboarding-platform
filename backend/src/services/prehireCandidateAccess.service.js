import { isStaffAccount } from '../utils/staffEligibility.js';
const fail = message => Object.assign(new Error(message), {status:409});

// Called inside the account lifecycle transaction, with the candidate row locked.
// Re-entering a hiring portal is distinct from activating an employee account.
export async function assertPrehireCandidateAccess({db,userId,agencyId,before,targetStatus}) {
  if (!Number.isSafeInteger(Number(agencyId)) || Number(agencyId)<1) throw fail('Choose the candidate’s hiring company before starting pre-hire.');
  const expected = before?.status==='PREHIRE_OPEN' ? 'PREHIRE_OPEN' : 'PENDING_SETUP';
  if (!['PROSPECTIVE','PENDING_SETUP','PREHIRE_OPEN'].includes(before?.status) || targetStatus!==expected || Number(before?.is_archived)===1) throw fail('Restore this applicant to the hiring process before starting pre-hire.');
  const [[candidate]] = await db.execute(`SELECT u.role,u.is_assistant_account,hp.stage,COALESCE(ua.is_active,1) AS membership_active
    FROM users u JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=?
    JOIN hiring_profiles hp ON hp.candidate_user_id=u.id WHERE u.id=? LIMIT 1`,[agencyId,userId]);
  if (!candidate || !isStaffAccount(candidate) || Number(candidate.membership_active)!==1 || String(candidate.stage).toLowerCase()==='not_hired') throw fail('An eligible applicant with active hiring membership is required before starting pre-hire.');
}
