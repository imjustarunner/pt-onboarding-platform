// One classification for lists, badges, and historical records. Source messages
// and audit events are retained; operational notices have their own review queue.
// Legacy category URLs remain valid as an ownership view, independent of read state.
export const CLAIMED_TICKET_NOTICE_CATEGORY = 'claimed_ticket_notices';
export const claimedTicketEmailSql = "(c.channel='email' AND t.id IS NOT NULL AND t.claimed_by_user_id IS NOT NULL)";
export const INBOX_REVIEW_CATEGORIES = Object.freeze(['provider_assignments', 'enrollment_packets', 'email_notifications']);
export const RACHEL_SCHOOL_EMAIL = 'rachel@itsco.health';
const ids = values => [...new Set((values || []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0))];
// The exact stored message's application provenance establishes automation.
// Registered sender addresses and subject words alone cannot suppress a human.
export function automatedInboxMessageSql(messageAlias = 'pm', conversationAlias = 'c') {
  if (![messageAlias, conversationAlias].every(value => /^[A-Za-z_][A-Za-z0-9_]*$/.test(value))) throw new Error('Invalid automation evidence alias');
  return `(COALESCE(${messageAlias}.is_auto_reply,0)=1 OR NULLIF(${messageAlias}.auto_reply_kind,'') IS NOT NULL
    OR EXISTS (SELECT 1 FROM user_communications notice_source
      WHERE notice_source.agency_id=${conversationAlias}.agency_id
        AND notice_source.channel='email' AND notice_source.delivery_status IN ('sent','delivered')
        AND notice_source.template_type IN ('client_exchange_demo_audit','client_exchange_demo_preview','client_assigned',
          'client_exchange_assigned','school_provider_assignment','school_enrollment_packet_status',
          'intake_packet_completion','enrollment_submission_confirmation','payroll_bonus_applied','payroll_time_claim_added')
        AND ${messageAlias}.internet_message_id IS NOT NULL
        AND notice_source.inbox_message_key=${messageEvidenceKeySql(messageAlias + '.internet_message_id')}
        AND JSON_UNQUOTE(JSON_EXTRACT(notice_source.metadata,'$.internetMessageId')) COLLATE utf8mb4_unicode_ci
          =${messageAlias}.internet_message_id COLLATE utf8mb4_unicode_ci))`;
}


export function ticketMailVisibilitySql(alias = 't') {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(alias)) throw new Error('Invalid ticket alias');
  return `(${alias}.source_channel<>'email' OR (LOWER(COALESCE(${alias}.subject,'')) NOT REGEXP '^(demo only:|qa:|demo:)|client exchange.*demo testing'
    AND LOWER(CONCAT_WS(' ',${alias}.source_email_from,${alias}.source_email_recipients)) NOT REGEXP '(^|[^a-z0-9._%+-])testing([+][^@[:space:]]+){0,1}@'
    AND NOT EXISTS (SELECT 1 FROM support_ticket_email_messages qe JOIN email_sender_identities qi
      ON qi.agency_id=${alias}.agency_id AND LOWER(qi.from_email) COLLATE utf8mb4_unicode_ci=LOWER(qe.from_email) COLLATE utf8mb4_unicode_ci
      WHERE qe.ticket_id=${alias}.id AND qe.direction='inbound'
        AND (LOWER(COALESCE(qe.from_name,'')) REGEXP '^client exchange.*demo testing$' OR qe.internet_message_id LIKE '<exchange-demo-%'))
    AND NOT EXISTS (SELECT 1 FROM agencies qa WHERE qa.id=${alias}.agency_id AND qa.slug REGEXP '(^|[-_])(qa|demo)([-_]|$)')))`;
}

export function operationalNoticeCategory(subject) {
  const text = String(subject || '').toLowerCase();
  if (/^(re|fw|fwd):/.test(text.trim())) return null;
  if (/provider assignment|provider assigned|clinician assigned|new client has been added to your caseload/.test(text)) return 'provider_assignments';
  if (/(digital|paper) enrollment packet|^new packet uploaded|^registration packet$/.test(text)) return 'enrollment_packets';
  return null;
}

