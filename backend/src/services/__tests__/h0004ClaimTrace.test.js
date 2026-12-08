import { expect, it, vi } from 'vitest';
import { resolveNoteAidBillingCodes as preview, restoreBillingPrimaryUnits } from '../../../../frontend/src/utils/noteAidBillingAddons.js';
import { resolveNoteAidBillingCodes as generate } from '../../utils/noteAidBillingAddons.js';
import { approvedH0004Units, checkH0004Lines } from '../h0004ClaimUnits.service.js';
import { priceNewClaimLines } from '../newClaimFees.service.js';
import { buildClaimMdJsonClaim } from '../claimMd.service.js';

const rule = async () => ({ service_code:'H0004', unit_calc_mode:'MEDICAID_8_MINUTE_LADDER', unit_minutes:15, max_units_per_session:4, is_active:1 });
const patient = { firstName:'Demo', lastName:'Example', dateOfBirth:'1980-01-01', sex:'F', addressLine1:'99 Example Road', city:'Denver', state:'CO', postalCode:'80000' };
const insurance = { verifiedForClaims:true, acceptAssignment:true, patient, primary:{ payerId:'SYNTH', memberId:'TEST', subscriberFirstName:patient.firstName, subscriberLastName:patient.lastName, subscriberDob:patient.dateOfBirth, subscriberSex:'F', subscriberAddressLine1:patient.addressLine1, subscriberCity:patient.city, subscriberState:'CO', subscriberPostalCode:'80000', relationshipToSubscriber:'self' } };
const claim = { id:1, agency_id:2, billing_npi:'1215615711', rendering_npi:'1234567893', diagnosis_codes_json:['F41.9'], place_of_service:'11', date_of_service:'2026-11-02' };
const practice = { name:'Demo Practice', tax_id:'123456789', phone_number:'3035550100', street_address:'10 Example St', city:'Denver', state:'CO', postal_code:'802021234' };
it.each([[60,4],[15,1]])('carries %i signed minutes through pricing and the Claim.MD formatter',async(minutes,expected)=>{
  const input = {primaryCode:'H0004',durationMinutes:minutes};
  expect(preview(input).primaryUnits).toBe(expected);
  const metadata = {sessionContext:{durationMinutes:minutes},billingPrimaryUnits:generate(input).primaryUnits};
  expect(restoreBillingPrimaryUnits(JSON.parse(JSON.stringify(metadata)).billingPrimaryUnits)).toBe(expected);
  const {units} = await approvedH0004Units(2,metadata,rule);
  expect(units).toBe(expected);
  const [priced] = await priceNewClaimLines({lines:[{procedureCode:'H0004',units}]},async ({units})=>({amountCents:2500*units}),async()=>({modifiers:[]}));
  const line={procedure_code:priced.procedureCode,units:priced.units,charge_cents:priced.chargeCents};
  checkH0004Lines([line],units);
  expect(buildClaimMdJsonClaim(claim,[line],{insurance,practice}).charge[0]).toMatchObject({units:String(expected),charge:(25*expected).toFixed(2)});
});
it('blocks conflicts, missing documentation and out-of-band duration',async()=>{
  for(const meta of [{},{durationMinutes:60,billingPrimaryUnits:1},{durationMinutes:75,billingPrimaryUnits:5}])
    await expect(approvedH0004Units(2,meta,rule)).rejects.toMatchObject({status:409});
  expect(()=>checkH0004Lines([{procedure_code:'H0004',units:1}],4)).toThrow();
});
