import pool from '../config/database.js';
import { get, transaction, lockPractice } from './auricwell/repository.js';
import { owningAgency } from './auricwell/sharedPatients.js';
import { staffIdentity } from './auricwell/sharedProviders.js';
import { requireFaxSupport } from './auricwell/faxPolicy.js';
import { downloadFax } from './auricwell/faxMessaging.js';
import { ensureFaxTicket } from './faxWorkflow.service.js';
import { readFax, suggestFaxFields, FAX_FIELDS } from './faxExtraction.service.js';
import { saveFaxDraft } from './faxIntake.service.js';
import DocumentEncryptionService from './documentEncryption.service.js';
import { isDemographicsEncryptionConfigured } from './demographicsImport.service.js';
import { isGuardianIntakeEncryptionConfigured } from './guardianIntakeEncryption.service.js';

const fail = (status, message) => Object.assign(new Error(message), { status, safe: true });
export async function prepareReceivedFaxIntake(ctx, faxId, organizationId, userId) {
  try {
    requireFaxSupport(ctx);
    const identity = await staffIdentity(ctx, ctx.accountId, pool);
    if (!identity?.active || identity.userId !== Number(userId)) throw fail(403, 'An active linked staff identity is required.');
    const agencyId = await owningAgency(ctx, pool);
    const orgId = Number(organizationId);
    if (!Number.isSafeInteger(orgId) || orgId <= 0) throw fail(400, 'Select an organization.');
    const [[org]] = await pool.execute(`SELECT a.id FROM agencies a WHERE a.id=? AND
      (a.id=? OR EXISTS (SELECT 1 FROM organization_affiliations oa WHERE oa.organization_id=a.id AND oa.agency_id=? AND oa.is_active=TRUE))`, [orgId, agencyId, agencyId]);
    if (!org) throw fail(400, 'Choose an organization affiliated with this agency.');
    if (!DocumentEncryptionService.isConfigured() || !isDemographicsEncryptionConfigured() || !isGuardianIntakeEncryptionConfigured())
      throw fail(503, 'Fax intake encryption must be configured before reviewing.');
    // This also lets staff bring an older receipt into the ticket workflow explicitly.
    const record = await transaction(async db => {
      await lockPractice(ctx, db);
      const fax = await get(ctx, 'fax', faxId, db, true);
      if (fax.data.direction !== 'received') throw fail(400, 'Only received faxes can create clients.');
      if (fax.data.clientId) throw fail(409, 'This fax already has a client. Open that client to continue assignment.');
      return ensureFaxTicket(ctx, fax, db);
    });
    const document = await downloadFax(ctx, faxId);
    const buffer = Buffer.from(document.base64, 'base64');
    const { mimeType, pages } = await readFax(buffer);
    let candidates = [], warning = null;
    try { candidates = await suggestFaxFields(pages); }
    catch (error) {
      if (error.safe && /multiple clients/i.test(error.message)) throw error;
      warning = 'Automatic suggestions are unavailable. Map the extracted text manually or retry.';
    }
    const draftId = await saveFaxDraft({ buffer, mimeType, pages, candidates, agencyId, organizationId: orgId, userId,
      source: { practiceId: ctx.practiceId, faxId, accountId: ctx.accountId } });
    return { draftId, agencyId, ticketId: record.data.supportTicketId, candidates, fields: FAX_FIELDS,
      pages: pages.map(({ page, text }) => ({ page, text })), warning, original: { base64: document.base64, mimeType } };
  } catch (error) {
    if (error.safe) throw error;
    if ([403,404].includes(error.status)) throw fail(error.status, 'This received fax is not accessible.');
    throw fail(503, 'Received fax review is unavailable. Check fax storage, OCR, encryption and migration 1843.');
  }
}
