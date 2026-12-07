function abortableInspection(promise,signal) {
 if(!signal)return promise;
 return new Promise((resolve,reject)=>{const abort=()=>reject(signal.reason);signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();Promise.resolve(promise).then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));});
}
import crypto from 'node:crypto';
import { GoogleAuth } from 'google-auth-library';
import { callGeminiText } from './geminiText.service.js';
import { isChatEncryptionConfigured } from './chatEncryption.service.js';

const PRIVACY_MESSAGES = {
  APPROVAL_REQUIRED: 'AI writing is not enabled yet. An administrator must complete the privacy setup. Your text has not been sent to the AI model.',
  PROJECT_REQUIRED: 'AI writing is unavailable because server setup is incomplete. Contact your administrator. Your text has not been sent to the AI model.',
  ENCRYPTION_REQUIRED: 'AI writing is unavailable because secure storage is not configured. Contact your administrator. Your text has not been sent to the AI model.',
  INSPECTION_UNAVAILABLE: 'Privacy inspection is unavailable. Please try again or contact your administrator. Your text has not been sent to the AI model.'
};
const fail = (reason = 'INSPECTION_UNAVAILABLE') => Object.assign(new Error(PRIVACY_MESSAGES[reason]), {
  status:503, code:'SESSION_PRIVACY_UNAVAILABLE', details:{ reason }
});
export function sessionPrivacyConfigurationStatus() {
  return {
    approved: process.env.CLINICAL_AI_PRIVACY_APPROVED === 'true',
    projectConfigured: !!String(process.env.GCP_PROJECT_ID || process.env.GCS_PROJECT_ID || process.env.PROJECT_ID || '').trim(),
    encryptionConfigured: isChatEncryptionConfigured()
  };
}
export function requireSessionPrivacyConfiguration() {
  const project = String(process.env.GCP_PROJECT_ID || process.env.GCS_PROJECT_ID || process.env.PROJECT_ID || '').trim();
  // This is an operator attestation, not a substitute for a signed BAA or a cloud configuration review.
  const status = sessionPrivacyConfigurationStatus();
  if (!status.approved) throw fail('APPROVAL_REQUIRED');
  if (!status.projectConfigured) throw fail('PROJECT_REQUIRED');
  if (!status.encryptionConfigured) throw fail('ENCRYPTION_REQUIRED');
  return project;
}
const INFO_TYPES = ['PERSON_NAME','EMAIL_ADDRESS','PHONE_NUMBER','STREET_ADDRESS','DATE_OF_BIRTH',
  'US_SOCIAL_SECURITY_NUMBER','MEDICAL_RECORD_NUMBER','LOCATION','DATE','IP_ADDRESS','URL',
  'US_HEALTHCARE_NPI','US_DRIVERS_LICENSE_NUMBER','US_PASSPORT','CREDIT_CARD_NUMBER','IBAN_CODE'];
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

