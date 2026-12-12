import { sanitizeRequestBody, redactPrivateBillingUrl } from '../utils/sanitizeRequest.js';
import config from '../config/config.js';

/**
 * Request logging middleware with automatic body sanitization
 * 
 * Sanitizes request bodies before logging to prevent sensitive data leakage.
 * Redacts fields: token, jwt, sessionToken, authToken, password, authorization, code
 * 
 * IMPORTANT: Sensitive values are NEVER logged, even if truncated.
 * All sensitive fields are completely replaced with '[REDACTED]'.
 * 
 * Usage:
 *   app.use(requestLoggingMiddleware);
 * 
 * This middleware adds a sanitized version of req.body to req.sanitizedBody
 * for safe logging throughout the application.
 * 
 * @example
 * // BEFORE (INSECURE - DO NOT USE):
 * console.log('Request body:', req.body);
 * // Output: { email: 'user@example.com', password: 'secret123', token: 'abc123' }
 * // ❌ SECURITY RISK: Sensitive data exposed in logs
 * 
 * // AFTER (SECURE - USE THIS):
 * console.log('Request body:', req.sanitizedBody);
 * // Output: { email: 'user@example.com', password: '[REDACTED]', token: '[REDACTED]' }
 * // ✅ SECURE: Sensitive data redacted
 * 
 * @example
 * // Example log output with sensitive data:
 * // Input request body:
 * //   { email: 'user@example.com', password: 'secret123', token: 'abc123def456' }
 * // 
 * // Logged output (req.sanitizedBody):
 * //   { email: 'user@example.com', password: '[REDACTED]', token: '[REDACTED]' }
 * //
 * // Note: The token value 'abc123def456' is completely redacted, not truncated.
 * // Even if someone tries to log req.body.token.substring(0, 3), it won't work
 * // because the middleware ensures sensitive fields are never in req.sanitizedBody.
 */
