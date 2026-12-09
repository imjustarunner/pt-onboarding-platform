import {prepareSignedClientMerge,verifySignedClientMerge} from './clientSignedMergeRetention.service.js';
import {preserveMergedChartIdentity} from './clientChartIdentity.service.js';
import {createHash} from 'node:crypto';
import { clinicalDraftHistoryEnabled } from './clinicalDraftHistory.service.js';
import { beginClientMergeTransaction } from './clientMergeTransaction.service.js';
import { mergeClinicalInventory, clinicalMergeFingerprint, moveClinicalMergeRecords, preserveMergeProviders, mainMergeInventory, moveMainClientRecords, preserveMergeAgencyAssignments, preserveMergeServices } from './clientClinicalMerge.service.js';
import { hasMatchingClientIdentity, requireMatchingClientIdentities } from '../utils/clientNameDuplicate.js';
import { listMergeAffiliations, preserveMergedAffiliations } from './clientAffiliationMerge.service.js';
import pool from '../config/database.js';
import { changeAccountLifecycle } from './accountLifecycle.service.js';
import User from '../models/User.model.js';
import { assertCompatibleGuardianLinks, moveEnrollmentRecords } from './clientEnrollmentMerge.service.js';
import { reconcileSchoolYearDispositions } from './schoolYearDispositionMerge.service.js';
import { encryptDemographicsPayload } from './demographicsImport.service.js';
import { schoolDuplicateChartColumns } from './clientNameDuplicate.service.js';
import {schoolFieldUnavailable,buildSchoolReconciliation,schoolReconciliationSnapshot,schoolReconciliationSummary,applySchoolUpdateRecords,preserveSchoolMergeReferences,atomicSchoolClinicalConnection,assertSchoolMergeSourceCanMove} from './schoolClientReconciliation.service.js';
import {withClientSchedulingLock} from './clientSchedulingGuard.service.js';
import {reconcileSchoolPaperwork} from './schoolPaperworkMerge.service.js';
import {reconcileSchoolStaffAccess,schoolKeeperRequirement} from './schoolMergeOverlap.service.js';
import {
  CLIENT_MERGE_FIELDS,
  USER_MERGE_FIELDS,
  buildMergePreview,
  groupByConnectedPairs,
  scorePersonPair,
  heuristicTestReasons
} from '../utils/identityHygiene.js';

const USER_SELECT = `
  u.id, u.email, u.work_email, u.personal_email, u.username,
  u.first_name, u.last_name, u.preferred_name,
  u.phone_number, u.personal_phone, u.work_phone,
  u.title, u.credential, u.department, u.role, u.status,
  u.created_at, u.is_demo, u.is_archived
`;

async function lastLoginMap(userIds) {
  const map = {};
  if (!userIds.length) return map;
  const placeholders = userIds.map(() => '?').join(',');
  try {
    const [rows] = await pool.execute(
      `SELECT user_id, MAX(created_at) AS last_login
       FROM user_audit_log
       WHERE user_id IN (${placeholders})
         AND action_type IN ('login', 'LOGIN', 'auth_login')
       GROUP BY user_id`,
      userIds
    );
    for (const r of rows || []) map[Number(r.user_id)] = r.last_login;
  } catch {
    try {
      const [rows] = await pool.execute(
        `SELECT user_id, MAX(created_at) AS last_login
         FROM audit_logs
         WHERE user_id IN (${placeholders})
         GROUP BY user_id`,
        userIds
      );
      for (const r of rows || []) map[Number(r.user_id)] = r.last_login;
    } catch {
      /* optional */
    }
  }
  return map;
}

function scopeRole(row) {
  return String(row.role || '').toLowerCase();
}

function matchesPersona(row, persona) {
  const role = scopeRole(row);
  if (persona === 'guardians') return role === 'client_guardian';
  if (persona === 'school_staff') return role === 'school_staff';
  if (persona === 'employees') return role !== 'client_guardian' && role !== 'school_staff';
  return true;
}

