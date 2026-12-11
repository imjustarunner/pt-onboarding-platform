import pool from '../config/database.js';
import { isDeepStrictEqual } from 'node:util';
import { permissionsForAccessMode } from '../utils/portalRelationshipAccess.js';

// Used by queries that join clients c and client_guardians cg.
export const clientGuardianPortalLanguageSql = `COALESCE(
  JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(cg.permissions_json),cg.permissions_json,JSON_OBJECT()),'$.portalLanguage')),
  JSON_UNQUOTE(JSON_EXTRACT(c.onboarding_docs_json,'$.paperProcessing.consentReview.locale')),
  CASE WHEN LOWER(TRIM(c.preferred_language)) IN ('es','spanish','español') THEN 'es'
       WHEN LOWER(TRIM(c.preferred_language)) IN ('en','english') THEN 'en' END,
  (SELECT il.language_code FROM intake_submissions s
   JOIN intake_links il ON il.id=s.intake_link_id
   JOIN intake_submission_clients isc ON isc.intake_submission_id=s.id
   WHERE isc.client_id=c.id AND s.guardian_user_id=cg.guardian_user_id AND s.status='submitted'
   ORDER BY s.submitted_at DESC,s.id DESC LIMIT 1),
  'en')`;

class ClientGuardian {
  static _hasRelationshipTypeColumn = null;

  static async hasRelationshipTypeColumn() {
    if (this._hasRelationshipTypeColumn !== null) return this._hasRelationshipTypeColumn;
    try {
      const [rows] = await pool.execute(
        "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'client_guardians' AND COLUMN_NAME = 'relationship_type' LIMIT 1"
      );
      this._hasRelationshipTypeColumn = (rows || []).length > 0;
    } catch {
      this._hasRelationshipTypeColumn = false;
    }
    return this._hasRelationshipTypeColumn;
  }

  static normalizeRelationshipType(value) {
    const k = String(value || '').trim().toLowerCase();
    if (k === 'self' || k === 'guardian' || k === 'proxy') return k;
    return 'guardian';
  }

  static async listForClient(clientId) {
    const cid = Number(clientId);
    if (!cid) return [];
    const hasRelationshipType = await this.hasRelationshipTypeColumn();
    const [rows] = await pool.execute(
      `SELECT
         cg.client_id,
         cg.guardian_user_id,
         ${hasRelationshipType ? 'cg.relationship_type,' : "'guardian' AS relationship_type,"}
         cg.relationship_title,
         cg.access_enabled,
         cg.permissions_json,
         cg.created_at,
         u.first_name,
         u.last_name,
         u.email,
         COALESCE(NULLIF(u.phone_number,''), NULLIF(u.personal_phone,''), NULLIF(u.work_phone,'')) AS phone,
         (u.passwordless_token_purpose='setup' AND NULLIF(u.passwordless_token,'') IS NOT NULL) AS has_setup_link,
         CASE WHEN u.passwordless_token_purpose='setup' AND NULLIF(u.passwordless_token,'') IS NOT NULL AND u.passwordless_token_expires_at IS NOT NULL
           THEN u.passwordless_token_expires_at <= UTC_TIMESTAMP()
           WHEN NULLIF(u.temporary_password_hash,'') IS NOT NULL AND u.temporary_password_expires_at IS NOT NULL
           THEN u.temporary_password_expires_at <= UTC_TIMESTAMP() ELSE 0 END AS setup_link_expired,
         u.profile_photo_path,
         u.status,
         u.is_active,
         u.terminated_at, u.is_archived, u.status_expires_at,
         u.role
       FROM client_guardians cg
       JOIN users u ON u.id = cg.guardian_user_id
       WHERE cg.client_id = ?
       ORDER BY
         CASE WHEN cg.access_enabled = 1 THEN 0 ELSE 1 END,
         CASE WHEN ${hasRelationshipType ? "cg.relationship_type = 'self'" : '0'} THEN 0 ELSE 1 END,
         cg.created_at ASC`,
      [cid]
    );
    return (rows || []).map((r) => ({
      ...r,
      permissions_json: r.permissions_json ? (typeof r.permissions_json === 'string' ? JSON.parse(r.permissions_json) : r.permissions_json) : null
    }));
  }

