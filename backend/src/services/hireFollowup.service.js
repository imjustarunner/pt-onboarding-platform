import pool from '../config/database.js';
import { buildPublicAppUrl } from '../utils/publicPortalUrl.js';
import { queueHireMonitor, validHireMonitorAddress } from './hireMonitor.service.js';

const parse = raw => typeof raw === 'string' ? JSON.parse(raw) : raw;
const issue = (message, status = 409) => Object.assign(new Error(message), { status });
export const defaultOrientationChecklist = [
  { label: 'Tour the office', schoolOnly: false },
  { label: 'Review the employee portal', schoolOnly: false },
  { label: 'Book an appointment', schoolOnly: false },
  { label: 'Reserve an office', schoolOnly: false },
  { label: 'Review school assignments and tasks', schoolOnly: true },
  { label: 'Walk through the school client process', schoolOnly: true },
  { label: 'Walk through the automated school workflow', schoolOnly: true }
];
const reviewItems = [
  { label: 'Review submitted and signed hire documents' },
  { label: 'Complete employer eligibility verification (I-9 where applicable)' },
  { label: 'Confirm payroll setup in ADP or the company payroll system' }
];

export async function orientationHosts(agencyId, db = pool) {
  const [rows] = await db.execute(`SELECT DISTINCT u.id, u.first_name, u.last_name
    FROM users u JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=? AND ua.is_active=1
    WHERE u.is_active=1 AND COALESCE(u.is_archived,0)=0 AND u.terminated_at IS NULL
      AND u.status IN ('ACTIVE','ACTIVE_EMPLOYEE','COMPLETED')
      AND COALESCE(NULLIF(ua.agency_role,''),u.role)='clinical_practice_assistant'
    ORDER BY u.last_name, u.first_name, u.id`, [agencyId]);
  return rows;
}

export async function followupSettings(agencyId, db = pool) {
  const [rows] = await db.execute('SELECT * FROM hire_followup_settings WHERE agency_id=?', [agencyId]);
  const row = rows[0];
  return row ? {
    reviewerId: Number(row.reviewer_user_id), orientationId: Number(row.orientation_user_id),
    checklist: parse(row.orientation_checklist), monitorEmail: row.monitor_email || ''
  } : { reviewerId: null, orientationId: null, checklist: defaultOrientationChecklist, monitorEmail: '' };
}

export async function saveFollowupSettings(agencyId, actorId, body) {
  const reviewerId = Number(body.reviewerId), orientationId = Number(body.orientationId);
  const monitorEmail = String(body.monitorEmail || '').trim().toLowerCase();
  if (monitorEmail) {
    const [[row]] = await pool.execute(`SELECT i.from_email FROM agencies a JOIN email_sender_identities i
      ON i.agency_id=a.id AND i.is_active=1 AND i.id=JSON_EXTRACT(a.feature_flags,'$.peopleOperationsSubmissionReview.senderIdentityId')
      WHERE a.id=? AND JSON_EXTRACT(a.feature_flags,'$.peopleOperationsSubmissionNotificationsEnabled')=TRUE`, [agencyId]);
    if (!validHireMonitorAddress(monitorEmail, row?.from_email)) {
      throw issue('Enable a reviewed People Operations sender and enter monitor@ on that sender’s domain.', 400);
    }
  }
  const checklist = Array.isArray(body.checklist) ? body.checklist.map(item => ({
    label: String(item?.label || '').trim(), schoolOnly: item?.schoolOnly === true
  })) : [];
  if (!checklist.length || checklist.length > 30 || checklist.some(item => !item.label || item.label.length > 180) ||
      new Set(checklist.map(item => item.label.toLowerCase())).size !== checklist.length ||
      !checklist.some(item => !item.schoolOnly)) {
    throw issue('Add 1–30 distinct checklist items, including one for every new hire. Each item must be 180 characters or fewer.', 400);
  }
  const { hiringAssigneesForAgency } = await import('./hiringAssignees.service.js');
  const [reviewers, hosts] = await Promise.all([hiringAssigneesForAgency(agencyId), orientationHosts(agencyId)]);
  if (!reviewers.some(user => Number(user.id) === reviewerId) || !hosts.some(user => Number(user.id) === orientationId)) {
    throw issue('Choose an active hiring reviewer and a Clinical Practice Assistant from this company.', 400);
  }
  await pool.execute(`INSERT INTO hire_followup_settings
    (agency_id,reviewer_user_id,orientation_user_id,orientation_checklist,updated_by_user_id,monitor_email)
    VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE reviewer_user_id=VALUES(reviewer_user_id),
    orientation_user_id=VALUES(orientation_user_id),orientation_checklist=VALUES(orientation_checklist),
    updated_by_user_id=VALUES(updated_by_user_id),monitor_email=VALUES(monitor_email)`, [agencyId, reviewerId, orientationId, JSON.stringify(checklist), actorId, monitorEmail || null]);
  return followupSettings(agencyId);
}