async function loadUsers({ persona = 'employees', agencyId = null, includeArchived = false } = {}) {
  const values = [];
  let sql = `
    SELECT ${USER_SELECT},
      GROUP_CONCAT(DISTINCT a.name ORDER BY a.name SEPARATOR ', ') AS agencies,
      GROUP_CONCAT(DISTINCT a.id ORDER BY a.id SEPARATOR ',') AS agency_ids,
      MAX(CASE WHEN LOWER(CONCAT(COALESCE(a.slug,''),' ',COALESCE(a.name,''),' ',COALESCE(a.portal_url,'')))
        REGEXP 'hogwarts|durmstrang' THEN 1 ELSE 0 END) AS hogwarts_member,
      MAX(CASE WHEN ua.include_on_disclosure = 0 THEN 1 ELSE 0 END) AS disclosure_excluded,
      MAX(CASE WHEN dta.user_id IS NOT NULL THEN 1 ELSE 0 END) AS in_test_switcher
    FROM users u
    LEFT JOIN user_agencies ua ON ua.user_id = u.id
    LEFT JOIN agencies a ON a.id = ua.agency_id
    LEFT JOIN demo_test_accounts dta ON dta.user_id = u.id AND COALESCE(dta.is_active, 1) = 1
    WHERE 1=1
  `;
  if (!includeArchived) sql += ' AND (u.is_archived = FALSE OR u.is_archived IS NULL)';
  const aid = Number(agencyId);
  if (Number.isFinite(aid) && aid > 0) {
    sql += ` AND EXISTS (SELECT 1 FROM user_agencies x WHERE x.user_id = u.id AND x.agency_id = ?)`;
    values.push(aid);
  }
  sql += ' GROUP BY u.id';
  const [rows] = await pool.execute(sql, values);
  const people = (rows || []).filter((r) => matchesPersona(r, persona));
  const loginMap = await lastLoginMap(people.map((r) => Number(r.id)));
  return people.map((r) => ({
    ...r,
    last_login: loginMap[Number(r.id)] || null,
    include_on_disclosure: Number(r.disclosure_excluded) === 1 ? 0 : null
  }));
}

export async function findUserDuplicateGroups(opts = {}) {
  const rows = await loadUsers(opts);
  const groups = groupByConnectedPairs(rows, { minScore: 48 });
  return {
    groups: groups.map((g) => ({
      ...g,
      matchPercent: g.matchPercent,
      members: g.members.map((m) => ({
        id: m.id,
        first_name: m.first_name,
        last_name: m.last_name,
        email: m.email,
        phone_number: m.phone_number,
        role: m.role,
        status: m.status,
        agencies: m.agencies,
        created_at: m.created_at,
        last_login: m.last_login,
        is_demo: !!Number(m.is_demo)
      }))
    })),
    groupCount: groups.length
  };
}

export async function listTestUsers(opts = {}) {
  const rows = await loadUsers({ ...opts, includeArchived: true });
  const tests = [];
  for (const row of rows) {
    const reasons = heuristicTestReasons(row);
    if (!reasons.length) continue;
    tests.push({
      id: row.id,
      first_name: row.first_name,
      last_name: row.last_name,
      email: row.email,
      role: row.role,
      status: row.status,
      agencies: row.agencies,
      last_login: row.last_login,
      is_demo: !!Number(row.is_demo),
      autoSelected: !!Number(row.is_demo) || reasons.includes('Known demo name')
        || reasons.includes('Removed from disclosure documents')
        || reasons.includes('Test account switcher'),
      reasons
    });
  }
  tests.sort((a, b) => Number(b.autoSelected) - Number(a.autoSelected) || String(a.last_name || '').localeCompare(String(b.last_name || '')));
  return { accounts: tests, count: tests.length };
}

async function loadClients({ agencyId = null, includeArchived = false } = {}) {
  const values = [];
  let sql = `
    SELECT
      c.id, c.full_name, c.initials, c.date_of_birth, c.contact_phone,
      c.identifier_code, c.grade, c.school_year, c.status, c.gender,
      c.address_street, c.address_city, c.address_state, c.address_zip,
      c.provider_id, c.organization_id, c.agency_id, c.created_at, c.is_demo,
      org.name AS organization_name,
      TRIM(CONCAT(COALESCE(p.first_name,''),' ',COALESCE(p.last_name,''))) AS provider_name
    FROM clients c
    LEFT JOIN agencies org ON org.id = c.organization_id
    LEFT JOIN users p ON p.id = c.provider_id
    WHERE 1=1
  `;
  const aid = Number(agencyId);
  if (Number.isFinite(aid) && aid > 0) {
    sql += ' AND c.agency_id = ?';
    values.push(aid);
  }
  if (!includeArchived) sql += ` AND UPPER(COALESCE(c.status,'')) <> 'ARCHIVED'`;
  const [rows] = await pool.execute(sql, values);
  return rows || [];
}

export async function findClientDuplicateGroups(opts = {}) {
  const rows = await loadClients(opts);
  const groups = groupByConnectedPairs(rows, { scorePair: (a, b) => hasMatchingClientIdentity(a, b) ? scorePersonPair(a, b) : 0 });
  return {
    groups: groups.map((g) => ({
      ...g,
      members: g.members.map((m) => ({
        id: m.id,
        full_name: m.full_name,
        initials: m.initials,
        date_of_birth: m.date_of_birth,
        contact_phone: m.contact_phone,
        identifier_code: m.identifier_code,
        status: m.status,
        organization_name: m.organization_name,
        provider_name: m.provider_name,
        created_at: m.created_at,
        is_demo: !!Number(m.is_demo)
      }))
    })),
    groupCount: groups.length
  };
}

