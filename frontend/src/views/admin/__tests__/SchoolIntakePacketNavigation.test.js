import { beforeEach, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
const state = vi.hoisted(() => ({ role: 'admin', slug: 'itsco' }));
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: { scope: 'school' }, params: { organizationSlug: state.slug } }),
  useRouter: () => ({ replace: async () => {} })
}));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => ({ user: { role: state.role } }) }));
vi.mock('../../../store/agency', () => ({ useAgencyStore: () => ({ currentAgency: { id: 2 }, userAgencies: [{ id: 2 }] }) }));
vi.mock('../../../services/unfinishedDigitalFormsApi', () => ({ fetchUnfinishedDigitalFormsSnapshot: async () => ({ rows: [], schools: [], totals: {} }) }));
vi.mock('../../../services/schoolReportsApi.js', () => ({ fetchSchoolReportsSnapshot: async () => ({}) }));
import Forms from '../UnfinishedDigitalFormsView.vue';
import Reports from '../SchoolReportsView.vue';

const links = { RouterLink: { props: ['to'], template: '<a :data-target="JSON.stringify(to)"><slot /></a>' } };
beforeEach(() => { state.role = 'admin'; state.slug = 'itsco'; });

it.each([Forms, Reports])('links agency reviewers directly to the paper queue in the selected agency', async View => {
  const wrapper = mount(View, { global: { stubs: links } }); await flushPromises();
  const link = wrapper.findAll('a').find(a => a.text().toLowerCase().includes('paper packet'));
  expect(JSON.parse(link.attributes('data-target'))).toEqual({ path: '/itsco/admin/unassigned-documents', query: { agencyId: '2' } });
  wrapper.unmount();
});

it('explains the paper queue to support without exposing an admin-only navigation action', async () => {
  state.role = 'support';
  const wrapper = mount(Forms, { global: { stubs: links } }); await flushPromises();
  expect(wrapper.text()).toContain('Submitted Documents → Unsubmitted Packets');
  expect(wrapper.text()).toContain('Ask an agency administrator');
  expect(wrapper.findAll('a').some(a => a.text().includes('Open paper packet uploads'))).toBe(false);
  wrapper.unmount();
});

it('supports the unprefixed admin route', async () => {
  state.slug = undefined;
  const wrapper = mount(Reports, { global: { stubs: links } }); await flushPromises();
  const link = wrapper.findAll('a').find(a => a.text().includes('Unsubmitted Paper Packets'));
  expect(JSON.parse(link.attributes('data-target')).path).toBe('/admin/unassigned-documents');
  wrapper.unmount();
});