// A clinical month and year carries useful onset/duration evidence. Full dates
// and any date explicitly linked to birth remain subject to redaction.
function clinicalMonthYear(bytes, start, end, finding) {
  if (finding.infoType?.name !== 'DATE') return false;
  const value = bytes.subarray(start, end).toString('utf8');
  const prefix = bytes.subarray(Math.max(0, start - 100), start).toString('utf8');
  const namedMonth = /^(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{4}$/i.test(value);
  const onsetField = /^\d{4}-(?:0[1-9]|1[0-2])$/.test(value) && /"onsetMonth"\s*:\s*"$/.test(prefix);
  if (!namedMonth && !onsetField) return false;
  return !/\b(?:DOB|birth(?:\s*date)?|born|date\s+of\s+birth)\b[^.!?\n]*$/i.test(prefix);
}

// The replacement map exists only in memory, never in model requests or logs.
// It supports speaker attribution and local restoration of documented clinical dates and places.
export function createSessionPrivacyContext({ contentType = 'session', identifiers = [], clientNames = [], providerNames = [], retainClinicalDetails = false, fetchImpl = fetch, tokenProvider, signal } = {}) {
  if (!['session','meeting'].includes(contentType)) throw fail();
  const clinical = contentType === 'session';
  const nameParts = values => [...new Set(values.filter(Boolean).flatMap(v => [String(v).trim(),...String(v).trim().split(/\s+/).filter(t=>t.length>=2)]))].filter(Boolean);
  const normalizeName = value => String(value).normalize('NFKC').toLowerCase();
  const clients = new Set(nameParts(clientNames).map(normalizeName));
  const providers = new Set(nameParts(providerNames).map(normalizeName));
  const replacements = new Map();
  const namespace = [...crypto.randomBytes(8)].map(b => String.fromCharCode(97+(b%26))).join('');
  const placeholder = new RegExp(`\\[PRIVATE_${namespace}_\\d+\\]`,'g');
  const tokenFor = (value, clinicalDetail = false) => {
    const key = normalizeName(value);
    if (clinical && !clinicalDetail) {
      // A short uppercase token can be both initials and a clinical abbreviation.
      // Keep it private without manufacturing a speaker or participant.
      if (/^(?:QA|CBT|DBT|ACT|OT|PT|SI|HI|ASD|OCD|ADHD)$/i.test(String(value)) && (clients.has(key) || providers.has(key))) return '[REDACTED]';
      if (key === 'client' || (clients.has(key) && !providers.has(key))) return 'Client';
      if (key === 'provider' || (providers.has(key) && !clients.has(key))) return 'Provider';
      return '[REDACTED]';
    }
    if (!replacements.has(key)) replacements.set(key, { value:String(value), token:`[PRIVATE_${namespace}_${replacements.size + 1}]` });
    return replacements.get(key).token;
  };
  const known = nameParts([...identifiers,...(clinical ? [...clientNames,...providerNames] : [])]).sort((a,b)=>b.length-a.length);
  function localRedact(text) {
    let result = String(text || '');
    // Remove common direct identifiers before the approved privacy service sees them.
    for (const pattern of [/(?<![\w.+%-])[\w.+%-]{1,64}@[\w.-]{1,253}\.[A-Za-z]{2,63}/g, /\b\d{3}-\d{2}-\d{4}\b/g,
      /(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}\b/g,
      /\b(?:MRN|member\s*(?:ID|number)|patient\s*(?:ID|number))\s*[:#]?\s*[A-Z0-9-]+/gi]) {
      result = result.replace(pattern, value => tokenFor(value));
    }
    for (const value of known) result = result.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(value)}(?![\\p{L}\\p{N}])`,'giu'), match => tokenFor(match));
    return result;
  }
  return {
    contentType,
    retainClinicalDetails: clinical && retainClinicalDetails,
    async redact(text) {
      signal?.throwIfAborted();
      const project = requireSessionPrivacyConfiguration();
      const localText = localRedact(text);
      const minimized = clinical ? localText.replace(/\[Speaker\s+\d+\]/gi,'[Unattributed]') : localText;
      if (!minimized.trim()) return minimized;
      try {
        const tokenPromise = tokenProvider ? tokenProvider() : new GoogleAuth({ scopes:['https://www.googleapis.com/auth/cloud-platform'] }).getAccessToken();
        const token = await abortableInspection(tokenPromise, signal);
        signal?.throwIfAborted();
        if (!token) throw fail();
        const bytes = Buffer.from(minimized,'utf8');
        // Tokens already issued by this context are not identity evidence. Mask
        // them for inspection only, preserving byte offsets into the source.
        const inspectBytes = Buffer.from(minimized.replace(placeholder,token => ' '.repeat(token.length)),'utf8');
        const ranges = [];
        // Overlapping UTF-8 windows cover identifiers across chunk boundaries.
        for (let start = 0; start < bytes.length;) {
          let end = Math.min(start + 24000, bytes.length);
          while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--;
          const response = await fetchImpl(`https://dlp.googleapis.com/v2/projects/${encodeURIComponent(project)}/locations/us/content:inspect`, {
            method:'POST',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(30000)]):AbortSignal.timeout(30000),headers:{ Authorization:`Bearer ${token}`,'Content-Type':'application/json' },
            body:JSON.stringify({item:{value:inspectBytes.subarray(start,end).toString('utf8')},inspectConfig:{
              infoTypes:INFO_TYPES.filter(name => clinical || name !== 'PERSON_NAME').map(name => ({name})),minLikelihood:'POSSIBLE',includeQuote:false,limits:{maxFindingsPerRequest:1000}}})
          });
          if (!response.ok) throw fail();
          const data = await response.json();
          if (!data.result || data.result.findingsTruncated || (data.result.findings !== undefined && !Array.isArray(data.result.findings))) throw fail();
          for (const finding of data.result.findings || []) {
            const range = finding.location?.byteRange;
            const first = Number(range?.start ?? 0), last = Number(range?.end);
            if (!range || !Number.isInteger(first) || !Number.isInteger(last) || first < 0 || last <= first || last > end-start) throw fail();
            if (clinical && clinicalMonthYear(bytes, start + first, start + last, finding)) continue;
            ranges.push({start:start+first,end:start+last, types: new Set([finding.infoType?.name])});
          }
          if (end === bytes.length) break;
          start = end - 1024;
          while ((bytes[start] & 0xc0) === 0x80) start--;
        }
        ranges.sort((a,b) => a.start-b.start || b.end-a.end);
        const merged = [];
        for (const range of ranges) {
          const previous = merged.at(-1);
          if (previous && range.start < previous.end) {
            previous.end = Math.max(previous.end, range.end);
            for (const type of range.types) previous.types.add(type);
          } else merged.push({...range});
        }
        let offset = 0, redacted = '';
        for (const range of merged) {
          const prefix = bytes.subarray(Math.max(0, range.start - 100), range.start).toString('utf8');
          const birthDate = range.types.has('DATE') && /\b(?:DOB|birth(?:\s*date)?|born|date\s+of\s+birth)\b[^.!?\n]*$/i.test(prefix);
          // Restore only source dates and locations in the authorized chart. Direct
          // identifiers and overlapping sensitive findings stay redacted.
          const clinicalDetail = clinical && retainClinicalDetails && !birthDate
            && [...range.types].every(type => ['DATE', 'LOCATION'].includes(type));
          redacted += bytes.subarray(offset,range.start).toString('utf8')
            + tokenFor(bytes.subarray(range.start,range.end).toString('utf8'), clinicalDetail);
          offset = range.end;
        }
        return redacted + bytes.subarray(offset).toString('utf8');
      } catch { signal?.throwIfAborted(); throw fail(); } // Never propagate a provider error containing request content.
    },
    restore(text) {
      // Models sometimes omit brackets or escape Markdown underscores. Match
      // only tokens issued by this context; never infer identity from prose.
      const byToken = new Map([...replacements.values()].map(item => [item.token.slice(1,-1),item.value]));
      const outputToken = new RegExp(`(?<![\\w])(?:\\\\?\\[)?PRIVATE(?:\\\\?_){1}${namespace}\\\\?_\\d+(?:\\\\?\\])?(?![\\w])`, 'g');
      return String(text || '').replace(outputToken, token => byToken.get(token.replace(/\\/g,'').replace(/^\[|\]$/g,'')) || token);
    }
  };
}

