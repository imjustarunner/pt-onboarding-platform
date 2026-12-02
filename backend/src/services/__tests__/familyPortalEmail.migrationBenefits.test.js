import {describe,it,expect} from 'vitest';
import {migrationChecklist,buildPortalMigrationEmail} from '../portalMigrationContent.js';
import {automaticBenefitFacts,buildBillingBenefitsEmail} from '../billingBenefitsEmailContent.js';
import {validateOutboundEmailQuality} from '../outboundEmailQuality.service.js';
const now=new Date('2026-10-21T12:00:00Z');
const insurance={primary:{insurerName:'Example payer',payerId:'PAYER123',memberId:'M123',subscriberFirstName:'Alex',subscriberLastName:'Bennett',subscriberDob:'1985-04-18',relationshipToSubscriber:'self'}};
function response(){return {elig:{payerid:'PAYER123',eligid:'payer-reference-123',ins_number:'M123',ins_name_f:'Alex',ins_name_l:'Bennett',ins_dob:'19850418',benefit:[{benefit_code:'30',benefit_coverage_code:'1'},...[['B','27','benefit_amount','25'],['A','27','benefit_percent','0.2'],['C','23','benefit_amount','1000'],['C','29','benefit_amount','250']].map(([c,p,k,v])=>({benefit_code:'MH',benefit_coverage_code:c,benefit_period_code:p,benefit_level_code:'IND',inplan_network:'Y',[k]:v}))]}};}
const facts=(result=response(),ins=insurance)=>automaticBenefitFacts({insurance:ins,result,serviceDate:'2026-10-21',now});
describe('automatic benefit facts',()=>{
 it('accepts complete matched payer benefits without computing responsibility',()=>{expect(facts()).toMatchObject({ready:true,facts:{copayCents:2500,coinsuranceBasisPoints:2000,deductibleCents:100000,deductibleRemainingCents:25000}});expect(facts().facts).not.toHaveProperty('patientResponsibilityCents');});
 it.each(['primary','secondary'])('excludes %s Medicaid',slot=>expect(facts(response(),{...insurance,[slot]:{...insurance.primary,isMedicaid:true}}).ready).toBe(false));
 it('holds missing or conflicting benefits instead of zero defaults',()=>{const r=response();r.elig.benefit.pop();expect(facts(r).ready).toBe(false);const conflict=response();conflict.elig.benefit.push({...conflict.elig.benefit[1],benefit_amount:'40'});expect(facts(conflict).ready).toBe(false);});
 it('holds family, wrong-network, conditional and stale benefits',()=>{for(const change of [{benefit_level_code:'FAM'},{inplan_network:'N'},{benefit_notes:'AFTER DEDUCTIBLE'}]){const r=response();Object.assign(r.elig.benefit[1],change);expect(facts(r).ready).toBe(false);}expect(automaticBenefitFacts({insurance,result:response(),serviceDate:'2026-01-01',now}).ready).toBe(false);});
 it('matches subscriber and dependent identity',()=>{const r=response();r.elig.ins_name_f='Someone';expect(facts(r).ready).toBe(false);expect(facts(response(),{...insurance,primary:{...insurance.primary,relationshipToSubscriber:'child'},patient:{firstName:'Child',lastName:'Bennett',dateOfBirth:'2015-01-01'}}).ready).toBe(false);});
 it('accepts explicit zero but rejects blanks',()=>{const r=response();r.elig.benefit[1].benefit_amount='0';expect(facts(r).facts.copayCents).toBe(0);r.elig.benefit[1].benefit_amount='';expect(facts(r).ready).toBe(false);});
 it('holds responses from another payer or without matched payer identity',()=>{const r=response();r.elig.payerid='OTHER';expect(facts(r).ready).toBe(false);delete r.elig.payerid;expect(facts(r).ready).toBe(false);});
 it.each(['PRP','SEP','TTP'])('holds additional payer entity %s even without an R benefit',entity_code=>{const r=response();r.elig.benefit.push({entity_code});expect(facts(r).ready).toBe(false);});
 it('does not interpret booleans or unsafe numeric amounts as costs',()=>{for(const amount of [true,'99999999999999999999']){const r=response();r.elig.benefit[1].benefit_amount=amount;expect(facts(r).ready).toBe(false);}});
});
describe('migration checklist and standard email',()=>{
 it('passes the standard email delivery check without promising email attachments',()=>{const mail=buildPortalMigrationEmail({agencyName:'ITSCO',url:'https://auricwell.com/itsco/new_account/test',portalUrl:'https://auricwell.com/itsco/guardian',school:true});expect(validateOutboundEmailQuality({...mail,source:'manual',templateType:'hub_portal_invite'})).toEqual({ok:true,flags:[]});});
 it('gives Medicaid information and plan only',()=>expect(migrationChecklist({insurance:{primary:{isMedicaid:true}},coverageKnown:true}).map(i=>i.key)).toEqual(['information','notifications','plan']));
 it('asks for commercial primary card with Medicaid secondary without payment',()=>expect(migrationChecklist({insurance:{...insurance,secondary:{isMedicaid:true}},coverageKnown:true,insuranceCardMissing:true}).map(i=>i.key)).toEqual(['information','notifications','plan','insurance']));
 it('does not assume unknown coverage means self-pay',()=>expect(migrationChecklist().map(i=>i.key)).toEqual(['information','notifications','plan']));
 it('includes applicable commercial setup tasks',()=>expect(migrationChecklist({insurance,coverageKnown:true,insuranceCardMissing:true}).map(i=>i.key)).toEqual(['information','notifications','plan','insurance','authorization','payment']));
 it('uses setup link, initials, school badge, and honest migration wording',()=>{const mail=buildPortalMigrationEmail({agencyName:'ITSCO',firstName:'Alex',clients:[{full_name:'Riley Bennett'}],url:'https://auricwell.com/setup?token=test',portalUrl:'https://auricwell.com/itsco/guardian',school:true});expect(mail.html).toContain('Create your portal password');expect(mail.html).toContain('SchoolCareBridge');expect(mail.text).toContain('do not move automatically');expect(mail.text).not.toContain('Riley Bennett');});
 it('thanks transitioning families, explains Beta and links to the authenticated portal guide without advertising an unconfigured mailbox',()=>{const mail=buildPortalMigrationEmail({agencyName:'ITSCO',url:'https://auricwell.com/setup?token=test',portalUrl:'https://auricwell.com/itsco/guardian',existingAccount:true});expect(mail.html).toContain('Thank you for taking a few minutes');expect(mail.text).toContain('established in 2026');expect(mail.html).toContain('AuricWell · Beta');expect(mail.html).toContain('welcome=learn-more');expect(mail.html).toContain('Sign-in required');expect(mail.text).toContain('Report a portal issue');expect(mail.text).not.toContain('technology@');expect(mail.html).not.toContain('Create your portal password');expect(mail.html).not.toMatch(/HIPAA.certified|guarantee/i);});
 it('billing email provides button and no automatic service cutoff',()=>{const mail=buildBillingBenefitsEmail({agencyName:'ITSCO',client:{full_name:'Riley Bennett'},facts:facts().facts,url:'https://auricwell.com/itsco/guardian?panel=billing',billingEmail:'billing@itsco.health'});expect(mail.html).toContain('Review billing and next steps');expect(mail.text).toContain('Services are not automatically stopped');expect(mail.text).toContain('Saving a card alone does not authorize');expect(mail.html).not.toContain('giving up');});
});

