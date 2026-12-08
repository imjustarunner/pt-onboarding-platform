import { previouslyTransmitted } from './claimServiceChanges.service.js';
import { getApprovedClinicalContext } from './clinicalNoteVersionBilling.service.js';
import { parseObject } from './supervisedBillingPolicy.service.js';
import { priceNewClaimLines } from './newClaimFees.service.js';
import { approvedH0004Units } from './h0004ClaimUnits.service.js';
import pool from '../config/database.js';

export async function attachH0004({ agencyId, sessionId, noteId, claimId }, source) {
  const db = await source.getConnection();
  try {
    await db.beginTransaction();
    const [[session]] = await db.execute('SELECT * FROM clinical_sessions WHERE agency_id=? AND id=? FOR UPDATE', [agencyId, sessionId]);
    const [[claim]] = await db.execute('SELECT * FROM clinical_claims WHERE agency_id=? AND id=? AND clinical_session_id=? AND is_deleted=0 FOR UPDATE', [agencyId, claimId, sessionId]);
    if (!claim || previouslyTransmitted(claim) || claim.clinical_note_id || Number(claim.billing_revision) !== 0 || parseObject(claim.metadata_json).createdVia !== 'sessionClaimWindow') {
      await db.rollback();
      return { attached: false, reason: 'Existing claim requires billing review.' };
    }
    const [[attempt]] = await db.execute("SELECT id FROM claimmd_claim_events WHERE agency_id=? AND clinical_claim_id=? AND event_type='approved_submission' LIMIT 1", [agencyId, claimId]);
    const [lines] = await db.execute('SELECT * FROM clinical_claim_lines WHERE clinical_claim_id=? FOR UPDATE', [claimId]);
    const [line] = lines;
    if (attempt || lines.length !== 1 || line.procedure_code !== 'H0004' || line.clinical_note_id || Number(line.charge_cents) !== 0 || ![0,1].includes(Number(line.units))) {
      await db.rollback();
      return { attached: false, reason: 'Review the existing claim line or transmission history.' };
    }
    const [[note]] = await db.execute('SELECT * FROM clinical_notes WHERE id=? AND agency_id=? AND clinical_session_id=? AND client_id=? AND provider_signed_at IS NOT NULL AND is_deleted=0', [noteId, agencyId, sessionId, claim.client_id]);
    if (!note || !session) throw new Error('H0004 signed encounter is unavailable.');
    const approved = await getApprovedClinicalContext({ note, session }, db);
    const metadata = parseObject(approved.note.metadata_json);
    let reason = null;
    let priced;
    try {
      if ((metadata.serviceCode || approved.session.service_code) !== 'H0004') throw Object.assign(new Error('Review the service code on the approved encounter.'), { code: 'H0004_UNITS_REVIEW' });
      const { units, minutes } = await approvedH0004Units(agencyId, metadata);
      [priced] = await priceNewClaimLines({ lines: [{ procedureCode: 'H0004', units, modifiers: metadata.modifiers }], agencyId,
        payerId: claim.destination_payer_id, providerUserId: approved.session.rendering_provider_user_id || approved.session.provider_user_id,
        dateOfService: claim.date_of_service, durationMinutes: minutes });
      const locId = approved.session.service_location_id;
      if (locId && !metadata.modifiers?.length) {
        const [[loc]] = await pool.execute('SELECT default_modifiers FROM agency_service_locations WHERE id=? AND agency_id=?', [locId, agencyId]);
        const defaults = String(loc?.default_modifiers || '').split(/[,\s]+/).filter(code => /^[A-Z0-9]{2}$/.test(code));
        priced.modifiers = [...new Set([...priced.modifiers, ...defaults])].slice(0,4);
      }
      if (!priced.chargeCents) reason = 'Review the H0004 fee for this service date.';
    } catch (error) {
      if (error.code !== 'H0004_UNITS_REVIEW') throw error;
      reason = error.message;
    }
    await db.execute('UPDATE clinical_claim_lines SET clinical_note_id=?,units=?,charge_cents=?,modifiers_json=? WHERE id=?', [noteId, priced?.units || 0, priced?.chargeCents || 0, JSON.stringify(priced?.modifiers || []), line.id]);
    await db.execute('UPDATE clinical_claim_sessions SET clinical_note_id=?, include_on_submit=? WHERE agency_id=? AND clinical_claim_id=? AND clinical_session_id=?', [noteId, reason ? 0 : 1, agencyId, claimId, sessionId]);
    await db.execute("UPDATE clinical_claims SET clinical_note_id=?, claim_lifecycle=?, amount_cents=?, billing_revision=billing_revision+1, metadata_json=JSON_SET(JSON_REMOVE(metadata_json,'$.awaitingSignedH0004'),'$.h0004ReviewReason',?) WHERE agency_id=? AND id=?", [noteId, reason ? 'draft' : 'ready', priced?.chargeCents || 0, reason, agencyId, claimId]);
    await db.commit();
    return { attached: true, claimId, reason };
  } catch (error) { await db.rollback(); throw error; }
  finally { db.release(); }
}
