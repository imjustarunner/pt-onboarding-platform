import { isNonBillableDocument } from './supervisedBillingPolicy.service.js';
import { attachClaimReferences } from './clinicalClaimReferences.service.js';
import clinicalPool from '../config/clinicalDatabase.js';
import { resolveClaimProviders } from './resolveClaimProviders.service.js';
import { resolveClaimMdBillingProfile } from './claimMdBillingProfile.service.js';

/** Current configuration for financial users. A signed claim retains its own identifiers. */
export async function readNoteClaimConfiguration({agencyId, sessionId, session, dateOfService}, {
  providers = resolveClaimProviders, office = resolveClaimMdBillingProfile
} = {}) {
  const providerId = session.rendering_provider_user_id || session.provider_user_id;
  const [provider, profile] = await Promise.allSettled([
    providerId && dateOfService ? providers({agencyId, renderingProviderUserId:providerId, serviceCode:session.service_code, dateOfService}) : null,
    office(agencyId, sessionId, {required:false, requireComplete:false})
  ]);
  const providerResult = provider.status === 'fulfilled' ? provider.value : null;
  return {
    billingNpi:profile.status === 'fulfilled' ? profile.value?.billingNpi || null : null,
    renderingNpi:providerResult?.renderingNpi || null
  };
}

// A session can contain more than one signed note. Only use a session-only
// claim for this note when there is no competing signed clinical document.
export async function readNoteClaimRecord(note, db=clinicalPool) {
  const columns = 'c.id,c.agency_id,c.claim_number,c.place_of_service,c.claim_lifecycle AS claim_status,c.billing_npi,c.rendering_npi,c.payer_sequence';
  const scope = "c.agency_id=? AND c.client_id=? AND c.is_deleted=0 AND LOWER(COALESCE(c.claim_lifecycle,'')) NOT IN ('void','cancelled','canceled')";
  const noOther = `NOT EXISTS(SELECT 1 FROM clinical_notes other WHERE other.agency_id=c.agency_id AND other.client_id=c.client_id
    AND other.clinical_session_id=? AND other.is_deleted=0 AND other.provider_signed_at IS NOT NULL AND other.id<>?)`;
  const sid=note.clinical_session_id || null;
  const serviceFallback = Boolean(note.provider_signed_at && !isNonBillableDocument(note) && (note.is_billable == null || Number(note.is_billable) === 1));
  const [direct] = await db.execute(`SELECT ${columns}, CASE WHEN c.clinical_note_id=? THEN 1 ELSE 3 END AS link_rank
    FROM clinical_claims c WHERE ${scope} AND
      ((c.clinical_note_id=? AND (c.clinical_session_id IS NULL OR c.clinical_session_id <=> ?))
       OR (c.clinical_note_id IS NULL AND ?=1 AND c.clinical_session_id=? AND ${noOther}))`,
    [note.id,note.agency_id,note.client_id,note.id,sid,Number(serviceFallback),sid,sid,note.id]);
  let candidates=direct;
  if (sid) {
    try {
      const [grouped]=await db.execute(`SELECT ${columns}, CASE WHEN link.clinical_note_id=? THEN 2 ELSE 3 END AS link_rank
        FROM clinical_claim_sessions link JOIN clinical_claims c ON c.id=link.clinical_claim_id AND c.agency_id=link.agency_id
        WHERE ${scope} AND link.clinical_session_id=? AND (link.clinical_note_id=? OR (link.clinical_note_id IS NULL AND ?=1 AND ${noOther}))`,
        [note.id,note.agency_id,note.client_id,sid,note.id,Number(serviceFallback),sid,note.id]);
      candidates=direct.concat(grouped);
    } catch (error) {
      if (error.code!=='ER_NO_SUCH_TABLE' || !String(error.message).includes('clinical_claim_sessions') || !direct.some(r=>Number(r.link_rank)===1)) throw error;
    }
  }
  if (!candidates.length) return null;
  candidates.sort((a,b)=>Number(a.link_rank)-Number(b.link_rank) || Number(a.payer_sequence || 1)-Number(b.payer_sequence || 1));
  const first=candidates[0];
  if (candidates.some(c=>Number(c.id)!==Number(first.id) && Number(c.link_rank)===Number(first.link_rank) && Number(c.payer_sequence || 1)===Number(first.payer_sequence || 1))) {
    return {ambiguous:true};
  }
  const [claim] = await attachClaimReferences([first],db);
  return claim;
}
