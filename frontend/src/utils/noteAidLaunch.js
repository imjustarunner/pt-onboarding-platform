import { workspaceNoteAidPath } from '../config/noteAidAccess.js';
import { resolveTreatmentPlanAidId } from '../config/noteAidWorkspace.js';

/**
 * Shared Note Workspace launch contract for schedule / medical record / client chart.
 *
 * Progress notes should pass clientId + (clinicalSessionId OR officeEventId).
 * Treatment plan updater can pass clientId + launchIntent/noteAid only.
 */

function cleanStr(v) {
  const s = String(v == null ? '' : v).trim();
  return s || null;
}

function cleanId(v) {
  const n = Number(v || 0);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** YYYY-MM-DD from Date, ISO string, or already-dated string. */
export function toDateOfService(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return null;
}

const savedNoteRouteKeys = new Set([
  'agencyId', 'agency_id', 'clientId', 'client_id', 'workQueueId', 'draftId', 'draft_id',
  'noteId', 'clinicalNoteId', 'clinical_note_id', 'appointmentId', 'billingEncounterId',
  'clinicalSessionId', 'clinical_session_id', 'officeEventId', 'office_event_id',
  'launchIntent', 'practiceCategory', 'quickSign', 'reviewRequest', 'fromIndirectSession',
  'planId', 'revision', 'recordingId', 'noteAid'
]);

export function savedNoteRouteQuery(query) {
  return Object.fromEntries(Object.entries(query).filter(([key]) => savedNoteRouteKeys.has(key)));
}

/** Replace launch identifiers with the draft that was actually opened. */
export function openedDraftRouteQuery(query, context) {
  const next = savedNoteRouteQuery(query);
  for (const key of ['agencyId', 'agency_id', 'clientId', 'client_id', 'draftId', 'draft_id',
    'noteId', 'clinicalNoteId', 'clinical_note_id', 'clinicalSessionId', 'clinical_session_id',
    'officeEventId', 'office_event_id', 'appointmentId', 'billingEncounterId', 'workQueueId',
    'quickSign', 'reviewRequest']) delete next[key];
  for (const key of ['agencyId', 'clientId', 'draftId', 'clinicalSessionId', 'officeEventId',
    'appointmentId', 'billingEncounterId']) {
    const id = cleanId(context?.[key]);
    if (id) next[key] = String(id);
  }
  if (context?.workQueueId) next.workQueueId = String(context.workQueueId);
  if (next.launchIntent === 'cosign') delete next.launchIntent;
  return next;
}

/**
 * Build a normalized Note Workspace query object (string values only).
 * @param {object} ctx
 */
export function buildNoteAidQuery(ctx = {}) {
  const clientId = cleanId(ctx.clientId);
  const officeEventId = cleanId(ctx.officeEventId);
  const clinicalSessionId = cleanId(ctx.clinicalSessionId);
  const appointmentId = cleanId(ctx.appointmentId);
  const billingEncounterId = cleanId(ctx.billingEncounterId);
  const sourceTimezone = cleanStr(ctx.sourceTimezone);
  const scheduledStartAt = cleanStr(ctx.scheduledStartAt);
  const scheduledEndAt = cleanStr(ctx.scheduledEndAt);
  const noteId = cleanId(ctx.noteId);
  const draftId = cleanId(ctx.draftId);
  const agencyId = cleanId(ctx.agencyId);
  const workQueueId = cleanStr(ctx.workQueueId);
  const dateOfService = toDateOfService(ctx.dateOfService);
  const serviceCode = cleanStr(ctx.serviceCode)?.toUpperCase() || null;
  const noteType = cleanStr(ctx.noteType) || null;
  const templateVersion = cleanStr(ctx.templateVersion) || null;
  const launchIntent = cleanStr(ctx.launchIntent)?.toLowerCase() || null;
  const noteAid = cleanStr(ctx.noteAid) || null;

  const query = {};
  if (['mental_health', 'tutoring', 'coaching', 'consulting'].includes(ctx.practiceCategory)) query.practiceCategory = ctx.practiceCategory;
  if (clientId) query.clientId = String(clientId);
  if (officeEventId) query.officeEventId = String(officeEventId);
  if (clinicalSessionId) query.clinicalSessionId = String(clinicalSessionId);
  if (appointmentId) query.appointmentId = String(appointmentId);
  if (billingEncounterId) query.billingEncounterId = String(billingEncounterId);
  if (sourceTimezone) query.sourceTimezone = sourceTimezone;
  if (scheduledStartAt) query.scheduledStartAt = scheduledStartAt;
  if (scheduledEndAt) query.scheduledEndAt = scheduledEndAt;
  if (noteId) query.noteId = String(noteId);
  if (draftId) query.draftId = String(draftId);
  if (agencyId) query.agencyId = String(agencyId);
  if (workQueueId) query.workQueueId = workQueueId;
  if (dateOfService) query.dateOfService = dateOfService;
  if (serviceCode) query.serviceCode = serviceCode;
  if (noteType) query.noteType = noteType;
  if (templateVersion) query.templateVersion = templateVersion;
  if (launchIntent) query.launchIntent = launchIntent;
  if (launchIntent === 'cosign' && cleanId(ctx.treatmentPlanId)) query.treatmentPlanId = String(cleanId(ctx.treatmentPlanId));
  if (launchIntent === 'cosign' && ctx.quickSignRequested === true) query.quickSign = '1';
  if (noteAid) query.noteAid = noteAid;

  return draftId || noteId ? savedNoteRouteQuery(query) : query;
}

/**
 * Resolve Note Workspace path with optional org slug.
 * @param {{ organizationSlug?: string }} opts
 */
export function noteAidPath(opts = {}) {
  return workspaceNoteAidPath(cleanStr(opts.organizationSlug) || '');
}

/**
 * Navigate to Note Workspace with a normalized query.
 * Falls back to named route, then absolute path.
 */
export function navigateToNoteAid(router, ctx = {}, opts = {}) {
  const query = buildNoteAidQuery(ctx);
  const path = noteAidPath(opts);
  const push = () => {
    if (opts.organizationSlug) {
      return router.push({ path, query });
    }
    return router.push({ name: 'NoteAid', query }).catch(() =>
      router.push({ path: workspaceNoteAidPath(), query })
    );
  };
  return push();
}

/**
 * Prefill helpers for treatment-plan updater launches.
 * Pass noteAid / serviceCode / categoryId to pick the matching plan writer
 * (all share Goal/Objective/1–10 structure; directions differ by aid).
 */
export function treatmentPlanUpdaterQuery(clientId, extra = {}) {
  const {
    noteAidId,
    toolId,
    serviceCode,
    categoryId,
    noteAid: explicitNoteAid,
    planId,
    ...rest
  } = extra || {};
  const noteAid =
    cleanStr(explicitNoteAid)
    || resolveTreatmentPlanAidId({
      noteAidId,
      toolId,
      serviceCode,
      categoryId
    });
  const query = buildNoteAidQuery({
    clientId,
    launchIntent: 'update_treatment_plan',
    ...rest,
    serviceCode,
    noteAid
  });
  const pid = cleanId(planId);
  if (pid) query.planId = String(pid);
  return query;
}

/** Open Note Workspace focused on an intake draft (sections + addendum regenerate). */
export function intakeDraftEditorQuery(clientId, extra = {}) {
  const draftId = cleanId(extra.intakeDraftId || extra.draftId);
  const query = buildNoteAidQuery({
    clientId,
    launchIntent: 'intake_draft',
    noteAid: extra.noteAid || '90791_intake_plan',
    serviceCode: extra.serviceCode || '90791'
  });
  if (draftId) query.intakeDraftId = String(draftId);
  return query;
}

// Carry only encounter identifiers and launch fields between the chart and Note Workspace.
export function planReviewResumeQuery(query, { clientId, agencyId } = {}) {
  let resume;
  try {
    resume = JSON.parse(String(query?.resumeSession || ''));
  } catch {
    return null;
  }
  if (!cleanId(clientId) || !cleanId(agencyId) || !resume || resume.launchIntent !== 'progress_note' || cleanId(clientId) !== cleanId(resume.clientId)
      || cleanId(agencyId) !== cleanId(resume.agencyId)
      || !(cleanId(resume.draftId) || cleanId(resume.clinicalSessionId) || cleanId(resume.officeEventId))) return null;
  return buildNoteAidQuery(resume);
}

export default {
  buildNoteAidQuery,
  navigateToNoteAid,
  noteAidPath,
  toDateOfService,
  treatmentPlanUpdaterQuery,
  intakeDraftEditorQuery
};
