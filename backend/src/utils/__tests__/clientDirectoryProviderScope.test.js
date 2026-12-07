import { describe, expect, it } from 'vitest';
import { clientDirectoryProviderScope } from '../clientDirectoryProviderScope.js';

describe('provider directory authorization', () => {
  it.each(['provider', 'provider_plus'])('scopes %s even when the browser omits a provider filter', role => {
    expect(clientDirectoryProviderScope({ id: 73, role }, {})).toEqual({ ownCaseload: false, providerId: 73 });
  });
  it.each([{}, { provider_id: '' }, { provider_id: '999' }, { provider_id: '0' }, { caseload: 'all' }])('cannot broaden provider scope with query %j', query => {
    expect(clientDirectoryProviderScope({ id: 73, role: 'provider' }, query).providerId).toBe(73);
  });
  it.each([null, undefined, 0, -1, 'not-an-id'])('fails closed for invalid restricted identity %s', id => {
    expect(() => clientDirectoryProviderScope({ id, role: 'provider' }, {})).toThrow(expect.objectContaining({ status: 403 }));
  });
  it('preserves backoffice provider filtering and agency directory access', () => {
    expect(clientDirectoryProviderScope({ id: 5, role: 'admin' }, {})).toEqual({ ownCaseload: false, providerId: undefined });
    expect(clientDirectoryProviderScope({ id: 5, role: 'support' }, { provider_id: '91' }).providerId).toBe('91');
  });
  it('preserves explicitly requested own caseload for broader authorized roles', () => {
    expect(clientDirectoryProviderScope({ id: 5, role: 'admin' }, { caseload: 'mine', provider_id: '91' }))
      .toEqual({ ownCaseload: true, providerId: 5 });
  });
});
