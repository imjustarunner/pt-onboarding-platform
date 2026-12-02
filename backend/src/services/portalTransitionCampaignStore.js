import pool from '../config/database.js';
import {TRANSITION_ACTOR,TRANSITION_BATCH_SIZE,transitionCandidateAllowed,transitionHash} from './portalTransitionCampaignPolicy.js';

// Only the progress marker is read; imported medical records are not inspected.
// Account presence is expressed as booleans, never as credential material.
export async function transitionCandidates(db=pool, userId=null) {
  const [rows] = await db.execute(`SELECT u.id AS guardian_user_id,u.email,u.first_name,
      COALESCE(NULLIF(u.phone_number,''),NULLIF(u.personal_phone,''),NULLIF(u.work_phone,'')) AS phone,
      c.id AS client_id,c.agency_id,c.organization_id,a.name AS agency_name,
      COALESCE(NULLIF(a.slug,''),a.portal_url) AS agency_slug,
      cg.access_enabled,cg.permissions_json,cg.relationship_type,
      (NULLIF(u.password_hash,'') IS NOT NULL AND NULLIF(u.temporary_password_hash,'') IS NULL) AS has_password,
      EXISTS (SELECT 1 FROM user_activity_log l WHERE l.user_id=u.id AND l.action_type='login') AS has_signed_in,
      EXISTS (SELECT 1 FROM users other WHERE other.id<>u.id AND LOWER(TRIM(other.email))=LOWER(TRIM(u.email))) AS ambiguous_email,
      (EXISTS (SELECT 1 FROM family_portal_migration_deliveries d WHERE d.guardian_user_id=u.id AND d.status IN ('sent','sending','unknown'))
       OR EXISTS (SELECT 1 FROM user_communications uc WHERE uc.user_id=u.id AND uc.template_type='portal_migration_invite'
          AND (uc.sent_at IS NOT NULL OR uc.external_message_id IS NOT NULL OR uc.delivery_status='pending'))) AS previous_invite,
      (SELECT MIN(ap.start_at) FROM appointment_participants p JOIN appointments ap ON ap.id=p.appointment_id
       WHERE p.client_id=c.id AND p.role='client' AND (ap.agency_id=c.agency_id OR ap.parent_agency_id=c.agency_id)
         AND ap.start_at>UTC_TIMESTAMP() AND LOWER(ap.status) IN ('confirmed','scheduled','client_confirmed')) AS next_appointment
    FROM client_guardians cg JOIN users u ON u.id=cg.guardian_user_id
    JOIN clients c ON c.id=cg.client_id JOIN agencies a ON a.id=c.agency_id
    JOIN client_statuses cs ON cs.id=c.client_status_id AND cs.agency_id=c.agency_id AND cs.is_active=1
    WHERE a.is_active=1 AND COALESCE(a.is_archived,0)=0 AND a.organization_type='agency'
      AND LOWER(COALESCE(NULLIF(a.slug,''),a.portal_url)) IN ('itsco','nlu','nextlevelup','nextleveluplcc','next-level-up')
      AND u.is_active=1 AND COALESCE(u.is_archived,0)=0 AND COALESCE(u.is_demo,0)=0 AND u.terminated_at IS NULL
      AND (u.status_expires_at IS NULL OR u.status_expires_at>UTC_TIMESTAMP())
      AND UPPER(u.status) IN ('ACTIVE','PENDING','PENDING_SETUP','INVITED')
      AND u.role IN ('client','client_guardian','guardian') AND cg.access_enabled=1
      AND c.status='ACTIVE' AND c.compliance_archived_at IS NULL AND COALESCE(c.is_demo,0)=0
      AND LOWER(cs.status_key) IN ('current','being_seen')
      AND JSON_UNQUOTE(JSON_EXTRACT(c.onboarding_docs_json,'$.recordsImport.status'))='complete'
      AND NOT EXISTS (SELECT 1 FROM client_portal_independence i WHERE i.client_id=c.id AND i.status='active'
          AND i.user_id<>u.id AND cg.relationship_type<>'self')
      ${userId ? 'AND u.id=?' : ''}
    HAVING next_appointment IS NOT NULL
    ORDER BY next_appointment,c.agency_id,c.id,u.id`,userId ? [userId] : []);
  return rows.filter(transitionCandidateAllowed);
}

