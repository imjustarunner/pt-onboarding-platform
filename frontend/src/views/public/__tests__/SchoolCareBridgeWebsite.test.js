import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { publicDomainHistory, publicSitePaths } from '../../../utils/publicDomainRouting.js';
import Website from '../SchoolCareBridgeWebsite.vue';
import ContactForm from '../../../components/public/PublicWebsiteContactForm.vue';
import api from '../../../services/api';

vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
const wrappers = [];
async function render(publicPath) {
  const host = 'schoolcarebridge.org';
  const router = createRouter({
    history: publicDomainHistory(createMemoryHistory(), host),
    routes: [{ path: '/schoolcarebridge/:section?', component: Website }]
  });
  await router.push(publicSitePaths(host).internal(publicPath));
  const wrapper = mount(Website, { global: { plugins: [router], stubs: {
    SchoolCareBridgePortalPreview: true, SchoolCareBridgeProgramCatalog: true
  } } });
  wrappers.push(wrapper);
  await flushPromises();
  return { wrapper, router };
}
beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation(async url => {
    if (url.startsWith('/public/marketing-pages/')) return { data: { page: {
      slug: url.split('/').at(-1), branding: {}
    } } };
    if (url === '/schoolcarebridge/partners') return { data: { partners: [] } };
    if (url === '/public/agency-support/mh4kidz') return { data: {
      categories: [{ id: 'general', label: 'General inquiry' }], recaptchaRequired: false
    } };
    throw Error('Unexpected mocked read: ' + url);
  });
});
afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()));

describe('SchoolCareBridge public page content', () => {
  it.each([
    ['/contact', 'Contact SchoolCareBridge'],
    ['/for-families', 'A clearer path to support for your family.'],
    ['/pricing', 'Plan the right support for your school community.']
  ])('renders actual page content on direct entry to %s', async (url, heading) => {
    const { wrapper } = await render(url);
    expect(wrapper.findAll('h1')).toHaveLength(1);
    expect(wrapper.get('h1').text()).toBe(heading);
    expect(wrapper.text()).not.toContain('Page not found');
    expect(wrapper.get('.scb-editorial-copy p.scb-lead').text().length).toBeGreaterThan(30);
    expect(document.head.querySelector('link[rel="canonical"]').href).toBe('https://schoolcarebridge.org' + url);
    expect(api.post).not.toHaveBeenCalled();
  });
  it('uses the existing operator contact form without submitting anything on view', async () => {
    const { wrapper } = await render('/contact');
    expect(wrapper.findComponent(ContactForm).props('agencySlug')).toBe('mh4kidz');
    expect(wrapper.get('#contact-form form').exists()).toBe(true);
    expect(wrapper.text()).toContain('Do not share protected health information here');
    expect(api.get).toHaveBeenCalledWith('/public/agency-support/mh4kidz', expect.any(Object));
    expect(api.post).not.toHaveBeenCalled();
  });
  it('offers family and pricing next steps and keeps unknown pages as not found', async () => {
    const { wrapper, router } = await render('/for-families');
    expect(wrapper.get('.scb-family-next a[href="/contact"]').text()).toContain('Contact');
    await wrapper.get('.scb-family-next a[href="/contact"]').trigger('click');
    await flushPromises();
    expect(wrapper.findComponent(ContactForm).exists()).toBe(true);
    await router.push('/schoolcarebridge/pricing');
    await flushPromises();
    expect(wrapper.get('.scb-pricing-next').text()).toContain('Clinical care');
    expect(wrapper.get('.scb-pricing-next a[href="/contact"]').text()).toContain('pricing');
    await router.push('/schoolcarebridge/not-a-page');
    await flushPromises();
    expect(wrapper.get('h1').text()).toBe('Page not found');
    expect(api.post).not.toHaveBeenCalled();
  });
});
