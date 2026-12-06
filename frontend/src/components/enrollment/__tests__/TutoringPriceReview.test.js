import {beforeEach, it, expect, vi} from 'vitest';
import {mount, flushPromises} from '@vue/test-utils';
import PriceReview from '../TutoringPriceReview.vue';
import api from '../../../services/api';
import {clearPublicLearningCatalogCache} from '../../../services/publicLearningCatalog';
vi.mock('../../../services/api', () => ({default: {get: vi.fn()}}));
beforeEach(() => {clearPublicLearningCatalogCache(); vi.clearAllMocks();});
it('displays published rates before signing without claiming a personal price or charge', async () => {
  api.get.mockResolvedValue({data: {catalog: {tiers: [{fees: {virtual: 3200, 'in-person': 3700}}, {fees: {virtual: 6000}}]}}});
  const w = mount(PriceReview, {props: {agencySlug: 'nlu'}}); await flushPromises();
  expect(w.text()).toContain('$32–$60'); expect(w.text()).toContain('$37 per hour');
  expect(w.text()).toContain('exact price'); expect(w.text()).toContain('does not book sessions or authorize charges');
  await w.setProps({locale: 'es'}); expect(w.text()).toContain('por hora'); expect(w.text()).toContain('no reserva sesiones'); w.unmount();
});
it('offers a retry and contact fallback without blocking or inventing a fee', async () => {
  api.get.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({data: {catalog: {packages: []}}});
  const w = mount(PriceReview, {props: {agencySlug: 'nlu'}}); await flushPromises();
  expect(w.text()).toContain('confirm the current rate'); expect(w.text()).not.toContain('$');
  await w.get('button').trigger('click'); await flushPromises(); expect(w.find('button').exists()).toBe(false); w.unmount();
});
