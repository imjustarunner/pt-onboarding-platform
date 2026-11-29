import { expect, it } from 'vitest';
import { faxClientLocation, faxTicketLocation } from '../faxWorkflowLinks.js';
it('carries only opaque source identifiers into reviewed intake and opens the saved client on retries', () => {
  const source = { faxId: 'fax-uuid', practiceId: 'practice-uuid', agencyId: 7 };
  const url = new URL(faxClientLocation(source), 'https://example.invalid');
  expect(url.pathname).toBe('/admin/clients');
  expect(Object.fromEntries(url.searchParams)).toEqual({ new: '1', faxId: 'fax-uuid', faxPracticeId: 'practice-uuid', faxAgencyId: '7' });
  expect(faxClientLocation({ ...source, clientId: 42 })).toBe('/admin/clients/42');
  expect(faxTicketLocation(31, 7)).toBe('/tickets?ticketId=31&agencyId=7');
});