function restoreClinicalText(text, privacyContext) {
  const raw = String(text || '').trim();
  const fenced = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  let value;
  try { value = JSON.parse(fenced ? fenced[1] : raw); }
  catch { return privacyContext.restore(text); }
  const restoreValue = item => {
    if (typeof item === 'string') return privacyContext.restore(item);
    if (Array.isArray(item)) return item.map(restoreValue);
    if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item).map(([key, entry]) => [key, restoreValue(entry)]));
    return item;
  };
  return JSON.stringify(restoreValue(value));
}

export async function callPrivateSessionText({ privacyContext = createSessionPrivacyContext(), prompt, ...options }) {
  const redacted = await privacyContext.redact(prompt);
  try {
    const clinicalTokenInstruction = privacyContext.retainClinicalDetails
      ? ' Preserve each opaque PRIVATE token exactly where its documented date or place belongs. Do not infer or expand a token.'
      : '';
    const result = await callGeminiText({ ...options, prompt:privacyContext.contentType === 'session' ? `${redacted}\n\nPrivacy rule: Refer to the session participants only as Client and Provider. Do not include names, initials, or identifying details. If a speaker role is not established by the source, describe the facts without assigning a role; never guess.${clinicalTokenInstruction}` : redacted, vertexOnly:true, sensitive:true });
    return privacyContext.retainClinicalDetails ? { ...result, text: restoreClinicalText(result.text, privacyContext) } : result;
  } catch { options.signal?.throwIfAborted(); throw Object.assign(new Error('Secure session generation failed. Retry without changing the saved transcript.'), {status:502}); }
}
