import { readFileSync } from 'node:fs';
import { INNER_STRENGTH_EMAIL_MARK } from '../../constants/platformBranding.js';
function base64UrlEncode(str) {
  return Buffer.from(str)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function normalizeHeaderValue(v) {
  // Prevent header injection (CRLF)
  return String(v || '').replace(/[\r\n]+/g, ' ').trim();
}

/**
 * RFC 2047 encoded-word (base64) for UTF-8 Subject headers.
 */
function encodeRfc2047Subject(subject) {
  const raw = String(subject || '');
  if (!raw) return '';
  const asciiOnly = /^[\x09\x20-\x7E]*$/.test(raw);
  if (asciiOnly) return normalizeHeaderValue(raw);
  const b64 = Buffer.from(raw, 'utf8').toString('base64');
  return `=?UTF-8?B?${b64}?=`;
}

/** Encode display names independently of mailbox syntax (RFC 2047). */
function encodeMailboxHeader(value) {
  const clean = normalizeHeaderValue(value);
  const match = clean.match(/^(.*?)\s*<([^<>]+)>$/);
  if (!match) return clean;
  const name = match[1].trim().replace(/^"(.*)"$/, '$1');
  if (!name) return match[2];
  const encoded = /^[\x20-\x7E]*$/.test(name)
    ? `"${name.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
    : encodeRfc2047Subject(name);
  return `${encoded} <${match[2]}>`;
}

/**
 * Quoted-printable for UTF-8 body parts (soft line breaks at ~72 octets).
 */
function utf8ToQuotedPrintable(text) {
  const normalized = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const buf = Buffer.from(normalized, 'utf8');
  let out = '';
  let lineLen = 0;
  const pushEnc = (enc) => {
    if (lineLen + enc.length > 73 && lineLen > 0) {
      out += '=\r\n';
      lineLen = 0;
    }
    out += enc;
    lineLen += enc.length;
  };
  for (let i = 0; i < buf.length; i += 1) {
    const b = buf[i];
    if (b === 0x0a) {
      out += '\r\n';
      lineLen = 0;
      continue;
    }
    if (b === 0x0d) continue;
    const printable = (b >= 33 && b <= 60) || (b >= 62 && b <= 126);
    if (printable || b === 0x09) {
      pushEnc(String.fromCharCode(b));
    } else if (b === 0x20) {
      pushEnc(' ');
    } else {
      pushEnc(`=${b.toString(16).toUpperCase().padStart(2, '0')}`);
    }
  }
  return out;
}

/**
 * Build an RFC 5322 message for Gmail API "raw".
 * Supports plain, html, or multipart/alternative.
 * Subject uses RFC 2047 when non-ASCII; bodies use quoted-printable UTF-8.
 */
// Keep the actual family address in the logical envelope for consent, opt-out,
// and audit checks. Only the transport envelope hides it from To/Cc.
function blindClientEmailEnvelope({ to, cc, bcc }) {
  const recipient = normalizeHeaderValue(to);
  if (!/^[^\s<>,;@"\x00-\x1f]+@[^\s<>,;@"\x00-\x1f]+\.[^\s<>,;@"\x00-\x1f]+$/.test(recipient) || cc) {
    throw new Error('A blind client email requires one individual recipient.');
  }
  return { to: 'undisclosed-recipients:;', cc: null, bcc: [recipient, bcc].filter(Boolean).join(', ') };
}

// The stored preview keeps a public image URL. Only outgoing portal MIME
// uses the local official mark, so the recipient need not load a remote image.
let innerStrengthAttachment;

function embedPortalMark(html, attachments) {
  if (!html?.includes('data-portal-email="v2"') || !html.includes(`src="${INNER_STRENGTH_EMAIL_MARK}"`)) {
    return { html, attachments };
  }
  innerStrengthAttachment ||= {
    filename: 'inner-strength-mark.png',
    contentType: 'image/png',
    contentId: 'inner-strength-portal-mark',
    contentBase64: readFileSync(new URL('../../assets/innerstrength-email-mark.png', import.meta.url))
      .toString('base64').match(/.{1,76}/g).join('\r\n')
  };
  return {
    html: html.replaceAll(`src="${INNER_STRENGTH_EMAIL_MARK}"`, `src="cid:${innerStrengthAttachment.contentId}"`),
    attachments: [...(attachments || []).filter(item => item.contentId !== innerStrengthAttachment.contentId), innerStrengthAttachment]
  };
}

function attachmentContentId(attachment) {
  const id = String(attachment.contentId || '');
  return /^[a-zA-Z0-9_.@-]{1,100}$/.test(id) ? id : null;
}

function appendAttachment(parts, boundary, attachment) {
  const filename = normalizeHeaderValue(attachment.filename || 'attachment').replace(/["\\]/g, '_');
  const contentType = normalizeHeaderValue(attachment.contentType || 'application/octet-stream');
  const contentId = attachmentContentId(attachment);
  parts.push(
    `--${boundary}`,
    `Content-Type: ${contentType}; name="${filename}"`,
    'Content-Transfer-Encoding: base64',
    `Content-Disposition: ${contentId ? 'inline' : 'attachment'}; filename="${filename}"`,
    ...(contentId ? [`Content-ID: <${contentId}>`] : []),
    '',
    attachment.contentBase64 || '',
    ''
  );
}

function buildMimeMessage({
  to,
  subject,
  text = null,
  html = null,
  from,
  replyTo = null,
  cc = null,
  bcc = null,
  messageId = null,
  inReplyTo = null,
  references = null,
  attachments = null,
  autoSubmitted = false
}) {
  ({ html, attachments } = embedPortalMark(html, attachments));
  const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
  const ccHeader = Array.isArray(cc)
    ? cc.map((x) => normalizeHeaderValue(x)).filter(Boolean).join(', ')
    : normalizeHeaderValue(cc);
  const bccHeader = Array.isArray(bcc)
    ? bcc.map((x) => normalizeHeaderValue(x)).filter(Boolean).join(', ')
    : normalizeHeaderValue(bcc);
  const headers = [
    `To: ${normalizeHeaderValue(to)}`,
    `Subject: ${encodeRfc2047Subject(subject)}`,
    `From: ${encodeMailboxHeader(from)}`,
    ...(messageId ? [`Message-ID: ${normalizeHeaderValue(messageId)}`] : []),
    ...(ccHeader ? [`Cc: ${ccHeader}`] : []),
    ...(bccHeader ? [`Bcc: ${bccHeader}`] : []),
    ...(replyTo ? [`Reply-To: ${encodeMailboxHeader(replyTo)}`] : []),
    ...(inReplyTo ? [`In-Reply-To: ${normalizeHeaderValue(inReplyTo)}`] : []),
    ...(references ? [`References: ${normalizeHeaderValue(references)}`] : []),
    ...(autoSubmitted ? ['Auto-Submitted: auto-replied', 'X-Auto-Response-Suppress: All'] : []),
    'MIME-Version: 1.0'
  ];

  if (hasAttachments) {
    const boundary = `mixed_${Math.random().toString(16).slice(2)}`;
    const altBoundary = `alt_${Math.random().toString(16).slice(2)}`;
    const inlineAttachments = attachments.filter(attachmentContentId);
    const fileAttachments = attachments.filter(attachment => !attachmentContentId(attachment));
    const relatedBoundary = inlineAttachments.length ? `related_${Math.random().toString(16).slice(2)}` : null;
    headers.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);

    const parts = [
      ...headers,
      '',
      `--${boundary}`,
      `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
      '',
      `--${altBoundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      utf8ToQuotedPrintable(String(text || '')),
      '',
      `--${altBoundary}`,
      ...(relatedBoundary ? [
        `Content-Type: multipart/related; type="text/html"; boundary="${relatedBoundary}"`, '', `--${relatedBoundary}`
      ] : []),
      'Content-Type: text/html; charset="UTF-8"',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      utf8ToQuotedPrintable(String(html || text || '')),
      ''
    ];
    if (relatedBoundary) {
      inlineAttachments.forEach(attachment => appendAttachment(parts, relatedBoundary, attachment));
      parts.push(`--${relatedBoundary}--`, '');
    }
    parts.push(`--${altBoundary}--`, '');
    fileAttachments.forEach(attachment => appendAttachment(parts, boundary, attachment));

    parts.push(`--${boundary}--`, '');
    return parts.join('\r\n');
  }

  if (text && html) {
    const boundary = `alt_${Math.random().toString(16).slice(2)}`;
    headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);
    return [
      ...headers,
      '',
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      utf8ToQuotedPrintable(String(text)),
      '',
      `--${boundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      utf8ToQuotedPrintable(String(html)),
      '',
      `--${boundary}--`,
      ''
    ].join('\r\n');
  }

  if (html) {
    headers.push('Content-Type: text/html; charset="UTF-8"');
    headers.push('Content-Transfer-Encoding: quoted-printable');
    return [...headers, '', utf8ToQuotedPrintable(String(html)), ''].join('\r\n');
  }

  headers.push('Content-Type: text/plain; charset="UTF-8"');
  headers.push('Content-Transfer-Encoding: quoted-printable');
  return [...headers, '', utf8ToQuotedPrintable(String(text || '')), ''].join('\r\n');
}

export { blindClientEmailEnvelope, base64UrlEncode, buildMimeMessage, encodeRfc2047Subject, utf8ToQuotedPrintable };
