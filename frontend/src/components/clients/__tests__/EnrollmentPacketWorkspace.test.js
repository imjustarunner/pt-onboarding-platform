import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import EnrollmentPacketWorkspace from '../EnrollmentPacketWorkspace.vue';

const apiMocks = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  post: vi.fn(),
  defaults: { baseURL: '/api' }
}));

vi.mock('../../../services/api', () => ({ default: apiMocks }));
vi.mock('../../../store/auth', () => ({
  useAuthStore: () => ({ user: { id: 101, role: 'support', first_name: 'Alex', last_name: 'Morgan' } })
}));
vi.mock('../../documents/PDFPreview.vue', () => ({
  default: {
    name: 'PDFPreview',
    props: ['pdfUrl', 'highlightRegion'],
    template: '<div class="pdf-preview-stub" :data-highlight="highlightRegion ? highlightRegion.label : \'\'">PDF Stub</div>',
    methods: { goToPage: vi.fn() }
  }
}));

function sampleContext() {
  return {
    client: {
      id: 501,
      agency_id: 1,
      organization_id: 10,
      full_name: 'Mateo Luis Navarro',
      date_of_birth: '2017-02-18',
      gender: 'Male',
      grade: '4th',
      address_street: '4810 Timberline Drive',
      address_city: 'Colorado Springs',
      address_state: 'CO',
      address_zip: '80918',
      insurance_type_id: 5
    },
    schoolName: 'Pine Ridge Elementary',
    documents: [{ id: 901, original_name: 'legacy-packet.pdf', uploaded_at: '2026-12-08T10:00:00Z' }],
    vision: { id: 88, phi_document_id: 901, status: 'needs_review' },
    state: {
      documentId: 901,
      completedSteps: ['demographics', 'guardian1', 'guardian2', 'school', 'consents']
    },
    session: { locked_by_user_id: 101, queue_status: 'in_progress' },
    guardians: [{ id: 1, guardian_user_id: 201, first_name: 'Sofia', last_name: 'Navarro', email: 'sofia@example.test', phone: '719-555-0114' }],
    schoolStaff: [{ school_staff_user_id: 301, first_name: 'Casey', last_name: 'Counselor', email: 'casey@school.test', effective_access_state: 'roi' }],
    insuranceTypes: [{ id: 5, label: 'Medicaid' }],
    reviewDefaults: { locale: 'en', versionLabel: '', signerName: 'Sofia Navarro', roi: { signedDate: '2026-12-05', page: 3 }, disclosure: { signedDate: '2026-12-05', page: 5 } },
    packetReading: {
      firstName: 'Mateo',
      middleName: 'Luis',
      lastName: 'Navarro',
      dateOfBirth: '2017-02-18',
      gender: 'Male',
      grade: '4th',
      address_street: '4810 Timberline Drive',
      address_city: 'Colorado Springs',
      address_state: 'CO',
      address_zip: '80918',
      template: { templateId: 'school_intake_legacy_inline_en', locale: 'en', isLegacyPreVersioned: true },
      fieldMeta: {
        firstName: { status: 'reliable', page: 1, bbox: { x: 0.22, y: 0.14, width: 0.18, height: 0.03 } }
      },
      guardians: [
        { firstName: 'Sofia', lastName: 'Navarro', phone: '719-555-0114', email: 'sofia@example.test', relationship: 'Mother' },
        { firstName: 'Carlos', lastName: 'Navarro', phone: '719-555-0188', email: '', relationship: 'Father' }
      ],
      custodyResponses: { isLegalParentOrCustodian: 'Yes', hasLegalRightToTreatment: 'Yes' },
      clinicalFlags: { historyOfAbuseOrNeglect: 'no', clinicalReviewRequired: true, behavioralChecklist: ['Anxiety', 'Trouble sleeping'] },
      englishResponses: { concernDuration: 'Since start of 4th grade', medicalInformation: 'Mild seasonal asthma' }
    }
  };
}

