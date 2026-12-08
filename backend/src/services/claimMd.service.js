import { insuranceClaimPrimaryIssue } from './insuranceClaimPrimaryDiagnosis.js';
import { claimResubmissionFields } from './claimResubmissionPolicy.js';
import { assertLiveClearinghouseAgency } from './syntheticClearinghouseGuard.service.js';
import { normalizeUsStateCode } from '../utils/usStateTimezone.js';
import { policyIsMedicaid } from '../utils/insurancePaymentPolicy.js';
import { insuranceSubscriberIssues } from '../../../frontend/src/navigation/paperInsuranceReview.js';
import { observeClaimMdData } from './claimMdDataMonitor.service.js';
import { claimMdFailure,claimMdSystemErrors } from './claimMdEligibilityErrors.js';
import { isPerfIsolationEnabled, perfSyntheticBlockedResult } from '../utils/perfIsolation.js';
/**
 * Claim.MD clearinghouse adapter (https://api.claim.md/).
 * AccountKey is required on every call. Responses are passthrough JSON/text.
 */

const CLAIM_MD_BASE = String(process.env.CLAIM_MD_API_BASE || 'https://svc.claim.md/services').replace(/\/$/, '');

async function postForm(path, fields = {}, agencyId, {timeoutMs=30000}={}) {
  if (isPerfIsolationEnabled()) {
    perfSyntheticBlockedResult('claim_md', path);
    throw Object.assign(new Error('PERF_ISOLATION_BLOCKED: Claim.MD calls are disabled in isolated perf mode'), { status: 503, code: 'PERF_ISOLATION_BLOCKED' });
  }
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined || v === null) continue;
    body.append(k, String(v));
  }
  let resp;
  try { resp = await fetch(`${CLAIM_MD_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
    body
  }); } catch(error) {
    if(path==='/eligdata/')throw claimMdFailure({timeout:['TimeoutError','AbortError'].includes(error?.name),network:true});
    throw error;
  }
  const text = await resp.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-JSON response
  }
  if (!resp.ok) {
    if(path==='/eligdata/')throw claimMdFailure({httpStatus:resp.status,body:json,rawText:text,secretValues:[fields.AccountKey]});
    const err = new Error(`Claim.MD request failed (HTTP ${resp.status})`);
    err.status = resp.status >= 400 && resp.status < 600 ? resp.status : 502;
    throw err;
  }
  const eligibility=path==='/eligdata/';
  const systemErrors=eligibility?claimMdSystemErrors(json):[];
  const members=json?.elig??json?.result?.elig;
  const validEligibility=members&&typeof members==='object'&&(Array.isArray(members)?members.length>0: Object.keys(members).length>0);
  if (!json || typeof json !== 'object' || (eligibility?systemErrors.length||!validEligibility:json.error || json.errors)) {
    await observeClaimMdData({agencyId,endpoint:path.replaceAll('/',''),failure:'invalid_api_response'});
    if(eligibility)throw claimMdFailure({httpStatus:resp.status,body:json,rawText:text,secretValues:[fields.AccountKey],invalidResponse:!validEligibility});
    throw Object.assign(new Error('Claim.MD returned an error or an invalid response. Check the account configuration in Claim.MD.'), { status: 502 });
  }
  await observeClaimMdData({agencyId,payerId:fields.payerid,endpoint:path.replaceAll('/',''),result:json});
  return json;
}

/**
 * Upload a claim file (JSON/CSV/837P content as string).
 */
export async function uploadClaims({ agencyId, accountKey, fileContents, filename = 'claims.json' }) {
  if (isPerfIsolationEnabled()) {
    perfSyntheticBlockedResult('claim_md_upload', filename);
    throw Object.assign(new Error('PERF_ISOLATION_BLOCKED: Claim.MD upload is disabled in isolated perf mode'), { status: 503, code: 'PERF_ISOLATION_BLOCKED' });
  }
  await assertLiveClearinghouseAgency(agencyId);
  const body = new FormData();
  body.append('AccountKey', accountKey);
  body.append('Filename', filename);
  body.append('File', new Blob([fileContents], { type: 'application/json' }), filename);
  const response = await fetch(`${CLAIM_MD_BASE}/upload/`, { method:'POST', headers:{Accept:'application/json'}, body, signal:AbortSignal.timeout(30000) });
  if (!response.ok) throw Object.assign(new Error('Claim.MD upload failed; review submission status before retrying'), { status:502 });
  let result;
  try { result = await response.json(); }
  catch { await observeClaimMdData({agencyId,endpoint:'upload',failure:'invalid_api_response'}); throw Object.assign(new Error('Claim.MD returned an unreadable upload response; review submission status before retrying'),{status:502}); }
  if (!result || typeof result !== 'object') {
    await observeClaimMdData({agencyId,endpoint:'upload',failure:'invalid_api_response'});
    throw Object.assign(new Error('Claim.MD returned an invalid upload response; review submission status before retrying'),{status:502});
  }
  await observeClaimMdData({agencyId,endpoint:'upload',result});
  if (result.error || result.errors) throw Object.assign(new Error('Claim.MD rejected the upload; review the clearinghouse response'), { status:422 });
  return result;
}

/** Incremental response download — ResponseID=0 for first pull. */
export async function fetchResponses({ agencyId, accountKey, responseId = '0' }) {
  return postForm('/response/', {
    AccountKey: accountKey,
    ResponseID: String(responseId)
  }, agencyId);
}

export async function fetchEraList({ agencyId, accountKey, page = '1', taxId }) {
  return postForm('/eralist/', {
    AccountKey: accountKey,
    Page: String(page), TaxID: taxId, NewOnly: '0'
  }, agencyId);
}

// Call only after an agency-scoped ERA directory lookup verifies its ownership.
export async function fetchEraData({ agencyId, accountKey, eraId }) {
  return postForm('/eradata/', { AccountKey: accountKey, eraid: eraId }, agencyId);
}

export async function requestEligibilityJson({ agencyId, accountKey, payload }) {
  await assertLiveClearinghouseAgency(agencyId);
  return postForm('/eligdata/', {
    ...(payload && typeof payload === 'object' ? payload : {}),
    AccountKey: accountKey
  }, agencyId, {timeoutMs:100000});
}

export function fetchPayers({ agencyId, accountKey, payerId, payerName }) {
  return postForm('/payerlist/', { AccountKey: accountKey, payerid: payerId, payer_name: payerName }, agencyId);
}

export async function requestEnrollment({ agencyId, accountKey, payerId, enrollmentType, practice, npi, contact, contactEmail }) {
  await assertLiveClearinghouseAgency(agencyId);
  return postForm('/enroll/', { AccountKey: accountKey, payerid: payerId, enroll_type: enrollmentType,
    prov_taxid: String(practice.tax_id || '').replace(/\D/g, ''), prov_npi: npi,
    prov_name_l: practice.name, contact, contact_email: contactEmail, contact_phone: practice.phone_number,
    prov_addr_1: practice.street_address,
    prov_city: practice.city, prov_state: practice.state, prov_zip: String(practice.postal_code || '').replace(/\D/g, '') }, agencyId);
}

/** Professional-claim fields per Claim.MD's published JSON example.
 * https://www.claim.md/ClaimMD_Professional_Claims_Example.json
 * Names are explicit legal-name fields, never guessed from card OCR.
 */
export function buildClaimMdJsonClaim(claim, lines = [], { insurance, practice = {}, medicaid = policyIsMedicaid(insurance?.primary) } = {}) {
  if (policyIsMedicaid(insurance?.primary) && insurance?.secondary && Number(claim.payer_sequence || 1) !== 2) {
    throw Object.assign(new Error('Medicaid cannot be billed first while another policy is recorded. Resolve payer order before submission.'), { status:409, code:'MEDICAID_PAYER_ORDER' });
  }
  const primary = insurance?.primary || {}, patient = insurance?.patient || {};
  const state=value=>normalizeUsStateCode(value)||value;
  const required = { payerid:primary.payerId, ins_number:primary.memberId,
    ins_name_f:primary.subscriberFirstName, ins_name_l:primary.subscriberLastName,
    ins_dob:primary.subscriberDob, ins_sex:primary.subscriberSex,
    ins_addr_1:primary.subscriberAddressLine1, ins_city:primary.subscriberCity,
    ins_state:state(primary.subscriberState), ins_zip:primary.subscriberPostalCode,
    pat_name_f:patient.firstName, pat_name_l:patient.lastName, pat_dob:patient.dateOfBirth,
    pat_sex:patient.sex, pat_addr_1:patient.addressLine1, pat_city:patient.city,
    pat_state:state(patient.state), pat_zip:patient.postalCode,
    pat_rel:({self:'18',spouse:'01',child:'19',other:'G8'})[primary.relationshipToSubscriber],
    bill_npi:claim.billing_npi, prov_npi:claim.rendering_npi,
    bill_phone:practice.phone_number, bill_name:practice.name, bill_taxid:String(practice.tax_id || '').replace(/\D/g,''),
    bill_addr_1:practice.street_address, bill_city:practice.city, bill_state:state(practice.state), bill_zip:practice.postal_code };
  const missing = Object.entries(required).filter(([,v])=>!String(v || '').trim()).map(([k])=>k);
  if (insurance?.verifiedForClaims !== true) missing.push('staff-reviewed insurance and client identity');
  if (insurance?.secondary && (!insurance.secondary.payerId || !insurance.secondary.memberId || !insurance.secondary.subscriberFirstName || !insurance.secondary.subscriberLastName || !insurance.secondary.relationshipToSubscriber)) missing.push('secondary payer, member, and subscriber details');
  if (insurance?.acceptAssignment !== true && insurance?.acceptAssignment !== false) missing.push('provider accepts assignment selection');
  if (!lines.length) missing.push('service lines');
  let diagnoses = claim.diagnosis_codes_json || [];
  if (typeof diagnoses === 'string') { try { diagnoses=JSON.parse(diagnoses); } catch { diagnoses=[]; } }
  if (!Array.isArray(diagnoses) || !diagnoses.length || diagnoses.length > 12) missing.push('one to twelve diagnosis codes');
  diagnoses = Array.isArray(diagnoses) ? diagnoses.map(d=>String(typeof d==='string'?d:d?.code || d?.diagnosisCode || '').replace(/\./g,'').toUpperCase()) : [];
  const diagnosisIssue = insuranceClaimPrimaryIssue({codes:diagnoses,services:lines.map(line=>line.procedure_code),medicaid});
  if (diagnosisIssue) throw Object.assign(new Error(diagnosisIssue),{status:409,code:'INSURANCE_PRIMARY_DIAGNOSIS_REQUIRED'});
  if(diagnoses.some(code=>! /^[A-Z][0-9][A-Z0-9]{1,5}$/.test(code))) missing.push('valid ICD-10 diagnosis codes');
  if (!['M','F','U'].includes(patient.sex) || !['M','F','U'].includes(primary.subscriberSex)) missing.push('valid policy sex codes');
  if (missing.length) throw Object.assign(new Error(`Claim is incomplete: ${missing.join(', ')}`), {status:409,code:'CLAIM_FIELDS_INCOMPLETE',missingFields:missing});
  const subscriberIssues=[insurance?.primary,insurance?.secondary].filter(Boolean).flatMap(policy=>insuranceSubscriberIssues(policy,insurance?.patient));
  if(subscriberIssues.length)throw Object.assign(new Error(subscriberIssues.join(' ')),{status:409,code:'MEDICAID_SUBSCRIBER_REVIEW'});
  const date = value => value instanceof Date ? value.toISOString().slice(0,10) : String(value || '').slice(0,10);
  const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
  if(!validDate(patient.dateOfBirth) || !validDate(primary.subscriberDob)) throw Object.assign(new Error('Patient or subscriber birth date is invalid'),{status:409});
  if (!/^\d{2}$/.test(String(claim.place_of_service || ''))) throw Object.assign(new Error('A two-digit place of service is required'), {status:409});
  const charge = lines.map(line => {
    let mods = line.modifiers_json || []; if(typeof mods==='string') {try{mods=JSON.parse(mods);}catch{mods=null;}}
    if(!Array.isArray(mods) || mods.length>4 || mods.some(mod=>! /^[A-Z0-9]{2}$/.test(mod))) throw Object.assign(new Error('Service modifiers are invalid'),{status:409});
    const fdos=date(line.service_date || claim.date_of_service);
    if (!validDate(fdos) || !/^[A-Z0-9]{5}$/.test(line.procedure_code) || !Number.isSafeInteger(Number(line.charge_cents)) || Number(line.charge_cents)<=0 || !Number.isFinite(Number(line.units)) || Number(line.units)<=0) throw Object.assign(new Error('A claim service line is incomplete'),{status:409});
    const references=String(line.diagnosis_pointers || '1').split(/[,\s]+/).map(Number);
    if(references.length>8 || references.some(p=>!Number.isInteger(p) || p<1 || p>diagnoses.length)) throw Object.assign(new Error('Service diagnosis references are invalid'),{status:409});
    const pointers=references.map(p=>String.fromCharCode(64+p)).join('');
    const supervisor=claim.supervising_provider;
    if(supervisor && (!/^\d{10}$/.test(supervisor.npi || '') || !supervisor.firstName || !supervisor.lastName || supervisor.npi===claim.rendering_npi))throw Object.assign(new Error('Supervising provider identity is incomplete or duplicates the rendering provider'),{status:409});
    return {...(line.id ? {remote_chgid:String(line.id)} : {}),proc_code:line.procedure_code,charge:(Number(line.charge_cents)/100).toFixed(2),units:String(line.units),from_date:fdos,thru_date:fdos,place_of_service:claim.place_of_service,diag_ref:pointers,charge_record_type:'UN',...Object.fromEntries(mods.slice(0,4).map((mod,i)=>[`mod${i+1}`,mod])),
      ...(supervisor?{chg_supv_prov_npi:supervisor.npi,chg_supv_prov_name_f:supervisor.firstName,chg_supv_prov_name_l:supervisor.lastName}:{})};
  });
  if (!/^\d{10}$/.test(required.bill_npi) || !/^\d{10}$/.test(required.prov_npi) || !/^\d{9}$/.test(required.bill_taxid)) throw Object.assign(new Error('Billing NPI, rendering NPI, or tax ID is invalid'), {status:409});
  const secondary = insurance.secondary;
  const payload = {...required, ...claimResubmissionFields(claim), ...(secondary ? {other_ins_number:secondary.memberId, other_ins_name_f:secondary.subscriberFirstName, other_ins_name_l:secondary.subscriberLastName, other_ins_dob:secondary.subscriberDob, other_ins_sex:secondary.subscriberSex, other_payerid:secondary.payerId, other_payer_name:secondary.insurerName, other_pat_rel:({self:'18',spouse:'01',child:'19',other:'G8'})[secondary.relationshipToSubscriber]} : {}), accept_assign:insurance.acceptAssignment ? 'Y' : 'N', bill_addr_2:practice.street_address_2 || '', remote_claimid:claim.agency_id ? `PT-${claim.agency_id}-${claim.id}` : String(claim.id), pcn:claim.patient_control_number || claim.claim_number || claim.claim_reference || String(claim.id),claim_form:'1500',
    payer_name:primary.insurerName,payer_order:'Primary',ins_group:primary.groupNumber || '',
    ins_addr_2:primary.subscriberAddressLine2 || '',pat_addr_2:patient.addressLine2 || '',
    bill_taxid_type:practice.tax_id_type==='ssn'?'S':'E',prov_taxonomy:claim.taxonomy_code || '',
    ...(claim.rendering_first_name?{prov_name_f:claim.rendering_first_name}:{}),...(claim.rendering_last_name?{prov_name_l:claim.rendering_last_name}:{}),
    total_charge:(charge.reduce((sum,c)=>sum+Math.round(Number(c.charge)*100),0)/100).toFixed(2),
    ...Object.fromEntries(diagnoses.map((d,i)=>[`diag_${i+1}`,d])),charge};
  // CCHA billing requires the service-facility identifier to match the effective
  // billing group, including its saved payer override. Rendering stays separate.
  if (String(primary.payerId || '').trim().toUpperCase() === 'COCHA') {
    payload.facility_npi = payload.bill_npi;
  }
  // Send the entire facility block together. For the CCHA mapping above, the
  // facility is the selected billing office, including when its payer NPI differs
  // from the office's default NPI. Never substitute a patient or school address.
  if (payload.facility_npi) {
    payload.facility_name = String(practice.claim_facility_name || '').trim() || String(practice.name || '').trim();
    if (!payload.facility_name) throw Object.assign(new Error('Save the service-facility name in Billing settings before submitting this claim.'), { status:409 });
    payload.facility_addr_1 = String(practice.street_address || '').trim();
    payload.facility_addr_2 = String(practice.street_address_2 || '').trim();
    payload.facility_city = String(practice.city || '').trim();
    payload.facility_state = String(practice.state || '').trim().toUpperCase();
    const postalCode = String(practice.postal_code || '').trim();
    if (!/^[A-Z]{2}$/.test(payload.facility_state) || !/^\d{5}(?:-?\d{4})?$/.test(postalCode)) {
      throw Object.assign(new Error('Save a two-letter state and a valid ZIP or ZIP+4 for the billing office in Billing settings before submitting this claim.'), { status:409 });
    }
    payload.facility_zip = postalCode.replace('-', '');
  }
  const limits={facility_name:35,facility_addr_1:64,facility_addr_2:64,facility_city:35,facility_state:2,facility_zip:12,payerid:32,payer_name:64,pcn:32,pat_name_l:35,pat_name_f:25,pat_addr_1:55,pat_addr_2:55,pat_city:30,pat_state:2,pat_zip:15,ins_number:32,bill_name:32,bill_addr_1:128,bill_addr_2:128,bill_city:32,bill_state:2,bill_zip:12,bill_phone:16};
  const oversized=Object.entries(limits).filter(([field,limit])=>String(payload[field] || "").length>limit).map(([field])=>field);
  if(oversized.length)throw Object.assign(new Error(`Claim fields exceed clearinghouse limits: ${oversized.join(", ")}`),{status:409});
  return payload;
}