export const requestLoggingMiddleware = (req, res, next) => {
  if (/^\/(?:api\/)?(?:clients\/\d+\/intake-note\/import(?:-preview|-reviewed)?|clinical-notes\/(?:scrub-input|generate))\/?$/i.test(req.path)) { req.sanitizedBody = '[PRIVATE CLINICAL SOURCE]'; return next(); }
  if (/^\/(?:api\/)?clinical-notes\/recovery(?:\/|$)/.test(req.path)) { req.sanitizedBody = '[PRIVATE CLINICAL DRAFT RECOVERY]'; return next(); }
  if (/^\/(?:api\/)?clinical-notes\/drafts(?:\/|$)/.test(req.path)) { req.sanitizedBody = '[PRIVATE CLINICAL DRAFT]'; return next(); }
  if (/^\/(?:api\/)?public\/secure-referrals(?:\/|$)/.test(req.path)) {req.sanitizedBody='[PRIVATE SECURE REFERRAL]';return next();}
  if (/^\/(?:api\/)?public\/care\/[^/]+\/referrals(?:\/|$)/.test(req.path)) { req.sanitizedBody='[PRIVATE WEBSITE REFERRAL]';return next(); }
  if (/\/(?:public\/hiring\/reference\/[^/]+\/support|public\/agency-support\/plotline\/platform)(?:\/|$)/.test(req.path)) { req.sanitizedBody='[PRIVATE PLOTLINE SUPPORT]'; return next(); }
  if (/^(?:\/api)?\/support-tickets(?:\/|$)/.test(req.path)) { req.sanitizedBody='[PRIVATE SUPPORT TICKET]'; return next(); }
  if (/^(?:\/api)?\/clients\/\d+\/paper-packet-processing(?:\/|$)/.test(req.path)) { req.sanitizedBody='[PRIVATE PAPER PACKET REVIEW]'; return next(); }
  if (/\/(?:secure-session-comments|secure-family-sharing-notice)(?:\/|$)/.test(req.path)) { req.sanitizedBody = '[PRIVATE SECURE FAMILY COMMUNICATION]'; return next(); }
  if(/^\/(?:api\/)?(?:chat|chats|messages|guardian-portal\/(?:messages|emails)|dependent-portal\/messages|quick-view\/messages)(?:\/|$)/.test(req.path)) {req.sanitizedBody='[PRIVATE MESSAGING REQUEST]';return next();}
  // Typed addresses and form/context capabilities must never enter request-body logs.
  if (/^\/(?:api\/)?(?:family\/)?address-lookup(?:\/|$)/.test(req.path)) { req.sanitizedBody = '[PRIVATE ADDRESS LOOKUP]'; return next(); }
  if (/^(?:\/api)?\/clients\/\d+\/paper-packet-processing(?:\/|$)/.test(req.path)) { req.sanitizedBody='[PRIVATE PAPER PACKET REVIEW]'; return next(); }
  if (/^\/api\/communications\/client-texts(?:\/|$)/.test(req.path) || /\/public\/portal-transition-texts\//.test(req.path)) { req.sanitizedBody = '[PRIVATE CLIENT TEXT REQUEST]'; return next(); }
  if (/\/(?:safety-plans|clinical-forms)(?:\/|$)/.test(req.path)) { req.sanitizedBody = '[PRIVATE CLINICAL FORM]'; return next(); }
  if (/\/handbook\/answer\/?$/.test(req.path)) { req.sanitizedBody = { question: '[REDACTED]', history: '[REDACTED]' }; return next(); }
  if (/\/evaluations\/student-training(?:\/|$)/.test(req.path)) { req.sanitizedBody = '[PRIVATE STUDENT EVALUATION]'; return next(); }

  if (/^\/api\/auricwell-records(?:\/|$)/.test(req.path)) { req.sanitizedBody = '[PRIVATE RECORDS REQUEST]'; next(); return; }
  if (/^\/api\/qa-auditor-accounts(?:\/|$)/.test(req.path) || /\/initial-setup\//.test(req.path)) { req.sanitizedBody = '[PRIVATE QA AUDITOR ADMIN]'; next(); return; }
  // Signed consent and permission evidence include recipient identity and choices.
  if (/^\/api\/sms-numbers(?:\/|$)/.test(req.path)) { req.sanitizedBody = '[PRIVATE SMS CONSENT REQUEST]'; next(); return; }
  if (/^\/api\/(counseling|my-room)(?:\/|$)/.test(req.path)) { req.sanitizedBody = '[PRIVATE SESSION REQUEST]'; next(); return; }
  if (req.body?.faxIntake || /^\/api\/(fax-intake|client-referral-links)(?:\/|$)/.test(req.path)) {
    req.sanitizedBody = '[PRIVATE FAX / REFERRAL REQUEST]';
    next();
    return;
  }
  if (/^\/api\/provider-directories(?:\/|$)/.test(req.path)) { req.sanitizedBody = '[PRIVATE DIRECTORY REQUEST]'; next(); return; }
  if (/^\/api\/account-security(?:\/|$)/.test(req.path)) { req.sanitizedBody = '[PRIVATE ACCOUNT SECURITY REQUEST]'; next(); return; }
  if (/\/(family-billing|guardian-billing)(\/|$)/.test(req.path)) { req.sanitizedBody = '[PRIVATE BILLING REQUEST]'; next(); return; }
  // Only sanitize if body exists and is an object
  if (req.body && typeof req.body === 'object') {
    // Create sanitized copy and attach to request
    // This allows controllers to use req.sanitizedBody for safe logging
    req.sanitizedBody = sanitizeRequestBody(req.body);
  } else {
    req.sanitizedBody = req.body;
  }

  // In development, optionally log sanitized request body
  // In production, this should be disabled or use a proper logger
  const skipLogPaths = new Set(['/api/presence/heartbeat', '/presence/heartbeat']);
  if (
    config.nodeEnv === 'development' &&
    req.body &&
    Object.keys(req.body).length > 0 &&
    !skipLogPaths.has(req.path)
  ) {
    console.log(`[Request] ${req.method} ${redactPrivateBillingUrl(req.path)}`, {
      body: req.sanitizedBody,
      query: req.query,
      params: req.params
    });
  }

  next();
};

/**
 * Safe request body logger helper
 * Always uses sanitization - never logs sensitive values
 * 
 * @param {Object} req - Express request object
 * @param {string} context - Optional context string for log message
 * 
 * @example
 * // In controller:
 * safeLogRequestBody(req, 'User registration');
 * // Output: [User registration] Request body: { email: 'user@example.com', password: '[REDACTED]' }
 */
export function safeLogRequestBody(req, context = '') {
  const sanitized = req.sanitizedBody || sanitizeRequestBody(req.body || {});
  const prefix = context ? `[${context}]` : '';
  console.log(`${prefix} Request body:`, sanitized);
}

export default requestLoggingMiddleware;