  /**
   * Primary portal guardian name per client (for Hub list "Talking to:" hints).
   * Prefers access_enabled non-self links, then self, then any link.
   */
  static async primaryTalkingToByClientIds(clientIds = []) {
    const ids = [...new Set((clientIds || []).map(Number).filter((n) => n > 0))];
    if (!ids.length) return new Map();
    const hasRelationshipType = await this.hasRelationshipTypeColumn();
    const ph = ids.map(() => '?').join(',');
    const [rows] = await pool.execute(
      `SELECT
         cg.client_id,
         cg.guardian_user_id,
         ${hasRelationshipType ? 'cg.relationship_type,' : "'guardian' AS relationship_type,"}
         cg.relationship_title,
         cg.access_enabled,
         u.first_name,
         u.last_name,
         u.email
       FROM client_guardians cg
       JOIN users u ON u.id = cg.guardian_user_id
       WHERE cg.client_id IN (${ph})
       ORDER BY
         CASE WHEN cg.access_enabled = 1 THEN 0 ELSE 1 END,
         CASE WHEN ${hasRelationshipType ? "cg.relationship_type = 'self'" : '0'} THEN 1 ELSE 0 END,
         cg.created_at ASC`,
      ids
    );
    const map = new Map();
    for (const r of rows || []) {
      const cid = Number(r.client_id);
      if (!cid || map.has(cid)) continue;
      const name = [r.first_name, r.last_name].filter(Boolean).join(' ') || r.email || null;
      if (!name) continue;
      map.set(cid, {
        userId: Number(r.guardian_user_id) || null,
        displayName: name,
        relationshipType: this.normalizeRelationshipType(r.relationship_type),
        relationshipTitle: r.relationship_title || null,
        portalAccess: r.access_enabled === 1 || r.access_enabled === true
      });
    }
    return map;
  }