const reviewPath = (userId, agencyId) => `admin/hiring/people/${userId}/packages?agencyId=${agencyId}&phase=onboarding#internal-onboarding`;
const orientationPath = (userId, agencyId) => `hire-orientation?agencyId=${agencyId}&hire=${userId}`;

async function queueFollowup(db, { userId, agencyId, phase, assigneeId, checklist }) {
  const [[hire]] = await db.execute(`SELECT first_name,last_name FROM users WHERE id=?`, [userId]);
  const [created] = await db.execute(`INSERT IGNORE INTO hire_followup
    (user_id,agency_id,phase,assignee_user_id,checklist,welcome_status) VALUES (?,?,?,?,?,?)`,
  [userId, agencyId, phase, assigneeId, JSON.stringify(checklist), phase === 'orientation' ? 'pending' : null]);
  if (!created.affectedRows) return;
  const review = phase === 'internal_review';
  const title = `${review ? 'Internal onboarding' : 'New hire orientation'} · ${hire.first_name} ${hire.last_name}`;
  const [task] = await db.execute(`INSERT INTO tasks
    (task_type,title,description,assigned_to_user_id,assigned_to_agency_id,status,is_private,metadata)
    VALUES ('custom',?,?,?,?,'pending',1,?)`,
  [title, `${review ? 'Review the hire package and activate the account.' : 'Contact the new employee and complete their orientation.'}`,
    assigneeId, agencyId, JSON.stringify({ source: 'hire_followup', phase, hireUserId: userId })]);
  await db.execute('UPDATE hire_followup SET task_id=? WHERE user_id=? AND agency_id=? AND phase=?', [task.insertId, userId, agencyId, phase]);
}

export async function queueInternalHireReview(userId, agencyId, db) {
  const settings = await followupSettings(agencyId, db);
  if (!settings.reviewerId) return;
  await queueFollowup(db, { userId, agencyId, phase: 'internal_review', assigneeId: settings.reviewerId, checklist: reviewItems });
}

export async function internalReviewForHire(userId, agencyId, actorId, db = pool) {
  const [[row]] = await db.execute(`SELECT assignee_user_id,checklist,completed_at
    FROM hire_followup WHERE user_id=? AND agency_id=? AND phase='internal_review'`, [userId, agencyId]);
  if (!row) return null;
  return { assignedToMe: Number(row.assignee_user_id) === Number(actorId), checklist: parse(row.checklist), completedAt: row.completed_at };
}

function validateChecked(checklist, checked, school) {
  if (!Array.isArray(checked) || !checklist.every((item, index) =>
    (item.schoolOnly && !school) || checked.includes(index))) {
    throw issue('Complete every applicable checklist item first.', 400);
  }
}

export async function finalizeHireFollowup({ db, userId, actorId, agencyId, checked }) {
  const [[review]] = await db.execute(`SELECT * FROM hire_followup
    WHERE user_id=? AND agency_id=? AND phase='internal_review' FOR UPDATE`, [userId, agencyId]);
  if (!review) return;
  if (review.completed_at) throw issue('This internal onboarding review is already complete.');
  if (Number(review.assignee_user_id) !== Number(actorId)) throw issue('Only the assigned internal onboarding reviewer can complete this hire.', 403);
  validateChecked(parse(review.checklist), checked, true);
  const settings = await followupSettings(agencyId, db);
  const hosts = await orientationHosts(agencyId, db);
  if (!hosts.some(host => Number(host.id) === settings.orientationId) || settings.orientationId === Number(userId)) {
    throw issue('Choose an active orientation host in Hiring settings before activation.');
  }
  await completeFollowup(db, review, actorId, { checked });
  await queueFollowup(db, { userId, agencyId, phase: 'orientation', assigneeId: settings.orientationId, checklist: settings.checklist });
  await queueHireMonitor({ userId, agencyId, type: 'active' }, db);
}

