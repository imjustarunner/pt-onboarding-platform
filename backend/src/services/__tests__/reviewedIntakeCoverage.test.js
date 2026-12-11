import {beforeEach,it,expect,vi} from 'vitest';
const insurance=vi.hoisted(()=>({primary:{}}));
vi.mock('../clientInsurance.service.js',()=>({readClientInsurance:async()=>insurance}));
vi.mock('../billingPayerRules.service.js',()=>({loadBillingPayerRules:async()=>[],programForPolicy:()=>({program:'medicaid'})}));
import {clientPrimaryCoverage} from '../clientPrimaryCoverage.service.js';
import {proposeImportedIntakeRepair} from '../importedIntakeDiagnosisRepair.service.js';
const scope={agencyId:3,clientId:2,dateOfService:'2026-12-01',forImportCorrection:true};
const row={id:4,agency_id:3,client_id:2,status:'ready',service_code:'H0031',confirmed_dx_json:[{code:'90791'},{code:'Z63.5',justification:'Independent documented rationale.'}]};
beforeEach(()=>{insurance.primary={insurerName:'Synthetic plan',effectiveDate:'2026-02-01'};});
it.each([{effectiveDate:null},{effectiveDate:'2026-02-30'},{terminationDate:'invalid'},{effectiveDate:'2026-12-02'},{terminationDate:'2026-11-30'}])('holds historical payer-dependent rows with insufficient coverage evidence %j',async(change)=>{
 Object.assign(insurance.primary,change);
 const coverage=await clientPrimaryCoverage(scope);
 expect(coverage.program).toBeNull();
 expect(coverage.payerLabel).toBeUndefined();
 const input={date:scope.dateOfService,imported:true,source:'confirmed',...coverage};
 expect(proposeImportedIntakeRepair({...input,row})).toEqual({disposition:'review',reason:'medicaid_coverage_required_on_service_date'});
 expect(proposeImportedIntakeRepair({...input,row:{...row,confirmed_dx_json:[{code:'90791'}]}})).toMatchObject({disposition:'draft_correction',requiresClinicalReview:true});
});
it('returns an insurer match for a documented effective service date only to a correction caller',async()=>{
 insurance.primary.effectiveDate=scope.dateOfService;
 insurance.primary.terminationDate=scope.dateOfService;
 expect(await clientPrimaryCoverage(scope)).toMatchObject({program:'medicaid',payerLabel:'Synthetic plan'});
 expect((await clientPrimaryCoverage({...scope,forImportCorrection:false})).payerLabel).toBeUndefined();
});
it('holds an impossible date even for a procedure-only correction',()=>{
 expect(proposeImportedIntakeRepair({row,source:'confirmed',imported:true,date:'2026-02-30',program:'medicaid'})).toEqual({disposition:'review',reason:'service_date_or_catalog'});
});
