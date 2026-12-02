import { beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ load: vi.fn(), invalidate: null }));
vi.mock('../../config/database.js', () => ({ default: { fixture: true }, onTableWrite: (table, invalidate) => {
  if (table === 'user_communications') mocks.invalidate = invalidate;
} }));
vi.mock('../outboundEmailQuality.service.js', () => ({ countAgencyCommunicationQualityIssues: mocks.load }));
import { countBadgeCommunicationQualityIssues } from '../communicationBadgeQuality.service.js';

beforeEach(() => { mocks.invalidate(); mocks.load.mockReset().mockImplementation(async id => id); });
it('reuses only numeric per-agency counts and deduplicates the supplied agency set', async () => {
  expect(await countBadgeCommunicationQualityIssues([2, 2, 3])).toBe(5);
  expect(await countBadgeCommunicationQualityIssues([2])).toBe(2);
  expect(mocks.load).toHaveBeenCalledTimes(2);
  expect(mocks.load).toHaveBeenCalledWith(2, { pool: { fixture: true } });
});
it('invalidates on a communication write before the next badge read', async () => {
  await countBadgeCommunicationQualityIssues([2]);
  mocks.load.mockResolvedValue(7); mocks.invalidate();
  expect(await countBadgeCommunicationQualityIssues([2])).toBe(7);
  expect(mocks.load).toHaveBeenCalledTimes(2);
});
