import { loadClientSignedCareEvidence } from '../services/clientSignedCareEvidence.service.js';
import { loadClientChartPlanSummary } from '../services/clientChartPlanSummary.service.js';
import pool from '../config/database.js';
import { appointmentCancellationOriginSql } from '../utils/appointmentCancellationOrigin.js';
import Strike from '../models/ClientMedicaidAttendanceStrike.model.js';
import Appointment from '../models/Appointment.model.js';
import { appointmentAttendanceView } from '../utils/appointmentPresentation.js';
import { readClientInsurance } from '../services/clientInsurance.service.js';
import { clientPaymentSetup } from '../services/clientPaymentSetup.service.js';
import { readCoverageVerificationSummary } from '../services/coverageVerificationSummary.service.js';
import { hasSchedulingBillingAccess } from '../services/schedulingBillingAccess.service.js';
import { clientSessionSnapshots } from '../services/clientSessionSnapshot.service.js';
import { getLatestDisclosureAcknowledgement } from '../services/smartDisclosure.service.js';
import { policyIsMedicaid } from '../utils/insurancePaymentPolicy.js';
import { logAuditEvent } from '../services/auditEvent.service.js';
import { logClientAccess } from '../services/clientAccessLog.service.js';
import {requireOverviewAccess} from './clientQuickView.controller.js';
import ClinicalEligibilityService from '../services/clinicalEligibility.service.js';
import {loadEncounterTreatmentPlanEligibility} from '../services/treatmentPlanEncounterEligibility.service.js';
import {listClientDiagnosisAlerts} from '../services/clinicalDiagnosisPolicy.service.js';
import {loadClientFiscalSessions,recordFiscalBaseline} from '../services/clientFiscalSessions.service.js';
async function scope(req){
  const agencyId=Number(req.query.agencyId||req.body?.agencyId),clientId=Number(req.params.id);
  await requireOverviewAccess(req.user,clientId,agencyId);
  await ClinicalEligibilityService.ensureAgencyAccess({reqUser:req.user,agencyId,requireClinicalService:true});
  return {agencyId,clientId};
}
export async function clientCareOverview(req,res,next){
  try{const context=await scope(req);
    const results=await Promise.allSettled([loadEncounterTreatmentPlanEligibility({...context,providerUserId:req.user.id,dateOfService:new Date().toISOString().slice(0,10)}),listClientDiagnosisAlerts(context),loadClientFiscalSessions(context)]);
    res.set('Cache-Control','private, no-store').json({
      treatmentPlan:results[0].status==='fulfilled'?results[0].value:null,
      diagnosisAlerts:results[1].status==='fulfilled'?results[1].value:null,
      fiscalSessions:results[2].status==='fulfilled'?results[2].value:null,
      unavailable:results.some(r=>r.status==='rejected')});
  }catch(error){next(error);}
}
export async function saveClientFiscalBaseline(req,res,next){
  try{const context=await scope(req);await recordFiscalBaseline({...context,actorUserId:req.user.id,input:req.body||{}});
    res.set('Cache-Control','private, no-store').json(await loadClientFiscalSessions(context));
  }catch(error){next(error);}
}

