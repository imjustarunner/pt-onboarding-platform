import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../config/config.js', () => ({ default: { nodeEnv: 'development' } }));
import { requestLoggingMiddleware } from '../requestLogging.middleware.js';
afterEach(() => vi.restoreAllMocks());
describe('clinical device recovery request privacy', () => {
  it.each(['/api/clinical-notes/recovery/key', '/api/clinical-notes/recovery/unlock', '/clinical-notes/recovery/unlock'])('suppresses whole recovery body for %s', path => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {}), next = vi.fn();
    const req = { path, method: 'POST', body: { scope: { clientId: 333 }, envelope: { ciphertext: 'synthetic-private-envelope' } } };
    requestLoggingMiddleware(req, {}, next);
    expect(req.sanitizedBody).toBe('[PRIVATE CLINICAL DRAFT RECOVERY]'); expect(next).toHaveBeenCalledOnce();
    expect(log).not.toHaveBeenCalled(); expect(req.body.envelope.ciphertext).toBe('synthetic-private-envelope');
  });
  it.each(['/api/clinical-notes/drafts/44', '/clinical-notes/drafts/44', '/api/clinical-notes/drafts'])('suppresses authored draft and restore text for %s', path => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {}), next = vi.fn();
    const req = { path, method: 'PATCH', body: { restoredFromHistoryId: 7,
      restoredText: { inputText: 'Synthetic private restored narrative', sections: { Narrative: 'Synthetic clinical details' } },
      inputText: 'Synthetic autosave narrative', outputJson: { sections: { Narrative: 'Synthetic authored section' } } } };
    requestLoggingMiddleware(req, {}, next);
    expect(req.sanitizedBody).toBe('[PRIVATE CLINICAL DRAFT]'); expect(next).toHaveBeenCalledOnce(); expect(log).not.toHaveBeenCalled();
    expect(req.body.restoredText.inputText).toBe('Synthetic private restored narrative');
  });
});