it.each([
  ['itsco', 'en', 'https://auricwell.com/itscotransition'],
  ['nlu', 'en', 'https://auricwell.com/nlutransition'],
  ['nextleveluplcc', 'es', 'https://auricwell.com/nlutransition']
])('links the right public transition guide for %s in %s', (agencySlug, locale, guideUrl) => {
  const setupUrl = 'https://auricwell.com/example/new_account/sample';
  const mail = buildPortalMigrationEmail({
    agencySlug, locale, agencyName: 'Example Practice', url: setupUrl, portalUrl: 'https://auricwell.com/example/login'
  });
  expect(mail.html).toContain(`href="${guideUrl}"`);
  expect(mail.text).toContain(guideUrl);
  expect(mail.html).toContain('href="https://auricwell.com/"');
  expect(mail.html).toContain('https://auricwell.com/auricwell/mark.png');
  expect(mail.html.lastIndexOf('href="https://auricwell.com/"')).toBeGreaterThan(mail.html.indexOf(`href="${guideUrl}"`));
  expect(mail.text).toContain('https://auricwell.com/');
  expect(mail.linkUrl).toBe(setupUrl);
  expect(validateOutboundEmailQuality({ ...mail, source: 'manual', templateType: 'hub_portal_invite' }))
    .toEqual({ ok: true, flags: [] });
});
