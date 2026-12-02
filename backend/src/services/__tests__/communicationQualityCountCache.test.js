import { expect, it, vi } from 'vitest';
import { createCommunicationQualityCountCache } from '../communicationQualityCountCache.js';

it('coalesces same-agency scans, keeps tenants separate and expires only numeric counts', async () => {
  let clock = 0;
  const load = vi.fn(async id => id * 2);
  const cache = createCommunicationQualityCountCache(load, { now: () => clock });
  expect(await Promise.all([cache.read(2), cache.read('2'), cache.read(3)])).toEqual([4, 4, 6]);
  expect(load).toHaveBeenCalledTimes(2);
  clock = 14999;
  expect(await cache.read(2)).toBe(4);
  expect(load).toHaveBeenCalledTimes(2);
  clock = 15000;
  await cache.read(2);
  expect(load).toHaveBeenCalledTimes(3);
});

it('does not repopulate an invalidated entry when an old scan finishes later', async () => {
  let finish;
  const load = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValue(2);
  const cache = createCommunicationQualityCountCache(load);
  const old = cache.read(1);
  await Promise.resolve();
  cache.clear();
  expect(await cache.read(1)).toBe(2);
  finish(99);
  expect(await old).toBe(99);
  expect(await cache.read(1)).toBe(2);
  expect(load).toHaveBeenCalledTimes(2);
});

it('evicts failures and bounds the number of cached agencies', async () => {
  const failure = new Error('Synthetic unavailable');
  const load = vi.fn().mockRejectedValueOnce(failure).mockResolvedValue(7);
  const cache = createCommunicationQualityCountCache(load, { maxEntries: 2 });
  await expect(cache.read(1)).rejects.toBe(failure);
  expect(await cache.read(1)).toBe(7);
  await cache.read(2); await cache.read(3); await cache.read(1);
  expect(load).toHaveBeenCalledTimes(5);
  await expect(cache.read('1 OR 1=1')).rejects.toThrow('Invalid quality-count agency');
  expect(load).toHaveBeenCalledTimes(5);
});
