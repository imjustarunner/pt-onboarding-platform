/**
 * Audit Action Registry
 *
 * Canonical mapping of action_type (snake_case) to plain English labels and categories.
 * Used by Audit Center for display and filtering. Unknown actions are auto-expanded
 * via toPlainEnglish() so new log calls are automatically human-readable.
 */

/** @type {Record<string, { label: string; category: string }>} */
export const AUDIT_ACTION_REGISTRY = {
  schedule_display_preferences_updated: { label: 'Updated another staff member’s calendar display', category: 'Scheduling' },
  staff_record_verbal_reminder_consent: { label: 'Staff recorded verbal appointment-text consent', category: 'Client Access' },
  staff_verbal_reminder_confirmation: { label: 'Verbal-consent text confirmation', category: 'Client Access' },
  view_reminder_text_consent: { label: 'Viewed appointment-text consent', category: 'Client Access' },
  // Authentication & Sessions
  family_communication_notice_acknowledged: { label: 'Acknowledged shared family communication notice', category: 'Communications' },
  login: { label: 'User logged in', category: 'Authentication' },
  logout: { label: 'User logged out', category: 'Authentication' },
  timeout: { label: 'Session timed out', category: 'Authentication' },
  session_end: { label: 'Platform session ended', category: 'Authentication' },
  password_change: { label: 'Password changed', category: 'Authentication' },
  password_reset_link_sent: { label: 'Recovery email sent', category: 'Password recovery' },
  password_reset_email_failed: { label: 'Recovery email failed', category: 'Password recovery' },
  password_reset_link_generated: { label: 'Recovery link generated (not emailed)', category: 'Password recovery' },

  // Staff & User Management
  grant_payroll_access: { label: 'Payroll access granted', category: 'Staff' },
  revoke_payroll_access: { label: 'Payroll access revoked', category: 'Staff' },
  grant_medical_records_release_access: { label: 'Medical records release access granted', category: 'Staff' },
  revoke_medical_records_release_access: { label: 'Medical records release access revoked', category: 'Staff' },
  user_profile_updated: { label: 'User profile updated', category: 'Staff' },
  user_archived: { label: 'User archived', category: 'Staff' },
  user_set_inactive: { label: 'User marked inactive (affiliations removed)', category: 'Staff' },
  user_restored: { label: 'User restored from archive', category: 'Staff' },
  user_status_changed: { label: 'User status changed', category: 'Staff' },
  user_assigned_to_agency: { label: 'User assigned to agency', category: 'Staff' },
  user_removed_from_agency: { label: 'User removed from agency', category: 'Staff' },
  supervisor_privileges_toggled: { label: 'Supervisor access updated', category: 'Staff' },
  user_marked_complete: { label: 'User marked onboarding complete', category: 'Staff' },
  user_marked_terminated: { label: 'User marked as terminated', category: 'Staff' },
  user_deactivated: { label: 'User deactivated', category: 'Staff' },

  // Training & Onboarding
  module_start: { label: 'Training module started', category: 'Training' },
  module_end: { label: 'Training module ended', category: 'Training' },
  module_complete: { label: 'Training module completed', category: 'Training' },
  reset_module: { label: 'Module reset by admin', category: 'Training' },
  reset_track: { label: 'Track reset by admin', category: 'Training' },
  mark_module_complete: { label: 'Module marked complete by admin', category: 'Training' },
  mark_track_complete: { label: 'Track marked complete by admin', category: 'Training' },
  intake_approval: { label: 'Intake application approved', category: 'Training' },

  // Documents & Records
  admin_doc_deleted: { label: 'Admin document deleted', category: 'Documents' },
  admin_doc_restored: { label: 'Admin document restored', category: 'Documents' },
  admin_doc_legal_hold_set: { label: 'Legal hold placed on document', category: 'Documents' },
  admin_doc_legal_hold_released: { label: 'Legal hold removed from document', category: 'Documents' },
  clinical_session_started: { label: 'Clinical session started', category: 'Documents' },
  clinical_note_viewed: { label: 'Clinical note viewed', category: 'Documents' },
  clinical_record_viewed: { label: 'Clinical record contents viewed', category: 'Documents' },
  clinical_treatment_goal_progress_viewed: { label: 'Treatment goal progress history viewed', category: 'Documents' },
  clinical_treatment_goal_progress_updated: { label: 'Treatment goal progress updated', category: 'Documents' },
  clinical_treatment_plan_viewed: { label: 'Treatment plan viewed', category: 'Documents' },
  client_intake_note_viewed: { label: 'Intake note viewed', category: 'Documents' },
  audit_log_viewed: { label: 'Audit log reviewed', category: 'Audit Review' },
  audit_log_exported: { label: 'Audit log exported', category: 'Audit Review' },
  clinical_session_material_security_scanned: { label: 'Session supporting document security scan completed', category: 'Documents' },
  clinical_session_material_listed: { label: 'Session supporting documents listed', category: 'Documents' },
  clinical_session_material_uploaded: { label: 'Session supporting document uploaded', category: 'Documents' },
  clinical_session_material_downloaded: { label: 'Session supporting document downloaded', category: 'Documents' },
  clinical_session_material_shared: { label: 'Session supporting document sharing updated', category: 'Documents' },
  clinical_session_material_share_revoked: { label: 'Session supporting document access removed', category: 'Documents' },
  clinical_session_material_security_scanned: { label: 'Session supporting document security scan', category: 'Documents' },
  client_reminder_contact_added: { label: 'Appointment reminder contact added', category: 'Communications' },
  client_reminder_contact_updated: { label: 'Appointment reminder contact updated', category: 'Communications' },
  client_reminder_contact_removed: { label: 'Appointment reminder contact removed', category: 'Communications' },
  client_reminder_contact_sms_invitation: { label: 'Reminder contact text invitation', category: 'Communications' },
  clinical_note_created: { label: 'Clinical note created', category: 'Documents' },
  clinical_note_deleted: { label: 'Clinical note deleted', category: 'Documents' },
  clinical_note_restored: { label: 'Clinical note restored', category: 'Documents' },
  clinical_note_legal_hold_set: { label: 'Legal hold placed on clinical note', category: 'Documents' },
  clinical_note_legal_hold_released: { label: 'Legal hold removed from clinical note', category: 'Documents' },
  clinical_note_addendum_added: { label: 'Clinical note addendum added', category: 'Documents' },
  clinical_note_billing_amended: { label: 'Clinical note billing amended', category: 'Documents' },
  office_billing_sites_transitioned: { label: 'Office billing sites moved to replacement office', category: 'Office & Scheduling' },
  clinical_claim_created: { label: 'Clinical claim created', category: 'Documents' },
  clinical_document_created: { label: 'Clinical document created', category: 'Documents' },
  clinical_artifacts_viewed: { label: 'Clinical notes, claims, or documents viewed', category: 'Documents' },
  document_status_updated: { label: 'Paperwork marked received', category: 'Documents' },
  compliance_checklist_updated: { label: 'Onboarding checklist updated', category: 'Documents' },
  clinical_claim_deleted: { label: 'Clinical claim deleted', category: 'Documents' },
  clinical_claim_restored: { label: 'Clinical claim restored', category: 'Documents' },
  clinical_claim_legal_hold_set: { label: 'Legal hold placed on clinical claim', category: 'Documents' },
  clinical_claim_legal_hold_released: { label: 'Legal hold removed from clinical claim', category: 'Documents' },
  clinical_document_deleted: { label: 'Clinical document deleted', category: 'Documents' },
  clinical_document_restored: { label: 'Clinical document restored', category: 'Documents' },
  clinical_document_legal_hold_set: { label: 'Legal hold placed on clinical document', category: 'Documents' },
  clinical_document_legal_hold_released: { label: 'Legal hold removed from clinical document', category: 'Documents' },
  uploaded: { label: 'Document uploaded', category: 'Documents' },
  downloaded: { label: 'Legacy download event (retrieval unverified)', category: 'Documents' },
  download_link_issued: { label: 'Document download link issued', category: 'Documents' },
  view: { label: 'Document viewed', category: 'Documents' },
  exported_to_ehr: { label: 'Document exported to EHR', category: 'Documents' },
  removed: { label: 'Document removed', category: 'Documents' },

  // Client Access
  view_client: { label: 'Client chart details loaded', category: 'Client Access' },
  portal_sign_in: { label: 'Signed in to the portal', category: 'Client Access' },
  portal_home_opened: { label: 'Opened the portal home', category: 'Client Access' },
  portal_documents_opened: { label: 'Opened enrollment documents', category: 'Client Access' },
  portal_document_opened: { label: 'Opened a portal document', category: 'Client Access' },
  portal_shared_file_opened: { label: 'Opened a shared file', category: 'Client Access' },
  portal_messages_opened: { label: 'Opened messages', category: 'Client Access' },
  portal_message_opened: { label: 'Opened a message', category: 'Client Access' },
  portal_message_sent: { label: 'Sent a portal message', category: 'Client Access' },
  portal_emails_opened: { label: 'Opened portal email', category: 'Client Access' },
  portal_email_opened: { label: 'Opened an email', category: 'Client Access' },
  portal_email_sent: { label: 'Sent a portal email', category: 'Client Access' },
  portal_appointments_opened: { label: 'Opened appointments', category: 'Client Access' },
  portal_record_opened: { label: 'Opened the portal record', category: 'Client Access' },
  portal_record_updated: { label: 'Updated the portal record', category: 'Client Access' },
  portal_balances_opened: { label: 'Opened balances', category: 'Client Access' },
  view_client_restricted: { label: 'Client record viewed with restrictions', category: 'Client Access' },
  view_client_notes: { label: 'Client notes viewed', category: 'Client Access' },
  create_client_note: { label: 'Client note created', category: 'Client Access' },
  client_created: { label: 'Client created', category: 'Client Access' },
  client_updated: { label: 'Client updated', category: 'Client Access' },
  client_status_changed: { label: 'Client status changed', category: 'Client Access' },
  client_admin_note_updated: { label: 'Client admin note updated', category: 'Client Access' },
  smart_school_roi_permissions_applied: { label: 'Smart school ROI permissions applied', category: 'Client Access' },

  // School Portal
  school_portal_roster_viewed: { label: 'School portal roster viewed', category: 'School Portal' },
  school_portal_comments_viewed: { label: 'School portal comments viewed', category: 'School Portal' },
  school_portal_comment_posted: { label: 'School portal comment posted', category: 'School Portal' },
  school_portal_waitlist_viewed: { label: 'School waitlist viewed', category: 'School Portal' },
  school_portal_waitlist_updated: { label: 'School waitlist updated', category: 'School Portal' },

  // Communications
  sms_sent: { label: 'SMS message sent', category: 'Communications' },
  sms_send_failed: { label: 'SMS send failed', category: 'Communications' },
  sms_inbound_received: { label: 'Inbound SMS received', category: 'Communications' },
  sms_opt_in: { label: 'SMS opt in', category: 'Communications' },
  sms_opt_out: { label: 'SMS opt out', category: 'Communications' },
  sms_thread_deleted: { label: 'SMS thread deleted', category: 'Communications' },
  sms_message_deleted: { label: 'SMS message deleted', category: 'Communications' },
  client_school_roi_signing_email_sent: { label: 'Client school ROI signing email sent', category: 'Communications' },
  outbound_call_started: { label: 'Outbound call started', category: 'Communications' },
  outbound_call_failed: { label: 'Outbound call failed', category: 'Communications' },
  voicemail_listened: { label: 'Voicemail listened to', category: 'Communications' },

  // Support
  support_ticket_created: { label: 'Support ticket created', category: 'Support' },
  support_ticket_message: { label: 'Support ticket message sent', category: 'Support' },

  // Billing & Payroll
  payroll_write: { label: 'Payroll data entered or updated', category: 'Billing & Payroll' },
  pto_balance_updated: { label: 'PTO balance updated', category: 'Billing & Payroll' },
  supervision_balance_updated: { label: 'Supervision hours updated', category: 'Billing & Payroll' },
  BILLING_POLICY_PROFILE_PUBLISHED: { label: 'Billing policy profile published', category: 'Billing & Payroll' },
  BILLING_POLICY_RULE_UPSERTED: { label: 'Billing rule updated', category: 'Billing & Payroll' },
  BILLING_POLICY_ACTIVATED: { label: 'Billing policy activated', category: 'Billing & Payroll' },
  BILLING_POLICY_SERVICE_CODE_ACTIVATION_UPDATED: {
    label: 'Billing service code activation updated',
    category: 'Billing & Payroll'
  },
  BILLING_POLICY_INGESTION_UPLOADED: { label: 'Billing policy data uploaded', category: 'Billing & Payroll' },
  BILLING_POLICY_CANDIDATE_REVIEWED: { label: 'Billing policy candidate reviewed', category: 'Billing & Payroll' },
  BILLING_POLICY_RULES_PUBLISHED: { label: 'Billing rules published', category: 'Billing & Payroll' },

  // Office & Scheduling
  OFFICE_EVENT_DELETE_REQUESTED: { label: 'Office event delete requested', category: 'Office & Scheduling' },
  OFFICE_EVENT_DELETE_APPROVED: { label: 'Office event delete approved', category: 'Office & Scheduling' },
  OFFICE_EVENT_DELETE_DENIED: { label: 'Office event delete denied', category: 'Office & Scheduling' },
  appointment_canceled: { label: 'Appointment canceled', category: 'Office & Scheduling' },
  calendar_item_archived: { label: 'Calendar item deleted', category: 'Office & Scheduling' },
  OFFICE_EVENT_DELETE_EXECUTED: { label: 'Office event deleted', category: 'Office & Scheduling' },

  // AI & Tools
  client_intake_note_generated: { label: 'Client intake note AI draft generated', category: 'AI & Tools' },
  client_intake_note_diagnosis_remain: { label: 'Client intake diagnosis kept as-is', category: 'AI & Tools' },
  client_intake_note_diagnosis_confirmed: { label: 'Client intake diagnosis confirmed', category: 'AI & Tools' },
  client_intake_note_diagnosis_updated: { label: 'Client intake diagnosis updated by provider', category: 'AI & Tools' },
  client_intake_note_finalized: { label: 'Client intake note finalized', category: 'AI & Tools' },
  background_check_ssn_viewed: { label: 'Background-check SSN/DL viewed', category: 'Documents' },
  note_aid_execute: { label: 'Note Workspace used', category: 'AI & Tools' },
  agent_assist: { label: 'Focus Assistant used', category: 'AI & Tools' },
  agent_assist_feedback: { label: 'Focus Assistant feedback', category: 'AI & Tools' },
  agent_tool_execute: { label: 'Focus Assistant tool executed', category: 'AI & Tools' },
  training_module_draft_generated: { label: 'Training module AI draft generated', category: 'AI & Tools' },
  training_module_draft_applied: { label: 'Training module AI draft applied', category: 'AI & Tools' },

  // Tasks (if ever surfaced in audit)
  assigned: { label: 'Task assigned to user', category: 'Tasks' },
  updated: { label: 'Task updated', category: 'Tasks' },
  completed: { label: 'Task completed', category: 'Tasks' },
  overridden: { label: 'Task overridden by admin', category: 'Tasks' },
  due_date_changed: { label: 'Task due date changed', category: 'Tasks' },
  reminder_sent: { label: 'Task reminder sent', category: 'Tasks' },
  deleted: { label: 'Task deleted', category: 'Tasks' },
  dashboard_view: { label: 'Dashboard viewed', category: 'Page Views' },
  audit_center_viewed: { label: 'Audit Center viewed', category: 'Page Views' },
  admin_dashboard_view: { label: 'Admin dashboard viewed', category: 'Page Views' },
  admin_page_view: { label: 'Admin page viewed', category: 'Page Views' },
  clocked_in_page_view: { label: 'Page viewed while clocked in', category: 'Timekeeping' },

  // Back-filled labels for action types that were previously rejected by the
  // user_activity_log ENUM (see migration 738). These all flow through
  // logAuditEvent() and emit rows now that the column is VARCHAR.
  demo_switch_view: { label: 'Demo view switched', category: 'Authentication' },
  conference_call_started: { label: 'Conference call started', category: 'Communications' },
  call_transferred: { label: 'Call transferred', category: 'Communications' },
  call_held: { label: 'Call placed on hold', category: 'Communications' },
  call_resumed: { label: 'Call resumed from hold', category: 'Communications' },
  sms_thread_forwarded_to_support: { label: 'SMS thread forwarded to support', category: 'Communications' },
  client_school_roi_signing_link_issued: { label: 'School ROI signing link issued', category: 'Communications' },
  client_school_roi_signing_text_sent: { label: 'School ROI signing link text sent', category: 'Communications' },
  client_school_roi_expiration_updated: { label: 'School ROI expiration updated', category: 'Client Access' },
  client_school_roi_revoked: { label: 'School ROI access revoked', category: 'Client Access' },
  client_staff_onboarding_completed: { label: 'Client staff onboarding completed', category: 'Client Access' },
  client_paper_packet_signature_received: { label: 'Paper packet signature marked received', category: 'Client Access' },
  client_roi_staff_onboarding_acknowledged: { label: 'School ROI staff permissions acknowledged', category: 'Client Access' },
  client_school_staff_roi_access_updated: { label: 'School-staff ROI access updated', category: 'Client Access' },
  school_roi_signing_config_updated: { label: 'School ROI signing configuration updated', category: 'Client Access' },
  school_provider_availability_updated_by_provider: { label: 'Provider updated school availability', category: 'School Portal' },
  school_provider_slot_verification_pushed: { label: 'Provider slot verification pushed', category: 'School Portal' },
  school_provider_slot_verification_cancelled: { label: 'Provider slot verification cancelled', category: 'School Portal' },
  school_staff_invitation_email_sent: { label: 'School staff invitation emailed', category: 'School Portal' },
  school_staff_invitation_email_failed: { label: 'School staff invitation was not sent', category: 'School Portal' },
  school_portal_school_staff_added: { label: 'School staff added to portal', category: 'School Portal' },
  school_portal_school_staff_updated: { label: 'School staff updated', category: 'School Portal' },
  school_portal_school_staff_removed: { label: 'School staff removed from portal', category: 'School Portal' },
  school_portal_school_staff_password_reset_sent: { label: 'School staff password reset sent', category: 'School Portal' },
  school_portal_school_staff_role_flags_updated: { label: 'School staff role flags updated', category: 'School Portal' },
  school_portal_school_admin_assigned: { label: 'School admin assigned', category: 'School Portal' },
  school_portal_school_admin_forfeited: { label: 'School admin role forfeited', category: 'School Portal' },
  school_portal_bulk_announcements_created: { label: 'School bulk announcements created', category: 'School Portal' },
  school_portal_bulk_announcements_updated: { label: 'School bulk announcements updated', category: 'School Portal' },
  school_portal_bulk_announcements_deleted: { label: 'School bulk announcements deleted', category: 'School Portal' },
  note_aid_todo_added: { label: 'Note Workspace ToDo added', category: 'AI & Tools' },
  note_aid_draft_created: { label: 'Note Workspace draft created', category: 'AI & Tools' },
  note_aid_drafts_deleted: { label: 'Note Workspace draft deleted', category: 'AI & Tools' },
  note_aid_note_generated: { label: 'Note Workspace note generated', category: 'AI & Tools' },
  note_aid_intake_draft_created: { label: 'Intake note draft created', category: 'AI & Tools' },
  treatment_plan_saved: { label: 'Treatment plan saved to chart', category: 'Documents' },
  treatment_plan_diagnoses_updated: { label: 'Treatment plan diagnoses updated', category: 'Documents' },
  intake_note_finalized: { label: 'Intake note finalized', category: 'Documents' }
};

