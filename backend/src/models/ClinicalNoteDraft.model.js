import pool from '../config/database.js';
import { visibleClinicalWork, assertClinicalWorkActive } from '../services/clinicalWorkArchiveRead.service.js';
import { CLINICAL_DRAFT_SNAPSHOT_COLUMNS, CLINICAL_DRAFT_BINARY_COLUMNS, clinicalDraftConflict } from '../utils/clinicalDraftRevision.js';
import { clinicalDraftHistoryEnabled, captureClinicalDraftHistory, seedClinicalDraftHistory } from '../services/clinicalDraftHistory.service.js';

// Public marker only; all clinical content and the client label remain encrypted.
const quickCopyMarkerSql = "COALESCE(JSON_UNQUOTE(JSON_EXTRACT(CASE WHEN JSON_VALID(d.output_json) THEN d.output_json ELSE '{}' END, '$._quickCopy')), 'false')";

function safeInt(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function clampText(v, maxLen) {
  const s = v === null || v === undefined ? '' : String(v);
  const trimmed = s.trim();
  if (!maxLen) return trimmed;
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

// Lifecycle mutations preserve the final encrypted checkpoint before removing
// the mutable row. Removed or archived drafts are not reachable through history APIs.
async function retainedLifecycle(where, params, { remove = false, actorUserId = null, automationPrincipal = null } = {}) {
  const db = await pool.getConnection();
  const provenance = { eventType: remove ? 'deleted' : 'archived', actorKind: actorUserId ? 'user' : 'system', actorUserId,
    automationPrincipal: actorUserId ? null : automationPrincipal };
  try {
    await db.beginTransaction();
    const [rows] = await db.execute(`SELECT * FROM clinical_note_drafts WHERE ${where} FOR UPDATE`, params);
    for (const row of rows) {
      await seedClinicalDraftHistory(db, row, provenance);
      if (remove) await captureClinicalDraftHistory(db, row, provenance);
    }
    const [result] = await db.execute(remove ? `DELETE FROM clinical_note_drafts WHERE ${where}` : `UPDATE clinical_note_drafts SET archived_at=NOW() WHERE ${where}`, params);
    if (!remove) for (const row of rows) {
      const [[after]] = await db.execute('SELECT * FROM clinical_note_drafts WHERE id=? FOR UPDATE', [row.id]);
      await captureClinicalDraftHistory(db, after, provenance);
    }
    await db.commit();
    return Number(result?.affectedRows || 0);
  } catch (error) { await db.rollback(); throw error; }
  finally { db.release(); }
}

class ClinicalNoteDraft {
  static async listEncounterReferencesForUser(userId, encounters, db = pool, {includeOtherProviders=false}={}) {
    const ids = key => [...new Set(encounters.map(row => safeInt(row[key])).filter(Boolean))];
    const sessions = ids('clinical_session_id'), events = ids('office_event_id');
    const agencies = ids('agency_id'), clients = ids('client_id');
    const inList = (column, values) => `d.${column} IN (${values.map(() => '?').join(',')})`;
    const links = [sessions.length && inList('clinical_session_id', sessions), events.length && inList('office_event_id', events)].filter(Boolean);
    const owners=includeOtherProviders?[...new Set([...ids('provider_user_id'),...ids('rendering_provider_user_id')])]:[safeInt(userId)].filter(Boolean);
    if (!owners.length || !links.length || !agencies.length || !clients.length) return [];
    const [rows] = await db.execute(`SELECT d.id,d.user_id,d.agency_id,d.client_id,d.clinical_session_id,d.office_event_id
      FROM clinical_note_drafts d WHERE ${inList('user_id',owners)} AND d.archived_at IS NULL AND ${quickCopyMarkerSql}<>'true'
        AND ${inList('agency_id', agencies)} AND ${inList('client_id', clients)} AND (${links.join(' OR ')})
      ORDER BY d.updated_at DESC, d.id DESC`, [...owners, ...agencies, ...clients, ...sessions, ...events]);
    return visibleClinicalWork(rows || [], { db, kind: 'draft' });
  }

  static async create({
    userId,
    agencyId = null,
    clientId = null,
    officeEventId = null,
    clinicalSessionId = null,
    serviceCode = null,
    programId = null,
    dateOfService = null,
    initials = null,
    inputText = null,
    outputJson = null,
    allowReuse = true,
    history = {}
  }) {
    const uid = safeInt(userId);
    if (!uid) throw new Error('Invalid userId');

    const aid = agencyId === null || agencyId === undefined ? null : safeInt(agencyId);
    const cid = clientId === null || clientId === undefined ? null : safeInt(clientId);
    const oeid = officeEventId === null || officeEventId === undefined ? null : safeInt(officeEventId);
    const csid = clinicalSessionId === null || clinicalSessionId === undefined ? null : safeInt(clinicalSessionId);
    const pid = programId === null || programId === undefined ? null : safeInt(programId);

    const svc = serviceCode ? clampText(serviceCode, 32).toUpperCase() : null;
    const dos = dateOfService ? String(dateOfService).slice(0, 10) : null; // YYYY-MM-DD
    const init = initials ? clampText(initials, 16) : null;
    const input = inputText === null || inputText === undefined ? null : String(inputText);
    const out = outputJson === null || outputJson === undefined ? null : String(outputJson);
    await assertClinicalWorkActive({ clinical_session_id: csid, office_event_id: oeid });

    const reusable = allowReuse ? await this.findReusableOpen({
      userId: uid,
      agencyId: aid,
      clientId: cid,
      officeEventId: oeid,
      clinicalSessionId: csid,
      dateOfService: dos,
      serviceCode: svc
    }) : null;
    if (reusable?.id) {
      const patch = {};
      if (oeid && !reusable.office_event_id) patch.officeEventId = oeid;
      if (csid && !reusable.clinical_session_id) patch.clinicalSessionId = csid;
      if (cid && !reusable.client_id) patch.clientId = cid;
      if (dos && !reusable.date_of_service) patch.dateOfService = dos;
      if (svc && !reusable.service_code) patch.serviceCode = svc;
      if (Object.keys(patch).length) {
        const linked=await this.updateForUser({ draftId: reusable.id, userId: uid, patch, expectedSnapshot: reusable, history: { ...history, eventType: 'appointment_linked' } });
        if (!linked) throw clinicalDraftConflict();
        return linked;
      }
      return reusable;
    }

    if (clinicalDraftHistoryEnabled()) {
      const db = await pool.getConnection();
      try {
        await db.beginTransaction();
        const [result] = await db.execute(`INSERT INTO clinical_note_drafts
          (user_id,agency_id,client_id,office_event_id,clinical_session_id,service_code,program_id,date_of_service,initials,input_text,output_json)
          VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [uid,aid,cid,oeid,csid,svc,pid,dos,init,input,out]);
        const [[created]] = await db.execute('SELECT * FROM clinical_note_drafts WHERE id=? AND user_id=? FOR UPDATE', [result.insertId, uid]);
        await captureClinicalDraftHistory(db, created, { actorUserId: uid, eventType: 'created', ...history });
        await db.commit();
        Object.defineProperty(created, '_createdForThisRequest', { value: true });
        return created;
      } catch (error) { await db.rollback(); throw error; }
      finally { db.release(); }
    }
    const [result] = await pool.execute(
      `INSERT INTO clinical_note_drafts
       (user_id, agency_id, client_id, office_event_id, clinical_session_id, service_code, program_id, date_of_service, initials, input_text, output_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [uid, aid, cid, oeid, csid, svc, pid, dos, init, input, out]
    );
    const created = await this.findByIdForUser({ draftId: result.insertId, userId: uid });
    // Only a real insert is new authored-save evidence. Reusing a draft must
    // never make its old content count as attendance after the session ends.
    if (created) Object.defineProperty(created, '_createdForThisRequest', { value: true });
    return created;
  }

  static async findByIdForUser({ draftId, userId }) {
    const id = safeInt(draftId);
    const uid = safeInt(userId);
    if (!id || !uid) return null;
    const [rows] = await pool.execute(
      `SELECT *
       FROM clinical_note_drafts
       WHERE id = ? AND user_id = ?
       LIMIT 1`,
      [id, uid]
    );
    return rows?.[0] || null;
  }

  /**
   * One in-progress draft per clinician + session (office event, clinical session,
   * or same client + date + psychotherapy family code).
   */
  static async findReusableOpen({
    userId,
    agencyId = null,
    clientId = null,
    officeEventId = null,
    clinicalSessionId = null,
    dateOfService = null,
    serviceCode = null
  }) {
    const uid = safeInt(userId);
    if (!uid) return null;
    const cid = safeInt(clientId);
    const oeid = safeInt(officeEventId);
    const csid = safeInt(clinicalSessionId);
    const dos = dateOfService ? String(dateOfService).slice(0, 10) : null;
    const svc = serviceCode ? clampText(serviceCode, 32).toUpperCase() : null;
    const psychotherapyFamily = svc && /^9083[24789]$/.test(svc);
    const aid = safeInt(agencyId);
    const scopeSql = `${aid ? ' AND agency_id = ?' : ''}${cid ? ' AND client_id = ?' : ''}`;
    const scopeValues = [...(aid ? [aid] : []), ...(cid ? [cid] : [])];

    if (oeid) {
      const [rows] = await pool.execute(
        `SELECT *
         FROM clinical_note_drafts
         WHERE user_id = ? AND archived_at IS NULL AND office_event_id = ?${scopeSql}
         ORDER BY updated_at DESC, id DESC
         LIMIT 100`,
        [uid, oeid, ...scopeValues]
      );
      const active = await visibleClinicalWork(rows || [], { db: pool, kind: 'draft' });
      if (active[0]) return active[0];
    }
    if (csid) {
      const [rows] = await pool.execute(
        `SELECT *
         FROM clinical_note_drafts
         WHERE user_id = ? AND archived_at IS NULL AND clinical_session_id = ?${scopeSql}
         ORDER BY updated_at DESC, id DESC
         LIMIT 100`,
        [uid, csid, ...scopeValues]
      );
      const active = await visibleClinicalWork(rows || [], { db: pool, kind: 'draft' });
      if (active[0]) return active[0];
    }
    if (cid && dos) {
      const params = [uid, cid, dos, ...(aid ? [aid] : [])];
      let codeSql = '';
      if (psychotherapyFamily) {
        codeSql = ` AND (service_code IN ('90832','90834','90837','90838','90839')
          OR service_code LIKE '%90832%' OR service_code LIKE '%90837%' OR service_code IS NULL)`;
      } else if (svc) {
        codeSql = ' AND (service_code = ? OR service_code IS NULL)';
        params.push(svc);
      }
      const [rows] = await pool.execute(
        `SELECT *
         FROM clinical_note_drafts
         WHERE user_id = ? AND archived_at IS NULL AND client_id = ? AND date_of_service = ?
           ${aid ? ' AND agency_id = ?' : ''}
           ${(oeid || csid) ? ' AND office_event_id IS NULL AND clinical_session_id IS NULL' : ''}
           ${codeSql}
         ORDER BY updated_at DESC, id DESC
         LIMIT 100`,
        params
      );
      const active = await visibleClinicalWork(rows || [], { db: pool, kind: 'draft' });
      if (active[0]) return active[0];
    }
    return null;
  }

  static async updateForUser({
    draftId,
    userId,
    patch = {},
    expectedSnapshot = null,
    history = {}
  }) {
    const id = safeInt(draftId);
    const uid = safeInt(userId);
    if (!id || !uid) throw new Error('Invalid draftId/userId');
    await assertClinicalWorkActive({ id, archiveResourceType: 'draft' });

    const updates = [];
    const values = [];

    if (patch.agencyId !== undefined) {
      const aid = patch.agencyId === null ? null : safeInt(patch.agencyId);
      updates.push('agency_id = ?');
      values.push(aid);
    }
    if (patch.clientId !== undefined) {
      const cid = patch.clientId === null ? null : safeInt(patch.clientId);
      updates.push('client_id = ?');
      values.push(cid);
    }
    if (patch.officeEventId !== undefined) {
      const oeid = patch.officeEventId === null ? null : safeInt(patch.officeEventId);
      updates.push('office_event_id = ?');
      values.push(oeid);
    }
    if (patch.clinicalSessionId !== undefined) {
      const csid = patch.clinicalSessionId === null ? null : safeInt(patch.clinicalSessionId);
      updates.push('clinical_session_id = ?');
      values.push(csid);
    }
    if (patch.serviceCode !== undefined) {
      const svc = patch.serviceCode === null ? null : clampText(patch.serviceCode, 32).toUpperCase();
      updates.push('service_code = ?');
      values.push(svc);
    }
    if (patch.programId !== undefined) {
      const pid = patch.programId === null ? null : safeInt(patch.programId);
      updates.push('program_id = ?');
      values.push(pid);
    }
    if (patch.dateOfService !== undefined) {
      const dos = patch.dateOfService === null ? null : String(patch.dateOfService).slice(0, 10);
      updates.push('date_of_service = ?');
      values.push(dos);
    }
    if (patch.initials !== undefined) {
      const init = patch.initials === null ? null : clampText(patch.initials, 16);
      updates.push('initials = ?');
      values.push(init);
    }
    if (patch.inputText !== undefined) {
      const input = patch.inputText === null ? null : String(patch.inputText);
      updates.push('input_text = ?');
      values.push(input);
    }
    if (patch.outputJson !== undefined) {
      const out = patch.outputJson === null ? null : String(patch.outputJson);
      updates.push('output_json = ?');
      values.push(out);
    }
    if (patch.archivedAt !== undefined) {
      // null clears archive; Date/string sets it; true uses NOW()
      if (patch.archivedAt === null) {
        updates.push('archived_at = NULL');
      } else if (patch.archivedAt === true) {
        updates.push('archived_at = NOW()');
      } else {
        updates.push('archived_at = ?');
        values.push(patch.archivedAt);
      }
    }

    if (!updates.length) return this.findByIdForUser({ draftId: id, userId: uid });

    values.push(id, uid);
    // Generated text must never overwrite a newer autosave or a deleted/archived
    // draft. Compare the original persisted bytes and scope in the same UPDATE.
    const snapshotColumns = CLINICAL_DRAFT_SNAPSHOT_COLUMNS;
    const reopening = patch.archivedAt === null;
    if (reopening && !expectedSnapshot?.archived_at) throw clinicalDraftConflict();
    const snapshotWhere = expectedSnapshot ? snapshotColumns.map(column => CLINICAL_DRAFT_BINARY_COLUMNS.has(column) ? `BINARY ${column} <=> BINARY ?` : `${column} <=> ?`).join(' AND ') : '';
    if (expectedSnapshot) values.push(...snapshotColumns.map(column => expectedSnapshot[column] ?? null));
    const sql =
      `UPDATE clinical_note_drafts
       SET ${updates.join(', ')}
       WHERE id = ? AND user_id = ?${snapshotWhere ? ` AND archived_at IS ${reopening ? 'NOT NULL' : 'NULL'} AND ${snapshotWhere}` : ''}
       LIMIT 1`;

    if (expectedSnapshot || clinicalDraftHistoryEnabled()) {
      // Hold the successful UPDATE's row lock through the readback, so the
      // response and its revision describe this acknowledged save rather than
      // a different writer's later save. The UPDATE is the atomic compare/set;
      // the preliminary controller check alone would have a race.
      const db = await pool.getConnection();
      try {
        await db.beginTransaction();
        await assertClinicalWorkActive({ ...expectedSnapshot, id, archiveResourceType: 'draft' }, { db, currentRead: true });
        if (reopening) {
          const [other] = await db.execute(`SELECT id FROM clinical_note_drafts
            WHERE id<>? AND user_id=? AND (agency_id <=> ? OR agency_id IS NULL OR ? IS NULL) AND client_id <=> ?
            AND archived_at IS NULL AND (clinical_session_id=? OR office_event_id=?) LIMIT 1 FOR UPDATE`,
            [id, uid, expectedSnapshot.agency_id, expectedSnapshot.agency_id, expectedSnapshot.client_id, expectedSnapshot.clinical_session_id, expectedSnapshot.office_event_id]);
          const [finished] = await db.execute(`SELECT id FROM note_aid_work_queue_items
            WHERE user_id=? AND draft_id=? AND (status='signed' OR clinical_note_id IS NOT NULL) LIMIT 1 FOR UPDATE`, [uid, id]);
          if (other.length || finished.length) {
            throw Object.assign(new Error('This appointment already has another note. Open it from My Schedule.'), { status: 409, code: 'CLINICAL_DRAFT_NOT_EDITABLE' });
          }
        }
        const provenance = { actorUserId: uid, eventType: patch.archivedAt === null ? 'reopened' : patch.archivedAt !== undefined ? 'archived' : 'saved', ...history };
        if (clinicalDraftHistoryEnabled()) {
          const [[before]] = await db.execute('SELECT * FROM clinical_note_drafts WHERE id=? AND user_id=? FOR UPDATE', [id, uid]);
          if (!before) { await db.rollback(); return null; }
          await seedClinicalDraftHistory(db, before, provenance);
        }
        const [result] = await db.execute(sql, values);
        if ((result?.affectedRows || 0) < 1) {
          await db.rollback();
          return null;
        }
        const [rows] = await db.execute('SELECT * FROM clinical_note_drafts WHERE id = ? AND user_id = ? LIMIT 1', [id, uid]);
        if (clinicalDraftHistoryEnabled()) await captureClinicalDraftHistory(db, rows?.[0], provenance);
        await db.commit();
        return rows?.[0] || null;
      } catch (error) {
        await db.rollback();
        throw error;
      } finally {
        db.release();
      }
    }

    const [result] = await pool.execute(sql, values);

    if ((result?.affectedRows || 0) < 1) return null;
    return this.findByIdForUser({ draftId: id, userId: uid });
  }

  static async listRecentForUser({
    userId,
    draftId = null,
    clinicalSessionId = null,
    officeEventId = null,
    encounterClientId = null,
    agencyId = null,
    agencyIds = null,
    days = 7,
    limit = 50,
    archiveStatus = 'all'
  }) {
    const uid = safeInt(userId);
    if (!uid) return [];
    const aids = Array.isArray(agencyIds)
      ? agencyIds.map((x) => safeInt(x)).filter(Boolean)
      : (agencyId === null || agencyId === undefined ? [] : [safeInt(agencyId)].filter(Boolean));
    const lim = Math.max(1, Math.min(500, Number(limit) || 50));
    const status = String(archiveStatus || 'all').toLowerCase();
    // Active: recent window. Archived: up to 7 years (retention max).
    const maxDays = status === 'archived' || status === 'all' ? 2555 : 30;
    const d = Math.max(1, Math.min(maxDays, Number(days) || (status === 'archived' ? 2555 : 7)));
    const where = [
      'user_id = ?',
      'created_at >= (NOW() - INTERVAL ? DAY)'
    ];
    const params = [uid, d];
    if (draftId) {
      const id = safeInt(draftId);
      if (!id) return [];
      where.push('id = ?');
      params.push(id);
    }
    if (encounterClientId && (clinicalSessionId || officeEventId)) {
      where.push('client_id = ?', 'archived_at IS NULL');
      params.push(encounterClientId);
      if (clinicalSessionId && officeEventId) {
        where.push('(d.clinical_session_id = ? OR (d.office_event_id = ? AND d.clinical_session_id IS NULL))');
        params.push(clinicalSessionId, officeEventId);
      } else if (clinicalSessionId) {
        where.push('clinical_session_id = ?');
        params.push(clinicalSessionId);
      } else {
        where.push('office_event_id = ?');
        params.push(officeEventId);
      }
    }
    if (aids.length === 1) {
      where.push('(agency_id = ? OR agency_id IS NULL)');
      params.push(aids[0]);
    } else if (aids.length > 1) {
      where.push(`(agency_id IN (${aids.map(() => '?').join(',')}) OR agency_id IS NULL)`);
      params.push(...aids);
    }
    if (status === 'active') {
      where.push('archived_at IS NULL');
    } else if (status === 'archived') {
      where.push('archived_at IS NOT NULL');
    }
    // Parenthesized clauses must not get a bare `d.` prefix (`d.(agency_id IN …)` is invalid SQL).
    const whereSql = where.map((clause) => {
      const c = String(clause || '').trim();
      if (c.startsWith('(')) {
        return c
          .replace(/\bagency_id\b/g, 'd.agency_id')
          .replace(/\barchived_at\b/g, 'd.archived_at')
          .replace(/\buser_id\b/g, 'd.user_id')
          .replace(/\bcreated_at\b/g, 'd.created_at');
      }
      return `d.${c}`;
    }).join(' AND ');
    const [rows] = await pool.execute(
      `SELECT
         d.*,
         c.full_name AS client_full_name,
         c.client_type AS client_type,
         c.agency_id AS client_agency_id,
         CASE
           WHEN d.client_id IS NULL THEN a.name
           WHEN d.agency_id = c.agency_id THEN a.name
           WHEN EXISTS (
             SELECT 1
             FROM client_agency_assignments caa
             WHERE caa.client_id = c.id
               AND caa.agency_id = d.agency_id
               AND caa.is_active = TRUE
           ) THEN a.name
           ELSE COALESCE(ca.name, a.name)
         END AS agency_name
       FROM clinical_note_drafts d
       LEFT JOIN clients c ON c.id = d.client_id
       LEFT JOIN agencies a ON a.id = d.agency_id
       LEFT JOIN agencies ca ON ca.id = c.agency_id
       WHERE ${whereSql} AND ${quickCopyMarkerSql} <> 'true'
       ORDER BY d.created_at DESC, d.id DESC
       LIMIT ${lim}`,
      params
    );
    return visibleClinicalWork(rows || [], { db: pool, kind: 'draft' });
  }

  static async listQuickCopyForUser({ userId, agencyId, limit = 500 }) {
    const uid = safeInt(userId), aid = safeInt(agencyId);
    if (!uid || !aid) return [];
    const lim = Math.max(1, Math.min(500, Number(limit) || 500));
    const [rows] = await pool.execute(
      `SELECT d.* FROM clinical_note_drafts d
       WHERE d.user_id = ? AND d.agency_id = ?
         AND d.client_id IS NULL AND d.clinical_session_id IS NULL AND d.office_event_id IS NULL
         AND ${quickCopyMarkerSql} = 'true'
       ORDER BY d.updated_at DESC, d.id DESC LIMIT ${lim}`, [uid, aid]
    );
    return rows || [];
  }

  /**
   * Chart feed: drafts linked to a client.
   * Includes drafts stamped under any of the client's tenant memberships (or the
   * requested agency) so workspace-misattributed notes still appear on the chart.
   */
  static async listForClient({ clientId, clientIds = null, agencyId, agencyIds = null, limit = 100 }) {
    const cids = Array.isArray(clientIds) && clientIds.length
      ? [...new Set(clientIds.map((n) => safeInt(n)).filter(Boolean))]
      : [safeInt(clientId)].filter(Boolean);
    if (!cids.length) return [];
    const lim = Math.max(1, Math.min(200, Number(limit) || 100));
    const aids = Array.isArray(agencyIds)
      ? [...new Set(agencyIds.map((n) => safeInt(n)).filter(Boolean))]
      : [];
    const single = safeInt(agencyId);
    if (!aids.length && single) aids.push(single);
    if (!aids.length) return [];

    const placeholders = aids.map(() => '?').join(',');
    const clientIn = cids.map(() => '?').join(',');
    const [rows] = await pool.execute(
      `SELECT
         d.*,
         c.full_name AS client_full_name,
         c.client_type AS client_type,
         CASE
           WHEN d.agency_id = c.agency_id THEN a.name
           WHEN EXISTS (
             SELECT 1
             FROM client_agency_assignments caa
             WHERE caa.client_id = c.id
               AND caa.agency_id = d.agency_id
               AND caa.is_active = TRUE
           ) THEN a.name
           ELSE COALESCE(ca.name, a.name)
         END AS agency_name,
         u.first_name AS author_first_name,
         u.last_name AS author_last_name
       FROM clinical_note_drafts d
       LEFT JOIN clients c ON c.id = d.client_id
       LEFT JOIN agencies a ON a.id = d.agency_id
       LEFT JOIN agencies ca ON ca.id = c.agency_id
       LEFT JOIN users u ON u.id = d.user_id
       WHERE d.client_id IN (${clientIn})
         AND (
           d.agency_id IN (${placeholders})
           OR c.agency_id IN (${placeholders})
         )
         AND d.archived_at IS NULL
       ORDER BY d.created_at DESC, d.id DESC
       LIMIT ${lim}`,
      [...cids, ...aids, ...aids]
    );
    return rows || [];
  }

  static async setArchivedForUser({ draftId, userId, archived, expectedSnapshot = null }) {
    return this.updateForUser({
      draftId,
      userId,
      expectedSnapshot,
      patch: { archivedAt: archived ? true : null }
    });
  }

  /** Soft-archive idle drafts outside the unfinished work queue. */
  static async autoArchiveOlderThanDays({ days = 7 }) {
    const d = Math.max(1, Math.min(365, Number(days) || 7));
    const eligible = `archived_at IS NULL AND COALESCE(updated_at,created_at) < NOW() - INTERVAL ? DAY
      AND NOT EXISTS (SELECT 1 FROM note_aid_work_queue_items q WHERE q.user_id=clinical_note_drafts.user_id
        AND q.draft_id=clinical_note_drafts.id AND q.clinical_note_id IS NULL AND q.status IN ('not_started','started','completed'))`;
    if (clinicalDraftHistoryEnabled()) return retainedLifecycle(eligible, [d], { automationPrincipal: 'clinical-note-draft-cleanup' });
    const [result] = await pool.execute(`UPDATE clinical_note_drafts SET archived_at=NOW() WHERE ${eligible}`, [d]);
    return Number(result?.affectedRows || 0);
  }

  /** Hard-delete drafts older than N days (default 7 years ≈ 2555 days). */
  static async hardDeleteOlderThanDays({ days = 2555 }) {
    const d = Math.max(1, Math.min(4000, Number(days) || 2555));
    if (clinicalDraftHistoryEnabled()) return retainedLifecycle(`created_at < (NOW() - INTERVAL ? DAY)
      AND NOT EXISTS (SELECT 1 FROM clinical_work_archive_resources r JOIN clinical_work_archives a ON a.id=r.archive_id
        WHERE r.resource_type='draft' AND r.resource_id=clinical_note_drafts.id AND a.restored_at IS NULL)`, [d], { remove: true, automationPrincipal: 'clinical-note-draft-cleanup' });
    const [result] = await pool.execute(
      `DELETE FROM clinical_note_drafts
       WHERE created_at < (NOW() - INTERVAL ? DAY)
         AND NOT EXISTS (SELECT 1 FROM clinical_work_archive_resources r JOIN clinical_work_archives a ON a.id=r.archive_id
           WHERE r.resource_type='draft' AND r.resource_id=clinical_note_drafts.id AND a.restored_at IS NULL)`,
      [d]
    );
    return Number(result?.affectedRows || 0);
  }

  static async deleteForUser({ userId, agencyId = null, draftIds = [] }) {
    const uid = safeInt(userId);
    if (!uid) throw new Error('Invalid userId');
    const ids = Array.isArray(draftIds)
      ? draftIds.map((id) => safeInt(id)).filter((id) => Number.isInteger(id) && id > 0)
      : [];
    if (!ids.length) return 0;
    const active = await visibleClinicalWork(ids.map(id => ({ id })), { db: pool, kind: 'draft' });
    if (active.length !== ids.length) throw Object.assign(new Error('Restore archived test records before deleting a draft.'), { status: 409 });

    const where = ['user_id = ?', `id IN (${ids.map(() => '?').join(', ')})`];
    const params = [uid, ...ids];
    // Do not filter by workspace agency_id — drafts are often stamped with the
    // client's tenant while the request sends the current workspace.

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      if (clinicalDraftHistoryEnabled()) {
        const [rows] = await connection.execute(`SELECT * FROM clinical_note_drafts WHERE ${where.join(' AND ')} FOR UPDATE`, params);
        for (const row of rows) {
          const provenance = { actorUserId: uid, eventType: 'deleted' };
          await seedClinicalDraftHistory(connection, row, provenance);
          await captureClinicalDraftHistory(connection, row, provenance);
        }
      }
      // Deleting an unsigned draft does not delete its appointment or ToDo.
      // Reset references in the same transaction so reloads cannot retain a
      // deleted draft as the session's current work item.
      await connection.execute(
        `UPDATE note_aid_work_queue_items q JOIN clinical_note_drafts d
           ON d.id=q.draft_id AND d.user_id=q.user_id
         SET q.draft_id=NULL,q.status='not_started',q.started_at=NULL,q.completed_at=NULL
         WHERE q.user_id=? AND d.id IN (${ids.map(() => '?').join(',')})
           AND q.status<>'signed' AND q.clinical_note_id IS NULL`,params
      );
      const [result] = await connection.execute(
        `DELETE FROM clinical_note_drafts WHERE ${where.join(' AND ')}`,params
      );
      await connection.commit();
      return Number(result?.affectedRows || 0);
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  /** Hard-delete every Documentation Hub draft for one clinician (does not touch chart notes). */
  static async deleteAllForUser({ userId }) {
    const uid = safeInt(userId);
    if (!uid) throw new Error('Invalid userId');
    if (clinicalDraftHistoryEnabled()) return retainedLifecycle('user_id = ?', [uid], { remove: true, automationPrincipal: 'explicit-draft-administration' });
    const [result] = await pool.execute(
      'DELETE FROM clinical_note_drafts WHERE user_id = ?',
      [uid]
    );
    return Number(result?.affectedRows || 0);
  }

  static async deleteAll() {
    if (clinicalDraftHistoryEnabled()) return retainedLifecycle('1=1', [], { remove: true, automationPrincipal: 'explicit-draft-administration' });
    const [result] = await pool.execute('DELETE FROM clinical_note_drafts');
    return Number(result?.affectedRows || 0);
  }
}

export default ClinicalNoteDraft;
