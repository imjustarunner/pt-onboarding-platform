import { mount, flushPromises } from '@vue/test-utils';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import Actions from '../AppointmentSessionActions.vue';
import { appointmentSessionMode, nluOrganization } from '../../../utils/nluSessionJoin.js';
const { api, router } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn() },
  router: { push: vi.fn() },
}));
vi.mock('../../../services/api', () => ({ default: api }));
vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { organizationSlug: 'nlu' } }),
  useRouter: () => router,
}));
vi.mock('../../../services/counselingApi', () => ({ openCounselingFromAppointment: vi.fn() }));
const props = { agencyId: 6, appointmentId: 123, mode: 'unique_session' };
const joinable = {
  appointmentId: 123,
  providerUserId: 7,
  videoRoomMode: 'unique_session',
  modality: 'VIRTUAL',
  endAt: '2030-04-19 20:00:00',
};
describe('scheduled Learning Hub links', () => {
  beforeEach(() => vi.clearAllMocks());
  it('opens the assigned appointment using its protected room address', async () => {
    api.post.mockResolvedValue({ data: { roomRef: 'a'.repeat(48) } });
    const w = mount(Actions, { props });
    await w.get('button.join').trigger('click');
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith(
      '/tutoring-sessions/123/address',
      {},
      expect.objectContaining({ params: { agencyId: 6 } }),
    );
    expect(router.push).toHaveBeenCalledWith({
      name: 'OrganizationBookedSessionHub',
      params: { organizationSlug: 'nlu', roomRef: 'a'.repeat(48) },
      query: { agencyId: 6, join: '1' },
    });
    w.unmount();
  });
  it('copies the recipient-specific link without rendering or copying the staff address', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    api.get
      .mockResolvedValueOnce({ data: { recipients: [{ id: 9, name: 'Example Parent' }] } })
      .mockResolvedValueOnce({ data: { url: 'https://example.test/family-invite' } });
    const w = mount(Actions, { props });
    await w
      .findAll('button')
      .find((b) => b.text() === 'Copy client link')
      .trigger('click');
    await flushPromises();
    expect(api.get.mock.calls[1][1].params).toEqual({ agencyId: 6, recipientUserId: 9 });
    expect(writeText).toHaveBeenCalledWith('https://example.test/family-invite');
    expect(w.text()).toContain('Client link copied.');
    expect(w.text()).not.toContain('https://example.test');
    expect(router.push).not.toHaveBeenCalled();
    w.unmount();
  });
  it('uses the saved format, provider and UTC end time for schedule actions', () => {
    const now = Date.parse('2030-04-19T19:59Z');
    expect(appointmentSessionMode(joinable, 7, now)).toBe('unique_session');
    expect(appointmentSessionMode({ ...joinable, videoRoomMode: 'google_meet' }, 7, now)).toBe('google_meet');
    expect(appointmentSessionMode(joinable, 7, now + 60000)).toBeNull();
    expect(appointmentSessionMode(joinable, 8, now)).toBeNull();
    expect(appointmentSessionMode({ ...joinable, status: 'cancelled' }, 7, now)).toBeNull();
    expect(nluOrganization(450, 'auricwell-qa-demo')).toBe(false);
  });
});
