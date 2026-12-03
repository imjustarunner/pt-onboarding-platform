import { createHash } from 'node:crypto';
import pool from '../config/database.js';
import { assertNotifyreAgencyCampaign } from '../utils/smsCarrierPolicy.js';
import { validateSmsRegistration } from '../utils/smsCompliancePolicy.js';
import {
  VERBAL_CLIENT_TEXT_CONSENT_VERSION,
  verbalClientTextDisclosure,
  verbalReminderProgramReady
} from '../utils/staffVerbalReminderConsent.js';

function conflict(message) {
  return Object.assign(new Error(message), { status: 409 });
}

const jsonObject = value => typeof value === 'string' ? JSON.parse(value) : value;

async function campaignApproval(db, agencyId, lock = false) {
  const forUpdate = lock ? ' FOR UPDATE' : '';
  const [[agency]] = await db.execute(
    `SELECT id, name, official_name, feature_flags FROM agencies WHERE id = ?${forUpdate}`, [agencyId]
  );
  if (!agency) throw Object.assign(new Error('Agency not found.'), { status: 404 });
  const flags = jsonObject(agency.feature_flags) || {};
  const reminderId = Number(flags.smsReminderNumberId);
  const providerId = Number(flags.smsSharedCareNumberId);
  if (![reminderId, providerId].every(id => Number.isSafeInteger(id) && id > 0) || reminderId === providerId) {
    throw conflict('Configure separate appointment reminder and provider texting numbers for this agency first.');
  }

  const [rows] = await db.execute(
    `SELECT n.id, n.phone_number, n.number_purpose, n.status, r.campaign_id, r.registration_json
     FROM twilio_numbers n JOIN sms_sender_registrations r ON r.number_id = n.id
     WHERE n.agency_id = ? AND n.is_active = TRUE AND n.status <> 'released' AND n.id IN (?, ?)
     ORDER BY n.id${forUpdate}`, [agencyId, reminderId, providerId]
  );
  const reminder = rows.find(row => Number(row.id) === reminderId);
  const provider = rows.find(row => Number(row.id) === providerId);
  if (!reminder || !provider || provider.number_purpose !== 'clinical_care' || provider.status !== 'active'
      || !reminder.phone_number || !provider.phone_number || reminder.phone_number === provider.phone_number) {
    throw conflict('Both sending numbers must be active, registered, and assigned to this agency.');
  }

  const version = VERBAL_CLIENT_TEXT_CONSENT_VERSION;
  const entries = [{ row: reminder, purpose: 'reminders' }, { row: provider, purpose: 'care' }].map(({ row, purpose }) => {
    const registration = jsonObject(row.registration_json);
    if (validateSmsRegistration(registration).length || registration.interviewOnly
        || !registration.purposes.includes(purpose) || registration.campaignId !== row.campaign_id) {
      throw conflict('Verify the carrier registration, number linking, and approved purposes for both numbers first.');
    }
    assertNotifyreAgencyCampaign(registration, agencyId);
    return { numberId: Number(row.id), phoneNumber: row.phone_number, purpose, registration };
  });
  const [reminderEntry, providerEntry] = entries;
  const disclosure = verbalClientTextDisclosure(agency, reminderEntry.registration);
  if (verbalClientTextDisclosure(agency, providerEntry.registration) !== disclosure) {
    throw conflict('The two numbers must use the same agency disclosure and policy links.');
  }
  const { campaignId, brandId } = reminderEntry.registration;
  const numbers = entries.map(({ numberId, phoneNumber, purpose }) => ({ numberId, phoneNumber, purpose }));
  const revision = createHash('sha256').update(JSON.stringify([agencyId, brandId, campaignId, version, numbers, disclosure])).digest('hex');
  const approved = entries.every(({ registration, purpose }) => verbalReminderProgramReady(registration, purpose, version));
  return { entries, review: { campaignId, version, numbers, disclosure, revision, approved } };
}

export async function getSmsVerbalCampaignApproval(agencyId, database = pool) {
  const { review } = await campaignApproval(database, agencyId);
  return review;
}

export async function recordSmsVerbalCampaignApproval({ agencyId, actorUserId, revision, verified }, database = pool) {
  if (verified !== true || typeof revision !== 'string' || !revision || !Number.isSafeInteger(actorUserId) || actorUserId <= 0) {
    throw Object.assign(new Error('Review the current campaign disclosure and confirm the carrier approved it.'), { status: 400 });
  }
  const connection = await database.getConnection();
  try {
    await connection.beginTransaction();
    const { entries, review } = await campaignApproval(connection, agencyId, true);
    if (review.revision !== revision) {
      throw conflict('The campaign details changed. Reload and review them before recording approval.');
    }
    if (!review.approved) {
      for (const { numberId, registration } of entries) {
        await connection.execute(
          'UPDATE sms_sender_registrations SET registration_json = ?, updated_by_user_id = ? WHERE number_id = ?',
          [JSON.stringify({
            ...registration, verbalClientTextConsentApproved: true, verbalClientTextConsentVersion: review.version
          }), actorUserId, numberId]
        );
      }
      await connection.execute(
        `INSERT INTO user_activity_log (action_type, user_id, agency_id, metadata)
         VALUES ('sms_combined_verbal_approval_recorded', ?, ?, ?)`,
        [actorUserId, agencyId, JSON.stringify({
          campaignId: review.campaignId, version: review.version, revision: review.revision,
          numberIds: review.numbers.map(number => number.numberId)
        })]
      );
    }
    await connection.commit();
    return { ...review, approved: true };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