export function transitionStore(db,approvalReference) {
  return {
    async discover() {
      const rows = await transitionCandidates(db);
      const seen = new Set();
      for (const row of rows) {
        if (seen.has(Number(row.guardian_user_id))) continue;
        seen.add(Number(row.guardian_user_id));
        // A changed address never silently takes over a prior account's ledger.
        await db.execute(`INSERT INTO portal_transition_campaign_queue
          (guardian_user_id,recipient_hash,agency_id,client_id,approval_reference) VALUES (?,?,?,?,?)
          ON DUPLICATE KEY UPDATE
            agency_id=IF(guardian_user_id=VALUES(guardian_user_id) AND recipient_hash=VALUES(recipient_hash)
              AND state IN ('queued','waiting','held'),VALUES(agency_id),agency_id),
            client_id=IF(guardian_user_id=VALUES(guardian_user_id) AND recipient_hash=VALUES(recipient_hash)
              AND state IN ('queued','waiting','held'),VALUES(client_id),client_id),
            state=IF(guardian_user_id=VALUES(guardian_user_id) AND recipient_hash=VALUES(recipient_hash)
              AND state='waiting','queued',state)`,
        [row.guardian_user_id,transitionHash(row.email),row.agency_id,row.client_id,approvalReference]);
      }
      return seen.size;
    },
    async openWindow(key) {
      await db.execute(`INSERT IGNORE INTO portal_transition_campaign_windows (window_key,cutoff_id,approval_reference)
        SELECT ?,COALESCE(MAX(id),0),? FROM portal_transition_campaign_queue`,[key,approvalReference]);
      const [[row]] = await db.execute('SELECT * FROM portal_transition_campaign_windows WHERE window_key=?',[key]);
      return row;
    },
    async claimNext(key) {
      await db.beginTransaction();
      try {
        const [[window]] = await db.execute('SELECT * FROM portal_transition_campaign_windows WHERE window_key=? FOR UPDATE',[key]);
        if (!window || window.completed_at || Number(window.attempts)>=TRANSITION_BATCH_SIZE) {await db.commit();return null;}
        const [[item]] = await db.execute(`SELECT * FROM portal_transition_campaign_queue
          WHERE state IN ('queued','held') AND id<=? AND (last_window IS NULL OR last_window<>?)
          ORDER BY attempted_at,id LIMIT 1 FOR UPDATE`,[window.cutoff_id,key]);
        if (!item) {await db.commit();return null;}
        await db.execute(`UPDATE portal_transition_campaign_windows SET attempts=attempts+1 WHERE window_key=?`,[key]);
        await db.execute(`UPDATE portal_transition_campaign_queue SET state='sending',last_window=?,attempted_at=UTC_TIMESTAMP(6),
          reason=NULL,approval_reference=? WHERE id=?`,[key,approvalReference,item.id]);
        await db.execute(`INSERT INTO user_activity_log (action_type,user_id,agency_id,metadata)
          VALUES ('portal_transition_campaign_attempt',NULL,?,?)`,[item.agency_id,JSON.stringify({actor:{kind:'automation',source:TRANSITION_ACTOR},
          approvalReference,queueId:item.id,window:key})]);
        await db.commit();
        return {...item,state:'sending',last_window:key,approval_reference:approvalReference};
      } catch(error) {await db.rollback();throw error;}
    },
    async finish(item,state,reason,result={}) {
      await db.execute(`UPDATE portal_transition_campaign_queue SET state=?,reason=?,
        communication_id=COALESCE(?,communication_id),external_message_id=COALESCE(?,external_message_id),
        sent_at=IF(?='sent',UTC_TIMESTAMP(6),sent_at) WHERE id=? AND state='sending' AND last_window=?`,
      [state,String(reason||'').slice(0,120)||null,result?.communicationId||null,result?.id||null,state,item.id,item.last_window]);
    },
    async completeWindow(key) {
      await db.execute('UPDATE portal_transition_campaign_windows SET completed_at=UTC_TIMESTAMP(6) WHERE window_key=?',[key]);
    }
  };
}
