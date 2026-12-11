import {createHash} from 'node:crypto';
import { familySharingSchool } from './familySharingCatalog.js';
import Agency from '../models/Agency.model.js';
import ClientGuardian from '../models/ClientGuardian.model.js';
import { canReceiveGuardianConsentRequest, hasRecordedGuardianSigningAuthority } from './schoolRoiGuardianConsent.service.js';
import { buildSmartSchoolRoiContext } from './smartSchoolRoi.service.js';
import { buildSmartDisclosureContext } from './smartDisclosure.service.js';
import { assignSmartDisclosureToPortal } from './clientUpdate.service.js';
import { clientAccess, recipientAccess } from './safetyPlans/access.js';

const disclosureKeys = ['smart-disclosure', 'agency-roster-disclosure', 'school-city-disclosure'];

const fail = (status, message) => Object.assign(new Error(message), { status });

export async function previewFamilySmartForm(client, key, locale) {
  if (!['en', 'es'].includes(locale)) throw fail(400, 'Choose a supported form language.');
  const agency = await Agency.findById(client.agency_id);
  if (key === 'smart-school-roi') {
    const school = await familySharingSchool(client);
    if (!school) throw fail(404, 'The client has no active school affiliation in this agency.');
    const {enrollmentSchoolReleaseGuidelines}=await import('./enrollmentPacket.service.js');
    const roiGuidelines=await enrollmentSchoolReleaseGuidelines({agencyId:client.agency_id,locale});
    const context=await buildSmartSchoolRoiContext({
      link: { form_type: 'smart_school_roi', language_code: locale, organization_id: school.id },
      boundClient: { ...client, organization_id: school.id },
      organization: await Agency.findById(school.id), agency, issuedConfig:{preferredLanguageCode:locale,roiGuidelines}
    });
    const contentHash=createHash('sha256').update(JSON.stringify({locale,schoolId:school.id,roiGuidelines})).digest('hex').slice(0,40);
    return {context:{...context,contentHash}};
  }

  if (!disclosureKeys.includes(key)) throw fail(404, 'Choose a current smart form.');
  const school = key === 'school-city-disclosure' ? await familySharingSchool(client) : null;
  if (key === 'school-city-disclosure' && !school) throw fail(404, 'The client has no active school affiliation in this agency.');
  const agencyWide = key === 'agency-roster-disclosure';
  const organizationId = agencyWide ? null : school?.id || client.organization_id;
  const organization = organizationId ? await Agency.findById(organizationId) : null;
  const customMessages = agencyWide ? { disclosureAgencyRoster: true }
    : school ? { disclosureSchoolCityId: Number(school.id) } : { disclosureAssignedTeamOnly: true };
  const context = await buildSmartDisclosureContext({
    boundClient: client, agency, organization, locale,
    link: { form_type: 'smart_disclosure', language_code: locale, custom_messages: customMessages }
  });
  if (!context?.providers.length) throw fail(409, school
    ? 'No eligible providers with current disclosure information are assigned to schools in this city.'
    : agencyWide ? 'No eligible providers with current disclosure information are available in this agency.'
      : 'Assign a provider with current disclosure information before sharing this form.');
  return { context };
}

export async function assignFamilySmartForm(user, client, input) {
  await clientAccess(user, client.id, { write: true });
  const { key, locale, contentHash, recipient, authorityConfirmed, useRecordedAuthority } = input;
  if (!['en', 'es'].includes(locale)) throw fail(400, 'Choose a supported form language.');
  if (!['guardian', 'client'].includes(recipient?.kind)) throw fail(400, 'Choose a linked portal recipient.');
  const recipients = await ClientGuardian.listForClient(client.id);
  const link = recipients.find(row => Number(row.guardian_user_id) === Number(recipient.id));
  if (!link || !canReceiveGuardianConsentRequest(link)) throw fail(403, 'Choose a currently authorized portal signer.');
  if (recipient.kind === 'guardian' && authorityConfirmed !== true
      && !(key === 'smart-disclosure' && useRecordedAuthority === true && hasRecordedGuardianSigningAuthority(link))) {
    throw fail(400, 'Confirm the guardian is authorized to sign.');
  }
  await recipientAccess({ client_id: client.id, agency_id: client.agency_id, document_key: 'enrollment-document' }, recipient.id, recipient.kind);
  if (disclosureKeys.includes(key)) {
    const school = key === 'school-city-disclosure' ? await familySharingSchool(client) : null;
    if (key === 'school-city-disclosure' && !school) throw fail(404, 'The client has no active school affiliation in this agency.');
    return assignSmartDisclosureToPortal({
      agencyId: client.agency_id, clientId: client.id, guardianUserId: recipient.id,
      locale, contentHash, actorUserId: user.id, assignedTeamOnly: key === 'smart-disclosure', agencyWide: key === 'agency-roster-disclosure',
      schoolCityId: school?.id, useRecordedAuthority: recipient.kind === 'guardian' && useRecordedAuthority === true
    });
  }

  if (key !== 'smart-school-roi') throw fail(404, 'Choose a current smart form.');
  if (recipient.kind !== 'guardian') throw fail(400, 'Choose an authorized guardian for the Smart School ROI.');
  const school = await familySharingSchool(client);
  if (!school) throw fail(404, 'The client has no active school affiliation in this agency.');
  const { ensureIssuedRoiSigningLinkForClient } = await import('../controllers/clientSchoolRoiAccess.controller.js');
  const {context} = await previewFamilySmartForm(client,key,locale);
  if (contentHash && context.contentHash !== contentHash) throw fail(409,'The school release guidelines changed. Review the current form again.');
  const issued = await ensureIssuedRoiSigningLinkForClient({
    client, schoolOrganizationId: school.id, actorUserId: user.id, recipientGuardianUserId: recipient.id,
    preferredLanguageCode: locale, staffAssignment: { roiGuidelines: context.guidelines, contentHash: context.contentHash }
  });
  if (!issued.ok) throw fail(issued.status || 409, issued.message);
  return { assigned: true, invitationSent: false };
}