export async function listTestClients(opts = {}) {
  const rows = await loadClients({ ...opts, includeArchived: true });
  const accounts = [];
  for (const row of rows) {
    const reasons = heuristicTestReasons({
      ...row,
      first_name: String(row.full_name || '').split(' ')[0],
      last_name: String(row.full_name || '').split(' ').slice(-1)[0],
      agencies: row.organization_name
    });
    if (!reasons.length) continue;
    accounts.push({
      id: row.id,
      full_name: row.full_name,
      initials: row.initials,
      organization_name: row.organization_name,
      status: row.status,
      is_demo: !!Number(row.is_demo),
      autoSelected: !!Number(row.is_demo) || reasons.includes('Known demo name') || reasons.includes('Hogwarts / Durmstrang'),
      reasons
    });
  }
  return { accounts, count: accounts.length };
}

async function loadUserById(id) {
  const [rows] = await pool.execute(
    `SELECT ${USER_SELECT} FROM users u WHERE u.id = ? LIMIT 1`,
    [id]
  );
  return rows?.[0] || null;
}

async function loadClientById(id, {schoolReconciliation=false}={}) {
  const sql=schoolReconciliation
    ? `SELECT c.*,org.organization_type,cs.status_key AS client_status_key,cs.label AS client_status_label,${schoolDuplicateChartColumns}
      FROM clients c LEFT JOIN agencies org ON org.id=c.organization_id LEFT JOIN client_statuses cs ON cs.id=c.client_status_id WHERE c.id=? LIMIT 1`
    : `SELECT c.*,(SELECT h.to_value FROM client_status_history h WHERE h.client_id=c.id AND h.field_changed='merged_into_client' ORDER BY h.id DESC LIMIT 1) AS merged_into_client_id FROM clients c WHERE c.id = ? LIMIT 1`;
  const [rows] = await pool.execute(sql, [id]);
  return rows?.[0] || null;
}

export async function previewUserMerge({ keepId, sourceIds, fieldChoices = {} }) {
  const keep = await loadUserById(keepId);
  const others = [];
  for (const id of sourceIds) {
    if (Number(id) === Number(keepId)) continue;
    const row = await loadUserById(id);
    if (row) others.push(row);
  }
  if (!keep || !others.length) throw Object.assign(new Error('Keep and source records are required'), { status: 400 });
  return {
    keep,
    others,
    fields: buildMergePreview({ keep, others, fields: USER_MERGE_FIELDS, fieldChoices })
  };
}