// A compact candidate key for the existing Unicode/PAD SPACE comparison. Keep
// the full comparison after the materialization barrier: non-unique keys only
// select candidates. CRC32 is deliberately not used as an identity or trust proof.
export function messageEvidenceKeySql(column, metadataKey = null) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)?$/.test(column)) throw new Error('Invalid evidence column');
  if (metadataKey !== null && !['threadId','internetMessageId'].includes(metadataKey)) throw new Error('Invalid evidence metadata key');
  const expression = metadataKey === null ? column : `JSON_UNQUOTE(JSON_EXTRACT(${column},'$.${metadataKey}'))`;
  return `CRC32(TRIM(TRAILING WEIGHT_STRING(_utf8mb4' ' COLLATE utf8mb4_unicode_ci)
    FROM WEIGHT_STRING(CONVERT(${expression} USING utf8mb4) COLLATE utf8mb4_unicode_ci)))`;
}

// Probe indexed historical evidence only for already authorized conversations.
// Migration 1925 indexes the exact Unicode/PAD SPACE candidate key. Full values,
// tenant and subject are still checked after the barrier, including hash collisions.
// LIMIT keeps MySQL from merging JSON extraction back into each correlated probe.
// Match provider message/thread IDs before subjects to avoid large subject-only joins.
// The outer match still enforces the original agency and full Unicode subject equality.
// Keep full Unicode strings: truncating provider IDs can change collation equality.
export function messageInboxPolicyCteSql(source = 'authorized_conversations') {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(source)) throw new Error('Invalid policy source');
  return `inbox_policy_conversations AS (
    SELECT c.id,c.agency_id,c.subject COLLATE utf8mb4_unicode_ci AS subject,
      c.external_thread_id COLLATE utf8mb4_unicode_ci AS external_thread_id,
      ${messageEvidenceKeySql('c.external_thread_id')} AS thread_key
    FROM ${source} c WHERE c.channel='email' LIMIT 18446744073709551615
  ),inbox_policy_senders AS (
    SELECT DISTINCT ps.agency_id,LOWER(ps.from_email) COLLATE utf8mb4_unicode_ci AS address
    FROM email_sender_identities ps
    WHERE ps.agency_id IN (SELECT agency_id FROM inbox_policy_conversations)
  ),inbox_policy_message_ids AS (
    SELECT DISTINCT pm.conversation_id,pc.agency_id,pm.internet_message_id COLLATE utf8mb4_unicode_ci AS internet_message_id,
      ${messageEvidenceKeySql('pm.internet_message_id')} AS message_key
    FROM communication_messages pm JOIN inbox_policy_conversations pc ON pc.id=pm.conversation_id
    WHERE pm.internet_message_id IS NOT NULL
  ),inbox_policy_message_candidates AS (
    SELECT pm.conversation_id,pm.internet_message_id AS original_message_id,pu.id AS log_id
    FROM inbox_policy_message_ids pm JOIN user_communications pu FORCE INDEX (idx_communications_inbox_message)
      ON pu.agency_id=pm.agency_id AND pu.inbox_message_key=pm.message_key
    WHERE pu.template_type IN ('client_exchange_demo_audit','client_exchange_demo_preview','client_assigned',
      'client_exchange_assigned','school_provider_assignment','school_enrollment_packet_status',
      'intake_packet_completion','enrollment_submission_confirmation','payroll_bonus_applied','payroll_time_claim_added')
    LIMIT 18446744073709551615
  ),inbox_policy_message_matches AS (
    SELECT candidate.conversation_id,candidate.original_message_id,pu.agency_id,pu.subject COLLATE utf8mb4_unicode_ci AS subject,
      pu.template_type,pu.channel,pu.delivery_status
    FROM inbox_policy_message_candidates candidate JOIN user_communications pu ON pu.id=candidate.log_id
    WHERE JSON_UNQUOTE(JSON_EXTRACT(pu.metadata,'$.internetMessageId')) COLLATE utf8mb4_unicode_ci=candidate.original_message_id
  ),inbox_policy_message_provenance AS (
    SELECT pm.conversation_id,pm.direction,pm.is_internal_note,pm.subject,pm.from_json,pm.to_json,pm.cc_json,
      (COALESCE(pm.is_auto_reply,0)=1 OR NULLIF(pm.auto_reply_kind,'') IS NOT NULL
        OR (pm.internet_message_id IS NOT NULL AND EXISTS (
          SELECT 1 FROM inbox_policy_message_matches ipmm
          WHERE ipmm.conversation_id=c.id AND ipmm.agency_id=c.agency_id
            AND ipmm.channel='email' AND ipmm.delivery_status IN ('sent','delivered')
            AND ipmm.original_message_id=pm.internet_message_id COLLATE utf8mb4_unicode_ci))) AS verified_automation
    FROM inbox_policy_conversations c JOIN communication_messages pm ON pm.conversation_id=c.id
    LIMIT 18446744073709551615
  ),inbox_policy_message_flags AS (
    SELECT c.id AS conversation_id,
      MAX(CASE WHEN pm.direction='inbound' AND COALESCE(pm.is_internal_note,0)=0 AND ps.address IS NOT NULL
        THEN LOWER(COALESCE(pm.subject,c.subject,'')) REGEXP '^(demo only:|qa:|demo:)|client exchange.*demo testing' ELSE 0 END) AS trusted_demo,
      MAX(CASE WHEN pm.direction='inbound' AND COALESCE(pm.is_internal_note,0)=0 AND ps.address IS NOT NULL
        THEN LOWER(COALESCE(pm.subject,c.subject,'')) REGEXP 'provider assignment|provider assigned|clinician assigned|new client has been added to your caseload' ELSE 0 END) AS trusted_assignment,
      MAX(CASE WHEN pm.direction='inbound' AND COALESCE(pm.is_internal_note,0)=0 AND ps.address IS NOT NULL
        THEN LOWER(COALESCE(pm.subject,c.subject,'')) REGEXP '(digital|paper) enrollment packet|^new packet uploaded|^registration packet$' ELSE 0 END) AS trusted_enrollment,
      MAX(pm.direction='inbound' AND COALESCE(pm.is_internal_note,0)=0
        AND NOT pm.verified_automation) AS human_reply,
      MAX(pm.direction='inbound' AND COALESCE(pm.is_internal_note,0)=0 AND pm.verified_automation) AS automated_message,
      MAX(CASE WHEN ps.address IS NOT NULL THEN LOWER(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(pm.from_json,'$.name')),
        JSON_UNQUOTE(JSON_EXTRACT(pm.from_json,'$[0].name')),'')) REGEXP '^client exchange.*demo testing$' ELSE 0 END) AS trusted_demo_name,
      MAX(CASE WHEN LOCATE('testing',LOWER(CONCAT_WS(' ',pm.from_json,pm.to_json,pm.cc_json)))>0
        THEN LOWER(CONCAT_WS(' ',pm.from_json,pm.to_json,pm.cc_json)) REGEXP '(^|[^a-z0-9._%+-])testing([+][^@[:space:]]+){0,1}@' ELSE 0 END) AS testing_address
    FROM inbox_policy_conversations c JOIN inbox_policy_message_provenance pm ON pm.conversation_id=c.id
    LEFT JOIN inbox_policy_senders ps ON ps.agency_id=c.agency_id
      AND ps.address=LOWER(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(pm.from_json,'$.email')),
        JSON_UNQUOTE(JSON_EXTRACT(pm.from_json,'$[0].email')),'')) COLLATE utf8mb4_unicode_ci
    GROUP BY c.id
  ),inbox_policy_thread_candidates AS (
    SELECT c.id AS conversation_id,c.external_thread_id AS original_thread_id,pu.id AS log_id
    FROM inbox_policy_conversations c JOIN user_communications pu FORCE INDEX (idx_communications_inbox_thread)
      ON pu.agency_id=c.agency_id AND pu.inbox_thread_key=c.thread_key
    WHERE c.external_thread_id IS NOT NULL
      AND pu.template_type IN ('client_exchange_demo_audit','client_exchange_demo_preview','client_assigned',
        'client_exchange_assigned','school_provider_assignment','school_enrollment_packet_status',
        'intake_packet_completion','enrollment_submission_confirmation','payroll_bonus_applied','payroll_time_claim_added')
    LIMIT 18446744073709551615
  ),inbox_policy_thread_matches AS (
    SELECT candidate.conversation_id,pu.agency_id,pu.subject COLLATE utf8mb4_unicode_ci AS subject,pu.template_type
    FROM inbox_policy_thread_candidates candidate JOIN user_communications pu ON pu.id=candidate.log_id
    WHERE JSON_UNQUOTE(JSON_EXTRACT(pu.metadata,'$.threadId')) COLLATE utf8mb4_unicode_ci=candidate.original_thread_id
  ),inbox_policy_matches AS (
    SELECT policy_conversation.id AS conversation_id,
      COALESCE(MAX(template_type IN ('client_exchange_demo_audit','client_exchange_demo_preview')),0) AS demo_template,
      COALESCE(MAX(template_type IN ('client_assigned','client_exchange_assigned','school_provider_assignment')),0) AS assignment_template,
      COALESCE(MAX(template_type IN ('school_enrollment_packet_status','intake_packet_completion','enrollment_submission_confirmation')),0) AS enrollment_template,
      COALESCE(MAX(template_type IN ('payroll_bonus_applied','payroll_time_claim_added')),0) AS bonus_template,
      MAX(mf.trusted_demo) AS trusted_demo,MAX(mf.trusted_assignment) AS trusted_assignment,
      MAX(mf.trusted_enrollment) AS trusted_enrollment,MAX(mf.human_reply) AS human_reply,MAX(mf.automated_message) AS automated_message,
      MAX(mf.trusted_demo_name) AS trusted_demo_name,MAX(mf.testing_address) AS testing_address
    FROM inbox_policy_conversations policy_conversation LEFT JOIN (
      SELECT c.id AS conversation_id,pu.template_type FROM inbox_policy_conversations c
        JOIN inbox_policy_thread_matches pu ON pu.conversation_id=c.id
          AND pu.agency_id=c.agency_id AND pu.subject=c.subject
      UNION ALL
      SELECT c.id AS conversation_id,pu.template_type FROM inbox_policy_conversations c
        JOIN inbox_policy_message_matches pu ON pu.conversation_id=c.id
          AND pu.agency_id=c.agency_id AND pu.subject=c.subject
    ) matched_templates ON matched_templates.conversation_id=policy_conversation.id
    LEFT JOIN inbox_policy_message_flags mf ON mf.conversation_id=policy_conversation.id
    GROUP BY policy_conversation.id
  )`;
}

