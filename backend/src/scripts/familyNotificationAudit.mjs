// Read-only aggregate report. Run with an authorized read-only connection.
// Output contains no family identifiers, addresses, phone numbers or message bodies.
const agencyId = Number(process.argv[2]);
const days = Number(process.argv[3] || 14);
if (!Number.isSafeInteger(agencyId) || agencyId < 1 || !Number.isInteger(days) || days < 1 || days > 31) {
  console.error('Usage: node src/scripts/familyNotificationAudit.mjs AGENCY_ID [DAYS_1_TO_31]');
  process.exit(1);
}

process.env.SKIP_DB_CONNECT = '1';
const [
  { default: pool },
  { getTenantSettings, resolveEffectiveChannels },
  { getAgencyEmailSettings, getEmailSendingMode, isEmailNotificationsEnabled },
  { clientTextPrograms }
] = await Promise.all([
  import('../config/database.js'),
  import('../services/sessionNotification.service.js'),
  import('../services/emailSettings.service.js'),
  import('../services/clientTextConsent.service.js')
]);

try {
  const [careDelivery] = await pool.execute(`
    WITH participants AS (
      SELECT DISTINCT a.id AS appointment_id, p.client_id,
        CASE WHEN sl.location_kind='school' OR sl.school_organization_id IS NOT NULL OR sl.place_of_service='03'
          THEN 'school' WHEN sl.id IS NOT NULL THEN 'other_location' ELSE 'location_unresolved' END AS setting,
        CASE WHEN CONCAT_WS(' ', it.insurance_key, it.label, c.primary_insurer_name)
            REGEXP 'medicaid|medi-cal|(^|[^a-z])chip([^a-z]|$)' THEN 'medicaid_or_chip_on_chart'
          WHEN TRIM(CONCAT_WS(' ', it.label, c.primary_insurer_name)) = '' THEN 'unknown'
          ELSE 'other_payer_on_chart' END AS payer_group,
        a.status, a.notification_mode, p.receives_reminders
      FROM appointments a
      JOIN appointment_participants p ON p.appointment_id=a.id AND p.client_id IS NOT NULL
      JOIN clients c ON c.id=p.client_id
      LEFT JOIN insurance_types it ON it.id=c.insurance_type_id AND it.agency_id=a.agency_id
      LEFT JOIN office_events oe ON oe.id=a.office_event_id
      LEFT JOIN agency_service_locations sl ON sl.id=COALESCE(a.service_location_id, oe.service_location_id) AND sl.agency_id=a.agency_id
      WHERE a.agency_id=? AND a.start_at>=DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? DAY) AND a.start_at<UTC_TIMESTAMP()
        AND COALESCE(a.product_origin, '')<>'auricwell_ehr' AND a.status<>'draft'
    ), outcomes AS (
      SELECT p.*,
        EXISTS(SELECT 1 FROM appointment_reminders r WHERE r.appointment_id=p.appointment_id AND r.recipient_client_id=p.client_id AND r.channel='email') AS planned,
        EXISTS(SELECT 1 FROM appointment_reminders r WHERE r.appointment_id=p.appointment_id AND r.recipient_client_id=p.client_id AND r.channel='email' AND r.status='sent') AS accepted,
        EXISTS(SELECT 1 FROM appointment_reminders r WHERE r.appointment_id=p.appointment_id AND r.recipient_client_id=p.client_id AND r.status='sent' AND r.requires_confirmation=1) AS confirmation_requested,
        EXISTS(SELECT 1 FROM appointment_reminders r WHERE r.appointment_id=p.appointment_id AND r.recipient_client_id IS NULL AND r.channel='email') AS historical_unallocated
      FROM participants p
    )
    SELECT setting,payer_group,COUNT(*) AS appointment_participants,SUM(planned) AS email_scheduled,
      SUM(accepted) AS email_marked_sent,SUM(historical_unallocated) AS participants_with_unallocated_email_rows,
      SUM(confirmation_requested) AS participants_with_confirmation_request,
      SUM(COALESCE(notification_mode='off', 0)) AS reminders_off,
      SUM(receives_reminders=0) AS participant_reminders_off,
      SUM(setting='other_location' AND status='scheduled') AS still_scheduled_office_or_other
    FROM outcomes GROUP BY setting,payer_group ORDER BY setting,payer_group
  `, [agencyId, days]);
  const [skipReasons] = await pool.execute(`
    SELECT r.rule_key, r.channel, r.status,
      CASE WHEN r.skip_reason REGEXP '^[a-z0-9_]{1,80}$' THEN r.skip_reason WHEN r.skip_reason IS NULL THEN NULL ELSE 'other' END AS reason,
      COUNT(*) AS count
    FROM appointment_reminders r WHERE r.agency_id=? AND r.scheduled_for>=DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? DAY)
      AND r.scheduled_for<UTC_TIMESTAMP()
    GROUP BY r.rule_key, r.channel, r.status, reason
  `, [agencyId, days]);
  const [commentNotices] = await pool.execute(`
    SELECT delivery_status,
      CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.reason')) REGEXP '^[a-z0-9_]{1,80}$'
        THEN JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.reason')) ELSE NULL END AS reason, COUNT(*) AS count
    FROM user_communications WHERE agency_id=? AND template_type LIKE 'secure_session_comment_notice:%'
      AND generated_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL ? DAY)
    GROUP BY delivery_status,reason
  `, [agencyId, days]);
  const [commentQueue] = await pool.execute(`
    SELECT status,
      CASE WHEN reason REGEXP '^[a-z0-9_]{1,80}$' THEN reason ELSE NULL END AS reason, COUNT(*) AS count
    FROM secure_session_comment_deliveries WHERE agency_id=? AND created_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL ? DAY)
    GROUP BY 1,2
  `, [agencyId, days]);
  const [settings, emailMode, emailEnabled, mailSettings, [pauseRows], texting] = await Promise.all([
    getTenantSettings(agencyId), getEmailSendingMode(), isEmailNotificationsEnabled({ agencyId, source: 'automation' }),
    getAgencyEmailSettings(agencyId),
    pool.execute('SELECT routine_emails_paused FROM agency_parent_email_controls WHERE agency_id=?', [agencyId]),
    clientTextPrograms(agencyId).catch(() => null)
  ]);
  const report = JSON.stringify({
    agencyId, days, effectiveChannels: resolveEffectiveChannels(settings.platform, settings.channelsEnabled),
    emailMode, emailEnabled, routineFamilyEmailPaused: Number(pauseRows[0]?.routine_emails_paused) === 1,
    secureCommentEmailEnabled: mailSettings.secureClientMessageEmailEnabled,
    officeBookingConfirmationEnabled: settings.bookingConfirmation?.enabled === true,
    officeStandardReminderEnabled: settings.standardReminder?.enabled === true,
    officeReminderRules: (settings.reminderRules || []).map(rule => ({
      channels: rule.channels, offsetMinutes: rule.offsetMinutes, askConfirmation: rule.askConfirmation
    })),
    reminderTextReady: texting ? !!texting.reminders : null, providerTextReady: texting ? !!texting.care : null,
    careDelivery, skipReasons, commentNotices, commentQueue
  }, null, 2);
  await new Promise(resolve => process.stdout.write(`${report}\n`, resolve));
} catch (error) {
  console.error('Family notification audit could not be completed.', error.code || 'audit_unavailable');
  process.exitCode = 1;
} finally {
  await pool.end();
  process.exit(process.exitCode || 0);
}
