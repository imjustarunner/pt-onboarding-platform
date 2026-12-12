import pool from '../config/database.js';
import clinicalPool from '../config/clinicalDatabase.js';
import { decryptFamilyBilling } from './familyBillingEncryption.service.js';
import { payrollSourceReview, sourceReceipts, serviceClaimLinks } from './auricwellPayrollReview.service.js';

export async function payrollPostServices(period, userId, showBilling, { db = pool, clinical = clinicalPool } = {}) {
  const agency = Number(period.agency_id), periodId = Number(period.id);
  const [[summary]] = await db.execute('SELECT breakdown FROM payroll_summaries WHERE agency_id=? AND payroll_period_id=? AND user_id=?', [agency, periodId, userId]);
  if (!summary) return {rows: [], notice: 'No calculated payroll for this provider.'};
  const breakdown = typeof summary.breakdown === 'string' ? JSON.parse(summary.breakdown) : summary.breakdown || {};
  const review = await payrollSourceReview(period, {db, clinical, comparison:true});
  const current = [...review.items, ...(review.noNoteServices || [])].filter(s => s.userId === userId);
  const pinned = Object.hasOwn(breakdown, '__auricwellSourceImportId');
  let importId = pinned ? breakdown.__auricwellSourceImportId : review.baselineImportId;
  if (!pinned && !review.enabled) {
    const [[run]] = await db.execute('SELECT payroll_import_id FROM payroll_period_runs WHERE agency_id=? AND payroll_period_id=? AND ran_at<=COALESCE(?,?,CURRENT_TIMESTAMP) ORDER BY ran_at DESC,id DESC LIMIT 1',[agency,periodId,period.posted_at || period.finalized_at || null,period.ran_at || null]);
    importId = run?.payroll_import_id;
  }
  const [importRows] = importId ? await db.execute(
    `SELECT id,source_row_number,service_code,DATE_FORMAT(service_date,'%Y-%m-%d') service_date,unit_count,note_status,draft_payable
     FROM payroll_import_rows WHERE agency_id=? AND payroll_period_id=? AND payroll_import_id=? AND user_id=? ORDER BY service_date,source_row_number,id`,
    [agency,periodId,importId,userId]) : [[]];
  let observations = [];
  if (importRows.length) {
    [observations] = await db.execute(
      `SELECT b.client_id,c.initials,b.match_status,b.source_row_number${showBilling ? ',b.observed_fields_payload,b.row_fingerprint' : ''}
       FROM billing_client_profile_observations b JOIN payroll_import_rows p ON p.agency_id=b.agency_id AND p.payroll_import_id=b.payroll_import_id AND p.source_row_number=b.source_row_number
       LEFT JOIN clients c ON c.agency_id=b.agency_id AND c.id=b.client_id
       WHERE p.agency_id=? AND p.payroll_period_id=? AND p.payroll_import_id=? AND p.user_id=?`, [agency,periodId,importId,userId]);
  }
  const evidence = Map.groupBy(observations, o => o.source_row_number);
  const ids = JSON.stringify(current.map(s => s.sessionId));
  const {activeLinks, groupLinksAvailable} = showBilling && current.length
    ? await serviceClaimLinks(agency,current,db,clinical,true) : {activeLinks:[],groupLinksAvailable:true};
  const claims = Map.groupBy(activeLinks, c => [c.clinical_session_id,c.client_id].join('/'));
  const [funding] = showBilling && current.length ? await clinical.execute(
    `SELECT s.id,s.client_id,s.appointment_id,DATE_FORMAT(s.scheduled_start_at,'%Y-%m-%d %H:%i:%s') visit_time,s.claim_blocked_reason,s.service_code,s.metadata_json->>'$.fundingDisposition' funding
     FROM clinical_sessions s JOIN JSON_TABLE(?,'$[*]' COLUMNS(id BIGINT PATH '$')) j ON j.id=s.id WHERE s.agency_id=?`, [ids,agency]) : [[]];
  const fundingBySession = new Map(funding.map(f => [Number(f.id),f]));
  const [profiles]=showBilling && funding.length ? await db.execute(
    `SELECT v.sessionId,br.coverage_mode, LOWER(TRIM(c.primary_insurer_name)) IN ('self pay','self-pay','self_pay','selfpay','cash','private pay','private-pay') intake_self_pay,
       (SELECT e.action FROM client_billing_account_events e WHERE e.agency_id=? AND e.client_id=v.clientId
        AND e.action IN ('self_pay_pro_bono','self_pay_standard') AND e.created_at<=v.visitTime ORDER BY e.created_at DESC,e.id DESC LIMIT 1) funding_action
     FROM JSON_TABLE(?,'$[*]' COLUMNS(sessionId BIGINT PATH '$.id',clientId BIGINT PATH '$.client_id',visitTime DATETIME PATH '$.visit_time')) v
     LEFT JOIN client_billing_readiness br ON br.agency_id=? AND br.client_id=v.clientId
     LEFT JOIN clients c ON c.agency_id=? AND c.id=v.clientId`,
    [agency,JSON.stringify(funding.map(({id,client_id,visit_time})=>({id,client_id,visit_time}))),agency,agency]) : [[]];
  const profilesBySession=new Map(profiles.map(p=>[Number(p.sessionId),p]));
  const [balances] = showBilling && current.length ? await db.execute(
    `SELECT r.id,r.client_id,r.source_key,r.status,r.amount_cents,SUM(a.amount_cents-a.paid_cents) remaining
     FROM family_receivables r LEFT JOIN family_receivable_allocations a ON a.receivable_id=r.id
     JOIN JSON_TABLE(?,'$[*]' COLUMNS(id VARCHAR(100) PATH '$')) j ON BINARY j.id=BINARY r.source_key
     WHERE r.agency_id=? AND r.source_type='clinical_self_pay' GROUP BY r.id`,[ids,agency]) : [[]];
  const bySession = new Map(balances.map(r => [[r.source_key,r.client_id].join('/'),r]));
  const [bookings] = showBilling && funding.length ? await db.execute(
    `SELECT a.id,b.responsible_client_id,b.settlement_mode,b.amount_cents,b.payment_status FROM appointments a JOIN appointment_billing b ON b.appointment_id=a.id
     JOIN JSON_TABLE(?,'$[*]' COLUMNS(id BIGINT PATH '$')) j ON j.id=a.id WHERE a.agency_id=?`,[JSON.stringify([...new Set(funding.map(f=>f.appointment_id).filter(Boolean))]),agency]) : [[]];
  const bookingById = new Map(bookings.map(b=>[Number(b.id),b]));
  const receiptMatches = !!breakdown.__auricwellReview && breakdown.__auricwellReview === sourceReceipts(review).get(userId);
  const [allocated] = await db.execute('SELECT clinical_session_id,disposition,import_row_id,payroll_units FROM payroll_session_allocations WHERE agency_id=? AND payroll_period_id=? AND user_id=?',[agency,periodId,userId]);
  const allocations = new Map(allocated.map(a=>[Number(a.clinical_session_id),a]));
  const appRows = current.map(s => {
    const key = [s.sessionId,s.clientId].join('/');
    const f = fundingBySession.get(s.sessionId);
    const b = bookingById.get(Number(f?.appointment_id));
    const booking = Number(b?.responsible_client_id) === s.clientId ? b : null;
    const balance = bySession.get(key);
    const profile = profilesBySession.get(s.sessionId);
    const linked = [...new Map((claims.get(key)||[]).map(c=>[c.id,c])).values()];
    const claimRefs = linked.map(c=>`Claim ${c.claim_number || '#'+c.id} · ${c.payer_name || c.destination_payer_id || 'Payer unrecorded'}${Number(c.payer_sequence)>1?' (secondary)':''}${c.claim_lifecycle?' · '+c.claim_lifecycle:''}`);
    if (balance) claimRefs.push(`Self-pay balance #${balance.id} · ${balance.status}${balance.status==='open' && balance.remaining!=null ? ' · $'+(Number(balance.remaining)/100).toFixed(2)+' outstanding':''}`);
    else if (profile?.funding_action==='self_pay_pro_bono' || booking?.settlement_mode==='pro_bono' || f?.funding==='pro_bono' || /^PRO_BONO:/.test(f?.claim_blocked_reason||'')) claimRefs.push('Pro bono · no client charge');
    else if (['self_pay','self_pay_only'].includes(booking?.settlement_mode) || /^SELF_PAY_ONLY:/.test(f?.claim_blocked_reason||'')) claimRefs.push('Self-pay · no posted service balance'+(booking?.amount_cents!=null?' · booked $'+(Number(booking.amount_cents)/100).toFixed(2):''));
    else if (!linked.length && (profile?.coverage_mode==='self_pay' || ((!profile?.coverage_mode || profile.coverage_mode==='unknown') && Number(profile?.intake_self_pay)===1))) claimRefs.push('Current self-pay setting · no posted service balance');
    const allocation = allocations.get(s.sessionId);
    const decision = allocation?.disposition || (receiptMatches ? s.decision : null);
    return {source:'AuricWell',sessionId:s.sessionId,client:s.clientReference || 'Chart '+s.clientId,
      serviceDate:s.serviceDate,serviceCode:s.serviceCode,noteStatus:s.clinicalStatus,units:allocation?Number(allocation.payroll_units):receiptMatches?s.units:null,
      outcome:decision==='import'?'Covered by TherapyNotes':decision==='pay'?'Pay from AuricWell':['defer','unpaid'].includes(decision)?'Unpaid':'Payroll inclusion unverified',
      importRowId:allocation?.import_row_id || (receiptMatches?s.importRowId:null),claims:claimRefs};
  });
  const rows = importRows.map(r=>{
    const obs = evidence.get(r.source_row_number)||[];
    const observation = obs.length===1 ? obs[0] : null;
    const fields = showBilling && observation ? decryptFamilyBilling(observation.observed_fields_payload,`billing-client-profile-observation:${agency}:${importId}:${r.source_row_number}:${observation.row_fingerprint}`)?.fields : null;
    const claims = [];
    if (fields?.reportedClaimNumber) claims.push('TherapyNotes claim '+fields.reportedClaimNumber);
    if (fields?.primaryPayer) claims.push('Reported payer · '+fields.primaryPayer);
    if (fields?.secondaryPayer) claims.push('Reported secondary · '+fields.secondaryPayer);
    const linked = appRows.find(s=>Number(s.importRowId)===Number(r.id));
    if (linked) claims.push(...linked.claims);
    return {source:'TherapyNotes',importRow:r.source_row_number || r.id,sessionId:linked?.sessionId || null,
      client:linked?.client || (observation?.match_status==='matched' && observation.client_id?(observation.initials || 'Chart '+observation.client_id):'Unconfirmed'),
      serviceDate:r.service_date,serviceCode:r.service_code,noteStatus:r.note_status,units:Number(r.unit_count),
      outcome:linked?'Covered by TherapyNotes · one service':r.note_status==='FINALIZED'||(r.note_status==='DRAFT'&&Number(r.draft_payable)===1)?'Eligible in import':'Unpaid in import',claims};
  });
  const importIds = new Set(importRows.map(r=>Number(r.id)));
  rows.push(...appRows.filter(r=>!r.importRowId || !importIds.has(Number(r.importRowId))));
  return {rows, importId:importId || null, pinned, receiptMatches, showBilling, groupLinksAvailable,
    savedServices:receiptMatches?[]:breakdown.__auricwellServices || []};
}
