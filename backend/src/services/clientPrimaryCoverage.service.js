import { readClientInsurance } from './clientInsurance.service.js';
import { loadBillingPayerRules, programForPolicy } from './billingPayerRules.service.js';

/** Use the chart's coverage category and service dates, never a task's old payer label. */
export async function clientPrimaryCoverage({clientId,agencyId,dateOfService,forImportCorrection=false}) {
  const insurance=await readClientInsurance(clientId,agencyId), primary=insurance?.primary;
  if(!primary) return {program:null,medicaid:false,reason:'No primary coverage is recorded. Confirm Medicaid coverage in Insurance.'};
  if((primary.effectiveDate && primary.effectiveDate>dateOfService) || (primary.terminationDate && primary.terminationDate<dateOfService)) {
    return {program:null,medicaid:false,reason:'The recorded primary coverage does not cover this date of service.'};
  }
  const classification=programForPolicy(primary,await loadBillingPayerRules(agencyId));
  return {...(forImportCorrection ? {payerLabel:primary.insurerName || null} : {}),program:classification.program || null,medicaid:classification.program==='medicaid',reason:classification.error || (classification.program==='medicaid' ? '' : 'This workflow is only for Medicaid clients. The recorded primary coverage is not Medicaid.')};
}