  static async upsertLink({ clientId, guardianUserId, relationshipType, relationshipTitle, accessEnabled, permissionsJson, createdByUserId, expectedLink, expectedSelfEmail = null, metadataOnly = false, transaction = null }) {
    const cid = Number(clientId);
    const uid = Number(guardianUserId);
    if (!cid || !uid) throw new Error('clientId and guardianUserId are required');
    const hasRelationshipType = await this.hasRelationshipTypeColumn();
    const relType = this.normalizeRelationshipType(relationshipType);
    const title = String(relationshipTitle || 'Guardian').trim() || 'Guardian';
    const enabled = accessEnabled === false ? 0 : 1;
    const pj = permissionsJson ? JSON.stringify(permissionsJson) : null;
    const createdBy = createdByUserId ? Number(createdByUserId) : null;

    const db = transaction || await pool.getConnection();
    try {
      if (!transaction) await db.beginTransaction();
      await db.execute('SELECT id FROM clients WHERE id = ? FOR UPDATE', [cid]);
      if (expectedSelfEmail && relType === 'self') {
        const [[match]] = await db.execute(`SELECT c.id FROM clients c JOIN users u ON u.id=? AND CONVERT(TRIM(u.email) USING utf8mb4) COLLATE utf8mb4_unicode_ci=CONVERT(TRIM(c.email) USING utf8mb4) COLLATE utf8mb4_unicode_ci
          WHERE c.id=? AND CONVERT(TRIM(c.email) USING utf8mb4) COLLATE utf8mb4_unicode_ci=CONVERT(? USING utf8mb4) COLLATE utf8mb4_unicode_ci
            AND NOT EXISTS (SELECT 1 FROM clients other WHERE other.id<>c.id AND CONVERT(TRIM(other.email) USING utf8mb4) COLLATE utf8mb4_unicode_ci=CONVERT(TRIM(c.email) USING utf8mb4) COLLATE utf8mb4_unicode_ci)
            AND NOT EXISTS (SELECT 1 FROM client_guardians g WHERE g.client_id=c.id AND g.guardian_user_id<>u.id AND g.relationship_type='self')
          FOR UPDATE`,[uid,cid,expectedSelfEmail]);
        if (!match) throw Object.assign(new Error('The client address or portal relationship changed. Review the current chart before continuing.'),{status:409});
      }
      const [[current]] = await db.execute(`SELECT access_enabled, permissions_json FROM client_guardians
        WHERE client_id = ? AND guardian_user_id = ? FOR UPDATE`, [cid, uid]);
      const currentPermissions = this.parsePermissions(current?.permissions_json);
      if (metadataOnly) {
        // Contact corrections must never restore or overwrite relationship access.
        // Keep the existing row and every permission flag, including revocation.
        if (!current) throw Object.assign(new Error('Guardian link not found.'), { status: 404 });
        await db.execute('UPDATE client_guardians SET relationship_title = ? WHERE client_id = ? AND guardian_user_id = ?', [title, cid, uid]);
        if (!transaction) await db.commit();
        return true;
      }

      if (currentPermissions?.relationshipRevoked) {
        throw Object.assign(new Error('This relationship was marked incorrect and needs separate review.'), { status: 409 });
      }
      if (expectedLink !== undefined) {
        const unchanged = expectedLink === null ? !current : !!current
          && Number(current.access_enabled) === Number(expectedLink.access_enabled)
          && isDeepStrictEqual(currentPermissions, this.parsePermissions(expectedLink.permissions_json));
        if (!unchanged) throw Object.assign(new Error('Guardian access changed during enrollment. Review the current relationship before retrying.'), { status: 409 });
      }
      if(enabled){
        const [[independent]]=await db.execute("SELECT user_id FROM client_portal_independence WHERE client_id=? AND status IN ('requested','active')",[cid]);
        if(independent&&(Number(independent.user_id)!==uid||relType!=='self'))throw Object.assign(new Error('This client controls their own account. Use client-approved assistance permissions; a guardian link cannot restore family access.'),{status:409});
      }
      if (enabled && relType !== 'self' && permissionsJson?.enrollmentAccessConfirmed !== true) {
        const [active] = await db.execute(
          `SELECT guardian_user_id FROM client_guardians WHERE client_id = ? AND access_enabled = 1 AND guardian_user_id <> ? ${hasRelationshipType ? "AND relationship_type <> 'self'" : ''}`, [cid, uid]);
        if (active.length >= 2) throw Object.assign(new Error('This account already has two guardians with access. Additional people can receive guardian-authorized session reminders.'), { status: 409 });
      }
    if (hasRelationshipType) {
      await db.execute(
        `INSERT INTO client_guardians
          (client_id, guardian_user_id, relationship_type, relationship_title, access_enabled, permissions_json, created_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           relationship_type = VALUES(relationship_type),
           relationship_title = VALUES(relationship_title),
           access_enabled = VALUES(access_enabled),
           permissions_json = VALUES(permissions_json)`,
        [cid, uid, relType, title, enabled, pj, createdBy]
      );
    } else {
      await db.execute(
        `INSERT INTO client_guardians
          (client_id, guardian_user_id, relationship_title, access_enabled, permissions_json, created_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           relationship_title = VALUES(relationship_title),
           access_enabled = VALUES(access_enabled),
           permissions_json = VALUES(permissions_json)`,
        [cid, uid, title, enabled, pj, createdBy]
      );
    }
    if (!transaction) await db.commit();
    return true;
    } catch (e) { if (!transaction) await db.rollback(); throw e; } finally { if (!transaction) db.release(); }
  }

