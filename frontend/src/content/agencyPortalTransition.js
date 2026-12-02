import { AURICWELL_PREVIEW_URL } from '../constants/auricwellBrand.js';
import { tenantLegalLinks, tenantLegalProfiles } from './tenantLegalProfiles.js';

const path = '/auricwell-transition';
const agencySlugs = new Set(['itsco', 'nlu']);
const title = 'Your move to AuricWell';
const description = 'Learn how to sign in to AuricWell, protect your account, manage appointments, and request medical records.';
const auricwellUrl = 'https://auricwell.com/';
const escape = value => String(value).replace(/[&<>"']/g, char => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
));

export function agencyPortalTransitionUrl(slug) {
  return agencySlugs.has(slug) ? new URL(path, tenantLegalProfiles[slug].origin).href : null;
}

const features = [
  ['Appointments', 'See upcoming sessions and confirm, cancel, or request a new time when those actions are available.'],
  ['Secure messages and session comments', 'Message your care team privately and read the session comments your provider shares with you.'],
  ['Treatment plans and documents', 'Review your shared treatment plan and acknowledge it when prompted. You can also review, complete, or sign forms and other documents your team sends you.'],
  ['Family access', 'Use one guardian account to switch between your authorized dependents. Where your permissions allow, you can invite another parent or guardian to use their own account.'],
  ['Stripe payments', 'In Billing, view eligible balances, make payments, and update your payment method. AuricWell uses Stripe to process card payments. If you had a saved card in TherapyPortal, you may need to add it again.'],
  ['Email and text updates', 'Choose how you receive updates. You can opt in to appointment reminders and provider texts separately from setting your portal password. Appointment reminder replies go to the support team.']
];

const styles = `
  * { box-sizing: border-box; }
  body { margin: 0; background: #f8fafb; color: #1f2d3a; font: 1rem/1.65 system-ui, sans-serif; }
  a { color: var(--brand); text-underline-offset: .19em; }
  a:focus-visible, summary:focus-visible { outline: 3px solid #a16b04; outline-offset: 4px; }
  .wrap { width: min(68rem, calc(100% - 2rem)); margin-inline: auto; }
  .masthead { background: white; border-bottom: 1px solid #dce4eb; }
  .masthead .wrap, footer .wrap { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .8rem 1.5rem; padding-block: 1rem; }
  .practice { display: inline-flex; align-items: center; gap: .75rem; font-weight: 700; text-decoration: none; }
  .practice img { width: 54px; height: 48px; object-fit: contain; }
  .intro { padding-block: clamp(2.75rem, 7vw, 5.5rem); background: var(--tint); border-bottom: 1px solid #dce4eb; }
  h1, h2, h3, p { margin: 0; }
  h1, h2, h3 { text-wrap: balance; color: var(--brand); line-height: 1.2; }
  h1 { font-size: clamp(2.4rem, 6vw, 4.6rem); letter-spacing: -.055em; }
  h2 { font-size: clamp(1.6rem, 3.2vw, 2.25rem); letter-spacing: -.025em; }
  h3 { font-size: 1.13rem; }
  p + p { margin-top: .85rem; }
  h1 + p, h2 + p, h3 + p { margin-top: .75rem; }
  .intro p { max-width: 42rem; font-size: clamp(1rem, 2vw, 1.2rem); }
  .actions { display: flex; gap: .7rem 1.25rem; flex-wrap: wrap; align-items: center; margin-top: 1.4rem; }
  .brand-button { display: inline-flex; align-items: center; gap: .58rem; padding: .7rem 1rem; border-radius: .55rem; background: #142f55; color: white; font-weight: 720; text-decoration: none; }
  .brand-button:hover { background: #1f416e; }
  .brand-button img { width: 28px; height: 28px; object-fit: contain; }
  .content { padding-block: 2.3rem 3.4rem; display: grid; gap: 2.4rem; }
  .panels, .features { display: grid; gap: 1rem; }
  .panels { grid-template-columns: repeat(auto-fit, minmax(min(100%, 26rem), 1fr)); }
  .features { grid-template-columns: repeat(auto-fit, minmax(min(100%, 18.5rem), 1fr)); margin-block-start: 1rem; }
  .card { border: 1px solid #dce4eb; border-radius: .84rem; background: white; padding: clamp(1rem, 3vw, 1.5rem); }
  .records { border-inline-start: 4px solid var(--brand); }
  .small-links { display: flex; flex-wrap: wrap; gap: .5rem 1rem; margin-block-start: .8rem; font-size: .94rem; }
  footer { border-top: 1px solid #dce4eb; background: white; font-size: .94rem; }
`;

