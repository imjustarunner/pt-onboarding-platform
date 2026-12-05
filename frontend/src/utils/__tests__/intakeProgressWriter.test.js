import { expect, it, vi } from 'vitest';
import { createIntakeProgressWriter } from '../intakeProgressWriter.js';
const payload = answer => ({ sessionToken: 'synthetic', intakeData: { answer, progressSnapshot: {savedAt: Date.now()} } });
it('coalesces pending changes, ignores timestamp-only saves and retries failures', async () => {
  const write = vi.fn().mockResolvedValue({});
  const save = createIntakeProgressWriter(write);
  await Promise.all([save(payload('first')), save(payload('latest')), save(payload('latest'))]);
  expect(write).toHaveBeenCalledTimes(1);
  expect(write.mock.calls[0][0].intakeData.answer).toBe('latest');
  await save(payload('latest'));
  expect(write).toHaveBeenCalledTimes(1);
  write.mockRejectedValueOnce(new Error('offline'));
  await expect(save(payload('retry'))).rejects.toThrow('offline');
  await save(payload('retry'));
  expect(write).toHaveBeenCalledTimes(3);
});
it('serializes writes so a slow older save cannot overwrite a required newer save', async () => {
  let release;
  const first = new Promise(resolve => {release = resolve;});
  const saved = [];
  const save = createIntakeProgressWriter(async value => {
    if (value.intakeData.answer === 'old') await first;
    saved.push(value.intakeData.answer);
  });
  const old = save(payload('old'));
  await Promise.resolve(); await Promise.resolve();
  const latest = save(payload('new'));
  release(); await Promise.all([old, latest]);
  expect(saved).toEqual(['old', 'new']);
});