export async function clientOverviewEssentials(req, res, next) {
  try {
    const agencyId = Number(req.query.agencyId);
    const clientId = Number(req.params.id);
    const context = { agencyId, clientId };
    await requireOverviewAccess(req.user, clientId, agencyId, { allowBilling: true });
    const [[agency]] = await pool.execute('SELECT timezone FROM agencies WHERE id = ?', [agencyId]);
    let timeZone = agency?.timezone || 'America/Denver';
    try {
      new Intl.DateTimeFormat('en-US', { timeZone });
    } catch {
      timeZone = 'America/Denver';
    }
    const { year, month, day } = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date()).map(part => [part.type, part.value]));
    const dateOfService = `${year}-${month}-${day}`;
    const [insurance, canBill, disclosure, intake, treatmentPlan, sessions, planFile] = await Promise.allSettled([
      readClientInsurance(clientId, agencyId),
      hasSchedulingBillingAccess(req.user, agencyId),
      getLatestDisclosureAcknowledgement(clientId, { agencyId }),
      pool.execute(`SELECT MAX(s.submitted_at) AS submitted_at
        FROM intake_submissions s
        JOIN intake_links l ON l.id = s.intake_link_id AND l.organization_id = ?
        WHERE s.submitted_at IS NOT NULL AND (s.client_id = ? OR EXISTS (
          SELECT 1 FROM intake_submission_clients isc WHERE isc.intake_submission_id = s.id AND isc.client_id = ?
        ))`, [agencyId, clientId, clientId]),
      loadEncounterTreatmentPlanEligibility({ ...context, providerUserId:req.user.id, dateOfService }),
      clientSessionSnapshots(agencyId, [clientId]),
      loadClientChartPlanSummary(context)
    ]);
    const policies = insurance.status === 'fulfilled' ? ['primary', 'secondary'].flatMap(slot => {
      const policy = insurance.value?.[slot];
      if (!policy?.insurerName) return [];
      const programType = ['commercial', 'medicaid', 'tricare', 'medicare'].includes(policy.programType)
        ? policy.programType : policyIsMedicaid(policy) ? 'medicaid' : null;
      return [{ slot, insurerName: policy.insurerName, programType }];
    }) : null;
    let billing = null;
    if (canBill.value) {
      const [verification, payment] = await Promise.allSettled([
        insurance.status === 'fulfilled' && policies.length ? readCoverageVerificationSummary(context, insurance.value) : null,
        clientPaymentSetup(agencyId, clientId)
      ]);
      billing = {
        verification: verification.value ? { current: verification.value.current, verifiedAt: verification.value.verifiedAt } : null,
        verificationUnavailable: insurance.status === 'rejected' || verification.status === 'rejected',
        payment: payment.value ? { cardOnFile: payment.value.summary.cardOnFile, medicaid: payment.value.summary.medicaid } : null
      };
    }
    const acknowledgement = disclosure.value;
    const plan = treatmentPlan.value;
    const sessionDates = sessions.value?.[0];
    await logClientAccess(req, clientId, 'view_client_overview_essentials');
    res.set('Cache-Control', 'private, no-store').json({
      timeZone, policies, billing,
      disclosure: acknowledgement?.signed_at ? {
        signedAt: acknowledgement.signed_at,
        providerIds: [...new Set((Array.isArray(acknowledgement.providers) ? acknowledgement.providers : [])
          .map(provider => Number(provider?.id || provider?.userId)).filter(id => Number.isSafeInteger(id) && id > 0))]
      } : null,
      intakeAt: sessionDates?.serviceEvidence?.intakeAt || null,
      enrollmentAt: intake.value?.[0]?.[0]?.submitted_at ?? null,
      intakeSigned: !!sessionDates?.serviceEvidence?.intakeAt,
      intakeUnavailable: sessions.status === 'rejected' || sessionDates?.completionUnavailable === true,
      treatmentPlan: planFile.status === 'fulfilled' ? { ...planFile.value, ageDays:plan?.ageDays ?? null, current:plan?.eligible === true } : plan ? { onFile:!!plan.planDate, date:plan.planDate || null, ageDays:plan.ageDays, current:plan.eligible } : null,
      today: dateOfService,
      sessions: sessionDates ? { lastAt: sessionDates.lastCompletedAt || null, lastScheduledAt:sessionDates.lastAt, nextAt: sessionDates.nextAt, unavailable: sessionDates.unavailable, completionUnavailable:sessionDates.completionUnavailable === true } : null
    });
  } catch (error) {
    next(error);
  }
}

export async function clientChecklistEvidence(req,res,next) {
  try {
    const agencyId=Number(req.query.agencyId),clientId=Number(req.params.id);
    await requireOverviewAccess(req.user,clientId,agencyId);
    const evidence=await loadClientSignedCareEvidence({agencyId,clientIds:[clientId]});
    const care=evidence.get(clientId);
    res.set('Cache-Control','private, no-store').json({firstServiceAt:care.firstServiceAt,parentsContactedAt:care.parentsContactedAt,parentsContactedSuccessful:care.parentsContactedSuccessful});
  } catch(error) { next(error); }
}

