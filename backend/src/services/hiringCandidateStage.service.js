import pool from '../config/database.js';
import Agency from '../models/Agency.model.js';
import { hireAccountModeForUser } from '../utils/hireAccountMode.js';
import { parseMetadata, journeyTasks } from './hireJourney.service.js';
import { loadPortalPrehireExtras } from './hirePortalExtras.service.js';
import { buildPortalWorkflow } from './hirePortalWorkflow.service.js';
import { getBackgroundCheckAuthorizationSummary } from './backgroundCheckAuthorization.service.js';
import { ONBOARDING_INVITE_TEMPLATE, PREHIRE_PORTAL_ACCESS_TRIGGER } from './hiringInviteMailPolicy.js';

export const prehireStatuses = ['PENDING_SETUP', 'PREHIRE_OPEN', 'PREHIRE_REVIEW'];
const phaseLabels = {
  PENDING_SETUP: 'Pre-hire setup',
  PREHIRE_OPEN: 'Pre-hire in progress',
  PREHIRE_REVIEW: 'Pre-hire ready for review',
  ONBOARDING: 'Onboarding in progress',
  ACTIVE_EMPLOYEE: 'Active employee'
};

export function hireStageLabel(status, { prehireSentAt, onboardingCompletedAt } = {}) {
  if (status === 'PENDING_SETUP' && prehireSentAt) return 'Pre-hire invitation sent';
  if (status === 'ONBOARDING' && onboardingCompletedAt) return 'Internal onboarding';
  return phaseLabels[status] || null;
}

// These projections are shared by the hiring lists. They return delivery evidence
// without selecting the invitation body or the candidate's private portal link.
export const prehireSentAtSql = `(SELECT MAX(c.sent_at) FROM user_communications c
  WHERE c.user_id=u.id AND c.agency_id=ua.agency_id AND c.template_type='${PREHIRE_PORTAL_ACCESS_TRIGGER}'
    AND c.channel='email' AND c.delivery_status IN ('sent','delivered')
    AND JSON_EXTRACT(c.metadata,'$.testInboxRedirect') IS NULL)`;

export const getHireInvitations = async (userId, agencyId) => {
  const [rows] = await pool.execute(
    `SELECT template_type, delivery_status, sent_at FROM user_communications
      WHERE user_id=? AND agency_id=? AND channel='email' AND template_type IN (?,?)
        AND JSON_EXTRACT(metadata,'$.testInboxRedirect') IS NULL
      ORDER BY id DESC`, [userId, agencyId, PREHIRE_PORTAL_ACCESS_TRIGGER, ONBOARDING_INVITE_TEMPLATE]
  );
  const summarize = (template) => {
    const attempts = rows.filter(row => row.template_type === template);
    return {
      status: attempts[0]?.delivery_status || null,
      sentAt: attempts.find(row => ['sent', 'delivered'].includes(row.delivery_status) && row.sent_at)?.sent_at || null
    };
  };
  return { prehire: summarize(PREHIRE_PORTAL_ACCESS_TRIGGER), onboarding: summarize(ONBOARDING_INVITE_TEMPLATE) };
};

export function prehireSetupAvailable(status, invitations, journey) {
  return ['PROSPECTIVE', 'PENDING_SETUP'].includes(status)
    && !invitations.prehire.sentAt
    && !['pending', 'flagged'].includes(invitations.prehire.status)
    && !journey?.prehireCompletedAt;
}