  static async restoreIncorrectLink({ clientId, guardianUserId, actorUserId, accessMode, reason }) {
    const cid = Number(clientId), uid = Number(guardianUserId);
    if (![cid, uid, Number(actorUserId)].every(id => Number.isSafeInteger(id) && id > 0) || !String(reason || '').trim()) {
      throw Object.assign(new Error('A valid relationship, reviewer and restoration reason are required.'), { status: 400 });
    }
    const db = await pool.getConnection();
    try {
      await db.beginTransaction();
      await db.execute('SELECT id FROM clients WHERE id = ? FOR UPDATE', [cid]);
      const [[link]] = await db.execute(`SELECT relationship_type, access_enabled, permissions_json
        FROM client_guardians WHERE client_id = ? AND guardian_user_id = ? FOR UPDATE`, [cid, uid]);
      if (!link) throw Object.assign(new Error('Guardian relationship not found.'), { status: 404 });
      const current = this.parsePermissions(link.permissions_json) || {};
      if (![true, 'true'].includes(current.relationshipRevoked)) throw Object.assign(new Error('This relationship is already current. Refresh and manage its portal access.'), { status: 409 });
      const [[event]] = await db.execute(`SELECT from_value FROM client_status_history
        WHERE client_id = ? AND field_changed = 'incorrect_guardian_relationship' AND to_value = ?
        ORDER BY id DESC LIMIT 1`, [cid, String(uid)]);
      const snapshot = this.parsePermissions(event?.from_value);
      let restored = { ...current, relationshipRevoked: false };
      // Undo only the contact/privacy flags imposed by the incorrect-link action.
      // Separate consent and clinical grants are not changed.
      if (Number(snapshot?.guardianUserId) === uid && snapshot.permissions && typeof snapshot.permissions === 'object' && !Array.isArray(snapshot.permissions)) {
        for (const flag of ['noContact', 'noView']) {
          if (Object.hasOwn(snapshot.permissions, flag)) restored[flag] = snapshot.permissions[flag];
          else delete restored[flag];
        }
      }
      restored = permissionsForAccessMode(restored, accessMode);
      restored.portalAccessDecision = accessMode;
      const enabled = accessMode !== 'none';
      if (enabled) {
        const [[independent]] = await db.execute("SELECT user_id FROM client_portal_independence WHERE client_id=? AND status IN ('requested','active')", [cid]);
        if (independent && (Number(independent.user_id) !== uid || link.relationship_type !== 'self')) throw Object.assign(new Error('This client controls their own account. Review client-approved assistance permissions.'), { status: 409 });
        if (link.relationship_type !== 'self' && restored.enrollmentAccessConfirmed !== true) {
          const [active] = await db.execute("SELECT guardian_user_id FROM client_guardians WHERE client_id = ? AND access_enabled = 1 AND guardian_user_id <> ? AND relationship_type <> 'self'", [cid, uid]);
          if (active.length >= 2) throw Object.assign(new Error('This client already has two guardians with access. Restore without portal access and review the current relationships.'), { status: 409 });
        }
        restored.pendingGuardianVerification = false;
      }
      await db.execute('UPDATE client_guardians SET access_enabled = ?, permissions_json = ? WHERE client_id = ? AND guardian_user_id = ?', [enabled ? 1 : 0, JSON.stringify(restored), cid, uid]);
      await db.execute(`INSERT INTO client_status_history (client_id, changed_by_user_id, field_changed, from_value, to_value, note)
        VALUES (?, ?, 'guardian_relationship_restored', ?, ?, ?)`, [cid, actorUserId,
        JSON.stringify({guardianUserId:uid,accessEnabled:Number(link.access_enabled) === 1,permissions:current}),
        JSON.stringify({guardianUserId:uid,accessEnabled:enabled,permissions:restored}), reason]);
      await db.commit();
      return { accessEnabled: enabled };
    } catch (error) { await db.rollback(); throw error; } finally { db.release(); }
  }

  static async revokeIncorrectLink({ clientId, guardianUserId, actorUserId }) {
    const cid = Number(clientId);
    const uid = Number(guardianUserId);
    if (!cid || !uid) return false;
    const db = await pool.getConnection();
    try {
      await db.beginTransaction();
      await db.execute('SELECT id FROM clients WHERE id = ? FOR UPDATE', [cid]);
      const [[row]] = await db.execute(
        'SELECT access_enabled, permissions_json FROM client_guardians WHERE client_id = ? AND guardian_user_id = ? FOR UPDATE',
        [cid, uid]
      );
      const previous = this.parsePermissions(row?.permissions_json);
      if (row && !previous?.relationshipRevoked) {
        await db.execute(`UPDATE client_guardians SET access_enabled = 0, permissions_json = ?
          WHERE client_id = ? AND guardian_user_id = ?`,
        [JSON.stringify({ ...previous, relationshipRevoked: true, noContact: true, noView: true }), cid, uid]);
        await db.execute(`INSERT INTO client_status_history (client_id, changed_by_user_id, field_changed, from_value, to_value, note)
          VALUES (?, ?, 'incorrect_guardian_relationship', ?, ?, 'Staff marked the guardian relationship incorrect')`,
        [cid, actorUserId, JSON.stringify({ guardianUserId: uid, accessEnabled: Number(row.access_enabled) === 1, permissions: previous }), String(uid)]);
      }
      await db.commit();
      return !!row;
    } catch (error) {
      await db.rollback();
      throw error;
    } finally {
      db.release();
    }
  }

