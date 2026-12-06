import {beforeEach, afterEach, it, expect, vi} from 'vitest';
import api from '../api';
import {cachedLearningCatalog, clearPublicLearningCatalogCache, loadPublicLearningCatalog, publishedTutoringFees} from '../publicLearningCatalog';
vi.mock('../api', () => ({default: {get: vi.fn()}}));
beforeEach(() => { clearPublicLearningCatalogCache(); vi.clearAllMocks(); });
afterEach(() => vi.useRealTimers());
it('shares concurrent public requests and reuses a fresh response between pages', async () => {
  let finish;
  api.get.mockReturnValue(new Promise(resolve => {finish = resolve;}));
  const a = loadPublicLearningCatalog('nlu'), b = loadPublicLearningCatalog('nlu');
  expect(api.get).toHaveBeenCalledTimes(1);
  finish({data: {catalog: {packages: [], tiers: []}}});
  expect(await a).toEqual(await b);
  await loadPublicLearningCatalog('nlu'); expect(api.get).toHaveBeenCalledTimes(1);
  expect(cachedLearningCatalog('nlu')).toEqual({packages: [], tiers: []});
});
it('isolates organizations and provider quotes and refreshes after 60 seconds', async () => {
  vi.useFakeTimers(); api.get.mockResolvedValue({data: {catalog: {packages: []}}});
  await loadPublicLearningCatalog('nlu'); await loadPublicLearningCatalog('itsco');
  await loadPublicLearningCatalog('nlu', 7); await loadPublicLearningCatalog('nlu', 8);
  expect(api.get).toHaveBeenCalledTimes(4);
  vi.advanceTimersByTime(60001); expect(cachedLearningCatalog('nlu')).toBeNull();
  await loadPublicLearningCatalog('nlu'); expect(api.get).toHaveBeenCalledTimes(5);
});
it('allows retry after failures and never guesses an organization', async () => {
  api.get.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({data: {catalog: {packages: []}}});
  await expect(loadPublicLearningCatalog('nlu')).rejects.toThrow('offline');
  expect(await loadPublicLearningCatalog('nlu')).toEqual({packages: []});
  expect(await loadPublicLearningCatalog('')).toBeNull(); expect(api.get).toHaveBeenCalledTimes(2);
});
it('shows only public tutoring fees, including zero, and excludes private pay and other services', () => {
  expect(publishedTutoringFees({tiers: [{fees: {virtual: 0}, pay: {'in-person': 999999}}], rates: [
    {service: 'counseling', format: 'in-person', hourlyRateCents: 20000},
    {service: 'tutoring', format: 'virtual', hourlyRateCents: 6000},
    {service: 'tutoring', format: 'small-group', hourlyRateCents: -1}
  ]})).toEqual([{format: 'virtual', price: '$0–$60'}]);
});