export async function previewClientMerge({ keepId, sourceIds, fieldChoices = {}, schoolReconciliation = false,schoolUpdateSourceId=null }) {
  const keep = await loadClientById(keepId,{schoolReconciliation});
  const others = [];
  for (const id of sourceIds) {
    if (Number(id) === Number(keepId)) continue;
    const row = await loadClientById(id,{schoolReconciliation});
    if (row) others.push(row);
  }
  if (!keep || !others.length) throw Object.assign(new Error('Keep and source records are required'), { status: 400 });
  if ([keep,...others].some(row=>row.merged_into_client_id)) throw Object.assign(new Error('A selected chart has already been merged. Open the combined chart before reviewing another merge.'),{status:409});
  const schoolPlan=schoolReconciliation?buildSchoolReconciliation([keep,...others],keepId,{updateSourceId:schoolUpdateSourceId,fieldChoices}):null;
  if(!schoolPlan)requireMatchingClientIdentities([keep, ...others]);
  const [guardianRows]=await pool.execute(`SELECT g.client_id,g.guardian_user_id,g.access_enabled,g.permissions_json,g.relationship_type,u.first_name,u.last_name
    FROM client_guardians g JOIN users u ON u.id=g.guardian_user_id WHERE g.client_id IN (${[keep.id,...others.map(row=>row.id)].map(()=>'?').join(',')}) ORDER BY g.client_id,g.guardian_user_id`,[keep.id,...others.map(row=>row.id)]);
  const guardianAccessDifferences=guardianRows.filter(row=>Number(row.client_id)!==Number(keep.id)).flatMap(row=>{
    const current=guardianRows.find(other=>Number(other.client_id)===Number(keep.id) && Number(other.guardian_user_id)===Number(row.guardian_user_id));
    if(!current)return [];
    try{assertCompatibleGuardianLinks(current,row);return [];}catch{/* Explicit review retains the current access policy. */}
    return [{sourceClientId:Number(row.client_id),guardianUserId:Number(row.guardian_user_id),name:[row.first_name,row.last_name].filter(Boolean).join(' '),currentAccessEnabled:Number(current.access_enabled)===1,priorAccessEnabled:Number(row.access_enabled)===1}];
  });
  const ids=[keep.id,...others.map(row=>row.id)];
  const clinicalPool = (await import('../config/clinicalDatabase.js')).default;
  const clinicalInventory=await mergeClinicalInventory(clinicalPool,ids);
  const mainInventory=await mainMergeInventory(pool,ids);
  const retention=[...mainInventory];
  for(const [table,label] of [['intake_submission_documents','Enrollment documents'],['client_phi_documents','Uploaded chart documents'],['client_guardians','Portal relationships'],['client_provider_assignments','Provider assignments'],['client_service_enrollments','Service enrollments']]) {
    const [rows]=await pool.execute(`SELECT client_id,COUNT(*) AS count FROM ${table} WHERE client_id IN (${ids.map(()=>'?')}) GROUP BY client_id`,ids);
    retention.push({label,counts:ids.map(clientId=>({clientId:Number(clientId),count:Number(rows.find(row=>Number(row.client_id)===Number(clientId))?.count)||0}))});
  }
  // Support needs demographic merge choices, not unrelated chart content.
  const publicRow = row => Object.fromEntries(['id', 'agency_id', ...CLIENT_MERGE_FIELDS.map(f => f.key)]
    .map(key => [key, row[key]]));
  const fields=buildMergePreview({ keep, others, fields: CLIENT_MERGE_FIELDS, fieldChoices });
  if(!schoolPlan && !Object.hasOwn(fieldChoices,'status')){const lifecycle=fields.find(field=>field.key==='status');if(lifecycle){lifecycle.chosenValue=keep.status;lifecycle.chosenSourceId=keep.id;}}
  const identifier = fields.find(field => field.key === 'identifier_code');
  if (identifier) {
    const validCode = row => /^\d{6}$/.test(String(row.identifier_code || ''));
    if (!Object.hasOwn(fieldChoices || {}, 'identifier_code') && validCode(keep)) {
      identifier.chosenSourceId = keep.id;
      identifier.chosenValue = keep.identifier_code;
    }
    identifier.unavailable = Object.fromEntries([keep, ...others].filter(row => !validCode(row)).map(row => [row.id, 'Only a valid six-digit identifier can be retained.']));
    if (Object.hasOwn(fieldChoices || {}, 'identifier_code') && (identifier.unavailable[fieldChoices.identifier_code]
      || ![keep, ...others].some(row => Number(row.id) === Number(fieldChoices.identifier_code)))) {
      throw Object.assign(new Error('Choose a valid identifier from the reviewed charts.'), {status:409});
    }
  }
  let schoolSummary=null;
  if(schoolPlan){
    const {snapshot,token}=await schoolReconciliationSnapshot(pool,schoolPlan,{clinicalDb:clinicalPool});
    const [labels]=await pool.execute(`SELECT c.id,cs.label AS client_status_label,cs.status_key AS client_status_key,
      CONCAT_WS(' ',u.first_name,u.last_name) AS provider_name,a.name AS organization_name
      FROM clients c LEFT JOIN client_statuses cs ON cs.id=c.client_status_id
      LEFT JOIN users u ON u.id=c.provider_id LEFT JOIN agencies a ON a.id=c.organization_id WHERE c.id IN (?,?)`,[keep.id,others[0].id]);
    schoolSummary=schoolReconciliationSummary({...schoolPlan,care:{...schoolPlan.care,...labels.find(row=>Number(row.id)===Number(schoolPlan.care.id))}},snapshot,token);
    for (const field of fields) {
      const key = field.key;
      field.unavailable = Object.fromEntries(schoolPlan.records.flatMap(row => {
        const reason = schoolFieldUnavailable(key, row, schoolPlan.records);
        return reason ? [[row.id, reason]] : [];
      }));
      if (key === 'status') {
        field.displayValues = Object.fromEntries(schoolPlan.records.map(row => [row.id,
          String(row.status).toUpperCase() === 'ARCHIVED' ? 'Archived' : row.client_status_label || row.status]));
      }
      if (Object.hasOwn(schoolPlan.patch, key)) {
        field.chosenValue = schoolPlan.patch[key];
        field.chosenSourceId = fieldChoices?.[key] ?? schoolPlan.defaults[key] ?? field.chosenSourceId;
      }
    }
  }
  return {
    ...(schoolSummary?{schoolReconciliation:schoolSummary}:{}),
    guardianAccessDifferences,
    retention: [...retention,...clinicalInventory.records],
    currentTreatmentPlan: clinicalInventory.currentPlan,
    currentTreatmentPlans: clinicalInventory.currentPlans,
    clinicalRetentionFingerprint: clinicalMergeFingerprint(clinicalInventory),
    retentionReviewToken: createHash('sha256').update(JSON.stringify({ids,retention,records:clinicalInventory.records,plans:clinicalInventory.plans,providerDefaults:clinicalInventory.providerDefaults,guardians:guardianRows,affiliations:await listMergeAffiliations(pool,ids)})).digest('hex'),
    affiliations: await listMergeAffiliations(pool, [keep.id, ...others.map(row => row.id)]),
    keep: publicRow(keep),
    others: others.map(publicRow),
    fields
  };
}

