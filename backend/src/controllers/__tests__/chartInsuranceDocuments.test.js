import { beforeEach, it, expect, vi } from 'vitest';
import pool from '../../config/database.js';
import { resolveClientRecordAccess } from '../../services/clientRecordAccess.service.js';
import { requireClientAccountSupport } from '../../services/clientAccountSupportAccess.service.js';
import { logClientAccess } from '../../services/clientAccessLog.service.js';
import { getClientInsuranceCard } from '../client.controller.js';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()},onTableWrite:vi.fn()}));
vi.mock('../../services/clientRecordAccess.service.js',()=>({resolveClientRecordAccess:vi.fn()}));
vi.mock('../../services/clientAccountSupportAccess.service.js',()=>({requireClientAccountSupport:vi.fn()}));
vi.mock('../../models/GuardianInsuranceProfile.model.js',()=>({default:{},decodeInsuranceProfile:row=>row}));
vi.mock('../../services/clientAccessLog.service.js',()=>({logClientAccess:vi.fn()}));
import { isCardReviewer } from '../../services/insuranceCards/scope.js';
import { requireBillingStaff } from '../../services/familyLedger/policy.js';
vi.mock('../../services/insuranceCards/scope.js',()=>({isCardReviewer:vi.fn()}));
vi.mock('../../services/familyLedger/policy.js', async importOriginal=>({...await importOriginal(),requireBillingStaff:vi.fn()}));
const req=(role='provider')=>({user:{role,id:203},params:{id:'801'},query:{view:'documents'}});
const res=()=>({set:vi.fn().mockReturnThis(),status:vi.fn().mockReturnThis(),json:vi.fn()});
beforeEach(()=>{vi.resetAllMocks();isCardReviewer.mockResolvedValue(true);resolveClientRecordAccess.mockResolvedValue({ok:true});});
it('lists only slot references for the chart, using the authorized agency and child association', async()=>{
  pool.execute.mockResolvedValueOnce([[{agency_id:17}]]).mockResolvedValueOnce([[{id:31,primary_card_front_url:'private-storage',privateGuardianName:'Synthetic',secondary_back_url:'other-private-storage'}]]);
  const response=res(), next=vi.fn();
  await getClientInsuranceCard(req(),response,next);
  expect(next).not.toHaveBeenCalled();
  expect(resolveClientRecordAccess).toHaveBeenCalledWith({userId:203,role:'provider',clientId:801});
  expect(requireBillingStaff).toHaveBeenCalledWith(expect.objectContaining({id:203}),17);
  const [sql,bindings]=pool.execute.mock.calls[1];
  expect(sql).toContain('g.profile_id=p.id AND g.agency_id=p.agency_id AND g.client_id=?');
  expect(bindings).toEqual([17,801,801]);
  expect(response.json).toHaveBeenCalledWith({documents:[{profileId:31,slot:'primary_front'},{profileId:31,slot:'secondary_back'}]});
  expect(logClientAccess).toHaveBeenCalledWith(expect.anything(),801,'view_insurance_card_list');
});
it('denies a provider outside the chart and requires the existing support account check',async()=>{
  resolveClientRecordAccess.mockResolvedValueOnce({ok:false,status:403,message:'Outside caseload'});
  const denied=res();await getClientInsuranceCard(req(),denied,vi.fn());
  expect(denied.status).toHaveBeenCalledWith(403);expect(pool.execute).not.toHaveBeenCalled();
  pool.execute.mockResolvedValueOnce([[{agency_id:17}]]);
  const next=vi.fn();requireClientAccountSupport.mockRejectedValueOnce(new Error('No account permission'));
  await getClientInsuranceCard(req('support'),res(),next);expect(next).toHaveBeenCalled();expect(pool.execute).toHaveBeenCalledTimes(1);
});

it('keeps chart list and file access within the designated team with billing access',async()=>{
  isCardReviewer.mockResolvedValue(false);
  for(const query of [{view:'documents'},{slot:'primary_front'}]){
    const response=res();await getClientInsuranceCard({...req(),query},response,vi.fn());
    expect(response.status).toHaveBeenCalledWith(403);
  }
  expect(pool.execute).not.toHaveBeenCalled();
  isCardReviewer.mockResolvedValue(true);
  pool.execute.mockResolvedValueOnce([[{agency_id:17}]]);
  const denied=Object.assign(new Error('Restricted'),{status:403});
  requireBillingStaff.mockRejectedValueOnce(denied);
  const next=vi.fn();await getClientInsuranceCard(req(),res(),next);
  expect(next).toHaveBeenCalledWith(denied);
  expect(pool.execute).toHaveBeenCalledTimes(1);
});
