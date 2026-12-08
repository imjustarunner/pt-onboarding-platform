import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { mount, flushPromises } from '@vue/test-utils';
import { watch } from 'vue';
import router from '../index';
import AgencySelector from '../../components/AgencySelector.vue';
import BrandingProvider from '../../components/BrandingProvider.vue';
import { useAuthStore } from '../../store/auth';
import { useAgencyStore } from '../../store/agency';
import { useOrganizationStore } from '../../store/organization';
import { useBrandingStore } from '../../store/branding';
import { settingsLocationForAgency } from '../../navigation/settingsDestinations.js';
import { readChosenOrganizationId } from '../../utils/workingOrganization.js';
import api from '../../services/api';

// Exercise the shipped routes and guards. Replace leaf views only: the mounted
// selector uses the real router and Pinia, with transport controlled by the test.
vi.mock('vue-router', async (importOriginal) => {
  const actual = await importOriginal();
  const leaf = { render: () => null };
  const routeRecord = (record) => ({
    ...record,
    ...(record.component ? { component: leaf } : {}),
    ...(record.children ? { children: record.children.map(routeRecord) } : {})
  });
  return { ...actual, createRouter: options => actual.createRouter({
    ...options, history: actual.createMemoryHistory(), routes: options.routes.map(routeRecord)
  }) };
});
vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../../components/sstc/MySstcClubsCard.vue', () => ({ default: { render: () => null } }));
vi.mock('../../components/bookClub/BookClubPortalChip.vue', () => ({ default: { render: () => null } }));

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
const companies = [
  { id: 450, slug: 'auricwell-qa-demo', name: 'QA A', color_palette: { primary: '#195731' } },
  { id: 453, slug: 'nlu-qa-demo', name: 'QA B', color_palette: { primary: '#39579a' } }
].map(org => ({ ...org, is_active: true, organization_type: 'agency' }));
const [first, second] = companies;
const user = { id: 1434, role: 'support', status: 'active', agencies: companies };
let wrapper, pinia, block, entered, heldUrl;
const theme = org => ({ agencyName: org.name, colorPalette: org.color_palette, slug: org.slug });

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  pinia = createPinia(); setActivePinia(pinia);
  useAuthStore().setAuth(null, user);
  const agency = useAgencyStore();
  agency.userAgencies = companies;
  agency.agencies = companies;
  block = deferred(); entered = deferred(); heldUrl = '';
  api.post.mockResolvedValue({ data: {} });
  api.get.mockImplementation(async url => {
    if (url === heldUrl) { entered.resolve(); await block.promise; }
    if (url === '/users/me') return { data: user };
    if (url === '/agencies' || url === '/users/me/agencies' || url === '/users/1434/agencies') return { data: companies };
    if (url === '/platform-branding') return { data: { primary_color: '#195731' } };
    for (const org of companies) {
      if (url === '/agencies/slug/' + org.slug || url === '/agencies/' + org.id) return { data: org };
      if (url === '/agencies/portal/' + org.slug + '/theme') return { data: theme(org) };
    }
    return { data: [] };
  });
});
afterEach(() => { block.resolve(); wrapper?.unmount(); vi.clearAllMocks(); });

it.each(['organization lookup', 'branding lookup'])('keeps route, selector, theme and Settings on the final choice after a late %s', async stage => {
  const agency = useAgencyStore(), orgs = useOrganizationStore(), branding = useBrandingStore();
  agency.chooseOrganization(first);
  await router.replace({ path: '/' + first.slug + '/dashboard', force: true });
  wrapper = mount(AgencySelector, { global: { plugins: [pinia, router] } });
  await flushPromises();
  await vi.waitFor(() => expect(agency.userAgencies.map(a => a.id)).toEqual([450, 453]));
  const select = wrapper.get('#agency-selector-org');
  expect(select.element.value).toBe(String(first.id));
  heldUrl = stage === 'organization lookup' ? '/agencies/slug/' + second.slug : '/agencies/portal/' + second.slug + '/theme';
  await select.setValue(second.id);
  await entered.promise;
  const writes = [];
  const stop = watch(() => agency.currentAgency?.id, id => writes.push(id), { flush: 'sync' });
  const latestFinished = deferred(), olderFinished = deferred();
  const stopObserving = router.afterEach((to, from, failure) => {
    if (to.params.organizationSlug === first.slug) latestFinished.resolve(failure);
    if (to.params.organizationSlug === second.slug) olderFinished.resolve(failure);
  });
  try {
    await select.setValue(first.id);
    expect(await latestFinished.promise).toBeUndefined();
    block.resolve();
    expect(await olderFinished.promise).toBeTruthy();
    await flushPromises();
    expect(writes).not.toContain(second.id);
    expect(agency.currentAgency.id).toBe(first.id);
    expect(readChosenOrganizationId(user.id)).toBe(first.id);
    expect(select.element.value).toBe(String(first.id));
    expect(router.currentRoute.value.path).toBe('/' + first.slug + '/dashboard');
    expect(orgs.currentOrganization.id).toBe(first.id);
    expect(branding.activeRouteSlug).toBe(first.slug);
    expect(branding.portalAgency.slug).toBe(first.slug);
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe(first.color_palette.primary);
    expect(router.resolve(settingsLocationForAgency(agency.currentAgency)).href).toContain('agencyId=' + first.id);
  } finally { stop(); stopObserving(); }
});

it('restores original tenant palette immediately on /admin/communications even after second theme ran and returning theme is slow', async () => {
  const agency = useAgencyStore(), branding = useBrandingStore();
  agency.chooseOrganization(first);
  await router.replace({ path: '/' + first.slug + '/admin/communications', query: { mode: 'messages' }, force: true });
  wrapper = mount({ components: { BrandingProvider, AgencySelector }, template: '<BrandingProvider><AgencySelector /></BrandingProvider>' }, { global: { plugins: [pinia, router] } });
  await flushPromises();
  await vi.waitFor(() => expect(agency.userAgencies.map(a => a.id)).toEqual([450, 453]));
  const select = wrapper.get('#agency-selector-org');
  // Switch cleanly to second first so portalAgency becomes second, then simulate stale portalAgency during rapid return.
  await select.setValue(second.id);
  await flushPromises();
  expect(document.documentElement.style.getPropertyValue('--primary')).toBe(second.color_palette.primary);
  const slowReturnTheme = deferred();
  const baseImpl = api.get.getMockImplementation();
  api.get.mockImplementation(async url => {
    if (url === '/agencies/portal/' + first.slug + '/theme') { await slowReturnTheme.promise; return { data: theme(first) }; }
    return baseImpl(url);
  });
  const realNow = Date.now();
  const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => realNow + 60000);
  try {
    await select.setValue(first.id);
    await flushPromises();
    expect(agency.currentAgency.id).toBe(first.id);
    expect(branding.activeRouteSlug).toBe(first.slug);
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe(first.color_palette.primary);
    slowReturnTheme.resolve();
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/' + first.slug + '/admin/communications');
    expect(branding.portalAgency.slug).toBe(first.slug);
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe(first.color_palette.primary);
  } finally { nowSpy.mockRestore(); }
});