/** Ordered category list for display and grouping */
export const AUDIT_CATEGORIES = [
  'Authentication',
  'Password recovery',
  'Staff',
  'Training',
  'Documents',
  'Client Access',
  'School Portal',
  'Communications',
  'Support',
  'Billing & Payroll',
  'Office & Scheduling',
  'AI & Tools',
  'Tasks',
  'Page Views',
  'Timekeeping',
  'Other'
];

/**
 * Convert snake_case or SCREAMING_SNAKE to plain English.
 * Handles unknown action types so new log calls are automatically readable.
 * @param {string} actionType - Raw action type (e.g. "password_reset_link_sent")
 * @returns {string} Plain English (e.g. "Password reset link sent")
 */
export function toPlainEnglish(actionType) {
  if (!actionType || typeof actionType !== 'string') return '';
  const key = String(actionType).trim();
  if (key.startsWith('client_updated_')) {
    const field = key.slice('client_updated_'.length).replace(/_id$/, '').replace(/_/g, ' ');
    return 'Updated ' + field;
  }
  const entry = AUDIT_ACTION_REGISTRY[key];
  if (entry) return entry.label;
  return key
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

/**
 * Get plain English label for an action type.
 * @param {string} actionType
 * @returns {string}
 */
export function getActionLabel(actionType) {
  return toPlainEnglish(actionType);
}

/**
 * Get category for an action type.
 * @param {string} actionType
 * @returns {string}
 */
export function getActionCategory(actionType) {
  if (!actionType || typeof actionType !== 'string') return 'Other';
  const key = String(actionType).trim();
  const entry = AUDIT_ACTION_REGISTRY[key];
  return entry?.category ?? 'Other';
}

/**
 * Build action options for filter dropdown: { value, label, category }
 * Sorted by category then label.
 */
export function getActionOptions() {
  const seen = new Set();
  const options = [];
  for (const cat of AUDIT_CATEGORIES) {
    for (const [value, { label, category }] of Object.entries(AUDIT_ACTION_REGISTRY)) {
      if (category !== cat || seen.has(value)) continue;
      seen.add(value);
      options.push({ value, label, category });
    }
  }
  // Add any from registry not yet in categories
  for (const [value, { label, category }] of Object.entries(AUDIT_ACTION_REGISTRY)) {
    if (seen.has(value)) continue;
    seen.add(value);
    options.push({ value, label, category: category || 'Other' });
  }
  return options.sort((a, b) => {
    const ca = AUDIT_CATEGORIES.indexOf(a.category);
    const cb = AUDIT_CATEGORIES.indexOf(b.category);
    if (ca !== cb) return (ca === -1 ? 999 : ca) - (cb === -1 ? 999 : cb);
    return a.label.localeCompare(b.label);
  });
}
