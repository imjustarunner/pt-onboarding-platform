// An unsigned note may already have a provisional claim. Preserve its lines and
// payload as history, retire that draft, and let normal billing rebuild it from
// the corrected signed encounter. Never alter a transmitted or held claim.
export async function editableUnsignedClaims(db, sessionId) {
  const [claims] = await db.execute('SELECT * FROM clinical_claims WHERE clinical_session_id=? AND COALESCE(is_deleted,0)=0 ORDER BY id FOR UPDATE', [sessionId]);
  for (const claim of claims) {
    const draft = ['draft', 'ready'].includes(String(claim.claim_lifecycle || '').toLowerCase())
      && ['PENDING', 'DRAFT', 'READY'].includes(String(claim.claim_status || '').toUpperCase());
    const [events] = await db.execute('SELECT id FROM claimmd_claim_events WHERE clinical_claim_id=? LIMIT 1 FOR UPDATE', [claim.id]);
    const [changes] = await db.execute("SELECT id FROM clinical_claim_change_requests WHERE clinical_session_id=? AND status IN ('pending','reconciliation_required') LIMIT 1 FOR UPDATE", [sessionId]);
    if (!draft || claim.claimmd_submitted_at || claim.claimmd_claim_id || claim.claimmd_connection_id || Number(claim.is_legal_hold) === 1 || events.length || changes.length) {
      throw Object.assign(new Error('This encounter has a submitted, held, or reviewed claim. Billing must reconcile it before its service or treatment time changes.'), {status:409, code:'CLINICAL_CLAIM_CORRECTION_REQUIRED'});
    }
  }
  return claims;
}
export async function retireUnsignedClaims(db, claims, actorUserId, reason) {
  for (const claim of claims) {
    await db.execute(`UPDATE clinical_claims SET is_deleted=1,deleted_at=UTC_TIMESTAMP(),deleted_by_user_id=?,
      metadata_json=JSON_SET(COALESCE(metadata_json,JSON_OBJECT()),'$.unsignedEncounterCorrection',CAST(? AS JSON)),updated_at=CURRENT_TIMESTAMP WHERE id=?`,
    [actorUserId, JSON.stringify({ reason, actorUserId, priorLifecycle:claim.claim_lifecycle, rebuildRequired:true }), claim.id]);
  }
}
