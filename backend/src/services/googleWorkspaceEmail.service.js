import { assertVerifiedGmailSender } from './unifiedEmail/verifiedSender.js';
import { deliverWorkspaceMime } from './workspaceMimeDelivery.js';
import { protectOutboundEmail } from './activityProtection.service.js';
import { logGoogleUnauthorizedHint } from './googleWorkspaceAuth.service.js';
import { getGmailClient, getImpersonatedUser } from './unifiedEmail/gmailClient.js';
import { PLOTTWIST_HEADQUARTERS_NAME } from '../constants/platformBranding.js';
import { base64UrlEncode, buildMimeMessage } from './unifiedEmail/mime.js';
import { rewriteHogwartsOutboundRecipient } from '../utils/hogwartsTestEmail.js';
import { isPerfIsolationEnabled, perfSyntheticBlockedResult } from '../utils/perfIsolation.js';

function parseServiceAccountJson() {
  const raw = process.env.GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON;
  const b64 = process.env.GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON_BASE64;

  const jsonText = raw
    ? raw
    : (b64 ? Buffer.from(b64, 'base64').toString('utf8') : null);

  if (!jsonText) return null;
  try {
    return typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText;
  } catch {
    return null;
  }
}

class GoogleWorkspaceEmailService {
  static isConfigured() {
    const sa = parseServiceAccountJson();
    let impersonate;
    try { impersonate = getImpersonatedUser(); } catch { return false; }
    return !!(
      sa?.client_email &&
      sa?.private_key &&
      impersonate &&
      (process.env.GOOGLE_WORKSPACE_FROM_ADDRESS ||
        process.env.GOOGLE_WORKSPACE_DEFAULT_FROM ||
        impersonate.includes('@'))
    );
  }

  static async sendEmail({
    to,
    subject,
    text = null,
    html = null,
    fromName = null,
    fromAddress = null,
    replyTo = null,
    cc = null,
    bcc = null,
    attachments = null,
    agencyId = null,
    userId = null,
    clientId = null,
    securityCode = false,
    communicationId = null
  }) {
    if (isPerfIsolationEnabled()) {
      return perfSyntheticBlockedResult('google_workspace_email', to);
    }
    const redirected = await rewriteHogwartsOutboundRecipient({
      to,
      cc,
      bcc,
      subject,
      agencyId,
      userId,
      clientId
    });
    if (securityCode && (redirected.to !== to || redirected.cc || redirected.bcc)) {
      throw new Error('Security codes cannot be redirected or copied to another recipient');
    }
    to = redirected.to;
    subject = redirected.subject;
    cc = redirected.cc;
    bcc = redirected.bcc;
    const impersonate = getImpersonatedUser();
    if (!impersonate) {
      throw new Error('Missing GOOGLE_WORKSPACE_IMPERSONATE_USER or GMAIL_IMPERSONATE_USER');
    }

    const fromEmail =
      fromAddress ||
      process.env.GOOGLE_WORKSPACE_FROM_ADDRESS ||
      process.env.GOOGLE_WORKSPACE_DEFAULT_FROM ||
      impersonate;
    const fromDisplayName =
      fromName ||
      process.env.GOOGLE_WORKSPACE_FROM_NAME ||
      (fromEmail === impersonate ? PLOTTWIST_HEADQUARTERS_NAME : null);
    const fromHeader = fromDisplayName ? `${fromDisplayName} <${fromEmail}>` : fromEmail;

    // Domain-wide delegation impersonation via JWT
    // Uses GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON_BASE64 and the full scope list (calendar + gmail).
    let gmail;
    try {
      gmail = await getGmailClient();
    } catch (e) {
      logGoogleUnauthorizedHint(e, { context: 'GoogleWorkspaceEmailService.sendEmail' });
      throw e;
    }

    const mime = buildMimeMessage({
      to,
      subject,
      text,
      html,
      from: fromHeader,
      replyTo,
      cc,
      bcc,
      attachments
    });

    const raw = base64UrlEncode(mime);

    await protectOutboundEmail({ to, cc, bcc });
    await assertVerifiedGmailSender(gmail, fromEmail);
    const result = await deliverWorkspaceMime({ gmail, fromEmail, requestBody: { raw }, communicationId });

    return { id: result.data?.id || null, threadId: result.data?.threadId || null, ...(result.data?.relay ? { relay: result.data.relay, internetMessageId: result.data.relay.messageId } : {}) };
  }
}

export default GoogleWorkspaceEmailService;
