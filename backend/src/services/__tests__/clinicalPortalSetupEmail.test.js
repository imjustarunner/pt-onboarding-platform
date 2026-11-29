import { createHash } from 'node:crypto';
import { beforeEach, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({
  execute: vi.fn(), release: vi.fn(), client: vi.fn(), user: vi.fn(), send: vi.fn()
}));
vi.mock('../../config/database.js', () => ({
  default: {
    execute: fixture.execute,
    getConnection: async () => ({ execute: fixture.execute, release: fixture.release })
  },
  onTableWrite: vi.fn()
}));
vi.mock('../../models/Client.model.js', () => ({ default: { findById: fixture.client } }));
vi.mock('../../models/User.model.js', () => ({ default: { findById: fixture.user } }));
vi.mock('../clientPortalContext.service.js', () => ({
  resolveClientPortalContext: async () => ({ clinical: true, portal: { id: 2, slug: 'practice' } }),
  clientPortalInviteUrl: vi.fn()
}));
vi.mock('../passwordRecovery.service.js', () => ({
  requestPasswordRecoveryEmail: fixture.send, pickRecipientEmail: user => user.email
}));
vi.mock('../personalPortalPreparation.service.js', () => ({ preparePersonalPortal: vi.fn() }));
vi.mock('../portalInvitationAccess.service.js', () => ({ preparePortalInvitationAccess: vi.fn() }));
vi.mock('../clientChartTypes.service.js', () => ({ readChartTypes: vi.fn(), personalContactReviewReason: vi.fn() }));
vi.mock('../guardianClientPrivacy.service.js', () => ({ guardianClientPrivacy: async () => false }));

import { completeClinicalPortalSetup } from '../clinicalPortalSetupEmail.service.js';

const token = 'a'.repeat(64);
const birthDate = '2000-02-03';
const user = { id: 24, role: 'client', email: 'account@example.test' };
const recipientHash = createHash('sha256').update(user.email).digest('hex');
let consumed;

beforeEach(() => {
  vi.clearAllMocks();
  consumed = false;
  fixture.client.mockResolvedValue({ id: 17, agency_id: 2, date_of_birth: birthDate, guardian_portal_enabled: 1 });
  fixture.user.mockResolvedValue(user);
  fixture.send.mockResolvedValue({ deliveryStatus: 'sent' });
  fixture.execute.mockImplementation(async sql => {
    if (sql.includes('SELECT * FROM clinical_portal_setup_email_links')) {
      return [consumed ? [] : [{ account_id: user.id, client_id: 17, agency_id: 2, recipient_hash: recipientHash, token_hash: 'hashed' }]];
    }
    if (sql.includes('SELECT GET_LOCK')) return [[{ acquired: 1 }]];
    if (sql.includes('FROM client_guardians')) return [[{ ...user, relationship_type: 'self', permissions_json: {} }]];
    if (sql.includes('SUM(failed_attempts)')) return [[{ failures: 0 }]];
    if (sql.includes('SET used_at=')) consumed = true;
    else if (!sql.includes('RELEASE_LOCK') && !sql.includes('SET failed_attempts=')) throw new Error('Unexpected setup query');
    return [{}];
  });
});

it('accepts a retry after a failed handoff, then consumes the request after the email is accepted', async () => {
  fixture.send.mockResolvedValueOnce({ deliveryStatus: 'failed' });
  await expect(completeClinicalPortalSetup(token, birthDate, { emailLink: true })).rejects.toMatchObject({ status: 503 });
  expect(consumed).toBe(false);
  await expect(completeClinicalPortalSetup(token, birthDate, { emailLink: true })).resolves.toBeNull();
  expect(fixture.send).toHaveBeenLastCalledWith(expect.objectContaining({
    targetUser: user, email: user.email, organizationSlug: 'practice', enrollment: { agencyId: 2, clinicalPortal: true }
  }));
  await expect(completeClinicalPortalSetup(token, birthDate, { emailLink: true })).rejects.toMatchObject({ status: 410 });
  expect(fixture.send).toHaveBeenCalledTimes(2);
  expect(fixture.release).toHaveBeenCalledTimes(2);
});

it('checks the birth date and current recovery recipient before sending', async () => {
  await expect(completeClinicalPortalSetup(token, '2000-02-02', { emailLink: true })).rejects.toMatchObject({ status: 400 });
  fixture.user.mockResolvedValue({ ...user, email: 'different@example.test' });
  await expect(completeClinicalPortalSetup(token, birthDate, { emailLink: true })).rejects.toMatchObject({ status: 410 });
  expect(fixture.send).not.toHaveBeenCalled();
  expect(consumed).toBe(false);
});
