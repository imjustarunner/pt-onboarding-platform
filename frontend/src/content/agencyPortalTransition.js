import { AURICWELL_MARK_URL } from '../constants/auricwellBrand.js';
import { tenantLegalLinks, tenantLegalProfiles } from './tenantLegalProfiles.js';
import { appointmentExample, conversationExample, guardianExample } from '../auricwell/website/connection.mjs';

const agencySlugs = new Set(['itsco', 'nlu']);
const auricwellUrl = 'https://auricwell.com/';
const description = 'Your guide to moving from TherapyPortal to AuricWell. Set your password, explore your family portal, and learn about appointments, privacy, payments and medical records.';
const escape = value => String(value).replace(/[&<>"']/g, char => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
));

export function agencyPortalTransitionUrl(slug) {
  return agencySlugs.has(slug) ? `${auricwellUrl}${slug}transition` : null;
}

const iconPaths = {
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18m-12 5 2 2 4-4"/>',
  message: '<path d="M21 15a3 3 0 0 1-3 3H8l-5 3V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3zM7 8h10M7 12h7"/>',
  people: '<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3m1-16a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 5"/>',
  document: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h6"/>',
  card: '<rect x="2" y="4" width="20" height="16" rx="3"/><path d="M2 10h20M6 15h4"/>',
  shield: '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6zM8 12l3 3 5-6"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  check: '<path d="m5 12 4 4L19 6"/>'
};
const icon = key => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[key]}</svg>`;
const brand = () => `<img src="${AURICWELL_MARK_URL}" width="36" height="36" alt=""><span>AuricWell</span>`;
const visitButton = () => `<a class="tr-button tr-auricwell-button" href="${auricwellUrl}">${brand()}<span class="tr-visit-label">Visit website ${icon('arrow')}</span></a>`;

const features = [
  ['calendar', 'Appointments that fit your day', 'See upcoming sessions, confirm attendance, cancel, or request a new time when those actions are available.'],
  ['message', 'A conversation you can come back to', 'Use secure family messaging and read session comments your provider shares with you. Your care conversation stays together.'],
  ['document', 'Your next step, clearly laid out', 'Review your shared treatment plan, acknowledge it when prompted, and complete or sign documents your team sends you.'],
  ['people', 'Your family, connected', 'Switch between your authorized dependents in one account. Where your permissions allow, invite another parent or guardian to use their own login.'],
  ['card', 'Payments through Stripe', 'View eligible balances, pay online, and update your payment method in Billing. Saved cards from TherapyPortal may need to be added again.'],
  ['shield', 'Your preferences, in your hands', 'Choose email updates and optional appointment and provider texts. You can change your communication preferences in the portal.']
];

function walkthrough() {
  const slides = [
    ['appointments', 'Appointment reminders', 'calendar', 'A little reminder. A clearer day.', 'See your next appointment in the portal. When a reminder offers a confirmation option, respond directly to let your team know you’re coming.', 'Need a different time? Open the appointment to see the cancellation or rescheduling options available to you.', appointmentExample()],
    ['messages', 'Provider texts', 'message', 'Stay connected between visits.', 'Optional provider texting gives you a way to ask everyday questions through the practice’s texting number. Use secure portal messages for private care details.', 'Replies to appointment reminders go to the support team. Provider texting and appointment reminders each have their own opt-out choice.', conversationExample()],
    ['family', 'Family accounts', 'people', 'One place for the people you care for.', 'Your guardian account connects you to your authorized dependents. Switch profiles to see the appointments, documents and messages available to you.', 'An additional parent or guardian uses their own account. Their access follows their permissions, and individual payment details stay separate.', guardianExample()]
  ];
  return `<div class="tr-walkthrough" data-transition-walkthrough>
    <div class="tr-tabs" role="tablist" aria-label="Explore the transition" hidden>${slides.map(([key, label, symbol]) => `<button type="button" id="tr-tab-${key}" role="tab" aria-controls="tr-panel-${key}" aria-selected="false" tabindex="-1">${icon(symbol)}${label}</button>`).join('')}</div>
    ${slides.map(([key, label, symbol, heading, copy, detail, visual]) => `<section id="tr-panel-${key}" class="tr-demo-panel" aria-label="${label}"><div class="tr-demo-copy"><p class="tr-eyebrow">${label}</p><h3>${heading}</h3><p>${copy}</p><p>${detail}</p><a class="tr-text-link" href="#getting-started">Get ready for your first sign-in ${icon('arrow')}</a></div><div class="tr-demo-visual">${visual}</div></section>`).join('')}
  </div>`;
}

export function renderAgencyPortalTransition(slug) {
  const url = agencyPortalTransitionUrl(slug);
  if (!url) throw new Error('Unknown agency transition page.');
  const profile = tenantLegalProfiles[slug];
  const name = slug === 'nlu' ? 'Next Level Up Learning and Counseling Centers' : profile.name;
  const login = `${auricwellUrl}${slug}/login`;
  const hipaa = new URL(tenantLegalLinks(profile).find(link => link.type === 'platformhipaa').path, profile.origin).href;
  const hero = slug === 'itsco' ? '/assets/itsco/counseling-hero.png' : '/assets/nlu/family.png';
  const photo = slug === 'itsco' ? '/assets/itsco/students-hero.png' : '/assets/nlu/learning.png';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="strict-origin-when-cross-origin">
  <title>Your move to AuricWell | ${escape(name)}</title>
  <meta name="description" content="${description}">
  <link rel="canonical" href="${url}">
  <meta property="og:title" content="Your move to AuricWell | ${escape(name)}">
  <meta property="og:description" content="${description}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${auricwellUrl}auricwell/share-card.png">
  <link rel="icon" href="${AURICWELL_MARK_URL}">
  <link rel="stylesheet" href="/auricwell/website.css">
  <link rel="stylesheet" href="/auricwell/transition-guide.css">
  <script src="/auricwell/transition-guide.js" defer></script>
</head>
<body class="transition-guide tr-${slug}">
  <a class="tr-skip" href="#main">Skip to content</a>
  <header class="tr-header">
    <div class="tr-wrap tr-header-inner">
      <a class="tr-practice" href="${escape(profile.origin)}" aria-label="${escape(name)} website"><img src="${escape(profile.logo)}" alt="${escape(name)}" width="190" height="62">${slug === 'itsco' ? '<span class="tr-practice-wordmark"><strong>ITSCO</strong><span>In The School Counselors</span></span>' : ''}</a>
      <span class="tr-partner">A new chapter with <a class="tr-brand" href="${auricwellUrl}">${brand()}</a></span>
      <a class="tr-button tr-header-login" href="${login}">Portal sign-in ${icon('arrow')}</a>
    </div>
  </header>
  <main id="main">
    <section class="tr-hero" aria-labelledby="transition-title">
      <img class="tr-hero-photo" src="${hero}" alt="" fetchpriority="high" width="1672" height="941">
      <div class="tr-wrap tr-hero-inner">
        <div class="tr-hero-copy">
          <p class="tr-eyebrow">${escape(profile.name)} + AuricWell</p>
          <h1 id="transition-title">Your care.<br>A new home<br>in <em>AuricWell.</em></h1>
          <p class="tr-lead">We’re moving from TherapyPortal to AuricWell. The care team you know, with a more connected way to manage your care.</p>
          <div class="tr-actions"><a class="tr-button" href="#getting-started">Let’s get you settled ${icon('arrow')}</a><a class="tr-text-link" href="#your-portal">Explore your portal ${icon('arrow')}</a></div>
          <p class="tr-hero-note">Your account is ready. Your next step is to set your password.</p>
        </div>
        <div class="tr-photo-caption"><span class="tr-caption-line"></span><p>Same people.<br>More ways to connect.</p></div>
      </div>
    </section>
    <nav class="tr-section-nav" aria-label="On this page"><div class="tr-wrap"><span>Your transition guide</span><a href="#getting-started">Get started</a><a href="#your-portal">Your portal</a><a href="#privacy">Privacy &amp; security</a><a href="#questions">Common questions</a></div></nav>
    <section class="tr-wrap tr-section tr-start" id="getting-started" aria-labelledby="start-title">
      <div class="tr-section-heading"><div><p class="tr-eyebrow">A familiar team. A fresh start.</p><h2 id="start-title">You’re already part of AuricWell.<br>Make yourself at home.</h2></div><p>Your client or guardian account is already in place. A few steps will help you get comfortable and keep your care connected.</p></div>
      <ol class="tr-steps">
        <li><span class="tr-step-number">01</span><h3>Set your password</h3><p>Open your transition email and select <strong>Set your AuricWell password</strong>. Use that secure, personal link to choose your password.</p><span class="tr-step-caption">Already set up? <a href="${login}">Sign in here →</a></span></li>
        <li><span class="tr-step-number">02</span><h3>Meet your portal</h3><p>Sign in with the email that received your invitation. Review your information and switch between the profiles you’re authorized to manage.</p><span class="tr-step-caption">Your own care or your family’s care, in one place.</span></li>
        <li><span class="tr-step-number">03</span><h3>Make it work for you</h3><p>Choose your communication preferences, turn on two-step verification, and review any forms or treatment plan your team has shared.</p><span class="tr-step-caption">Your care team is here if you need a hand.</span></li>
      </ol>
    </section>
    <section class="tr-explore tr-section" id="your-portal" aria-labelledby="portal-title"><div class="tr-wrap">
      <div class="tr-section-heading"><div><p class="tr-eyebrow">A closer look</p><h2 id="portal-title">Care that stays connected.<br>Even between appointments.</h2></div><p>Explore a few examples of how AuricWell brings your family, your appointments and your care team together.</p></div>
      ${walkthrough()}
      <p class="tr-example-note">These are illustrative examples from AuricWell’s website. Your portal shows the features and information available for your account.</p>
    </div></section>
    <section class="tr-wrap tr-section" aria-labelledby="features-title">
      <div class="tr-section-heading"><div><p class="tr-eyebrow">Your everyday care, in one place</p><h2 id="features-title">Less to keep track of.<br>More at your fingertips.</h2></div><p>Appointments, shared documents, family access and billing — organized around the care you receive.</p></div>
      <div class="tr-feature-grid">${features.map(([symbol, heading, copy]) => `<article class="tr-feature"><span class="tr-icon">${icon(symbol)}</span><h3>${heading}</h3><p>${copy}</p></article>`).join('')}</div>
      <aside class="tr-texting"><div><p class="tr-eyebrow">Optional text updates</p><h3>A reminder when you need it.<br>A choice you can change.</h3><p>You can opt in before setting your portal password. Use the texting link in your transition email, or text <strong>START</strong> from your saved mobile number to the practice’s texting number shown in that email.</p><p>Enrollment covers appointment reminders and provider texting for your authorized dependents. You can adjust each texting category in the portal. Replies to appointment reminders go to our support team.</p></div><dl><div><dt>NOREMIND</dt><dd>Stop appointment reminder texts</dd></div><div><dt>NOPROVIDER</dt><dd>Stop provider texts</dd></div><div><dt>STOP</dt><dd>Stop both kinds of texts</dd></div></dl><p class="tr-texting-note">Texting is optional. Message and data rates may apply. Use secure portal messaging for sensitive care information.</p></aside>
    </section>
    <section class="tr-security tr-section" id="privacy" aria-labelledby="privacy-title"><div class="tr-wrap tr-security-grid">
      <div><p class="tr-eyebrow">Your information deserves care, too</p><h2 id="privacy-title">Built around privacy.<br>Protected by your choices.</h2><p>Your practice protects your health information under HIPAA. AuricWell uses secure sign-in and limits access to people with permission. Use the secure portal for private documents and care messages.</p><a class="tr-text-link" href="${escape(hipaa)}">Your practice’s HIPAA Privacy Notice ${icon('arrow')}</a></div>
      <div class="tr-security-details"><article><span class="tr-icon">${icon('shield')}</span><div><h3>Add a second check at sign-in</h3><p>We recommend two-step verification in <strong>Account Security</strong>. An authenticator app or email verification adds another check after your password. Passkeys are also supported.</p></div></article><article><span class="tr-icon">${icon('people')}</span><div><h3>Each person has their own access</h3><p>Use your own login. Guardian access is limited to the dependents and information you’re authorized to see.</p></div></article><article><span class="tr-icon">${icon('message')}</span><div><h3>Keep private details in the portal</h3><p>Secure family messages and shared session comments connect your care team with authorized family members.</p></div></article></div>
    </div></section>
    <section class="tr-wrap tr-section tr-records" aria-labelledby="records-title">
      <div class="tr-records-photo"><img src="${photo}" alt="" width="1672" height="941" loading="lazy"><span>Support for every chapter.</span></div>
      <div><p class="tr-eyebrow">Your history comes with you</p><h2 id="records-title">Your records.<br>Available on request.</h2><p>You can request medical records directly in your portal. Select the appropriate profile and open <strong>Request my records</strong>. Your care team will verify your access and arrange secure delivery.</p><p>Your older medical file is also available on request. Mention TherapyPortal and include the dates you need. Older records may take longer to retrieve and prepare.</p><p class="tr-records-note">If the online request form is unavailable, use secure messaging to ask your team how to submit your request.</p><a class="tr-text-link" href="${login}">Sign in to request records ${icon('arrow')}</a></div>
    </section>
    <section class="tr-faq tr-section" id="questions" aria-labelledby="questions-title"><div class="tr-wrap tr-faq-grid">
      <div><p class="tr-eyebrow">A little guidance</p><h2 id="questions-title">Good questions.<br>Clear next steps.</h2><p>Need help getting settled?<br>Your care team is here for you.</p><a class="tr-text-link" href="mailto:${escape(profile.email)}">Contact support ${icon('arrow')}</a></div>
      <div class="tr-questions">
        <details><summary>Do I need to create another account?</summary><p>Your AuricWell account is already in place. Use the personal link in your transition email to set your password, then sign in with the same email address. If you already have an AuricWell password, sign in as usual.</p></details>
        <details><summary>Will my provider or appointments change?</summary><p>Your care team stays the same during the portal transition. Check AuricWell for your upcoming schedule, and contact your team if something needs to be corrected.</p></details>
        <details><summary>Can I see all of my children?</summary><p>Your guardian account shows the dependents you’re authorized to manage. Switch profiles to view each child’s available information. Contact your team if a dependent is missing or a relationship needs to be updated.</p></details>
        <details><summary>What happens to my saved payment card?</summary><p>AuricWell uses Stripe to process card payments. Payment cards and past billing history do not transfer automatically from TherapyNotes. In Billing, you can add a payment method when applicable, download available receipts, or request earlier receipts and balances. Saving a card alone does not authorize automatic payments.</p></details>
        <details><summary>Where do I find my treatment plan and documents?</summary><p>Your provider can share a treatment plan for you to review and acknowledge. Complete or sign the documents shown in your portal. More information may appear as your team brings your record up to date.</p></details>
        <details><summary>What does “beta” mean?</summary><p>AuricWell is still improving as clients, families and providers use it. If you notice an issue, use <strong>Report a portal issue</strong> in the portal or contact your support team. Thank you for your patience and feedback.</p></details>
      </div>
    </div></section>
    <section class="tr-wrap tr-section"><div class="tr-closing"><div><p class="tr-eyebrow">Welcome to your next chapter</p><h2>Your care team is ready.<br>Your portal is, too.</h2><p>Start with the password link in your transition email.<br>We’ll help you take it from there.</p><a class="tr-text-link" href="${login}">Already have your password? Sign in ${icon('arrow')}</a></div><div class="tr-closing-brand">${visitButton()}<p>Get to know the platform behind your portal.</p></div></div></section>
  </main>
  <footer class="tr-footer"><div class="tr-wrap"><div class="tr-footer-top"><a href="${escape(profile.origin)}"><img src="${escape(profile.logo)}" width="180" height="60" alt="${escape(name)}"></a><p>Your care. Your community.<br>A more connected tomorrow.</p><a href="mailto:${escape(profile.email)}">${escape(profile.email)}</a></div><div class="tr-footer-bottom"><span>${escape(name)} · Powered by AuricWell</span><nav aria-label="Footer"><a href="${escape(profile.origin)}">Practice website</a><a href="${escape(hipaa)}">HIPAA Privacy Notice</a><a href="${auricwellUrl}">AuricWell website</a></nav><span class="tr-beta">AuricWell · Beta</span></div></div></footer>
</body>
</html>`;
}
