import { beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useOrganizationStore } from '../organization';
import { useAuthStore } from '../auth';
import { useBrandingStore } from '../branding';
import { beginOrganizationNavigation } from '../../utils/organizationNavigation.js';
import api from '../../services/api';

vi.mock('../../services/api', () => ({ default: { get: vi.fn() } }));
const first = { id: 450, slug: 'synthetic-first', is_active: true };
const second = { id: 453, slug: 'synthetic-second', is_active: true };

function holdRequest() {
  let resolve, reject;
  const pending = new Promise((yes, no) => { resolve = yes; reject = no; });
  api.get.mockReturnValueOnce(pending);
  return { complete: data => resolve({ data }), reject };
}
beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear(); sessionStorage.clear(); api.get.mockReset();
  useAuthStore().setAuth(null, { id: 777, role: 'support' });
});

it('shares the pending transport when returning to the first slug, applying it for the current waiter only', async () => {
  const orgs = useOrganizationStore();
  const a = holdRequest(), b = holdRequest();
  const oldA = orgs.fetchBySlug(first.slug);
  beginOrganizationNavigation();
  const oldB = orgs.fetchBySlug(second.slug);
  beginOrganizationNavigation();
  const newA = orgs.fetchBySlug(first.slug);
  expect(api.get).toHaveBeenCalledTimes(2);
  b.complete(second);
  expect(await oldB).toBeNull();
  expect(orgs.loading).toBe(true);
  a.complete(first);
  expect(await oldA).toBeNull();
  expect(await newA).toEqual(first);
  expect(orgs.organizationContext.id).toBe(first.id);
  expect(orgs.loading).toBe(false);
});

it('ignores a denied obsolete lookup, including the stored fallback and negative-cache state', async () => {
  localStorage.setItem('userAgencies', JSON.stringify([second]));
  const orgs = useOrganizationStore();
  const blocked = holdRequest();
  const pending = orgs.fetchBySlug(second.slug);
  orgs.setCurrentOrganization(first);
  blocked.reject({ response: { status: 403 } });
  expect(await pending).toBeNull();
  expect(orgs.organizationContext.id).toBe(first.id);
  expect(orgs.error).toBeNull();
  api.get.mockResolvedValueOnce({ data: second });
  expect(await orgs.fetchBySlug(second.slug)).toEqual(second);
  expect(api.get).toHaveBeenCalledTimes(2);
});

it('an explicit clear supersedes pending organization and theme responses', async () => {
  const orgs = useOrganizationStore(), brand = useBrandingStore();
  const a = holdRequest(), b = holdRequest();
  const pending = [orgs.fetchBySlug(first.slug), brand.fetchAgencyTheme(first.slug)];
  orgs.clearOrganization(); brand.clearPortalTheme();
  a.complete(first); b.complete({ agencyName: first.slug });
  await Promise.all(pending);
  expect(orgs.currentOrganization).toBeNull();
  expect(brand.portalAgency).toBeNull();
});

it('rotating the login visit prevents an old response or theme from reaching the new session', async () => {
  const orgs = useOrganizationStore(), brand = useBrandingStore();
  const a = holdRequest(), b = holdRequest();
  const pending = [orgs.fetchBySlug(first.slug), brand.fetchAgencyTheme(first.slug)];
  useAuthStore().setAuth(null, { id: 777, role: 'support' });
  a.complete(first); b.complete({ agencyName: 'Previous visit' });
  await Promise.all(pending);
  expect(orgs.currentOrganization).toBeNull();
  expect(brand.portalAgency).toBeNull();
  api.get.mockResolvedValueOnce({ data: first }).mockResolvedValueOnce({ data: { agencyName: 'Current visit' } });
  await orgs.fetchBySlug(first.slug);
  await brand.fetchAgencyTheme(first.slug);
  expect(api.get).toHaveBeenCalledTimes(4);
  expect(brand.portalAgency.name).toBe('Current visit');
});

it('an explicit login theme survives a late public marketing theme', async () => {
  const brand = useBrandingStore();
  const reply = holdRequest();
  const pending = brand.fetchPublicMarketingHubTheme('synthetic-hub');
  brand.setPortalThemeData({ slug: first.slug, agencyName: 'Current tenant' });
  reply.complete({ agencyName: 'Superseded hub' });
  await pending;
  expect(brand.portalAgency.slug).toBe(first.slug);
});
