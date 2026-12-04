import { randomUUID } from 'node:crypto';
import clinicalPool from '../config/clinicalDatabase.js';
import ClinicalEligibilityService from '../services/clinicalEligibility.service.js';
import { isUnsentClaimForBatch, selectedClaimIds } from '../services/claimBatchPolicy.js';
import { assertOriginalTransmissionAllowed } from '../services/claimServiceChanges.service.js';
import { loadClaimFamily, claimRecordId } from '../services/claimFamily.service.js';
import { recordClaimEvent } from '../services/claimMdWorkflow.service.js';
import { readClientInsurance } from '../services/clientInsurance.service.js';
import { applyBillingClaimOverrides } from '../services/applyBillingClaimOverrides.service.js';
import { prepareClaimReview } from './claimMdWorkflow.controller.js';

const fail = (status, message) => Object.assign(new Error(message), { status });

export function appendClaimModifier(line, modifier) {
  let before;
  try { before = typeof line.modifiers_json === 'string' ? JSON.parse(line.modifiers_json) : line.modifiers_json; }
  catch { throw fail(409, 'A selected service line has unreadable modifiers. Open the claim for review.'); }
  before ||= [];
  if (!Array.isArray(before) || before.some(code => typeof code !== 'string' || !/^[A-Z0-9]{2}$/i.test(code))) {
    throw fail(409, 'A selected service line has invalid modifiers. Open the claim for review.');
  }
  if (before.some(code => code.toUpperCase() === modifier)) return before;
  if (before.length >= 4) throw fail(409, 'A selected service line already has four modifiers.');
  return [...before, modifier];
}

async function modifierOverrides(claim) {
  const insurance = await readClientInsurance(claim.client_id, claim.agency_id);
  const payer = Number(claim.payer_sequence || 1) === 2 ? insurance?.secondary : insurance?.primary;
  const overrides = await applyBillingClaimOverrides({ agencyId: claim.agency_id, claimId: claim.id,
    clientId: claim.client_id, payerId: payer?.payerId || claim.destination_payer_id,
    planType: payer?.planType, dateOfService: claim.date_of_service });
  return overrides.applied;
}

export function createBulkClaimModifiers({
  pool = clinicalPool, authorize = ClinicalEligibilityService.ensureAgencyAccess,
  assertUnsent = assertOriginalTransmissionAllowed, family = loadClaimFamily,
  record = recordClaimEvent, prepare = prepareClaimReview, getOverrides = modifierOverrides
} = {}) {
  return async function updateClaimModifiers(req, res, next) {
    try {
      const agencyId = Number(req.body?.agencyId);
      const items = req.body?.claims;
      const reason = String(req.body?.reason || '').trim();
      const mode = req.body?.mode;
      const modifier = mode === 'colorado_medicaid_u9' ? 'U9' : String(req.body?.modifier || '').trim().toUpperCase();
      if (!Number.isSafeInteger(agencyId) || agencyId < 1 || !['manual','colorado_medicaid_u9'].includes(mode)
          || !/^[A-Z0-9]{2}$/.test(modifier) || reason.length < 10 || reason.length > 1000 || req.body.attested !== true) {
        throw fail(400, 'Choose a modifier, confirm payer applicability, and enter a reason of 10–1000 characters.');
      }
      selectedClaimIds(items?.map?.(item => item?.claimId));
      if (items.some(item => !Number.isSafeInteger(item.revision) || item.revision < 0
          || !Array.isArray(item.lineNumbers) || !item.lineNumbers.length || item.lineNumbers.length > 50
          || new Set(item.lineNumbers).size !== item.lineNumbers.length
          || item.lineNumbers.some(number => !Number.isSafeInteger(number) || number < 1))) {
        throw fail(400, 'Select distinct service lines from the current version of each claim.');
      }
      await authorize({ reqUser: req.user, agencyId });
      const updated = [], held = [];
      for (const item of items) {
        let db;
        try {
          db = await pool.getConnection();
          await db.beginTransaction();
          const [[claim]] = await db.execute(
            'SELECT * FROM clinical_claims WHERE id=? AND agency_id=? AND is_deleted=0 FOR UPDATE', [item.claimId, agencyId]
          );
          const priorRevision = Number(claim?.billing_revision ?? 0);
          if (!claim || !isUnsentClaimForBatch(claim) || priorRevision !== item.revision) {
            throw fail(409, 'This claim changed or is no longer editable. Reload it before continuing.');
          }
          await assertUnsent(claim, db);
          if (claimRecordId((await family(agencyId, item.claimId, db)).current) !== item.claimId) {
            throw fail(409, 'A newer submission attempt exists. Open that claim instead.');
          }
          let overrides;
          if (mode === 'colorado_medicaid_u9') {
            const checked = await prepare(agencyId, item.claimId);
            if (!checked.contentReviewPolicy?.coloradoMedicaidOversightU9
                || !['prelicensed','unlicensed'].includes(checked.supervision?.serviceProvider?.profileLicenseStatus)) {
              throw fail(409, 'The saved payer and provider records do not verify Colorado Medicaid rendering-provider oversight for this claim.');
            }
            overrides = checked.appliedOverrides;
          } else {
            overrides = await getOverrides(claim);
          }
          const [lines] = await db.execute(
            'SELECT id,line_number,procedure_code,charge_cents,modifiers_json FROM clinical_claim_lines WHERE clinical_claim_id=? ORDER BY line_number FOR UPDATE', [item.claimId]
          );
          const chosen = lines.filter(line => item.lineNumbers.includes(Number(line.line_number)));
          if (chosen.length !== item.lineNumbers.length) throw fail(409, 'A selected service line changed. Reload the claim.');
          const after = chosen.map(line => {
            const override = (overrides || []).find(rule => rule.field === 'modifiers'
              && (!rule.serviceCode || String(rule.serviceCode).toUpperCase() === String(line.procedure_code).toUpperCase()));
            if (override) throw fail(409, 'A billing override controls modifiers on a selected line. Review that rule before updating the claim.');
            return { ...line, modifiers: appendClaimModifier(line, modifier) };
          });
          const changed = after.filter((line, index) => {
            const saved = typeof chosen[index].modifiers_json === 'string' ? JSON.parse(chosen[index].modifiers_json) : chosen[index].modifiers_json;
            return line.modifiers.length !== (saved?.length || 0);
          });
          for (const line of changed) {
            await db.execute('UPDATE clinical_claim_lines SET modifiers_json=? WHERE id=? AND clinical_claim_id=?',
              [JSON.stringify(line.modifiers), line.id, item.claimId]);
          }
          if (changed.length) {
            await db.execute('UPDATE clinical_claims SET billing_revision=COALESCE(billing_revision,0)+1 WHERE id=? AND agency_id=?', [item.claimId, agencyId]);
            await record({ agencyId, claimId: item.claimId, connectionId: `agency:${agencyId}`, eventKey: `modifier:${randomUUID()}`,
              eventType: 'correction', actorUserId: req.user.id, payload: { reason, modifier, workflow: mode,
                before: { lines: chosen }, after: { lines: after.map(({modifiers_json,...line})=>line) } } }, db);
          }
          await db.commit();
          updated.push({ claimId: item.claimId, changedLines: changed.length });
        } catch (error) {
          if (db) await db.rollback();
          held.push({ claimId: item.claimId, message: [400,403,404,409,422].includes(error.status)
            ? error.message : 'The modifier update could not be verified. Check claim history before retrying.' });
        } finally { db?.release(); }
      }
      res.json({ updated, held });
    } catch (error) { next(error); }
  };
}
export const updateClaimModifiers = createBulkClaimModifiers();