export async function getCandidateHireStage(user, agencyId, profile, invitations = null) {
  if (profile?.stage === 'not_hired') return { canPrepareOffer: false };
  const status = user.status;
  const isPrehire = prehireStatuses.includes(status);
  const isOnboarding = status === 'ONBOARDING';
  const isActive = status === 'ACTIVE_EMPLOYEE' || (profile?.stage === 'hired' && ['ACTIVE', 'COMPLETED'].includes(status));
  if (!isPrehire && !isOnboarding && !isActive) {
    if (status !== 'PROSPECTIVE') return { canPrepareOffer: false };
    return { canPrepareOffer: prehireSetupAvailable(status, invitations || await getHireInvitations(user.id, agencyId)) };
  }

  const [agency, [journeys], contractResult, supervisorResult, packetResult, inviteEvidence] = await Promise.all([
    Agency.findById(agencyId),
    pool.execute(`SELECT prehire_completed_at AS prehireCompletedAt, onboarding_started_at AS onboardingStartedAt,
      onboarding_completed_at AS onboardingCompletedAt FROM hire_journeys WHERE user_id=? AND agency_id=?`, [user.id, agencyId]),
    pool.execute(`SELECT g.token_values_json, t.status FROM contract_generations g JOIN tasks t ON t.id=g.task_id
      WHERE g.candidate_user_id=? AND g.agency_id=? AND t.status NOT IN ('archived','overridden','deleted','cancelled')
        AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(t.metadata,'$.source')),'')<>'provider_update'
      ORDER BY g.id DESC LIMIT 1`, [user.id, agencyId]),
    pool.execute(`SELECT supervisor.first_name, supervisor.last_name FROM supervisor_assignments sa
      JOIN users supervisor ON supervisor.id=sa.supervisor_id
      JOIN user_agencies ua ON ua.user_id=supervisor.id AND ua.agency_id=sa.agency_id AND COALESCE(ua.is_active,1)=1
      WHERE sa.supervisee_id=? AND sa.agency_id=? AND sa.supervisor_type='clinical'
      ORDER BY sa.is_primary DESC, sa.id DESC LIMIT 1`, [user.id, agencyId]),
    pool.execute('SELECT config_json FROM hire_portal_packets WHERE user_id=? AND agency_id=?', [user.id, agencyId]),
    invitations || getHireInvitations(user.id, agencyId)
  ]);
  const companyJourney = journeys[0];
  const prehireSentAt = inviteEvidence.prehire.sentAt;
  const onboardingCompletedAt = companyJourney?.onboardingCompletedAt;
  const phase = isPrehire ? 'pre_hire' : 'onboarding';
  const contract = contractResult[0][0];
  const tokens = parseMetadata(contract?.token_values_json);
  const supervisor = supervisorResult[0][0];
  const workflow = parseMetadata(packetResult[0][0]?.config_json).workflow;
  let progress = null;
  if (!isActive) {
    const [tasks, extras, backgroundCheck] = await Promise.all([
      journeyTasks(user.id, status, pool, agencyId),
      loadPortalPrehireExtras({ userId: user.id, agencyId, hiringProfile: profile }),
      getBackgroundCheckAuthorizationSummary(user.id, agencyId)
    ]);
    const prehireTasks = tasks.filter(task => task.phase === 'pre_hire');
    const portal = await buildPortalWorkflow({ user, agencyId, tasks: isOnboarding ? tasks : prehireTasks, prehireTasks,
      extras, backgroundCheck, hireAccountMode: hireAccountModeForUser(agency, user), journey: companyJourney || {}, progressOnly: true });
    progress = portal.progress[phase];
  }
  return {
    phase, progress, active: isActive, internalReview: isOnboarding && !!onboardingCompletedAt,
    label: hireStageLabel(isActive ? 'ACTIVE_EMPLOYEE' : status, { prehireSentAt, onboardingCompletedAt }),
    canPrepareOffer: prehireSetupAvailable(status, inviteEvidence, companyJourney),
    invitations: inviteEvidence,
    prehireCompletedAt: companyJourney?.prehireCompletedAt || null,
    onboardingStartedAt: companyJourney?.onboardingStartedAt || null,
    onboardingCompletedAt: onboardingCompletedAt || null,
    offer: {
      startDate: tokens.START_DATE || user.provider_start_date || null,
      expiresOn: tokens.EXPIRATION_DATE || tokens.CONTRACT_EXPIRATION || null,
      daysPerWeek: tokens.MIN_DAYS_PER_WEEK || tokens.MIN_DAYS || null,
      hoursPerWeek: tokens.MIN_HOURS || tokens.MIN_HOURS_PER_WEEK || null,
      office: user.work_location || tokens.ASSIGNED_OFFICE_NAME || null,
      supervisor: [supervisor?.first_name, supervisor?.last_name].filter(Boolean).join(' ') || workflow?.supervisorName || tokens.SUPERVISOR_NAME || null,
      credential: user.credential || tokens.CREDENTIAL || null,
      employmentType: user.employment_type || null,
      department: user.department || null,
      agreementStatus: contract?.status || null
    }
  };
}