  static async listClientsForGuardian({ guardianUserId, requiredClinicalScope = null }) {
    const uid = Number(guardianUserId);
    if (!uid) return [];
    const hasRelationshipType = await this.hasRelationshipTypeColumn();
    const [rows] = await pool.execute(
      `SELECT
         c.id AS client_id,
         c.initials,
         c.full_name,
         c.date_of_birth,
         c.grade,
         c.status,
         cs.status_key AS client_status_key,
         cs.label AS client_status_label,
         c.document_status,
         c.submission_date,
         c.organization_id,
         c.agency_id,
         c.client_type,
         ${requiredClinicalScope ? `EXISTS (SELECT 1 FROM client_organization_assignments ca
           JOIN agencies school ON school.id=ca.organization_id AND school.organization_type='school' AND school.is_active=1
           WHERE ca.client_id=c.id AND ca.is_active=1) AS has_active_school,` : ''}
         c.guardian_portal_enabled,
         ${clientGuardianPortalLanguageSql} AS portal_language,
         o.name AS organization_name,
         o.organization_type AS organization_type,
         (o.is_active=1 AND COALESCE(o.is_archived,0)=0) AS organization_active,
         o.slug AS organization_slug,
         COALESCE(NULLIF(o.logo_url,''),CONCAT('/api/',NULLIF(TRIM(LEADING '/' FROM o.logo_path),''))) AS organization_logo_url,
         a.name AS agency_name,
         a.slug AS agency_slug,
         COALESCE(NULLIF(a.logo_url,''),CONCAT('/api/',NULLIF(TRIM(LEADING '/' FROM a.logo_path),''))) AS agency_logo_url,
         ${hasRelationshipType ? 'cg.relationship_type,' : "'guardian' AS relationship_type,"}
         cg.relationship_title,
         cg.permissions_json
       FROM client_guardians cg
       JOIN clients c ON c.id = cg.client_id
       LEFT JOIN client_statuses cs ON cs.id=c.client_status_id
       LEFT JOIN agencies o ON o.id = c.organization_id
       JOIN agencies a ON a.id = c.agency_id
       WHERE cg.guardian_user_id = ?
         AND cg.access_enabled = 1
         AND (c.guardian_portal_enabled = 1 ${hasRelationshipType ? "OR cg.relationship_type = 'self'" : ''})
       ORDER BY o.name, c.initials`,
      [uid]
    );
    const visible=[];
    for (const r of rows || []) {
      if (r.relationship_type !== 'self') {
        const { guardianClientPrivacy } = await import('../services/guardianClientPrivacy.service.js');
        if (await guardianClientPrivacy({ clientId: r.client_id, guardianUserId: uid })) continue;
      }
      if (requiredClinicalScope && (['clinical','mental_health','school'].includes(r.client_type) || ['school','clinical'].includes(r.organization_type) || Number(r.has_active_school))) {
        const { clinicalAccess } = await import('../services/guardianClinicalAccess.service.js');
        const access = await clinicalAccess({agencyId:r.agency_id,clientId:r.client_id,userId:uid});
        if (!access.scopes.includes(requiredClinicalScope)) continue;
      }
      const permissions=this.parsePermissions(r.permissions_json);
      if(permissions?.billingOnly){
        visible.push(Object.fromEntries(['client_id','initials','full_name','agency_id','agency_name','agency_slug','agency_logo_url','client_type','guardian_portal_enabled','portal_language','relationship_type','relationship_title'].map(key=>[key,r[key]]).concat([['permissions_json',permissions]])));
      }else visible.push({...r,permissions_json:permissions});
    }
    return visible;
  }

  static parsePermissions(raw) {
    if (!raw) return null;
    if (typeof raw === 'object') return raw;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  static isNoView(permissions) {
    const p = this.parsePermissions(permissions) || {};
    return p.noView === true || p.noViewOtherGuardian === true || p.billingOnly === true;
  }

  static async getLink({ clientId, guardianUserId }) {
    const cid = Number(clientId);
    const uid = Number(guardianUserId);
    if (!cid || !uid) return null;
    const [rows] = await pool.execute(
      `SELECT client_id, guardian_user_id, relationship_type, relationship_title, access_enabled, permissions_json
         FROM client_guardians
        WHERE client_id = ? AND guardian_user_id = ?
        LIMIT 1`,
      [cid, uid]
    );
    const row = rows?.[0];
    if (!row) return null;
    return { ...row, permissions_json: this.parsePermissions(row.permissions_json) };
  }
}

export default ClientGuardian;