async function completeFollowup(db, row, actorId, details) {
  await db.execute(`UPDATE hire_followup SET completed_at=UTC_TIMESTAMP(), completed_by_user_id=?,completion_details=?
    WHERE user_id=? AND agency_id=? AND phase=? AND completed_at IS NULL`, [actorId, JSON.stringify(details), row.user_id, row.agency_id, row.phase]);
  await db.execute(`UPDATE tasks SET status='completed',completed_at=COALESCE(completed_at,UTC_TIMESTAMP())
    WHERE id=? AND assigned_to_user_id=? AND assigned_to_agency_id=?`, [row.task_id, row.assignee_user_id, row.agency_id]);
}

export async function listAssignedOrientations(agencyId, actorId) {
  const [rows] = await pool.execute(`SELECT f.user_id,f.checklist,f.completed_at,f.completion_details,u.first_name,u.last_name,u.work_email,
      IF(COALESCE(s.expected_school_work,0)=1 OR hire.agency_position LIKE '%school%',1,0) AS school_expected
    FROM hire_followup f JOIN users u ON u.id=f.user_id
    JOIN user_agencies host ON host.user_id=f.assignee_user_id AND host.agency_id=f.agency_id AND host.is_active=1
    JOIN user_agencies hire ON hire.user_id=u.id AND hire.agency_id=f.agency_id AND hire.is_active=1
    LEFT JOIN company_document_training_preferences s ON s.user_id=f.user_id AND s.agency_id=f.agency_id
    WHERE f.agency_id=? AND f.assignee_user_id=? AND f.phase='orientation'
      AND u.status='ACTIVE_EMPLOYEE' AND u.is_active=1 AND COALESCE(u.is_archived,0)=0
    ORDER BY f.completed_at IS NOT NULL,f.created_at DESC,f.user_id`, [agencyId, actorId]);
  return rows.map(({ completion_details, ...row }) => ({
    ...row, checklist: parse(row.checklist), savedProgress: parse(completion_details) || null
  }));
}

export async function saveAssignedOrientation({ agencyId, userId, actorId, body, complete }) {
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    const [[row]] = await db.execute(`SELECT f.* FROM hire_followup f JOIN users u ON u.id=f.user_id
      JOIN user_agencies host ON host.user_id=f.assignee_user_id AND host.agency_id=f.agency_id AND host.is_active=1
      JOIN user_agencies hire ON hire.user_id=u.id AND hire.agency_id=f.agency_id AND hire.is_active=1
      WHERE f.user_id=? AND f.agency_id=? AND f.assignee_user_id=? AND f.phase='orientation'
        AND u.status='ACTIVE_EMPLOYEE' AND u.is_active=1 AND COALESCE(u.is_archived,0)=0 FOR UPDATE`, [userId, agencyId, actorId]);
    if (!row) throw issue('This orientation is not assigned to you.', 404);
    if (!row.completed_at) {
      const checklist = parse(row.checklist);
      const school = body.school === true;
      const checked = body.checked;
      if (!Array.isArray(checked) || !checked.every(index => Number.isInteger(index) && index >= 0 && index < checklist.length)) {
        throw issue('Choose items from the orientation checklist.', 400);
      }
      const progress = { checked: [...new Set(checked)].filter(index => school || !checklist[index].schoolOnly), school };
      if (complete) {
        validateChecked(checklist, progress.checked, school);
        await completeFollowup(db, row, actorId, progress);
        await db.execute(`INSERT INTO user_info_values (user_id,field_definition_id,value)
          SELECT ?,id,UTC_DATE() FROM user_info_field_definitions WHERE field_key='orientation_date' AND agency_id IS NULL
          ON DUPLICATE KEY UPDATE value=COALESCE(NULLIF(value,''),VALUES(value))`, [userId]);
      } else {
        await db.execute(`UPDATE hire_followup SET completion_details=? WHERE user_id=? AND agency_id=? AND phase='orientation'`,
          [JSON.stringify(progress), userId, agencyId]);
      }
    }
    await db.commit();
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    db.release();
  }
}

