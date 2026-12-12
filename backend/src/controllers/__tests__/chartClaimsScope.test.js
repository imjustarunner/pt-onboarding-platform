import {beforeEach, expect, it, vi} from 'vitest';
import clinicalPool from '../../config/clinicalDatabase.js';
import ClinicalEligibilityService from '../../services/clinicalEligibility.service.js';
import {visibleClinicalWork} from '../../services/clinicalWorkArchiveRead.service.js';
import {listMedicalClaims} from '../medicalBilling.controller.js';

vi.mock('../../config/clinicalDatabase.js', () => ({default:{execute:vi.fn()}}));
vi.mock('../../services/clinicalEligibility.service.js', () => ({default:{ensureAgencyAccess:vi.fn()}}));
vi.mock('../../services/clinicalWorkArchiveRead.service.js', async importOriginal => ({...await importOriginal(),visibleClinicalWork:vi.fn()}));

const response = () => ({status:vi.fn().mockReturnThis(), set:vi.fn().mockReturnThis(), json:vi.fn()});
const request = clientId => ({user:{id:4001},query:{view:'chart',agencyId:'16',clientId}});
beforeEach(() => vi.resetAllMocks());

it('filters by agency and child before grouping claims and returns only chart summary fields', async () => {
  const row = {id:32,claimId:32,agency_id:16,client_id:156,metadata_json:'{}',claim_number:'016-2026-12-003',claim_status:'held',date_of_service:'2026-12-04',payer_sequence:2,amount_cents:426};
  clinicalPool.execute.mockResolvedValueOnce([[row]])
    .mockResolvedValueOnce([[{agency_id:16,clinical_claim_id:32,root_claim_id:32,public_reference:'016-2026-12-003',attempt_reference:'016-2026-12-003'}]])
    .mockResolvedValueOnce([[]]);
  visibleClinicalWork.mockResolvedValue([row]);
  const res = response(), next = vi.fn();
  await listMedicalClaims(request('156'),res,next);
  expect(next).not.toHaveBeenCalled();
  expect(ClinicalEligibilityService.ensureAgencyAccess).toHaveBeenCalledWith({reqUser:{id:4001},agencyId:16});
  const [sql,bind] = clinicalPool.execute.mock.calls[0];
  expect(sql).toMatch(/WHERE agency_id = \? AND is_deleted = 0 AND client_id = \?/);
  expect(bind).toEqual([16,156]);
  expect(res.json).toHaveBeenCalledWith({visitsWithoutClaim:[],claims:[{id:32,dateOfService:'2026-12-04',status:'held',number:'016-2026-12-003',payerSequence:2}]});
});
it('rejects an unspecified or invalid chart scope before reading claims',async () => {
  for(const clientId of [undefined,'','invalid','-1','1.5']){
    const res=response();
    await listMedicalClaims(request(clientId),res,vi.fn());
    expect(res.status).toHaveBeenCalledWith(400);
  }
  expect(clinicalPool.execute).not.toHaveBeenCalled();
});
it('honors agency access and archived work before returning a list',async () => {
  const denied=new Error('Forbidden');
  ClinicalEligibilityService.ensureAgencyAccess.mockRejectedValueOnce(denied);
  const next=vi.fn();await listMedicalClaims(request('156'),response(),next);
  expect(next).toHaveBeenCalledWith(denied);expect(clinicalPool.execute).not.toHaveBeenCalled();
  clinicalPool.execute.mockResolvedValue([[]]).mockResolvedValueOnce([[{id:32,claimId:32}]]);
  visibleClinicalWork.mockResolvedValue([]);
  const res=response();await listMedicalClaims(request('156'),res,vi.fn());
  expect(res.json).toHaveBeenCalledWith({visitsWithoutClaim:[],claims:[]});
});
