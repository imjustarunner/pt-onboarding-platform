import { describe, expect, it, vi } from 'vitest';
// Unrelated OCR/model/cloud workflows are inert; the actual public enrollment
// summary function, field definitions, source selector and PSC scoring execute.
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() }, onTableWrite: vi.fn() }));
vi.mock('../../config/clinicalDatabase.js', () => ({ default: { execute: vi.fn() } }));
vi.mock('../../services/referralOcr.service.js', () => ({}));
vi.mock('../../services/documentSigning.service.js', () => ({ default: {} }));
vi.mock('../../services/documentEncryption.service.js', () => ({ default: {} }));
vi.mock('../../services/captcha.service.js', () => ({ verifyRecaptchaV3: vi.fn() }));
vi.mock('../../services/pushNotification.service.js', () => ({ sendPushToUser: vi.fn() }));
vi.mock('../../services/vonage.service.js', () => ({ default: {} }));
vi.mock('../../services/plotlineBrand.service.js', () => ({ plotlineCopy: vi.fn(), plotlineBrand: vi.fn(), preparePlotlineLogo: vi.fn(), PLOTLINE_THEMES: {} }));
vi.mock('../../services/storage.service.js', () => ({ default: {} }));
vi.mock('../../services/stripePayments.service.js', () => ({ default: {}, isStripeConfigured: vi.fn(() => false), getStripePublishableKey: vi.fn() }));
vi.mock('../../services/sessionAiPrivacy.service.js', () => ({ callPrivateSessionText: vi.fn() }));
import { buildClinicalSummaryText } from '../publicIntake.controller.js';
import { buildPsc17Fields } from '../../data/validatedClinicalScreens.en.js';
const fields = [...buildPsc17Fields(), { key: 'main_reason_and_concerns', label: 'Current concerns', scope: 'client', category: 'clinical', type: 'text' },
  { key: 'medical_history', label: 'Medical history', scope: 'submission', category: 'clinical', type: 'text' }];
const link = { scope_type: 'school', form_type: 'intake', intake_fields: fields, intake_steps: [{ type: 'questions', fields }] };
const all = value => Object.fromEntries(buildPsc17Fields().map(field => [field.key, value]));
const context = id => ({ targetClientId: id, primaryClientId: 101, clientIdsForSubmission: [101, 102] });
describe('actual public enrollment clinical summary', () => {
  it('keeps a partial target independent of complete sibling and shared questionnaires', () => {
    const text = buildClinicalSummaryText({ link, sourceContext: context(101), intakeData: { responses: {
      clients: [{ psc_1: '0', main_reason_and_concerns: 'Concern only for A.' }, { ...all('2'), main_reason_and_concerns: 'Concern only for B.' }],
      submission: { ...all('2'), medical_history: 'Unassigned family history.' }
    } } });
    expect(text).toContain('1/17 valid answers'); expect(text).toContain('No total or subscale interpretation');
    expect(text).toContain('Concern only for A.'); expect(text).not.toContain('Concern only for B.');
    expect(text).not.toContain('Unassigned family history.'); expect(text).toContain('Enrollment source review');
  });
  it('preserves target B’s zero and concerns with a reversed explicitly identified roster', () => {
    const text = buildClinicalSummaryText({ link, sourceContext: context(102), intakeData: { clients: [{ clientId: 102 }, { clientId: 101 }],
      responses: { clients: [{ ...all('0'), main_reason_and_concerns: 'Concern only for B.' }, { ...all('2'), main_reason_and_concerns: 'Concern only for A.' }] } } });
    expect(text).toContain('PSC-17: 0/34'); expect(text).toContain('Concern only for B.'); expect(text).not.toContain('Concern only for A.');
  });
  it('preserves a legacy single-client shared questionnaire', () => {
    const text = buildClinicalSummaryText({ link, intakeData: { submission: { ...all('0'), medical_history: 'Reported single-client history.' } } });
    expect(text).toContain('PSC-17: 0/34'); expect(text).toContain('Reported single-client history.'); expect(text).not.toContain('Enrollment source review');
  });
  it('withholds ambiguous multi-child content instead of trusting a default index0', () => {
    const text = buildClinicalSummaryText({ link, intakeData: { responses: { clients: [all('2'), all('0')] } } });
    expect(text).toContain('Enrollment source review'); expect(text).not.toContain('/34');
  });
  it('accepts the validated finalization index for a newly created client', () => {
    const text = buildClinicalSummaryText({ link, clientIndex: 1, sourceContext: { targetClientId: 102, clientIndex: 1, trustedClientIndex: true },
      intakeData: { clients: [{ firstName: 'A' }, { firstName: 'B' }], responses: { clients: [all('2'), all('0')] } } });
    expect(text).toContain('PSC-17: 0/34'); expect(text).not.toContain('PSC-17: 34/34');
  });
});
