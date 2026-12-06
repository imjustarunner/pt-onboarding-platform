import {it,expect} from 'vitest';
import {simpleParser} from 'mailparser';
import {buildMimeMessage} from '../unifiedEmail/mime.js';
import {buildPaperPacketPortalEmail,buildClientEnrollmentEmail,buildFamilyBillingEmail,buildTreatmentPlanEmail,buildSecureMessageEmail} from '../clientPortalEmailContent.js';
import {enrollmentMailBrand,renderPortalEmail} from '../portalEmailBranding.service.js';
import {validateOutboundEmailQuality} from '../outboundEmailQuality.service.js';
const url='https://auricwell.com/itsco/guardian';
it('offers a branded secure message button without message contents or a billing sender',()=>{
 const message=buildSecureMessageEmail({agencyName:'ITSCO',url:'https://auricwell.com/secure-message/example'});
 expect(message.subject).toContain('AuricWell');expect(message.html).toContain('Read secure message');expect(message.text).toContain('Please reply in the portal');
 expect(message.text).toContain('Conversa by AuricWell');expect(message.html).toContain('copy and paste');
});
it('welcomes two dependents into one portal without exposing their full names',()=>{
 const message=buildClientEnrollmentEmail({firstName:'Alex',agencyName:'ITSCO',clients:[{full_name:'Riley Bennett — DEMO'},{full_name:'Avery Bennett — DEMO'}],url});
 expect(message.text).toContain('Your 2 dependents (RIBE, AVBE)');expect(message.text).toContain('one AuricWell portal account');
 expect(message.html).not.toContain('Riley');expect(message.html).toContain('Set up your portal');expect(message.html).toContain('copy and paste');
});
it('adds tutoring to an existing account without asking for another password',()=>{
 const message=buildClientEnrollmentEmail({agencyName:'Next Level Up',clients:[{full_name:'Jordan Bennett'}],learning:true,existingAccount:true,url});
 expect(message.text).toContain('tutoring information');expect(message.text).toContain('Next Level Up tutoring portal');expect(message.text).not.toContain('AuricWell');expect(message.text).not.toContain('Set your password');
 const brand=enrollmentMailBrand({agency:{name:'Next Level Up',slug:'nlu'},domain:'nextleveluplcc.com',channel:'tutoring'});
 const html=renderPortalEmail({brand,...message});expect(html).toContain('assets/nlu/logo.png');expect(html).not.toContain('Michael Mendez');
});
it('adds counseling under the correct care agency in the existing AuricWell portal',()=>{
 const message=buildClientEnrollmentEmail({agencyName:'Next Level Up',existingAccount:true,clients:[{full_name:'Jordan Bennett'}],url});
 expect(message.text).toContain('added to your AuricWell portal');expect(message.text).toContain('You do not need a new account or password');
});
it.each(['balance','statement','payment_setup'])('provides a working button and copy link for %s',kind=>{
 const message=buildFamilyBillingEmail({kind,agencyName:'ITSCO',url});expect(message.html.match(/href=/g)).toHaveLength(2);
 expect(message.html).toContain(url);expect(message.html).toContain('copy and paste');
 expect(validateOutboundEmailQuality({...message,templateType:'family_balance_due',source:'auto',attachments:[]}).ok).toBe(true);
});
it('shows exactly two letters from the first and last names on plan messages and escapes user input',()=>{
 const message=buildTreatmentPlanEmail({client:{full_name:'Riley Bennett — DEMO'},recipientName:'<script>bad</script>',url});
 expect(message.html).toContain('RIBE');expect(message.html).not.toContain('Bennett');expect(message.html).not.toContain('<script>');expect(message.html).toContain('Review treatment plan');
});
it.each(['ITSCO · Billing','Next Level Up · Billing','Méndez, Michael','Support "Team"'])('round-trips the From display name through MIME: %s',async name=>{
 const message=buildMimeMessage({from:`${name} <billing@example.test>`,to:'parent@example.test',subject:'Billing',text:'Test'});
 const parsed=await simpleParser(message);
 expect(parsed.from.value[0]).toEqual({name,address:'billing@example.test'});
});