export function messageInboxPolicySql({ userId, schoolGroupInboxIds = [], materializedEvidence = false } = {}) {
  const uid = Number.isSafeInteger(Number(userId)) && Number(userId) > 0 ? Number(userId) : 0;
  const schools = ids(schoolGroupInboxIds);
  const sender = `LOWER(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(pm.from_json,'$.email')),JSON_UNQUOTE(JSON_EXTRACT(pm.from_json,'$[0].email')),''))`;
  const trustedSender = `EXISTS (SELECT 1 FROM email_sender_identities ps WHERE ps.agency_id=c.agency_id
    AND LOWER(ps.from_email) COLLATE utf8mb4_unicode_ci=${sender} COLLATE utf8mb4_unicode_ci)`;
  const loggedTemplate = templates => {
    if (materializedEvidence) {
      const flag = templates[0] === 'client_exchange_demo_audit' ? 'demo_template'
        : templates[0] === 'client_assigned' ? 'assignment_template'
        : templates[0] === 'payroll_bonus_applied' ? 'bonus_template' : 'enrollment_template';
      return `COALESCE(inbox_policy.${flag},0)`;
    }
    return `(${templates.map(template => `EXISTS (SELECT 1 FROM user_communications pu WHERE pu.agency_id=c.agency_id
      AND pu.template_type='${template}' AND pu.subject=c.subject COLLATE utf8mb4_unicode_ci
      AND (JSON_UNQUOTE(JSON_EXTRACT(pu.metadata,'$.threadId')) COLLATE utf8mb4_unicode_ci=c.external_thread_id COLLATE utf8mb4_unicode_ci
        OR EXISTS (SELECT 1 FROM communication_messages pm WHERE pm.conversation_id=c.id
          AND pm.internet_message_id IS NOT NULL AND pm.internet_message_id COLLATE utf8mb4_unicode_ci=JSON_UNQUOTE(JSON_EXTRACT(pu.metadata,'$.internetMessageId')) COLLATE utf8mb4_unicode_ci)))`).join(' OR ')})`;
  };
  const trustedSubject = (pattern,flag) => materializedEvidence ? `COALESCE(inbox_policy.${flag},0)` : `EXISTS (SELECT 1 FROM communication_messages pm WHERE pm.conversation_id=c.id
    AND pm.direction='inbound' AND COALESCE(pm.is_internal_note,0)=0 AND ${trustedSender}
    AND LOWER(COALESCE(pm.subject,c.subject,'')) REGEXP '${pattern}')`;
  const humanReply = materializedEvidence ? `COALESCE(inbox_policy.human_reply,0)` : `EXISTS (SELECT 1 FROM communication_messages pm WHERE pm.conversation_id=c.id
    AND pm.direction='inbound' AND COALESCE(pm.is_internal_note,0)=0
    AND NOT ${automatedInboxMessageSql()})`;
  const automatedMessage = materializedEvidence ? `COALESCE(inbox_policy.automated_message,0)` : `EXISTS (SELECT 1 FROM communication_messages pm WHERE pm.conversation_id=c.id AND pm.direction='inbound' AND COALESCE(pm.is_internal_note,0)=0 AND ${automatedInboxMessageSql()})`;
  const demo = `(${trustedSubject('^(demo only:|qa:|demo:)|client exchange.*demo testing','trusted_demo')}
    OR ${loggedTemplate(['client_exchange_demo_audit','client_exchange_demo_preview'])}
    OR ${materializedEvidence ? 'COALESCE(inbox_policy.trusted_demo_name,0)' : `EXISTS (SELECT 1 FROM communication_messages pm WHERE pm.conversation_id=c.id AND ${trustedSender}
      AND LOWER(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(pm.from_json,'$.name')),JSON_UNQUOTE(JSON_EXTRACT(pm.from_json,'$[0].name')),'')) REGEXP '^client exchange.*demo testing$')`}
    OR ${materializedEvidence ? 'COALESCE(inbox_policy.testing_address,0)' : `EXISTS (SELECT 1 FROM communication_messages qa_mail WHERE qa_mail.conversation_id=c.id
      AND LOWER(CONCAT_WS(' ',qa_mail.from_json,qa_mail.to_json,qa_mail.cc_json)) REGEXP '(^|[^a-z0-9._%+-])testing([+][^@[:space:]]+){0,1}@')`}
    OR EXISTS (SELECT 1 FROM support_tickets qa_ticket WHERE qa_ticket.id=c.support_ticket_id AND NOT ${ticketMailVisibilitySql('qa_ticket')})
    OR EXISTS (SELECT 1 FROM communication_links pl JOIN clients pc ON pc.id=pl.entity_id AND pc.agency_id=c.agency_id
      WHERE pl.conversation_id=c.id AND pl.entity_type='client' AND COALESCE(pc.created_via_dev_fill,0)=1)
    OR EXISTS (SELECT 1 FROM agencies pa WHERE pa.id=c.agency_id AND pa.slug REGEXP '(^|[-_])(qa|demo)([-_]|$)'))`;
  const category = `(CASE WHEN c.channel<>'email' THEN 'correspondence'
    WHEN ${demo} THEN 'demo'
    WHEN ${humanReply} THEN 'correspondence'
    WHEN ${loggedTemplate(['payroll_bonus_applied', 'payroll_time_claim_added'])} THEN 'email_notifications'
    WHEN ${loggedTemplate(['client_assigned', 'client_exchange_assigned', 'school_provider_assignment'])} THEN 'provider_assignments'
    WHEN ${loggedTemplate(['school_enrollment_packet_status', 'intake_packet_completion', 'enrollment_submission_confirmation'])} THEN 'enrollment_packets'
    WHEN ${automatedMessage} THEN 'email_notifications'
    ELSE 'correspondence' END)`;
  const schoolAutoRead = schools.length && uid ? `(COALESCE(c.inbox_id,0) IN (${schools.join(',')}) AND EXISTS
    (SELECT 1 FROM users pr JOIN user_agencies pra ON pra.user_id=pr.id AND pra.agency_id=c.agency_id AND pra.is_active=1
      WHERE pr.id=${uid} AND pr.is_active=1 AND COALESCE(pr.is_archived,0)=0
        AND '${RACHEL_SCHOOL_EMAIL}' COLLATE utf8mb4_unicode_ci IN (LOWER(pr.email),LOWER(pr.work_email),LOWER(pr.personal_email),LOWER(pr.username))))` : '0=1';
  return { category, demo, schoolAutoRead, correspondence: `${category}='correspondence'` };
}

export function isRachelSchoolReply({ agencyId, schoolOrganizationId, senderEmail, staffUserId, replyEvidence }) {
  return Number(agencyId) > 0 && Number(schoolOrganizationId) > 0 && Number(staffUserId) > 0
    && String(senderEmail || '').trim().toLowerCase() === RACHEL_SCHOOL_EMAIL && !!replyEvidence;
}

export function chatInboxVisibilitySql(userId) {
  const uid = ids([userId])[0] || 0;
  return `(COALESCE(t.name,'') NOT REGEXP '^(TEST!!!|DEMO ONLY:|QA:)'
    AND (LOWER(TRIM(COALESCE(t.name,''))) NOT IN ('billing','medical billing') OR EXISTS
      (SELECT 1 FROM users bu LEFT JOIN user_agencies ba ON ba.user_id=bu.id AND ba.agency_id=t.agency_id AND ba.is_active=1
        WHERE bu.id=${uid} AND (bu.role='super_admin' OR ba.has_billing_access=1))))`;
}
