import { mount, flushPromises } from '@vue/test-utils';
import { it, expect, vi, afterEach } from 'vitest';
import Device from '../../../views/tutoring/StudentBoardDeviceView.vue';
const auth = vi.hoisted(() => ({ isAuthenticated: false }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => auth }));
vi.mock('vue-router', () => ({ useRoute: () => ({ params: { organizationSlug: 'nlu-qa-demo' } }) }));
const result = (status, body = {}) => ({ ok: status < 300, status, json: async () => body });
let mounted;
function render(fetch) {
  history.replaceState(null, '', '/nlu-qa-demo/tutoring/student-board#synthetic-fixture');
  vi.stubGlobal('fetch', fetch);
  mounted = mount(Device, {
    global: {
      stubs: {
        SharedTeachingBoard: {
          name: 'SharedTeachingBoard',
          props: ['boardId', 'events', 'save'],
          template: '<section>Student canvas</section>',
        },
      },
    },
  });
}
afterEach(() => {
  mounted?.unmount();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  auth.isAuthenticated = false;
});
it('stops before exchange when the app or server still has a signed-in account', async () => {
  auth.isAuthenticated = true;
  const fetch = vi.fn();
  render(fetch);
  await flushPromises();
  expect(fetch).not.toHaveBeenCalled();
  expect(mounted.text()).toContain('Sign out');
  mounted.unmount();
  auth.isAuthenticated = false;
  fetch.mockResolvedValue(result(200));
  render(fetch);
  await flushPromises();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(mounted.text()).toContain('signed in');
  expect(location.hash).toBe('');
});
it('exchanges only on a signed-out device, retries the same write id and clears the board on account change', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(result(401))
    .mockResolvedValueOnce(result(200, { proof: 'fixture-proof' }))
    .mockResolvedValueOnce(result(200, { boardId: 91, actor: 'device', artifacts: [], nextCursor: 0 }));
  render(fetch);
  await flushPromises();
  expect(mounted.text()).toContain('Student canvas');
  expect(fetch.mock.calls[1][1]).toMatchObject({ method: 'POST', credentials: 'omit' });
  expect(fetch.mock.calls[2][1].headers['X-Student-Board']).toBe('fixture-proof');
  const save = mounted.findComponent({ name: 'SharedTeachingBoard' }).props('save');
  fetch.mockRejectedValueOnce(new TypeError('Network interrupted'));
  await expect(save('drawing', { shareId: 91 }, 'fixture-request')).rejects.toThrow();
  fetch.mockResolvedValueOnce(
    result(200, { artifact: { id: 3, type: 'drawing', payload: { shareId: 91 } } }),
  );
  await mounted
    .findAll('button')
    .find((b) => b.text() === 'Retry my change')
    .trigger('click');
  await flushPromises();
  expect(fetch.mock.calls[3][1].body).toBe(fetch.mock.calls[4][1].body);
  window.dispatchEvent(new StorageEvent('storage', { key: 'user', newValue: 'signed-in' }));
  await flushPromises();
  expect(mounted.text()).not.toContain('Student canvas');
  expect(sessionStorage.getItem('studentBoardDevice.nlu-qa-demo')).toBeNull();
});
