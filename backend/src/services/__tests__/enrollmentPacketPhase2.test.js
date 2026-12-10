import { describe, expect, it, vi } from 'vitest';

vi.mock('../demographicsImport.service.js', () => ({
  decryptDemographicsPayload: (value) => value,
  encryptDemographicsPayload: (value) => value
}));
import { extractPaperPacketDemographics } from '../../utils/paperPacketDemographics.util.js';
import {
  extractEmailToken,
  extractAllPacketWrittenResponses
} from '../../utils/enrollmentPacketTemplates.js';
import { paperReadingForStaff } from '../paperPacketReading.service.js';
import { paperProcessingContext } from '../paperPacketProcessing.service.js';
import { acknowledgeReviewedPaperRoi } from '../managedPaperRoiAcknowledgement.service.js';
import {
  scorePaperPsc17,
  normalizePaperClinicalData,
  buildPaperPacketClinicalSections
} from '../../utils/paperPacketClinicalProjection.js';
import { DEFAULT_SCHOOL_PACKET_TEMPLATE_HTML } from '../../content/schoolPacketTemplateDefault.en.js';
import { DEFAULT_SCHOOL_PACKET_TEMPLATE_HTML_ES } from '../../content/schoolPacketTemplateDefault.es.js';
import { SCHOOL_PRINTABLE_PACKET_VERSION } from '../../constants/schoolPrintablePacket.js';
import { reclassifyClientDocument } from '../schoolDocumentClassification.service.js';

