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

import { clientPortalInviteUrl } from '../clientPortalContext.service.js';
import { preparePortalInvitationAccess } from '../portalInvitationAccess.service.js';
import { completeClinicalPortalSetup,clinicalEmailPortalLink } from '../clinicalPortalSetupEmail.service.js';

const token = 'a'.repeat(64);
const birthDate = '2000-02-03';
const user = { id: 24, role: 'client', email: 'account@example.test' };
const recipientHash = createHash('sha256').update(user.email).digest('hex');
let consumed,credentials;

beforeEach(() => {
  vi.clearAllMocks();
  consumed = false;credentials={};
  fixture.client.mockResolvedValue({ id: 17, agency_id: 2, date_of_birth: birthDate, guardian_portal_enabled: 1 });
  fixture.user.mockResolvedValue(user);
  fixture.send.mockResolvedValue({ deliveryStatus: 'sent' });
  fixture.execute.mockImplementation(async sql => {
    if (sql.includes('SELECT * FROM clinical_portal_setup_email_links')) {
      return [consumed ? [] : [{ account_id: user.id, client_id: 17, agency_id: 2, recipient_hash: recipientHash, token_hash: 'hashed' }]];
    }
    if (sql.includes('INSERT INTO clinical_portal_setup_email_links'))return [{insertId:1}];
    if (sql.includes('SELECT GET_LOCK')) return [[{ acquired: 1 }]];
    if (sql.includes('FROM client_guardians')) return [[{ ...user, ...credentials, relationship_type: 'self', permissions_json: {} }]];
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

it('carries the client task destination through both password-setup handoffs', async()=>{
  preparePortalInvitationAccess.mockResolvedValue({existingAccount:false,tokenResult:{token:'synthetic-token'}});
  clientPortalInviteUrl.mockReturnValue('/practice/new_account/synthetic-token?redirect=tasks');
  await expect(completeClinicalPortalSetup(token,birthDate,{panel:'documents'})).resolves.toContain('redirect=tasks');
  expect(clientPortalInviteUrl).toHaveBeenLastCalledWith(expect.objectContaining({taskClientId:17,taskPanel:'documents'}));
  consumed=false;
  await completeClinicalPortalSetup(token,birthDate,{emailLink:true,panel:'updates'});
  expect(fixture.send).toHaveBeenLastCalledWith(expect.objectContaining({enrollment:{agencyId:2,clinicalPortal:true,taskClientId:17,taskPanel:'updates'}}));
});

it('uses sign-in for an established password and setup for a prepared account without a permanent password',async()=>{
 const context={clinical:true,portal:{id:2,slug:'practice'},client:{id:17,agency_id:2,date_of_birth:birthDate,guardian_portal_enabled:1}};
 clientPortalInviteUrl.mockReturnValue('https://auricwell.com/practice/login?redirect=tasks');
 credentials={password_hash:'synthetic-established',temporary_password_hash:null};
 const established=await clinicalEmailPortalLink({context,to:user.email,panel:'documents'});
 expect(established).toMatchObject({setupRequired:false,url:expect.stringContaining('/login')});
 expect(fixture.execute.mock.calls.some(([sql])=>sql.includes('INSERT INTO clinical_portal_setup_email_links'))).toBe(false);
 credentials={password_hash:'synthetic-temporary',temporary_password_hash:'synthetic-temporary'};
 const prepared=await clinicalEmailPortalLink({context,to:user.email,panel:'documents'});
 expect(prepared.setupRequired).toBe(true);
 expect(new URL(prepared.url).searchParams.get('panel')).toBe('documents');
 const insert=fixture.execute.mock.calls.find(([sql])=>sql.includes('INSERT INTO clinical_portal_setup_email_links'));
 expect(insert[1][0]).toMatch(/^[a-f0-9]{64}$/);expect(prepared.url).not.toContain(insert[1][0]);
});
