import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({default: {execute: vi.fn()}, onTableWrite: vi.fn()}));
vi.mock('../../models/SupervisorAssignment.model.js', () => ({
  default: {listClaimBillingSupervisorOptions: vi.fn(), resolveClaimBillingSupervisorId: vi.fn()}
}));
import pool from '../../config/database.js';
import SupervisorAssignment from '../../models/SupervisorAssignment.model.js';
import { getProviderClaimBillingMode, setProviderClaimBillingMode } from '../resolveClaimProviders.service.js';

const scope = {agencyId: 8, providerUserId: 42};
beforeEach(() => vi.resetAllMocks());

it('uses the stored preference for the named practice and provider, then reads it back after saving', async () => {
  const row = {claim_billing_mode: 'self', claim_billing_supervisor_user_id: null};
  pool.execute.mockImplementation(async (sql, params) => {
    if (sql.trim().startsWith('UPDATE')) {
      expect(params).toEqual(['billing_supervisor', 51, 8, 42]);
      row.claim_billing_mode = params[0];
      row.claim_billing_supervisor_user_id = params[1];
      return [{}];
    }
    expect(params).toEqual([8, 42]);
    return [[row]];
  });
  SupervisorAssignment.listClaimBillingSupervisorOptions.mockResolvedValue([{id: 51}]);
  SupervisorAssignment.resolveClaimBillingSupervisorId.mockResolvedValue(51);
  expect((await getProviderClaimBillingMode({...scope, requireStoredSetting: true})).mode).toBe('self');
  const saved = await setProviderClaimBillingMode({...scope, mode:'billing_supervisor', billingSupervisorUserId:51});
  expect(saved).toMatchObject({mode:'billing_supervisor', billingSupervisorUserId:51});
});

it('reports an unavailable setting when the affiliation or billing settings schema is missing', async () => {
  pool.execute.mockResolvedValueOnce([[]]);
  await expect(getProviderClaimBillingMode({...scope, requireStoredSetting: true})).rejects.toMatchObject({status:404});
  pool.execute.mockRejectedValueOnce(Object.assign(new Error('unknown column'), {code:'ER_BAD_FIELD_ERROR'}));
  await expect(getProviderClaimBillingMode({...scope, requireStoredSetting: true})).rejects.toMatchObject({status:503});
});