describe('Enrollment Packet Overhaul Phase 2', () => {
  it('extracts guardian info on Version 1.05 forms even when OCR separates underscore fill lines', () => {
    const syntheticV105 = [
      'INTAKE QUESTIONNAIRE',
      "Dependent's Name",
      'Jordan Rivera',
      "Dependent's Date of Birth",
      '12-14-2016',
      "Dependent's Sex",
      'Female',
      "Dependent's Address",
      '412 Pine Ridge Way',
      "Dependent's City",
      'Colorado Springs',
      'Your name',
      '____________________________',
      'Taylor Rivera',
      'Your phone number',
      '____________________________',
      '(719) 555-0194',
      'Your email address',
      '____________________________',
      'taylor.rivera@example.test',
      'Primary Insurance',
      'Medicaid',
      'Version 1.05'
    ].join('\n');

    const extracted = extractPaperPacketDemographics(syntheticV105);
    expect(extracted.guardianName).toBe('Taylor Rivera');
    expect(extracted.contactPhone).toContain('719');
    expect(extracted.email).toBe('taylor.rivera@example.test');
    expect(extracted.guardians.length).toBeGreaterThanOrEqual(1);
    expect(extracted.guardians[0].firstName).toBe('Taylor');
    expect(extracted.guardians[0].lastName).toBe('Rivera');
  });

  it('scores PSC-17 subscales and projects paper clinical data into Client Clinical tab sections', () => {
    const pscResponses = {
      psc_1: '2', psc_2: '2', psc_3: '1', psc_4: '2', psc_7: '2', // Attention = 9 (>=7 elevated)
      psc_5: '0', psc_6: '0', psc_9: '0', psc_10: '1', psc_11: '1', // Internalizing = 2 (<5)
      psc_8: '0', psc_12: '0', psc_13: '1', psc_14: '0', psc_15: '0', psc_16: '0', psc_17: '0' // Externalizing = 1 (<7)
    };
    const scored = scorePaperPsc17(pscResponses);
    expect(scored.complete).toBe(true);
    expect(scored.attention).toMatchObject({ score: 9, elevated: true });
    expect(scored.internalizing).toMatchObject({ score: 2, elevated: false });
    expect(scored.externalizing).toMatchObject({ score: 1, elevated: false });
    expect(scored.total).toMatchObject({ score: 12, elevated: false });

    const normalized = normalizePaperClinicalData({
      psc17: pscResponses,
      clinicalIntake: {
        physicalAbuse: 'No',
        neglect: 'No',
        emotionalAbuse: 'No',
        abuseExplain: 'N/A',
        concernDuration: 'For a few months',
        counselingGoals: 'Support focus and coping in class',
        helpfulInPast: 'Short breaks during assignments',
        additionalNotes: 'No known allergies'
      }
    });
    const sections = buildPaperPacketClinicalSections(normalized);
    expect(sections.map((s) => s.title)).toEqual([
      'PSC-17 Behavioral Assessment',
      'Trauma / Abuse History',
      'Counseling Goals',
      'Additional / Medical Notes'
    ]);
    expect(sections[0].fields).toHaveLength(17);
    expect(sections[0].scoreable).toBe(true);
  });

  it('includes concise School Location Notice & Appointment Reminders (SMS Opt-In) right after ROI in EN & ES printed packets', () => {
    expect(SCHOOL_PRINTABLE_PACKET_VERSION).toBe('1.16');
    const roiIdx = DEFAULT_SCHOOL_PACKET_TEMPLATE_HTML.indexOf('CONSENT TO RELEASE AND EXCHANGE PROTECTED HEALTH INFORMATION');
    const remIdx = DEFAULT_SCHOOL_PACKET_TEMPLATE_HTML.indexOf('SCHOOL LOCATION NOTICE &amp; APPOINTMENT REMINDERS');
    const ackIdx = DEFAULT_SCHOOL_PACKET_TEMPLATE_HTML.indexOf('ACKNOWLEDGEMENT AND CONSENT SUMMARY');
    expect(roiIdx).toBeGreaterThan(-1);
    expect(remIdx).toBeGreaterThan(roiIdx);
    expect(ackIdx).toBeGreaterThan(remIdx);
    expect(DEFAULT_SCHOOL_PACKET_TEMPLATE_HTML).toContain('not required');
    expect(DEFAULT_SCHOOL_PACKET_TEMPLATE_HTML).toContain('child will be seen at the school location');
    expect(DEFAULT_SCHOOL_PACKET_TEMPLATE_HTML).toContain('opt in to SMS appointment reminders');

    const esRemIdx = DEFAULT_SCHOOL_PACKET_TEMPLATE_HTML_ES.indexOf('AVISO DE UBICACIÓN ESCOLAR Y RECORDATORIOS DE CITAS');
    const esAckIdx = DEFAULT_SCHOOL_PACKET_TEMPLATE_HTML_ES.indexOf('RESUMEN DE RECONOCIMIENTO Y CONSENTIMIENTO');
    expect(esRemIdx).toBeGreaterThan(-1);
    expect(esAckIdx).toBeGreaterThan(esRemIdx);
  });

  it('allows promoting a supporting document to an enrollment packet and blocks demoting a processed packet', async () => {
    const executed = [];
    const makeDb = ({ clientRow, docRow }) => {
      const conn = {
        beginTransaction: vi.fn(),
        commit: vi.fn(),
        rollback: vi.fn(),
        release: vi.fn(),
        execute: vi.fn(async (sql, params) => {
          executed.push({ sql, params });
          if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }]];
          if (sql.includes('RELEASE_LOCK')) return [[{ released: 1 }]];
          if (sql.includes('FROM clients WHERE id=?')) return [[clientRow]];
          if (sql.includes('FROM client_phi_documents')) return [[docRow]];
          return [{ affectedRows: 1 }];
        })
      };
      return { getConnection: async () => conn, _conn: conn };
    };

    const db1 = makeDb({
      clientRow: { id: 10, agency_id: 2, organization_id: 5, onboarding_docs_json: JSON.stringify({ paperPacketSource: { documentId: 99, classification: 'supporting_document' } }) },
      docRow: { id: 99, document_type: 'school_supporting_document', scan_status: 'clean', referral_draft_id: null }
    });
    const res = await reclassifyClientDocument({
      clientId: 10,
      agencyId: 2,
      documentId: 99,
      classification: 'enrollment_packet',
      actorId: 7
    }, db1);
    expect(res).toMatchObject({ ok: true, documentId: 99, documentType: 'paper_enrollment_packet', classification: 'enrollment_packet' });
    expect(db1._conn.commit).toHaveBeenCalled();

    const db2 = makeDb({
      clientRow: { id: 10, agency_id: 2, organization_id: 5, onboarding_docs_json: JSON.stringify({ paperProcessing: { documentId: 99, processedAt: '2026-12-09T12:00:00Z' } }) },
      docRow: { id: 99, document_type: 'paper_enrollment_packet', scan_status: 'clean', referral_draft_id: null }
    });
    await expect(reclassifyClientDocument({
      clientId: 10,
      agencyId: 2,
      documentId: 99,
      classification: 'supporting_document',
      actorId: 7
    }, db2)).rejects.toThrow(/already been processed/i);
  });

  it('repairs OCR-spaced guardian emails, extracts legacy page 2 written answers cleanly, and exposes englishResponses', async () => {
    expect(extractEmailToken('guardian.sample @example .org')).toBe('guardian.sample@example.org');

    const demo = extractPaperPacketDemographics([
      'ITSCO "In The School Counselors" INTAKE PACKET',
      'info@itsco.health',
      "Dependent's Name: Jordan Sample",
      'Your Name: Taylor Sample',
      'Contact Phone Number: 719-555-0199',
      'taylor.sample @example .org'
    ].join('\n'));
    expect(demo.guardians[0]?.email).toBe('taylor.sample@example.org');

    const page2Text = [
      'How long has this been a concern?',
      'about 4 months',
      'What do you hope to gain from counseling?',
      'Build healthy coping skills',
      'Has anything been helpful in the past?',
      'Being active with family',
      'Please list any necessary medical information, including food allergens.',
      'Tree nut allergy',
      'Version 1.13',
      'ITSCO',
      'PAGE 2'
    ].join('\n');
    const extracted = extractAllPacketWrittenResponses(page2Text, [{ page: 2, text: page2Text }], 'en');
    const byKey = Object.fromEntries(extracted.responses.map((r) => [r.key, r.sourceText]));
    expect(byKey.concernDuration).toBe('about 4 months');
    expect(byKey.counselingGoals).toBe('Build healthy coping skills');
    expect(byKey.helpfulInPast).toBe('Being active with family');
    expect(byKey.medicalInformation).toBe('Tree nut allergy');

    const staffView = paperReadingForStaff({
      paper_packet_demo_candidate_enc: {
        documentId: 99,
        responses: extracted.responses
      }
    });
    expect(staffView.englishResponses).toMatchObject({
      concernDuration: 'about 4 months',
      counselingGoals: 'Build healthy coping skills',
      helpfulInPast: 'Being active with family',
      medicalInformation: 'Tree nut allergy'
    });

    const ctx = await paperProcessingContext(10, {
      clients: {
        findById: async () => ({
          id: 10,
          agency_id: 2,
          organization_id: 5,
          source: 'SCHOOL_UPLOAD',
          onboarding_docs_json: JSON.stringify({ paperPacketSource: { documentId: 99, classification: 'enrollment_packet' } })
        })
      },
      guardians: { listForClient: async () => [] },
      agencies: { findById: async () => ({ id: 5, name: 'Pine Ridge Elementary' }) },
      vision: async () => null,
      documents: {
        findSchoolPaperPacketsForClient: async () => [
          { id: 99, client_id: 10, agency_id: 2, school_organization_id: 5, document_type: 'paper_enrollment_packet', original_name: 'legacy.pdf', mime_type: 'application/pdf', scan_status: 'clean', created_at: '2026-12-08T15:00:00Z' }
        ]
      },
      contacts: { findById: async () => null },
      versions: async () => [],
      database: { execute: async () => [[]] }
    });
    expect(ctx.documents).toHaveLength(1);
    expect(ctx.documents[0].submittedDate).toBe('2026-12-08');
  });

  it('acknowledges ROI completion for legacy-attested packets when versionId is null, and rejects unattested null versionId', async () => {
    const db = { execute: vi.fn().mockResolvedValue([{ affectedRows: 1 }]) };
    const audit = vi.fn().mockResolvedValue(undefined);
    const baseReview = {
      kind: 'human_source_review',
      documentId: 99,
      evaluationId: 42,
      versionId: null,
      legacyPreVersioned: true,
      legacyAttestation: true,
      reviewedByUserId: 7,
      reviewedAt: '2026-12-09T18:00:00Z',
      roiExpiresAt: '2027-12-09',
      sourceViewed: true,
      denyReviewed: true,
      roi: { status: 'present', signedDate: '2026-12-09' },
      disclosure: { status: 'present', signedDate: '2026-12-09' }
    };
    const ok = await acknowledgeReviewedPaperRoi({
      client: {
        id: 10,
        agency_id: 2,
        organization_id: 5,
        onboarding_docs_json: JSON.stringify({
          paperPacketSource: { documentId: 99 },
          paperProcessing: { documentId: 99, completedSteps: ['consents'], consentReview: baseReview }
        })
      },
      actorUserId: 7,
      roiExpiresAt: '2027-12-09'
    }, db, audit);
    expect(ok).toBe(true);
    expect(db.execute).toHaveBeenCalledTimes(1);

    await expect(acknowledgeReviewedPaperRoi({
      client: {
        id: 10,
        agency_id: 2,
        organization_id: 5,
        onboarding_docs_json: JSON.stringify({
          paperPacketSource: { documentId: 99 },
          paperProcessing: {
            documentId: 99,
            completedSteps: ['consents'],
            consentReview: { ...baseReview, legacyAttestation: false }
          }
        })
      },
      actorUserId: 7
    }, db, audit)).rejects.toThrow(/Review and save the current paper consents/i);
  });
});