export function renderAgencyPortalTransition(slug) {
  const url = agencyPortalTransitionUrl(slug);
  if (!url) throw new Error('Unknown agency transition page.');
  const profile = tenantLegalProfiles[slug];
  const name = slug === 'nlu' ? 'Next Level Up Learning and Counseling Centers' : profile.name;
  const login = `https://auricwell.com/${slug}/login`;
  const hipaa = tenantLegalLinks(profile).find(link => link.type === 'platformhipaa').path;
  const tint = slug === 'itsco' ? '#e9f3ed' : '#edf2fb';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} | ${escape(name)}</title>
  <meta name="description" content="${description}">
  <link rel="canonical" href="${escape(url)}">
  <link rel="icon" href="${escape(profile.logo)}">
  <style>${styles}</style>
</head>
<body style="--brand:${escape(profile.color)};--tint:${tint}">
  <header class="masthead">
    <div class="wrap">
      <a class="practice" href="${escape(profile.origin)}"><img src="${escape(profile.logo)}" alt="">${escape(name)}</a>
      <a href="${escape(profile.contactUrl)}">Contact your care team</a>
    </div>
  </header>
  <main>
    <section class="intro" aria-labelledby="transition-title">
      <div class="wrap">
        <h1 id="transition-title">${title}</h1>
        <p>${escape(profile.name)} is switching from TherapyPortal to AuricWell at auricwell.com. Your care team stays the same. AuricWell is in beta, and we’ll keep improving it as families get settled.</p>
        <div class="actions">
          <a class="brand-button" href="${auricwellUrl}"><img src="${AURICWELL_PREVIEW_URL}" alt="">Visit AuricWell</a>
          <a href="${login}">Sign in to your portal</a>
        </div>
      </div>
    </section>
    <div class="wrap content">
      <div class="panels">
        <section class="card" aria-labelledby="account-title">
          <h2 id="account-title">Set your password</h2>
          <p>Your account is already in place. Open the secure link in your transition email to set a password. Then sign in with the email address that received your invitation and the password you chose.</p>
          <p>You’ll use a client account for your own care or a family account to manage care for your authorized dependents. If you need help with your setup link, contact your care team.</p>
        </section>
        <section class="card" aria-labelledby="privacy-title">
          <h2 id="privacy-title">HIPAA privacy and two-step verification</h2>
          <p>Your practice protects your health information under HIPAA. AuricWell uses secure sign-in and limits record access to people with permission. Use secure portal messages to share private care details.</p>
          <p>We recommend enabling two-step verification in <strong>Account Security</strong>. An authenticator app or email verification adds a second check after your password. The portal also supports passkeys.</p>
          <nav class="small-links" aria-label="Privacy resources">
            <a href="${escape(hipaa)}">Your practice’s HIPAA Privacy Notice</a>
            <a href="https://www.hhs.gov/hipaa/for-professionals/privacy/index.html">About HIPAA privacy</a>
          </nav>
        </section>
      </div>
      <section aria-labelledby="features-title">
        <h2 id="features-title">What you can do in the portal</h2>
        <div class="features">
          ${features.map(([label, copy]) => `<article class="card"><h3>${escape(label)}</h3><p>${escape(copy)}</p></article>`).join('\n          ')}
        </div>
      </section>
      <section class="card records" aria-labelledby="records-title">
        <h2 id="records-title">Request medical records</h2>
        <p>Sign in, choose the appropriate profile, and open <strong>Request my records</strong>. You can request your own records or records you have permission to request for a dependent. Your care team will verify access and arrange secure delivery.</p>
        <p>You can also use that section to request records from the prior system. Include the dates you need and mention TherapyPortal. Older records may take longer to retrieve and prepare. If the online form is unavailable, use secure messaging to ask your care team how to submit the request.</p>
      </section>
    </div>
  </main>
  <footer><div class="wrap"><strong>${escape(name)}</strong><a href="mailto:${escape(profile.email)}">${escape(profile.email)}</a></div></footer>
</body>
</html>`;
}
