import pool from '../config/database.js';
import { jsonObject } from '../utils/hirePortalWorkflow.js';

// Only structured choices in the retained employment agreement supply defaults.
// A title, pay category, saved signature or free-text clause grants no authority.
export function contractOnboardingChoices(tokens = {}, metadata = {}) {
  const raw = tokens.INCLUDE_SUPERVISION;
  const flag = String(raw ?? '').trim().toLowerCase();
  const supervisionRequired = ['1','true','yes','on'].includes(flag) ? true
    : ['0','false','no','off'].includes(flag) ? false : String(tokens.SUPERVISOR_NAME||'').trim() ? true : null;
  const roles = Array.isArray(tokens.CONTRACT_SERVICE_ROLES) ? tokens.CONTRACT_SERVICE_ROLES : null;
  const serviceProfiles = roles == null ? null : [
    ...(roles.includes('tutoring') ? ['tutoring'] : []),
    ...(roles.some(role => ['psychotherapy','bachelors_counseling'].includes(role)) ? ['clinical'] : []),
    ...(roles.includes('testing') ? ['testing'] : [])
  ];
  const id = Number(metadata.onboardingSupervisorUserId);
  return { supervisionRequired, supervisorUserId: Number.isSafeInteger(id) && id > 0 ? id : null,
    supervisorName: String(tokens.SUPERVISOR_NAME || '').trim().slice(0,180), serviceProfiles };
}

export async function hireContractOnboardingDefaults(userId, agencyId, packet = {}, db = pool) {
  if (packet.onboardingContractDefaults?.source?.generationId) return packet.onboardingContractDefaults;
  const [[row]] = await db.execute(`SELECT g.id,g.task_id,g.token_values_json,t.metadata FROM contract_generations g
    JOIN tasks t ON t.id=g.task_id AND t.assigned_to_user_id=g.candidate_user_id AND t.assigned_to_agency_id=g.agency_id
    WHERE g.candidate_user_id=? AND g.agency_id=? AND t.status='completed'
      AND EXISTS (SELECT 1 FROM signed_documents sd WHERE sd.task_id=t.id AND sd.user_id=g.candidate_user_id AND sd.signed_pdf_path IS NOT NULL)
      AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(t.metadata,'$.portalPhase')),'pre_hire')='pre_hire'
      AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(t.metadata,'$.source')),'')<>'provider_update'
    ORDER BY g.id DESC LIMIT 1`, [userId,agencyId]);
  if (!row?.id) return null;
  return { source: {generationId:Number(row.id),taskId:Number(row.task_id)},
    ...contractOnboardingChoices(jsonObject(row.token_values_json),jsonObject(row.metadata)) };
}

export async function assertContractSupervisorAssigned(userId, agencyId, defaults, db = pool) {
  if (defaults?.supervisionRequired !== true) return;
  const {isMentalHealthAgency} = await import('./supervisionAgreement.service.js');
  if (!await isMentalHealthAgency(agencyId,db)) return;
  const [rows] = await db.execute(`SELECT sa.supervisor_id FROM supervisor_assignments sa
    JOIN users s ON s.id=sa.supervisor_id AND s.is_active=1 AND COALESCE(s.is_archived,0)=0
    JOIN user_agencies ua ON ua.user_id=s.id AND ua.agency_id=sa.agency_id AND COALESCE(ua.is_active,1)=1
    WHERE sa.supervisee_id=? AND sa.agency_id=? AND COALESCE(sa.supervisor_type,'clinical')='clinical'`,[userId,agencyId]);
  if (!rows.length || (defaults.supervisorUserId && !rows.some(row=>Number(row.supervisor_id)===Number(defaults.supervisorUserId)))) {
    throw Object.assign(new Error('The employment agreement requires clinical supervision. Assign or confirm the contracted supervisor in this company before continuing onboarding.'),{status:409});
  }
}