export async function clientChartAppointments(req, res, next) {
  try {
    const agencyId = Number(req.query.agencyId);
    const clientId = Number(req.params.id);
    await requireOverviewAccess(req.user, clientId, agencyId);
    if (req.user.role !== 'super_admin') {
      const [[membership]] = await pool.execute('SELECT 1 FROM user_agencies WHERE user_id=? AND agency_id=? AND is_active=1', [req.user.id, agencyId]);
      if (!membership) throw Object.assign(new Error('Agency access required.'), { status: 403 });
    }
    const date = new Date();
    const page = Math.min(200, Math.max(0, Number.parseInt(req.query.historyPage, 10) || 0));
    const scopeSql = `FROM appointments a WHERE a.agency_id=? AND EXISTS (
      SELECT 1 FROM appointment_participants p WHERE p.appointment_id=a.id AND p.client_id=? AND p.role IN ('client','student')
    )`;
    const select = `SELECT a.id,a.start_at,a.end_at,a.source_timezone,a.status,a.modality,
      (SELECT CONCAT_WS(' ',u.first_name,u.last_name) FROM users u WHERE u.id=a.provider_user_id) AS provider_name,
      a.provider_user_id,
      ${appointmentCancellationOriginSql} AS cancellation_origin ${scopeSql}`;
    const historic = "AND a.status NOT IN ('voided','draft') AND (a.start_at<? OR a.status LIKE 'canceled%' OR a.status IN ('cancelled','late_canceled','rescheduled'))";
    const params = [agencyId, clientId, date];
    const [[upcoming], [history], [aggregate], strikes, careResult] = await Promise.all([
      pool.execute(`${select} AND a.start_at>=? AND a.status IN ('scheduled','confirmed','client_confirmed','in_progress','checked_in')
        ORDER BY a.start_at, a.id LIMIT 12`, params),
      pool.execute(`${select} ${historic} ORDER BY a.start_at DESC, a.id DESC LIMIT 13 OFFSET ${page * 12}`, params),
      pool.execute(`SELECT a.status,${appointmentCancellationOriginSql} AS cancellation_origin,COUNT(*) AS total,JSON_ARRAYAGG(a.id) AS appointment_ids
        ${scopeSql} ${historic} GROUP BY a.status,cancellation_origin`, params),
      Strike.listYear({ agencyId, clientId }),
      loadClientSignedCareEvidence({agencyId,clientIds:[clientId]}).then(evidence=>({care:evidence.get(clientId)})).catch(()=>({unavailable:true}))
    ]);
    const completedIds = new Set(careResult.care?.appointmentIds || []);
    const attendance = { total:0, completed:0, canceled:0, family:0, provider:0, neutral:0, unknown:0, noShow:0, rescheduled:0, awaitingOutcome:0 };
    for (const row of aggregate) {
      const count = Number(row.total);
      attendance.total += count;
      if (row.cancellation_origin) {
        attendance.canceled += count;
        attendance[row.cancellation_origin] += count;
      } else if (row.status === 'completed') attendance.completed += count;
      else if (row.status === 'no_show') attendance.noShow += count;
      else if (row.status === 'rescheduled') attendance.rescheduled += count;
      else {
        let ids=row.appointment_ids || [];
        if(typeof ids==='string')try{ids=JSON.parse(ids);}catch{ids=[];}
        const evidenced=ids.filter(id=>completedIds.has(Number(id))).length;
        attendance.completed+=evidenced;
        attendance.awaitingOutcome+=count-evidenced;
      }
    }
    const decorate = row => {
      const signed=completedIds.has(Number(row.id)) && !/cancel|void|rescheduled|no_show/i.test(row.status || '');
      return { ...row, ...appointmentAttendanceView({ ...row, ...(signed?{status:'completed'}:{}), endAt:row.end_at }), ...(signed?{completionSource:'signed_note'}:{}) };
    };
    res.set('Cache-Control', 'private, no-store').json({
      upcoming: upcoming.map(decorate), history: history.slice(0,12).map(decorate),
      moreHistory: history.length > 12, attendance, strikes, careEvidenceUnavailable:careResult.unavailable === true
    });
  } catch (error) {
    next(error);
  }
}

export async function waiveClientAttendanceStrike(req, res, next) {
  try {
    const agencyId = Number(req.query.agencyId), clientId = Number(req.params.id);
    await requireOverviewAccess(req.user, clientId, agencyId);
    const [[membership]] = await pool.execute('SELECT 1 FROM user_agencies WHERE user_id=? AND agency_id=? AND is_active=1', [req.user.id, agencyId]);
    if (!membership) throw Object.assign(new Error('Agency access required.'), { status:403 });
    const reason = String(req.body?.reason || '').trim();
    if (!reason || reason.length > 255) throw Object.assign(new Error('Enter a waiver reason of up to 255 characters.'), { status:400 });
    const appointment = await Appointment.findById(Number(req.params.appointmentId), { agencyId });
    const strike = appointment && await Strike.findByAppointmentId(appointment.id);
    if (!strike || strike.clientId !== clientId || strike.agencyId !== agencyId) {
      throw Object.assign(new Error('Attendance strike not found.'), { status:404 });
    }
    if (Number(appointment.providerUserId) !== Number(req.user.id)) {
      throw Object.assign(new Error('The provider for this visit can waive the strike.'), { status:403 });
    }
    await Strike.waiveTerminationRecommendation(strike.id, { reason, waivedByUserId:req.user.id });
    await logAuditEvent(req, { actionType:'waive_medicaid_attendance_strike', agencyId, targetType:'client', targetId:clientId,
      metadata:{ appointmentId:appointment.id, strikeId:strike.id } });
    res.set('Cache-Control', 'private, no-store').json({ ok:true });
  } catch (error) {
    next(error);
  }
}
