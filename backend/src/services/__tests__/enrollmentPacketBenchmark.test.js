import { describe, it, expect } from 'vitest';
import { extractPaperPacketDemographics } from '../../utils/paperPacketDemographics.util.js';
import { extractSpatialPacketFields } from '../../utils/paperPacketSpatialExtractor.js';
import {
  identifyEnrollmentPacketTemplate,
  parseStructuredPersonName,
  parseFlexibleDate,
  parseAdministrativeSex,
  parseAddressComponents,
  extractAllPacketWrittenResponses
} from '../../utils/enrollmentPacketTemplates.js';

/**
 * Helper: build a synthetic Google Cloud Vision-like page annotation from positioned words.
 */
import { SYNTHETIC_PACKETS } from './enrollmentPacketSyntheticFixtures.js';

describe('Enrollment Packet Reader — 24 Synthetic Completed Packets Benchmark', () => {
  it('achieves >= 95% critical-field accuracy and 0% high-confidence errors across all 24 synthetic packets', () => {
    let totalChecks = 0;
    let passedChecks = 0;
    let highConfidenceErrors = 0;
    const failures = [];

    for (const pkt of SYNTHETIC_PACKETS) {
      const spatial = pkt.pages ? extractSpatialPacketFields(pkt.pages) : null;
      const result = extractPaperPacketDemographics(pkt.rawText, { spatial, pages: pkt.pages || null });
      const tpl = identifyEnrollmentPacketTemplate(pkt.rawText, pkt.pages || null);
      const written = extractAllPacketWrittenResponses(pkt.rawText);
      const exp = pkt.expected;

      const check = (field, actual, expectedValue, metaKey = null) => {
        totalChecks += 1;
        if (actual === expectedValue) {
          passedChecks += 1;
        } else {
          failures.push({ packet: pkt.id, field, actual, expected: expectedValue });
          const metaStatus = metaKey ? result.fieldMeta?.[metaKey]?.status : null;
          if (metaStatus === 'reliable') highConfidenceErrors += 1;
        }
      };

      if (exp.templateId) check('templateId', tpl.templateId, exp.templateId);
      if (exp.isLegacyPreVersioned) check('isLegacyPreVersioned', Boolean(tpl.isLegacyPreVersioned), true);
      if (exp.firstName !== undefined) check('firstName', result.firstName || '', exp.firstName, 'firstName');
      if (exp.middleName !== undefined) check('middleName', result.middleName || '', exp.middleName, 'middleName');
      if (exp.lastName !== undefined) check('lastName', result.lastName || '', exp.lastName, 'lastName');
      if (exp.suffix !== undefined) check('suffix', result.suffix || '', exp.suffix);
      if (exp.preferredName !== undefined) check('preferredName', result.preferredName || '', exp.preferredName);
      if (exp.dateOfBirth !== undefined) check('dateOfBirth', result.dateOfBirth || '', exp.dateOfBirth, 'dateOfBirth');
      if (exp.dateAmbiguous) check('dateAmbiguous', result.fieldMeta?.dateOfBirth?.status, 'ambiguous');
      if (exp.gender !== undefined) check('gender', result.administrativeSex || '', exp.gender, 'administrativeSex');
      if (exp.grade !== undefined) check('grade', result.grade || '', exp.grade, 'grade');
      if (exp.street !== undefined) check('street', result.addressStreet || '', exp.street, 'addressStreet');
      if (exp.apt !== undefined) check('apt', result.addressApt || '', exp.apt, 'addressApt');
      if (exp.city !== undefined) check('city', result.addressCity || '', exp.city, 'addressCity');
      if (exp.state !== undefined) check('state', result.addressState || '', exp.state, 'addressState');
      if (exp.zip !== undefined) check('zip', result.addressZip || '', exp.zip, 'addressZip');
      if (exp.guardianCount !== undefined) check('guardianCount', (result.guardians || []).length, exp.guardianCount);
      if (exp.noPromptLeakInAddress) {
        check('noPromptLeakInAddress', /legal parent|custodian/i.test(result.addressStreet || ''), false);
      }
      if (exp.hasAdditionalResponses) {
        const hasAny = Boolean(
          (written.responses || []).length > 0
          || (written.clinicalFlags?.behavioralResponses || []).length > 0
        );
        check('hasAdditionalResponses', hasAny, true);
      }
      if (exp.clinicalReviewRequired) check('clinicalReviewRequired', Boolean(written.clinicalFlags?.clinicalReviewRequired), true);
      if (exp.minBehavioralItems) check('minBehavioralItems', (written.clinicalFlags?.behavioralResponses || []).length >= exp.minBehavioralItems, true);
      if (exp.needsConfirmationZip) check('needsConfirmationZip', result.fieldMeta?.addressZip?.status, 'needs_confirmation');
      if (exp.needsConfirmationDob) check('needsConfirmationDob', result.fieldMeta?.dateOfBirth?.status, 'needs_confirmation');
      if (exp.signerConflictFlagged) check('signerConflictFlagged', result.fieldMeta?.guardianName?.status, 'conflicting');
      if (exp.hasBboxProvenance) {
        check('hasBboxProvenance', Boolean(result.fieldMeta?.fullName?.bbox && result.fieldMeta?.dateOfBirth?.bbox), true);
      }
      if (exp.minDenials) {
        const denials = written.optionalDenials?.staffDenials || [];
        check('minDenials', denials.length >= exp.minDenials, true);
      }
    }

    const accuracy = passedChecks / totalChecks;
    expect(failures).toEqual([]);
    expect(accuracy).toBeGreaterThanOrEqual(0.95);
    expect(highConfidenceErrors).toBe(0);
  });

  it('never forces middle names into lastName and preserves compound surnames', () => {
    expect(parseStructuredPersonName('Maya Elena Carter')).toMatchObject({
      firstName: 'Maya', middleName: 'Elena', lastName: 'Carter'
    });
    expect(parseStructuredPersonName('Gabriel Antonio De La Cruz Jr.')).toMatchObject({
      firstName: 'Gabriel', middleName: 'Antonio', lastName: 'De La Cruz', suffix: 'Jr.'
    });
    expect(parseFlexibleDate('01/10/17', 'en')).toMatchObject({ value: '2017-01-10' });
    expect(parseAdministrativeSex('M', 'en')).toMatchObject({ value: 'Male' });
    expect(parseAddressComponents({ street: '5411 Standard Drive', city: 'Colo Spgs', state: 'CO', zip: '8O922' })).toMatchObject({
      addressStreet: '5411 Standard Drive', addressCity: 'Colorado Springs', addressState: 'CO', addressZip: '80922'
    });
  });
});