export async function deliverHireFollowupNotices(db = pool) {
  const [rows] = await db.execute(`SELECT f.*, a.name,a.slug,a.custom_domain,
      u.first_name,u.last_name,u.personal_email,u.email,u.status,
      COALESCE(NULLIF(s.work_email,''),s.email) AS assignee_email,
      ua.is_active AS assignee_affiliated
    FROM hire_followup f JOIN agencies a ON a.id=f.agency_id
    JOIN users u ON u.id=f.user_id JOIN users s ON s.id=f.assignee_user_id AND s.is_active=1 AND COALESCE(s.is_archived,0)=0
    JOIN user_agencies hire ON hire.user_id=u.id AND hire.agency_id=f.agency_id AND hire.is_active=1
    LEFT JOIN user_agencies ua ON ua.user_id=s.id AND ua.agency_id=f.agency_id
    WHERE a.is_active=1 AND COALESCE(a.is_archived,0)=0 AND COALESCE(u.is_archived,0)=0
      AND (f.notice_status='pending' OR f.welcome_status='pending')
    ORDER BY f.created_at LIMIT 50`);
  if (!rows.length) return;
  const { sendNotificationEmail } = await import('./unifiedEmail/unifiedEmailSender.service.js');
  const { notificationTransportReceipt } = await import('../utils/notificationTransportReceipt.js');
  for (const row of rows) {
    const review = row.phase === 'internal_review';
    const name = `${row.first_name} ${row.last_name}`;
    const path = review ? reviewPath(row.user_id, row.agency_id) : orientationPath(row.user_id, row.agency_id);
    const url = buildPublicAppUrl(row, path);
    const title = review ? 'Internal onboarding review' : 'New hire orientation';
    const messages = [
      { column: 'notice_status', to: Number(row.assignee_affiliated) === 1 && row.assignee_email,
        userId: row.assignee_user_id, subject: `${title} · ${name}`, text: `${title} is ready for ${name}.\n\nOpen your assignment: ${url}` },
      { column: 'welcome_status', to: row.status === 'ACTIVE_EMPLOYEE' && (row.personal_email || row.email),
        userId: row.user_id, subject: `Welcome to ${row.name}`,
        text: `Welcome, ${row.first_name}! Your employee account is active.\n\nSign in to Plotline: ${buildPublicAppUrl(row, 'login')}\n\nYour orientation host will contact you to plan your meeting.` }
    ];
    for (const message of messages) {
      if (row[message.column] !== 'pending') continue;
      const key = [row.user_id, row.agency_id, row.phase];
      const [claim] = await db.execute(`UPDATE hire_followup SET ${message.column}='sending'
        WHERE user_id=? AND agency_id=? AND phase=? AND ${message.column}='pending'`, key);
      if (!claim.affectedRows) continue;
      let outcome = 'held';
      try {
        if (message.to) {
          const result = await sendNotificationEmail({
            agencyId: row.agency_id, userId: message.userId, triggerKey: 'pre_hire_admin_review_access',
            templateType: message.column === 'welcome_status' ? 'hire_activation_welcome' : 'hire_followup_assignment',
            to: message.to, subject: message.subject, useProvidedSubject: true, text: message.text
          });
          if (notificationTransportReceipt(result, row.agency_id).accepted) outcome = 'sent';
        }
      } catch (error) {
        console.warn('[hire-followup] Delivery needs review', row.agency_id, row.phase, error.code || error.name);
      }
      await db.execute(`UPDATE hire_followup SET ${message.column}=? WHERE user_id=? AND agency_id=? AND phase=?`, [outcome, ...key]);
    }
  }
}


export async function hireFollowupLifecycle(userId, agencyId, db = pool) {
  const [rows] = await db.execute(`SELECT f.phase,f.completed_at,f.checklist,f.completion_details,f.notice_status,f.welcome_status,
      u.first_name,u.last_name
    FROM hire_followup f LEFT JOIN users u ON u.id=f.assignee_user_id
    WHERE f.user_id=? AND f.agency_id=? ORDER BY f.phase`, [userId, agencyId]);
  return rows.map(row => {
    const details = parse(row.completion_details);
    return {
      phase: row.phase, assignee: [row.first_name, row.last_name].filter(Boolean).join(' '),
      completedAt: row.completed_at, noticeStatus: row.notice_status, welcomeStatus: row.welcome_status,
      checklist: parse(row.checklist).map((item, index) => ({
        label: item.label, complete: !!details?.checked?.includes(index),
        applicable: !item.schoolOnly || !row.completed_at || details?.school === true
      }))
    };
  });
}
