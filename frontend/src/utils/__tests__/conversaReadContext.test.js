import { describe, expect, it } from 'vitest';
import { createConversaReadContext } from '../conversaReadContext.js';

describe('conversation response ownership', () => {
  it('rejects an old response even after selecting A, B, then A again', () => {
    let scope = 'actor:1/tenant:10/thread:A';
    const reads = createConversaReadContext(() => scope);
    const first = reads.begin();
    scope = 'actor:1/tenant:10/thread:B';
    const second = reads.begin();
    scope = 'actor:1/tenant:10/thread:A';
    const third = reads.begin();
    expect(first.signal.aborted).toBe(true);
    expect(second.signal.aborted).toBe(true);
    expect(first.isCurrent()).toBe(false);
    expect(second.isCurrent()).toBe(false);
    expect(third.isCurrent()).toBe(true);
  });

  it('rejects data when the actor or authorization scope changes without another read', () => {
    let scope = 'actor:1/tenant:10/thread:A';
    const reads = createConversaReadContext(() => scope);
    const request = reads.begin();
    scope = 'actor:2/tenant:10/thread:A';
    expect(request.isCurrent()).toBe(false);
    // The owner may still settle its loading state while data publication is denied.
    expect(request.isLatest()).toBe(true);
    reads.cancel();
    expect(request.isLatest()).toBe(false);
    expect(request.signal.aborted).toBe(true);
  });
});
