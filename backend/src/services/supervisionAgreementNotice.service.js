import pool from '../config/database.js';

// Serialize on the agreement to produce at most one durable notice per signer.
// Reading/clearing a notice never completes an agreement or supplies a signature.
export async function notifyPendingAgreementSigners(agreementId, connection = null) {
  const db = connection || await pool.getConnection();
  try {
    if (!connection) await db.beginTransaction();
    const [[agreement]] = await db.execute('SELECT * FROM supervision_agreements WHERE id=? FOR UPDATE',[agreementId]);
    if (agreement && !agreement.revoked_at) {
      const [[current]] = await db.execute(`SELECT id FROM supervisor_assignments WHERE id=? AND supervisor_id=?
        AND supervisee_id=? AND agency_id=? FOR UPDATE`,[agreement.assignment_id,agreement.supervisor_user_id,agreement.supervisee_user_id,agreement.agency_id]);
      if (current) for (const role of ['supervisor','supervisee']) {
        if (agreement[role+'_signed_at']) {
          await db.execute("UPDATE notifications SET is_resolved=TRUE,resolved_at=UTC_TIMESTAMP() WHERE type='supervision_agreement_signature_required' AND related_entity_type='supervision_agreement' AND related_entity_id=? AND user_id=? AND agency_id=? AND is_resolved=FALSE",[agreement.id,agreement[role+'_user_id'],agreement.agency_id]);
          continue;
        }
        const userId=agreement[role+'_user_id'];
        const [[member]] = await db.execute(`SELECT u.id FROM users u JOIN user_agencies ua ON ua.user_id=u.id
          WHERE u.id=? AND ua.agency_id=? AND u.is_active=1 AND COALESCE(u.is_archived,0)=0 AND COALESCE(ua.is_active,1)=1`,[userId,agreement.agency_id]);
        if (!member) continue;
        const [[existing]] = await db.execute(`SELECT id FROM notifications WHERE type='supervision_agreement_signature_required'
          AND related_entity_type='supervision_agreement' AND related_entity_id=? AND user_id=? AND agency_id=? LIMIT 1`,[agreement.id,userId,agreement.agency_id]);
        if (existing) continue;
        await db.execute(`INSERT INTO notifications(type,severity,title,message,user_id,agency_id,related_entity_type,related_entity_id,actor_user_id,actor_source)
          VALUES ('supervision_agreement_signature_required','info','Supervision agreement needs your signature',?,?,?,'supervision_agreement',?,NULL,'system')`,
          [`Review and sign supervision agreement #${agreement.id} in Plotline. Your individual signature is required.`,userId,agreement.agency_id,agreement.id]);
      }
    }
    if (!connection) await db.commit();
  } catch (error) { if (!connection) await db.rollback(); throw error; }
  finally { if (!connection) db.release(); }
}
