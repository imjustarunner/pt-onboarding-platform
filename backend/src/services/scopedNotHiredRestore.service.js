// One owner-approved correction, not a general restore or activation interface.
// IDs were verified from lifecycle metadata; no names, contacts or answers needed.
export const NOT_HIRED_RESTORE_REQUEST = 'owner-20261201-itsco-archived-not-hired-to-inactive';
const archived = [[607,20,6],[717,23,1],[725,27,7],[745,29,1],[747,31,3],[757,32,3],
  [759,34,5],[764,37,3],[766,39,1],[788,60,16],[793,64,16],[796,66,17],[901,79,17]];
export const NOT_HIRED_NORMALIZE_REQUEST = 'owner-20261201-itsco-nlu-not-hired-prospective-to-inactive';
const pending = [[716,22,1,2],[758,33,7,2],[763,36,3,2],[767,40,3,2],[768,41,3,2],[770,42,7,2],
  [787,59,16,2],[790,62,null,6],[794,65,15,2],[888,77,15,2],[910,85,null,6],[912,86,null,6],
  [949,92,15,2],[961,94,21,6],[970,96,15,2],[1053,123,16,2],[1214,161,16,2],[1261,171,16,2],
  [1294,182,16,2],[1322,195,17,2],[1403,213,17,2],[1765,234,17,2]];
export const restoreRecordedNotHired = options => correctNotHired(options, archived.map(row=>[...row,2]), NOT_HIRED_RESTORE_REQUEST, true);
export const normalizePendingNotHired = options => correctNotHired(options, pending, NOT_HIRED_NORMALIZE_REQUEST, false);
const fail = message => { throw new Error(message); };
const selection = expected => `SELECT u.id,u.role,u.status,u.is_active,u.is_archived,u.archived_at,u.archived_by_user_id,u.archived_by_agency_id,
  hp.id AS profile_id,hp.stage,hp.job_description_id,j.agency_id AS job_agency_id
  FROM users u JOIN hiring_profiles hp ON hp.candidate_user_id=u.id
  LEFT JOIN hiring_job_descriptions j ON j.id=hp.job_description_id WHERE u.id IN (${expected.map(()=>'?').join(',')}) ORDER BY u.id`;

async function correctNotHired({ db, apply = false }, expected, requestId, restoringArchive) {
  const [[principal]] = await db.execute('SELECT CURRENT_USER() AS principal,DATABASE() AS database_name');
  if (principal.database_name !== 'onboarding_stage') fail('This operation is scoped to the established onboarding database.');
  await db.beginTransaction();
  try {
    const agencyIds = [...new Set(expected.map(row=>row[3]))];
    const [agencies] = await db.execute(`SELECT id,slug,is_active,is_archived FROM agencies WHERE id IN (${agencyIds.map(()=>'?').join(',')}) FOR UPDATE`,agencyIds);
    if (agencies.length!==agencyIds.length || agencies.some(a=>a.slug!==({2:'itsco',6:'nlu'})[a.id] || !a.is_active || a.is_archived)) fail('The approved companies no longer match.');
    const [rows] = await db.execute(selection(expected) + ' FOR UPDATE', expected.map(([id])=>id));
    const [memberships] = await db.execute(`SELECT user_id,agency_id,is_active FROM user_agencies WHERE user_id IN (${expected.map(()=>'?').join(',')}) FOR UPDATE`, expected.map(([id])=>id));
    if (rows.length !== expected.length) fail('An approved record is missing or no longer has its hiring record.');
    const updates = [];
    for (const [id,profileId,jobId,agencyId] of expected) {
      const row = rows.find(r=>Number(r.id)===id);
      const affiliations = memberships.filter(m=>Number(m.user_id)===id);
      if (!row || row.profile_id!==profileId || row.job_description_id!==jobId || row.job_agency_id!==(jobId ? agencyId : null) || row.stage!=='not_hired'
        || row.role!=='provider' || affiliations.length!==1 || affiliations[0].agency_id!==agencyId || affiliations[0].is_active===0
        || (row.archived_by_agency_id && row.archived_by_agency_id!==agencyId)) fail('Applicant scope changed; no records restored.');
      if (row.status==='INACTIVE_EMPLOYEE' && !row.is_archived && !row.is_active) continue;
      if (restoringArchive) {
        if ((row.status!=='ARCHIVED' && !row.is_archived) || row.is_active) fail('An applicant is no longer safely archived; no records corrected.');
      } else if (row.status!=='PROSPECTIVE' || row.is_archived || !row.is_active) fail('An applicant is no longer prospective; no records corrected.');
      updates.push({...row,agency_id:agencyId});
    }
    const receipts = [];
    if (apply) for (const row of updates) {
      await db.execute(`UPDATE users SET status='INACTIVE_EMPLOYEE',is_active=0,is_archived=0,
        archived_at=NULL,archived_by_user_id=NULL,archived_by_agency_id=NULL,
        passwordless_token=NULL,passwordless_token_expires_at=NULL,passwordless_token_purpose=NULL WHERE id=?`, [row.id]);
      const automationActor = { kind: 'codex_scoped_operation', label: 'Codex scoped Not hired cleanup', actorUserId: null,
        requestId, databasePrincipal: principal.principal, approvedBy: 'explicit_owner_request_2026-12-01' };
      const [audit] = await db.execute(`INSERT INTO user_activity_log(action_type,user_id,agency_id,metadata)
        VALUES ('hiring_stage_changed',NULL,?,?)`, [row.agency_id,JSON.stringify({ candidateUserId: row.id, automationActor,
        source: restoringArchive ? 'legacy_not_hired_archive_restored' : 'legacy_not_hired_prospective_corrected', from: restoringArchive ? 'not_hired (legacy archive)' : 'not_hired (prospective)', to: 'not_hired',
        outcome: 'Existing Not hired decision retained; applicant inactive and visible with login disabled. Original history retained.',
        before: row, after: { status: 'INACTIVE_EMPLOYEE', isActive: 0, isArchived: 0 } })]);
      receipts.push({ candidateId: row.id, auditId: audit.insertId });
    }
    if (apply) await db.commit(); else await db.rollback();
    return { requestId, databasePrincipal: principal.principal, recordsChecked: rows.length,
      recordsNeedingCorrection: updates.length, recordsChanged: receipts.length, receipts, accountsActivated: 0,
      profilesOrDocumentsChanged: 0, messagesSent: 0, temporaryAccessIssued: 0 };
  } catch (error) { await db.rollback(); throw error; }
}