describe('EnrollmentPacketWorkspace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiMocks.get.mockImplementation((url) => {
      if (url.includes('/duplicates')) {
        return Promise.resolve({
          data: {
            candidates: [{ id: 502, fullName: 'Mateo L Navarro', dateOfBirth: '2017-02-18', schoolName: 'Pine Ridge Elementary', matchReasons: ['Same DOB', 'Similar name'] }]
          }
        });
      }
      return Promise.resolve({ data: sampleContext() });
    });
    apiMocks.post.mockImplementation((url) => {
      if (url.includes('/claim')) return Promise.resolve({ data: { claimed: true, session: { locked_by_user_id: 101 } } });
      if (url.includes('/complete')) return Promise.resolve({ data: { state: { processedAt: '2026-12-09T18:00:00Z' } } });
      if (url.includes('/followup')) return Promise.resolve({ data: { state: { followUpStatus: 'needs_followup' } } });
      return Promise.resolve({ data: { ok: true } });
    });
    apiMocks.put.mockResolvedValue({ data: { state: { completedSteps: ['demographics', 'guardian1', 'guardian2', 'school', 'consents'] } } });
  });

  it('hydrates structured name parts without pushing middle name into last name and highlights PDF region on focus', async () => {
    const wrapper = mount(EnrollmentPacketWorkspace, {
      props: { clientId: 501, nextPacketClientId: 505 }
    });
    await flushPromises();

    // First, middle, last names remain cleanly separated
    const inputs = wrapper.findAll('input[type="text"]');
    expect(inputs[0].element.value).toBe('Mateo');
    expect(inputs[1].element.value).toBe('Luis');
    expect(inputs[2].element.value).toBe('Navarro');

    // Focusing first name updates PDF highlight region
    await inputs[0].trigger('focusin');
    expect(wrapper.find('.pdf-preview-stub').attributes('data-highlight')).toBe('First name');

    // Duplicate check displays potential match without auto-merging
    await wrapper.find('[data-testid="duplicate-check-panel"] button').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Mateo L Navarro');
    expect(wrapper.text()).toContain('Same DOB');
  });

  it('renders additional handwritten responses, legacy pre-versioned packet attestation, and Complete & Open Next Packet', async () => {
    const wrapper = mount(EnrollmentPacketWorkspace, {
      props: { clientId: 501, nextPacketClientId: 505 }
    });
    await flushPromises();

    // Step 3 shows additional handwritten responses captured for review
    await wrapper.find('[data-testid="step-tab-referral"]').trigger('click');
    expect(wrapper.find('[data-testid="additional-written-responses"]').text()).toContain('Since start of 4th grade');
    expect(wrapper.find('[data-testid="additional-written-responses"]').text()).toContain('Mild seasonal asthma');

    // Step 4 shows legacy pre-versioned packet handling instead of an unrecoverable dead end
    await wrapper.find('[data-testid="step-tab-consents"]').trigger('click');
    expect(wrapper.find('[data-testid="legacy-packet-banner"]').exists()).toBe(true);

    // Step 5 completes processing (sendInvitations defaults to false!) and emits open-next for Packet 505
    await wrapper.find('[data-testid="step-tab-review"]').trigger('click');
    await wrapper.find('[data-testid="complete-and-next-btn"]').trigger('click');
    await flushPromises();

    expect(apiMocks.post).toHaveBeenCalledWith(
      '/clients/501/paper-packet-processing/complete',
      expect.objectContaining({ sendInvitations: false })
    );
    expect(wrapper.emitted('completed')).toBeTruthy();
    expect(wrapper.emitted('open-next')?.[0]).toEqual([505]);
  });

  it('supports PSC-17 live scoring, additional clinical intake fields, and school location + SMS opt-in step', async () => {
    const wrapper = mount(EnrollmentPacketWorkspace, {
      props: { clientId: 501 }
    });
    await flushPromises();

    // Step 3: PSC-17 quick-entry + live scoring + additional clinical intake
    await wrapper.find('[data-testid="step-tab-referral"]').trigger('click');
    expect(wrapper.find('[data-testid="psc17-entry-panel"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="additional-clinical-intake"]').exists()).toBe(true);

    // Click "Set all Never" -> Answered: 17/17, Total: 0
    const setAllNeverBtn = wrapper.findAll('[data-testid="psc17-entry-panel"] button').find((b) => b.text() === 'Set all Never');
    await setAllNeverBtn.trigger('click');
    expect(wrapper.find('[data-testid="psc17-scorebar"]').text()).toContain('Answered: 17/17');
    expect(wrapper.find('[data-testid="psc17-scorebar"]').text()).toContain('Total: 0');

    // Step 4: School location notice & appointment reminders (SMS opt-in)
    await wrapper.find('[data-testid="step-tab-consents"]').trigger('click');
    expect(wrapper.find('[data-testid="reminders-location-panel"]').exists()).toBe(true);
    await wrapper.find('[data-testid="school-location-verified-checkbox"]').setValue(true);
    await wrapper.find('[data-testid="sms-optin-signed-checkbox"]').setValue(true);
    expect(wrapper.find('[data-testid="reminders-location-panel"]').text()).toContain('not required to confirm appointments');
  });
});
