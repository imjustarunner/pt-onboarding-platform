import {it,expect} from 'vitest';
import {buildTransitionCampaignEmail} from '../portalTransitionCampaignContent.js';
import {validateOutboundEmailQuality} from '../outboundEmailQuality.service.js';
const brand={clinical:true,name:'Synthetic practice',displayName:'AuricWell Portal',products:[],agencyLogo:'https://auricwell.com/auricwell/logo.png',replyTo:'support@example.test'};
it.each([['itsco','en'],['nlu','en'],['itsco','es'],['nlu','es']])('renders usable private and public buttons for %s/%s',(slug,locale)=>{
  const content=buildTransitionCampaignEmail({firstName:'A <test>',brand,slug,locale,setupUrl:'https://auricwell.com/new_account/synthetic-setup',
    textsUrl:'https://auricwell.com/api/public/portal-transition-texts/synthetic-text',reminderNumber:'+13035550100'});
  for (const url of ['https://auricwell.com/new_account/synthetic-setup','https://auricwell.com/api/public/portal-transition-texts/synthetic-text',`https://auricwell.com/${slug}transition`]) {
    expect(content.html).toContain(`href="${url}"`);expect(content.text).toContain(url);
  }
  expect(content.html).toContain('href="https://auricwell.com"');expect(content.html).toContain('/auricwell/mark.png');
  expect(content.html).toContain('A &lt;test&gt;');expect(content.html).not.toContain('<test>');
  for(const value of ['START','NOREMIND','NOPROVIDER','STOP','Stripe','HIPAA','TherapyPortal','Beta'])expect(content.html).toContain(value);
  if(locale==='en')expect(content.text).toContain('Your account already exists');
  expect(validateOutboundEmailQuality({...content,templateType:'portal_transition_campaign',clientId:44,source:'auto'})).toMatchObject({ok:true});
});
