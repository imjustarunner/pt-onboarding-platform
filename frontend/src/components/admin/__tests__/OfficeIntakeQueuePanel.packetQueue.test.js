import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import OfficeIntakeQueuePanel from '../OfficeIntakeQueuePanel.vue';

const apiMocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn()
}));

vi.mock('../../../services/api', () => ({ default: apiMocks }));
vi.mock('vue-router', () => ({ useRoute: () => ({ params: { organizationSlug: 'summit' } }) }));
vi.mock('../../../store/auth', () => ({
  useAuthStore: () => ({ user: { id: 101, role: 'support' } })
}));
vi.mock('../../../store/agency', () => ({
  useAgencyStore: () => ({ currentAgency: { id: 1, slug: 'summit' }, userAgencies: [{ id: 1, slug: 'summit' }] })
}));
vi.mock('../../../composables/useClientDisplayMode', () => ({
  useClientDisplayMode: () => ({
    getClientLabel: (c) => c.fullName || c.initials || `Client ${c.id}`,
    getAvatarLetters: (c) => c.initials || 'CL'
  })
}));
vi.mock('../../clients/EnrollmentPacketWorkspace.vue', () => ({
  default: {
    name: 'EnrollmentPacketWorkspace',
    props: ['clientId', 'nextPacketClientId'],
    emits: ['close', 'completed', 'open-next'],
    template: `
      <div data-testid="inline-packet-workspace" :data-client-id="clientId" :data-next-id="nextPacketClientId">
        <button data-testid="stub-complete-next" @click="$emit('completed', { clientId, nextPacketClientId }); $emit('open-next', nextPacketClientId)">
          Complete &amp; Next
        </button>
      </div>
    `
  }
}));
vi.mock('../ClientDisplayModeToggle.vue', () => ({ default: { template: '<div />' } }));
vi.mock('../DirectorySortControls.vue', () => ({ default: { template: '<div />' } }));
vi.mock('../../clientExchange/QuickPostClientToExchange.vue', () => ({ default: { template: '<div />' } }));
vi.mock('../ClientTerminationDialog.vue', () => ({ default: { template: '<div />' } }));
vi.mock('../../learning/LearningEnrollmentSummary.vue', () => ({ default: { template: '<div />' } }));
vi.mock('../../auricwell/AuricWellBrand.vue', () => ({ default: { template: '<div />' } }));

const sampleRows = [
  {
    id: 501, agencyId: 1, fullName: 'Mateo Navarro', initials: 'MN', clientType: 'school',
    source: 'SCHOOL_UPLOAD', createdAt: '2026-12-08T10:00:00Z',
    paperPacket: { hasPacket: true, queueStatus: 'ready_to_process', exceptionCount: 0 }
  },
  {
    id: 502, agencyId: 1, fullName: 'Maya Carter', initials: 'MC', clientType: 'school',
    source: 'SCHOOL_UPLOAD', createdAt: '2026-12-08T11:00:00Z',
    paperPacket: { hasPacket: true, queueStatus: 'ready_to_process', exceptionCount: 0 }
  },
  {
    id: 503, agencyId: 1, fullName: 'Chloe Morales', initials: 'CM', clientType: 'school',
    source: 'SCHOOL_UPLOAD', createdAt: '2026-12-07T09:00:00Z',
    paperPacket: { hasPacket: true, queueStatus: 'awaiting_insurance', exceptionCount: 0 }
  },
  {
    id: 504, agencyId: 1, fullName: 'Caleb Foster', initials: 'CF', clientType: 'school',
    source: 'SCHOOL_UPLOAD', createdAt: '2026-12-06T09:00:00Z',
    paperPacket: { hasPacket: true, queueStatus: 'needs_followup', exceptionCount: 2 }
  }
];

describe('OfficeIntakeQueuePanel — Enrollment Packet Queue & Inline Workspace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiMocks.get.mockImplementation((url) => {
      if (url.includes('pending-office-clients')) return Promise.resolve({ data: { clients: sampleRows } });
      if (url.includes('recently-referred')) return Promise.resolve({ data: { clients: [] } });
      if (url.includes('acceptance-metrics')) return Promise.resolve({ data: {} });
      if (url.includes('providers')) return Promise.resolve({ data: { providers: [] } });
      return Promise.resolve({ data: {} });
    });
  });

  it('filters packet queues cleanly, excludes processed packets from Ready to process, and advances Packet 1 -> Packet 2 inline', async () => {
    const wrapper = mount(OfficeIntakeQueuePanel, { props: { agencyIds: [1] } });
    await flushPromises();

    // Packet tabs show accurate counts
    expect(wrapper.find('[data-testid="packet-tab-ready_to_process"]').text()).toContain('2');
    expect(wrapper.find('[data-testid="packet-tab-needs_followup"]').text()).toContain('1');
    expect(wrapper.find('[data-testid="packet-tab-awaiting_insurance"]').text()).toContain('1');

    // Selecting Ready to process excludes Chloe (awaiting_insurance) and Caleb (needs_followup)
    await wrapper.find('[data-testid="packet-tab-ready_to_process"]').trigger('click');
    expect(wrapper.text()).toContain('Mateo Navarro');
    expect(wrapper.text()).toContain('Maya Carter');
    expect(wrapper.text()).not.toContain('Chloe Morales');
    expect(wrapper.text()).not.toContain('Caleb Foster');
    expect(wrapper.find('[data-testid="process-packet-btn-501"]').exists()).toBe(true);

    // Processed packets awaiting insurance never show a "Process Packet" button
    await wrapper.find('[data-testid="packet-tab-awaiting_insurance"]').trigger('click');
    expect(wrapper.text()).toContain('Chloe Morales');
    expect(wrapper.find('[data-testid="process-packet-btn-503"]').exists()).toBe(false);
    await wrapper.find('[data-testid="packet-tab-ready_to_process"]').trigger('click');

    // Clicking Open Next Packet opens Packet 501 inline (same page, no new tab!) with nextPacketClientId = 502
    await wrapper.find('[data-testid="open-next-packet-btn"]').trigger('click');
    const ws = wrapper.find('[data-testid="inline-packet-workspace"]');
    expect(ws.exists()).toBe(true);
    expect(ws.attributes('data-client-id')).toBe('501');
    expect(ws.attributes('data-next-id')).toBe('502');

    // Completing Packet 501 automatically transitions inline workspace to Packet 502!
    await wrapper.find('[data-testid="stub-complete-next"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="inline-packet-workspace"]').attributes('data-client-id')).toBe('502');
  });
});
