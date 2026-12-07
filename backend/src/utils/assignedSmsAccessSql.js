// Three bound parameters, all the current user ID. The message alias is fixed.
// A legacy provider is used only when the client has no active assignment rows.
export const assignedSmsAccessSql = `EXISTS (
  SELECT 1 FROM clients care_client
  JOIN user_agencies care_member ON care_member.agency_id = care_client.agency_id
    AND care_member.user_id = ? AND care_member.is_active = TRUE
  JOIN users care_user ON care_user.id = care_member.user_id
    AND care_user.is_active = TRUE AND care_user.terminated_at IS NULL
    AND COALESCE(care_user.is_archived, 0) = 0
    AND care_user.status NOT IN ('TERMINATED', 'TERMINATED_PENDING', 'ARCHIVED', 'INACTIVE_EMPLOYEE')
  WHERE care_client.id = ml.client_id AND care_client.agency_id = ml.agency_id
    AND (EXISTS (SELECT 1 FROM client_provider_assignments care_assignment
      WHERE care_assignment.client_id = care_client.id
        AND care_assignment.provider_user_id = ? AND care_assignment.is_active = TRUE)
      OR (care_client.provider_id = ? AND NOT EXISTS (
        SELECT 1 FROM client_provider_assignments any_assignment
        WHERE any_assignment.client_id = care_client.id AND any_assignment.is_active = TRUE)))
)`;

export const assignedSmsConversationSql = `(c.channel = 'sms' AND EXISTS (
  SELECT 1 FROM message_logs ml WHERE ml.agency_id = c.agency_id
    AND ml.sms_thread_key = c.external_thread_id AND ${assignedSmsAccessSql}
))`;


// Bound user ID is the sender, not the owner of the SMS number or thread.
export const sentSmsConversationSql = `(c.channel = 'sms' AND EXISTS (
  SELECT 1 FROM message_logs sent_sms WHERE sent_sms.agency_id = c.agency_id
    AND sent_sms.sms_thread_key = c.external_thread_id AND sent_sms.user_id = ?
    AND sent_sms.direction = 'OUTBOUND' AND sent_sms.delivery_status IN ('sent','submitted','accepted','delivered')
))`;


// A separately configured reminder line belongs to the support inbox.
export const supportReminderSmsConversationSql = `(c.channel='sms' AND EXISTS (
  SELECT 1 FROM agencies reminder_agency
  JOIN twilio_numbers reminder_line ON reminder_line.agency_id=reminder_agency.id
    AND reminder_line.id=CAST(JSON_UNQUOTE(JSON_EXTRACT(reminder_agency.feature_flags,'$.smsReminderNumberId')) AS UNSIGNED)
  WHERE reminder_agency.id=c.agency_id
    AND reminder_line.id<>COALESCE(CAST(JSON_UNQUOTE(JSON_EXTRACT(reminder_agency.feature_flags,'$.smsSharedCareNumberId')) AS UNSIGNED),0)
    AND reminder_line.phone_number=SUBSTRING_INDEX(SUBSTRING_INDEX(c.external_thread_id,':',-2),':',1)
))`;


export const latestInboundSmsAtSql = `(SELECT MAX(inbound_sms.created_at)
  FROM message_logs inbound_sms
  WHERE inbound_sms.agency_id=c.agency_id AND inbound_sms.sms_thread_key=c.external_thread_id
    AND inbound_sms.direction='INBOUND')`;

/** The source ID distinguishes arrivals in the same second. Historical reads
 * retain timestamp behavior until this user acknowledges an actual SMS body.
 * The conversation alias is fixed; caller authorization remains independent.
 */
export function unreadSmsConversationSql(userId) {
  const uid = Number(userId);
  if (!Number.isSafeInteger(uid) || uid < 1) return '0=1';
  return `(c.channel='sms' AND EXISTS (
    SELECT 1 FROM message_logs inbound_sms
    LEFT JOIN communication_conversation_reads sms_read ON sms_read.conversation_id=c.id AND sms_read.user_id=${uid}
    WHERE inbound_sms.agency_id=c.agency_id AND inbound_sms.sms_thread_key=c.external_thread_id
      AND inbound_sms.direction='INBOUND' AND (
        CASE WHEN sms_read.last_read_sms_message_id IS NOT NULL THEN inbound_sms.id>sms_read.last_read_sms_message_id
          ELSE (sms_read.last_read_at IS NULL OR sms_read.last_read_at<inbound_sms.created_at) END
      )))`;
}