async function execIgnore(sql, params, conn = pool) {
  try {
    await conn.execute(sql, params);
  } catch {
    /* Legacy user-merge compatibility; client transfers use strict operations. */
  }
}

export async function mergeUsers({ keepId, sourceIds, fieldChoices = {}, actorUserId = null }) {
  const preview = await previewUserMerge({ keepId, sourceIds, fieldChoices });
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const sets = [];
    const values = [];
    for (const field of preview.fields) {
      sets.push(`${field.key} = ?`);
      values.push(field.chosenValue);
    }
    values.push(keepId);
    if (sets.length) {
      await conn.execute(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, values);
    }

    for (const other of preview.others) {
      await execIgnore(
        `INSERT IGNORE INTO user_agencies (user_id, agency_id, is_active)
         SELECT ?, agency_id, is_active FROM user_agencies WHERE user_id = ?`,
        [keepId, other.id],
        conn
      );
      await execIgnore(`UPDATE client_guardians SET guardian_user_id = ? WHERE guardian_user_id = ?`, [keepId, other.id], conn);
      await execIgnore(`UPDATE clients SET provider_id = ? WHERE provider_id = ?`, [keepId, other.id], conn);
      await execIgnore(`UPDATE tasks SET assigned_to_user_id = ? WHERE assigned_to_user_id = ?`, [keepId, other.id], conn);
      await execIgnore(`UPDATE supervisor_assignments SET supervisor_id = ? WHERE supervisor_id = ?`, [keepId, other.id], conn);
      await execIgnore(`UPDATE supervisor_assignments SET supervisee_id = ? WHERE supervisee_id = ?`, [keepId, other.id], conn);
      const mergedEmail = `merged+${other.id}.${String(other.email || 'user').replace('@', '.at.')}@merged.invalid`;
      await changeAccountLifecycle({
        connection: conn, userId: other.id, actorUserId, source: 'duplicate_user_merged',
        reason: `Duplicate account merged into user ${keepId}.`,
        mutate: async (db) => (await db.execute(
          `UPDATE users
           SET email = ?, status = 'ARCHIVED', is_archived = 1, archived_at = NOW(), archived_by_user_id = ?, is_active = 0
           WHERE id = ?`,
          [mergedEmail.slice(0, 250), actorUserId, other.id]
        ))[0]
      });
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  return previewUserMerge({ keepId, sourceIds: [], fieldChoices: {} }).catch(() => ({ keepId, merged: true }));
}

export async function assertClientMergePreservesSignedNotes(database, sourceIds) {
  const ids = [...new Set(sourceIds.map(Number).filter(value => Number.isSafeInteger(value) && value > 0))];
  if (!ids.length) return;
  let records;
  try {
    [records] = await database.execute(`SELECT id FROM clinical_notes WHERE client_id IN (${ids.map(() => '?').join(',')}) AND provider_signed_at IS NOT NULL FOR UPDATE`, ids);
  } catch (error) {
    if (error.code === 'ER_NO_SUCH_TABLE') return;
    throw error;
  }
  if (records.length) throw Object.assign(new Error('A source client has signed clinical records. Preserve those records under their original client identity and use the clinical chart reconciliation workflow before merging.'), { status: 409 });
}

export async function mergeClients(args) {
  const { keepId, sourceIds, fieldChoices = {}, completedOrganizationIds = [], guardianAccessResolution = null, actorUserId = null, reviewedClientCharts = null, schoolReconciliation = false, confirmSchoolIdentity = false, schoolPreviewToken = null,schoolUpdateSourceId=null,retentionReviewToken=null }=args;
  if(schoolReconciliation&&!args.schoolSchedulingLockHeld)return withClientSchedulingLock([keepId,...sourceIds],()=>mergeClients({...args,schoolSchedulingLockHeld:true}));
  const preview = await previewClientMerge({ keepId, sourceIds, fieldChoices,schoolReconciliation,schoolUpdateSourceId });
  if(schoolReconciliation&&(!confirmSchoolIdentity||!schoolPreviewToken||schoolPreviewToken!==preview.schoolReconciliation.previewToken)){
    throw Object.assign(new Error('Verify the school records and refresh the comparison before merging.'),{status:409});
  }
  if(!retentionReviewToken || retentionReviewToken!==preview.retentionReviewToken)throw Object.assign(new Error('The records retained in this merge changed or have not been reviewed. Reopen the comparison before merging.'),{status:409});
  const conn = await pool.getConnection();
  const execReviewed=schoolReconciliation?async(sql,params,db)=>{
    try{
      if(/^UPDATE client_agency_assignments SET client_id/.test(sql)){
        await db.execute(`UPDATE client_agency_assignments source LEFT JOIN client_agency_assignments target
          ON target.client_id=? AND target.agency_id=source.agency_id
          SET source.client_id=? WHERE source.client_id=? AND target.client_id IS NULL`,[params[0],...params]);
      }else await db.execute(sql,params);
    }
    catch(error){
      if(error.code==='ER_NO_SUCH_TABLE')return;
      if(error.code==='ER_BAD_FIELD_ERROR'&&/^UPDATE appointments SET client_id/.test(sql)&&String(error.sqlMessage||error.message).includes('client_id'))return;
      if(error.code==='ER_DUP_ENTRY')throw Object.assign(new Error('The charts have overlapping linked records that need review. No records were merged; retain the original charts and refresh the comparison.'),{status:409});
      throw error;
    }
  }:execIgnore;
  let clinicalConn = null,physicalClinicalConn=null,schoolResult=null,mergeTransaction=null,signedRetention=null;
  try {
    try {
      const clinicalPool = (await import('../config/clinicalDatabase.js')).default;
      clinicalConn = await clinicalPool.getConnection();
      physicalClinicalConn=clinicalConn;
      if(schoolReconciliation)clinicalConn=await atomicSchoolClinicalConnection(conn,physicalClinicalConn);
    } catch (error) {
      throw Object.assign(new Error('Clinical records are unavailable. Retry the client merge after clinical storage is available.'), { status: 503, cause: error });
    }
    if(schoolReconciliation){
      // A reviewed school merge uses one physical main connection across both
      // verified schemas. Ordinary clinical merges retain durable XA recovery.
      await conn.beginTransaction();
      mergeTransaction={commit:()=>conn.commit(),rollback:()=>conn.rollback(),release:async()=>{}};
    }else{
      mergeTransaction=await beginClientMergeTransaction({journal:pool,main:conn,clinical:clinicalConn,keepId,sourceIds,actorUserId,manifest:{retention:preview.retention,currentTreatmentPlans:preview.currentTreatmentPlans,clinicalRetentionFingerprint:preview.clinicalRetentionFingerprint}});
    }
    const ids = [Number(keepId), ...preview.others.map(row => Number(row.id))];
    const [locked] = await conn.execute(schoolReconciliation
      ? `SELECT c.*,org.organization_type,cs.status_key AS client_status_key,cs.label AS client_status_label,${schoolDuplicateChartColumns}
        FROM clients c LEFT JOIN agencies org ON org.id=c.organization_id LEFT JOIN client_statuses cs ON cs.id=c.client_status_id WHERE c.id IN (${ids.map(()=>'?').join(',')}) ORDER BY c.id FOR UPDATE`
      : `SELECT c.id,c.agency_id,c.status,c.full_name,c.date_of_birth,(SELECT h.to_value FROM client_status_history h WHERE h.client_id=c.id AND h.field_changed='merged_into_client' ORDER BY h.id DESC LIMIT 1) AS merged_into_client_id FROM clients c WHERE c.id IN (${ids.map(()=>'?').join(',')}) ORDER BY c.id FOR UPDATE`,ids);
    if (locked.length !== ids.length || locked.some(row => Number(row.agency_id) !== Number(preview.keep.agency_id) || row.merged_into_client_id)) {
      throw Object.assign(new Error('Client records changed or belong to different agencies. Refresh the merge review.'), { status: 409 });
    }
    let schoolPlan=null,schoolSnapshot=null;
    if(schoolReconciliation){
      schoolPlan=buildSchoolReconciliation(locked,keepId,{updateSourceId:schoolUpdateSourceId,fieldChoices});
      const reviewed=await schoolReconciliationSnapshot(conn,schoolPlan,{lock:true,clinicalDb:clinicalConn});
      schoolSnapshot=reviewed.snapshot;
      if(reviewed.token!==schoolPreviewToken)throw Object.assign(new Error('A chart or its assignments changed. Refresh the school comparison; no records were merged.'),{status:409});
      const keeper=schoolKeeperRequirement(reviewed.snapshot);
      if(keeper.blocked)throw Object.assign(new Error('Both charts have protected appointment or clinical evidence. Retain both original charts and review their chart links before combining them.'),{status:409});
      if(keeper.requiredKeepId && keeper.requiredKeepId!==Number(keepId))throw Object.assign(new Error(`Keep chart #${keeper.requiredKeepId} to preserve its appointment and clinical evidence. Refresh the comparison to select it; older school care and newer update work will still be retained.`),{status:409});
      if(!schoolPlan.identity.birthDate)throw Object.assign(new Error('Verify and save a birth date on one chart before merging this school pair.'),{status:409});
    }else requireMatchingClientIdentities(locked);
    if (reviewedClientCharts && locked.some(row=>Number(row.agency_id)!==Number(reviewedClientCharts.find(chart=>Number(chart.id)===Number(row.id))?.agency_id)))throw Object.assign(new Error('Chart affiliations changed. Reopen the duplicate review.'),{status:409});
    await preserveMergedChartIdentity(conn,{keepId,sourceIds:preview.others.map(row=>row.id),reviewedClientCharts,actorUserId});
    if(schoolPlan){await assertClientMergePreservesSignedNotes(clinicalConn,preview.others.map(row=>row.id));await assertClientMergePreservesSignedNotes(conn,preview.others.map(row=>row.id));await assertSchoolMergeSourceCanMove(conn,preview.others.map(row=>row.id));}
    else {
      signedRetention=await prepareSignedClientMerge(clinicalConn,{keepId,agencyId:preview.keep.agency_id,sourceIds:preview.others.map(row=>row.id),mergeOperationId:mergeTransaction.id,actorUserId});
      await pool.execute("UPDATE client_merge_operations SET manifest_json=JSON_SET(manifest_json,'$.signedRecordRetention',CAST(? AS JSON)) WHERE id=? AND state='preparing'",[JSON.stringify(signedRetention),mergeTransaction.id]);
    }
    const clinicalInventory=await mergeClinicalInventory(clinicalConn,ids,{lock:true});
    const mainInventory=await mainMergeInventory(conn,ids,{lock:true});
    if(JSON.stringify(clinicalInventory.records)!==JSON.stringify(preview.retention.filter(row=>row.table && !mainInventory.some(main=>main.table===row.table))) || clinicalMergeFingerprint(clinicalInventory)!==preview.clinicalRetentionFingerprint)throw Object.assign(new Error('Clinical records changed. Reopen the merge review.'),{status:409});
    await preserveMergeProviders(conn,keepId,preview.others.map(row=>row.id),actorUserId);
    await moveClinicalMergeRecords(clinicalConn,keepId,preview.others.map(row=>row.id),clinicalInventory);

    // Free unique identifier_code on sources before any keep-field update that might adopt one.
    for (const other of preview.others) {
      await conn.execute(
        `UPDATE clients SET identifier_code = CONCAT('X', LPAD(?, 5, '0')) WHERE id = ?`,
        [other.id % 100000, other.id]
      );
    }

    const sets = [];
    const values = [];
    for (const field of preview.fields) {
      // Keep's existing identifier stays unless keep has none and a source contributed one.
      if (field.key === 'identifier_code') {
        const keepCode = String(preview.keep?.identifier_code || '').trim();
        const chosen = String(field.chosenValue || '').trim();
        if (!Object.hasOwn(fieldChoices || {}, field.key) && /^\d{6}$/.test(keepCode)) continue;
        if (!chosen || !/^\d{6}$/.test(chosen)) continue;
      }
      sets.push(`${field.key} = ?`);
      values.push(field.chosenValue);
    }
    values.push(keepId);
    if (sets.length) {
      await conn.execute(`UPDATE clients SET ${sets.join(', ')} WHERE id = ?`, values);
    }
    if(schoolPlan){
      schoolResult=await applySchoolUpdateRecords(conn,schoolPlan,{actorUserId});
      schoolResult.paperwork=await reconcileSchoolPaperwork(conn,schoolPlan,schoolSnapshot,{actorUserId});
      await reconcileSchoolYearDispositions(conn, schoolPlan, schoolSnapshot.yearDispositions, {
        actorUserId, encryptEvidence: encryptDemographicsPayload
      });
    }
    await preserveMergedAffiliations({ database:conn,keepId,sourceIds:preview.others.map(row => row.id),completedOrganizationIds,actorUserId,primaryClientId:schoolPlan?.care.id||keepId,reviewedAffiliations:schoolPlan?preview.affiliations:null });
    for (const other of preview.others) {
      if(schoolPlan)await preserveSchoolMergeReferences(conn,keepId,other.id,{agencyId:preview.keep.agency_id,actorUserId});
      if(schoolPlan)await reconcileSchoolStaffAccess(conn,keepId,other.id,schoolSnapshot,{actorUserId});
      await moveEnrollmentRecords(conn, keepId, other.id, {guardianAccessResolution,actorUserId});
      await preserveMergeAgencyAssignments(conn,keepId,other.id);
      await preserveMergeServices(conn,keepId,other.id,schoolPlan?{preferredClientId:schoolPlan.care.id,actorUserId}:{});
      await moveMainClientRecords(conn,keepId,other.id,mainInventory,{actorUserId});

      if(schoolPlan) {
        if(clinicalDraftHistoryEnabled()) {
          let legacyDrafts=[];
          try {[legacyDrafts]=await clinicalConn.execute('SELECT id FROM clinical_note_drafts WHERE client_id=? LIMIT 1',[other.id]);}
          catch(error){if(error.code!=='ER_NO_SUCH_TABLE')throw error;}
          if(legacyDrafts.length)throw Object.assign(new Error('This legacy clinical draft needs a reviewed history-preserving migration before its client can be merged. No merge was committed.'),{status:409,code:'CLINICAL_DRAFT_HISTORY_LEGACY_SCOPE'});
        }
        await execReviewed('UPDATE clinical_note_drafts SET client_id=? WHERE client_id=?',[keepId,other.id],clinicalConn);
      }

      await conn.execute(
        `UPDATE clients
         SET status = 'ARCHIVED',
             identifier_code = CONCAT('M', LPAD(?, 5, '0'))
         WHERE id = ?`,
        [other.id % 100000, other.id]
      );
      await conn.execute(`INSERT INTO client_status_history (client_id, changed_by_user_id, field_changed, from_value, to_value, note)
        VALUES (?, ?, 'merged_into_client', ?, ?, 'Duplicate reviewed and merged; signed enrollment files and signer ownership retained')`,
      [other.id, actorUserId, String(other.id), String(keepId)]);
    }
    if(signedRetention)await verifySignedClientMerge(clinicalConn,signedRetention);
    await mergeTransaction.commit();
  } catch (err) {
    if(mergeTransaction) await mergeTransaction.rollback();
    if(schoolReconciliation && err.code==='ER_DUP_ENTRY')throw Object.assign(new Error('The charts have overlapping linked records that need review. No records were merged; retain the original charts and refresh the comparison.'),{status:409,cause:err});
    throw err;
  } finally {
    if(mergeTransaction)await mergeTransaction.release();
    conn.release();
    if (physicalClinicalConn) physicalClinicalConn.release();
  }
  return { keepId, mergedSourceIds: sourceIds, actorUserId, retention: preview.retention, currentTreatmentPlan: preview.currentTreatmentPlan,currentTreatmentPlans:preview.currentTreatmentPlans,...(schoolResult?{schoolReconciliation:schoolResult}:{}) };
}

export async function setUserDemoFlag(userId, isDemo) {
  const flag = isDemo ? 1 : 0;
  await pool.execute('UPDATE users SET is_demo = ? WHERE id = ?', [flag, userId]);
  if (flag) {
    await execIgnore(
      'UPDATE user_agencies SET include_on_disclosure = 0 WHERE user_id = ?',
      [userId]
    );
  }
  return User.findById(userId);
}

export async function setClientDemoFlag(clientId, isDemo) {
  const flag = isDemo ? 1 : 0;
  await pool.execute('UPDATE clients SET is_demo = ? WHERE id = ?', [flag, clientId]);
  const [rows] = await pool.execute('SELECT id, is_demo, full_name FROM clients WHERE id = ?', [clientId]);
  return rows?.[0] || null;
}

export async function bulkSetUserDemo(userIds, isDemo) {
  const ids = (userIds || []).map((id) => Number(id)).filter((n) => n > 0);
  if (!ids.length) return { updated: 0 };
  const placeholders = ids.map(() => '?').join(',');
  const [result] = await pool.execute(
    `UPDATE users SET is_demo = ? WHERE id IN (${placeholders})`,
    [isDemo ? 1 : 0, ...ids]
  );
  if (isDemo) {
    await execIgnore(
      `UPDATE user_agencies SET include_on_disclosure = 0 WHERE user_id IN (${placeholders})`,
      ids
    );
  }
  return { updated: result.affectedRows || 0 };
}

export async function bulkSetClientDemo(clientIds, isDemo) {
  const ids = (clientIds || []).map((id) => Number(id)).filter((n) => n > 0);
  if (!ids.length) return { updated: 0 };
  const placeholders = ids.map(() => '?').join(',');
  const [result] = await pool.execute(
    `UPDATE clients SET is_demo = ? WHERE id IN (${placeholders})`,
    [isDemo ? 1 : 0, ...ids]
  );
  return { updated: result.affectedRows || 0 };
}