it('keeps tutoring message notices and their footer with the tutoring portal',()=>{
 const message=buildSecureMessageEmail({agencyName:'Next Level Up',clinical:false,url:'https://app.nextleveluplcc.com/guardian'});
 expect(message.subject).toContain('Next Level Up');expect(JSON.stringify(message)).not.toContain('AuricWell');
});
it('does not inherit a mixed tenant clinical email frame for an explicit learning channel',()=>{
 const brand=enrollmentMailBrand({agency:{name:'Next Level Up',slug:'nlu',feature_flags:{medicalBillingEnabled:true}},domain:'nextleveluplcc.com',channel:'learning'});
 expect(brand.clinical).toBe(false);expect(brand.displayName).toBe('Next Level Up Portal');
 expect(renderPortalEmail({brand,text:'Review your learning progress.'})).not.toContain('AuricWell');
});

it('gives an existing guardian the school welcome and sign-in instructions in both formats',()=>{
 const message=buildPaperPacketPortalEmail({firstName:'Synthetic',agencyName:'Example Agency',schoolName:'Example School <script>',url,existingAccount:true});
 for (const content of [message.text, message.html]) {
   expect(content).toContain('Example School');
   expect(content).toContain('reviewing your enrollment and will be in touch');
   expect(content).toContain('SchoolCareBridge');
   expect(content).toContain('Sign in to AuricWell');
   expect(content).toContain('Password recovery');
   expect(content).toContain(url);
 }
 expect(message.html).not.toContain('<script>');
 expect(message.text).not.toContain('Create my password');
});

it('offers a first password to a new guardian in the packet language',()=>{
 const message=buildPaperPacketPortalEmail({agencyName:'Example Agency',schoolName:'Example School',url,existingAccount:false,locale:'es'});
 expect(message.html).toContain('lang="es"');
 expect(message.text).toContain('Crear mi contraseña');
 expect(message.text).toContain('Recuperación de contraseña');
 expect(message.text).toContain('SchoolCareBridge');
 expect(message.linkUrl).toBe(url);
});

it('uses the same public Inner Strength PNG mark in ordinary clinical email without QA-only configuration',()=>{const brand=enrollmentMailBrand({agency:{name:'The Inner Strength Institute',slug:'tisi'},domain:'innerstrengthin.com',clinicalOverride:true});const html=renderPortalEmail({brand,text:'Your appointment is ready.'});expect(html).toContain('https://auricwell.com/assets/branding/innerstrength-mark.png');expect(html).toContain('AuricWell');expect(html).toContain('The Inner Strength Institute');});

it('ships the Inner Strength mark as an inline image and preserves ordinary attachments', async () => {
  const brand = enrollmentMailBrand({ agency: { name: 'The Inner Strength Institute', slug: 'tisi' }, clinicalOverride: true });
  const html = renderPortalEmail({ brand, text: 'A secure notice is waiting.' });
  const raw = buildMimeMessage({ from: 'sender@example.test', to: 'parent@example.test', subject: 'Test notice', html,
    attachments: [{ filename: 'test.txt', contentType: 'text/plain', contentBase64: 'dGVzdA==' }] });
  const parsed = await simpleParser(raw, { skipImageLinks: true });
  expect(parsed.html).toContain('cid:inner-strength-portal-mark');
  expect(raw).toContain('Content-Type: multipart/related; type="text/html"');
  const mark = parsed.attachments.find(attachment => attachment.cid === 'inner-strength-portal-mark');
  expect(mark).toMatchObject({ contentType: 'image/png', contentDisposition: 'inline', related: true });
  expect(mark.content.subarray(1, 4).toString()).toBe('PNG');
  expect(parsed.attachments.find(attachment => attachment.filename === 'test.txt').content.toString()).toBe('test');
  expect(html).toContain('https://auricwell.com/assets/branding/innerstrength-mark.png');
});
