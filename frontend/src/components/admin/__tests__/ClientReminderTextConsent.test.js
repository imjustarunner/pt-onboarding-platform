import {mount,flushPromises} from '@vue/test-utils';
import {beforeEach,it,expect,vi} from 'vitest';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),post:vi.fn(),put:vi.fn()}}));
import api from '../../../services/api';
import Component from '../ClientReminderTextConsent.vue';
const person={id:55,name:'Guardian QA',relationship:'guardian',phone:'+13035550100',stopped:false,enabled:false};
const context={agencyId:2,version:'2026-11-01.1',disclosure:'The current optional-text disclosure.',recipients:[person],activationBlocked:null};
it('requires the recipient’s request before enabling reminder emails and does not send a message',async()=>{
 api.get.mockResolvedValue({data:{...context,recipients:[{...person,email:'family@example.test',reminderPreferences:{email:false}}]}});api.put.mockResolvedValue({data:{ok:true}});
 const w=mount(Component,{props:{clientId:101,agencyId:2}});await flushPromises();await w.find('select').setValue('55');
 const button=w.findAll('button').find(b=>b.text()==='Turn reminder emails on');expect(button.attributes('disabled')).toBeDefined();
 await w.get('.email-choice input').setValue(true);await button.trigger('click');await flushPromises();
 expect(api.put).toHaveBeenCalledWith('/clients/101/reminder-email-preference',{agencyId:2,recipientId:55,expectedEmail:'family@example.test',enabled:true,requested:true});expect(api.post).not.toHaveBeenCalled();w.unmount();
});
beforeEach(()=>{vi.clearAllMocks();api.get.mockResolvedValue({data:structuredClone(context)});api.post.mockResolvedValue({data:{recorded:true,activated:true,confirmation:'accepted'}});});
async function selected(){const w=mount(Component,{props:{clientId:101}});await flushPromises();await w.find('select').setValue('55');return w;}
it('activates eligible signed intake consent from the selected recipient without a new attestation', async () => {
  api.get.mockResolvedValue({ data: { ...context, recipients: [{ ...person, intakeTextRecovery: {
    submissionId: 90, purposes: ['reminders'], reviewPurposes: ['care']
  } }] } });
  api.post.mockResolvedValue({ data: { outcomes: { reminders: { activated: true, confirmation: 'accepted' } } } });
  const wrapper = await selected();
  await wrapper.findAll('button').find(button => button.text() === 'Activate signed intake consent').trigger('click');
  await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/clients/101/reminder-text-consent', {
    activateSavedIntake: true, submissionId: 90, recipientId: 55, phone: person.phone
  });
  expect(wrapper.text()).toContain('Confirmation accepted for sending');
  wrapper.unmount();
});
it('shows a successful consent update for a phone that was already subscribed', async () => {
  api.post.mockResolvedValue({ data: { activated: true, confirmation: 'not_repeated' } });
  const wrapper = await selected();
  for (const control of wrapper.findAll('input[type="checkbox"]')) await control.setValue(true);
  await wrapper.get('form').trigger('submit');
  await flushPromises();
  expect(wrapper.get('.notice').text()).toContain('Texting was already on for this phone.');
  wrapper.unmount();
});
it('uses only the profile guardian’s account and switches when the profile changes',async()=>{
 const w=mount(Component,{props:{clientId:101,recipientId:55}});
 await flushPromises();
 expect(api.get).toHaveBeenCalledWith('/clients/101/reminder-text-consent',{skipGlobalLoading:true,params:{guardianId:55}});
 expect(w.text()).toContain('Guardian QA');
 expect(w.findAll('select').map(select=>select.text())).toEqual(['Phone callIn person']);
 for(const control of w.findAll('input[type="checkbox"]'))await control.setValue(true);
 await w.get('form').trigger('submit');await flushPromises();
 expect(api.post).toHaveBeenCalledWith('/clients/101/reminder-text-consent',expect.objectContaining({recipientId:55}));
 api.get.mockResolvedValueOnce({data:{...context,recipients:[]}});
 await w.setProps({recipientId:56});await flushPromises();
 expect(w.text()).toContain('This guardian is not eligible');
 expect(w.text()).not.toContain(person.phone);
 w.unmount();
});
it('requires all attestations and sends the exact saved recipient and disclosure',async()=>{
 const w=await selected();expect(w.find('button').attributes('disabled')).toBeDefined();
 for(const c of w.findAll('input[type="checkbox"]'))await c.setValue(true);
 await w.find('form').trigger('submit');await flushPromises();
 expect(api.post).toHaveBeenCalledWith('/clients/101/reminder-text-consent',expect.objectContaining({recipientId:55,phone:person.phone,disclosure:context.disclosure,version:context.version,attested:true,authorityConfirmed:true,phoneConfirmed:true,method:'phone'}));
 expect(w.text()).toContain('Confirmation accepted for sending');w.unmount();
});
it('shows a STOP boundary without an activation form',async()=>{
 api.get.mockResolvedValue({data:{...context,recipients:[{...person,stopped:true}]}});const w=await selected();expect(w.text()).toContain('Staff cannot turn texts back on');expect(w.find('button').exists()).toBe(false);expect(w.findAll('input[type="checkbox"]')).toHaveLength(0);w.unmount();
});
it('labels a saved but unconfigured program as pending, never enabled',async()=>{
 api.get.mockResolvedValue({data:{...context,activationBlocked:'Carrier setup pending.'}});api.post.mockResolvedValue({data:{recorded:true,activated:false,pendingReason:'Carrier setup pending.'}});
 const w=await selected();for(const c of w.findAll('input[type="checkbox"]'))await c.setValue(true);expect(w.find('button').text()).toBe('Record verbal consent');await w.find('form').trigger('submit');await flushPromises();expect(w.text()).toContain('Texts remain off');w.unmount();
});
it('clears consent and stale contacts when navigating to another client',async()=>{
 const w=await selected();for(const c of w.findAll('input[type="checkbox"]'))await c.setValue(true);
 let finish;api.get.mockReturnValue(new Promise(resolve=>{finish=resolve;}));await w.setProps({clientId:102});expect(w.text()).not.toContain(person.phone);finish({data:{...context,recipients:[]}});await flushPromises();expect(w.text()).toContain('Save an eligible guardian');expect(api.post).not.toHaveBeenCalled();w.unmount();
});
it('preserves the retry identifier after an uncertain request and shows the server error',async()=>{
 api.post.mockRejectedValue({response:{data:{error:{message:'Consent is being updated. Please retry.'}}}});const w=await selected();for(const c of w.findAll('input[type="checkbox"]'))await c.setValue(true);await w.find('form').trigger('submit');await flushPromises();await w.find('form').trigger('submit');await flushPromises();expect(api.post.mock.calls[0][1].requestKey).toBe(api.post.mock.calls[1][1].requestKey);expect(w.text()).toContain('Consent is being updated');w.unmount();
});

it('shows a recipient’s dated START without asking staff to attest again', async () => {
  api.get.mockResolvedValue({data:{...context, activationBlocked:'Verbal script approval pending',
    recipients:[{...person, enabled:true, textChoices:{reminders:{state:'on',at:'2026-10-12T12:30:00Z'},care:{state:'opted_out',at:null}}}]}});
  const w = await selected();
  expect(w.text()).toContain('opted in by texting START');
  expect(w.text()).toContain('Provider texting');
  expect(w.text()).toContain('Off · opted out');
  expect(w.text()).toContain('NOPROVIDER');
  expect(w.text()).not.toContain('Verbal consent recorded');
  expect(w.text()).not.toContain('Verbal script approval pending');
  expect(w.find('input[type="checkbox"]').exists()).toBe(false);
  expect(api.post).not.toHaveBeenCalled();
  w.unmount();
});

const careProgram = {
  version: '2026-11-28.1',
  disclosure: 'Optional care-team texting disclosure.',
  senderNumber: '+13035550102'
};

it('records each selected disclosure and displays separate welcome text outcomes', async () => {
  api.get.mockResolvedValue({ data: {
    ...context,
    programs: { reminders: { ...context, senderNumber: '+13035550101' }, care: careProgram }
  } });
  api.post.mockResolvedValueOnce({ data: { activated: true, confirmation: 'accepted' } })
    .mockResolvedValueOnce({ data: { activated: false, pendingReason: 'Carrier script approval pending.' } });
  const w = await selected();
  expect(w.text()).toContain('Scheduled reminders come from +13035550101');
  expect(w.text()).toContain('Text the provider directly at +13035550102');
  expect(w.find('form button').exists()).toBe(false);
  await w.get('input[value="reminders"]').setValue(true);
  await w.get('input[value="care"]').setValue(true);
  expect(w.text()).toContain(careProgram.disclosure);
  for (const control of w.findAll('form .check input').slice(2)) await control.setValue(true);
  await w.get('form').trigger('submit');
  await flushPromises();
  expect(api.post.mock.calls.map(([, body]) => [body.purpose, body.version, body.disclosure])).toEqual([
    ['reminders', context.version, context.disclosure],
    ['care', careProgram.version, careProgram.disclosure]
  ]);
  expect(w.text()).toContain('Appointment reminders enabled. Confirmation accepted');
  expect(w.text()).toContain('Provider texting: consent saved. Texts remain off. Carrier script approval pending.');
  w.unmount();
});

it('activates an existing attestation without asking staff to attest again', async () => {
  api.get.mockResolvedValue({ data: {
    ...context,
    recipients: [{ ...person, textChoices: { reminders: {
      state: 'pending', canActivateSaved: true, lastConsent: { id: 42, collectedAt: '2026-11-28T12:00:00Z', actorUserId: 19 }
    } } }]
  } });
  const w = await selected();
  expect(w.text()).toContain('Consent saved · activation pending');
  expect(w.get('button').text()).toBe('Activate saved consent');
  expect(w.find('form').exists()).toBe(false);
  await w.get('button').trigger('click');
  await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/clients/101/reminder-text-consent', {
    purpose: 'reminders', recipientId: person.id, phone: person.phone, resumeConsentEventId: 42
  });
  w.unmount();
});

it('uses one disclosure and one submission for both texting numbers', async () => {
  const combinedProgram = { version: '2026-11-28.2', disclosure: 'One disclosure describing both sending numbers.' };
  api.get.mockResolvedValue({ data: {
    ...context, combinedProgram,
    programs: { reminders: { ...context, senderNumber: '+13035550101' }, care: careProgram }
  } });
  api.post.mockResolvedValue({ data: { outcomes: {
    reminders: { activated: true, confirmation: 'accepted' },
    care: { activated: false, pendingReason: 'Approval pending.' }
  } } });
  const w = await selected();
  expect(w.get('form .disclosure').text()).toBe(combinedProgram.disclosure);
  expect(w.findAll('form input[type="checkbox"]')).toHaveLength(3);
  for (const control of w.findAll('form .check input')) await control.setValue(true);
  await w.get('form').trigger('submit');
  await flushPromises();
  expect(api.post).toHaveBeenCalledOnce();
  expect(api.post).toHaveBeenCalledWith('/clients/101/reminder-text-consent', expect.objectContaining({
    purpose: 'both', ...combinedProgram, recipientId: person.id
  }));
  expect(w.text()).toContain('Appointment reminders enabled.');
  expect(w.text()).toContain('Provider texting: consent saved. Texts remain off.');
  w.unmount();
});

it('lets staff record a new agreement when the combined disclosure is approved but the saved separate scripts are pending', async () => {
  const combinedProgram = { version: 'combined', disclosure: 'Current approved combined disclosure.' };
  const pending = { state: 'pending', canEnroll: true, canActivateSaved: false, lastConsent: { version: 'earlier' } };
  api.get.mockResolvedValue({ data: { ...context, combinedProgram, programs: {
    reminders: { ...context, activationBlocked: 'Earlier script pending', combinedActivationBlocked: null },
    care: { ...careProgram, activationBlocked: 'Earlier script pending', combinedActivationBlocked: null }
  }, recipients: [{ ...person, textChoices: { reminders: pending, care: pending } }] } });
  api.post.mockResolvedValue({ data: { outcomes: { reminders: { activated: true }, care: { activated: true } } } });
  const wrapper = await selected();
  expect(wrapper.text()).toContain('Consent is saved under an earlier script.');
  expect(wrapper.get('form .disclosure').text()).toBe(combinedProgram.disclosure);
  expect(api.post).not.toHaveBeenCalled();
  for (const control of wrapper.findAll('form .check input')) await control.setValue(true);
  await wrapper.get('form').trigger('submit');
  await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/clients/101/reminder-text-consent', expect.objectContaining({ purpose: 'both', ...combinedProgram }));
  wrapper.unmount();
});

it('lists independent recipients and their reminder destinations, and scopes attestation to the selected agency', async () => {
  const other={...person,id:56,name:'Second Guardian',email:'second@example.test',phone:'+13035550109',
    reminderPreferences:{email:false,sms:false,optionalReminders:false,scheduleChanges:false}};
  api.get.mockResolvedValue({data:{...context,recipients:[
    {...person,email:'first@example.test',reminderPreferences:{email:true,sms:false,optionalReminders:true,scheduleChanges:true}},other
  ],additionalRecipients:[{id:20,name:'Grandparent',emailEnabled:true,email:'relative@example.test',smsEnabled:false}]}});
  api.post.mockResolvedValue({data:{activated:true,confirmation:'accepted'}});
  const w=mount(Component,{props:{clientId:101,agencyId:2}});await flushPromises();
  expect(api.get).toHaveBeenCalledWith('/clients/101/reminder-text-consent',{skipGlobalLoading:true,params:{agencyId:2}});
  expect(w.get('.recipient-table').text()).toContain('Second Guardian');
  expect(w.get('.additional-recipients').text()).toContain('relative@example.test');
  await w.get('select').setValue('56');
  for(const control of w.findAll('form input[type="checkbox"]'))await control.setValue(true);
  await w.get('form').trigger('submit');await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/clients/101/reminder-text-consent',expect.objectContaining({agencyId:2,recipientId:56,phone:other.phone}));
  w.unmount();
});
it('can finish the remaining category using the approved combined disclosure',async()=>{
  const combinedProgram={version:'combined',disclosure:'Agreement for both registered sender numbers.'};
  api.get.mockResolvedValue({data:{...context,combinedProgram,programs:{
    reminders:{...context,combinedActivationBlocked:null},care:{...careProgram,activationBlocked:'Separate script pending',combinedActivationBlocked:null}
  },recipients:[{...person,textChoices:{reminders:{state:'on'},care:{state:'no_consent',canEnroll:true}}}]}});
  api.post.mockResolvedValue({data:{activated:true,confirmation:'accepted'}});
  const w=await selected();
  expect(w.get('.disclosure').text()).toBe(combinedProgram.disclosure);
  for(const control of w.findAll('form input[type="checkbox"]'))await control.setValue(true);
  await w.get('form').trigger('submit');await flushPromises();
  expect(api.post).toHaveBeenCalledExactlyOnceWith('/clients/101/reminder-text-consent',expect.objectContaining({purpose:'care',...combinedProgram}));
  w.unmount();
});

it('limits the texting shortcut to the adult client when their own phone is selected', async () => {
  api.get.mockResolvedValue({ data: { ...context, recipients: [person, { ...person, id: 0, name: 'Adult Client', relationship: 'self' }] } });
  const wrapper = mount(Component, { props: { clientId: 101, agencyId: 2, recipientId: 0 } });
  await flushPromises();
  expect(wrapper.text()).toContain('Adult Client');
  expect(wrapper.text()).not.toContain(person.name);
  for (const input of wrapper.findAll('input[type="checkbox"]')) await input.setValue(true);
  await wrapper.get('form').trigger('submit');
  await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/clients/101/reminder-text-consent', expect.objectContaining({ recipientId: 'client', agencyId: 2 }));
  wrapper.unmount();
});

it('lets staff email the exact provider-texting agreement to the chart’s own account without recording consent', async () => {
 const self = {...person,id:56,name:'Adult client',relationship:'self',email:'client@example.test',
   textChoices:{care:{state:'no_consent',canEnroll:true}}};
 api.get.mockResolvedValue({data:{...context,recipients:[person,self]}});
 api.post.mockResolvedValue({data:{status:'queued'}});
 const wrapper = mount(Component,{props:{clientId:101,agencyId:2,selfOnly:true,requestProviderTexts:true}});
 await flushPromises();
 expect(wrapper.text()).not.toContain('Guardian QA');
 const button = wrapper.findAll('button').find(node=>node.text()==='Email provider-texting agreement');
 await button.trigger('click');
 await flushPromises();
 expect(api.post).toHaveBeenCalledExactlyOnceWith('/clients/101/provider-text-consent-request',{
   agencyId:2,recipientId:56,expectedEmail:self.email
 });
 expect(wrapper.get('.notice').text()).toContain('queued for approval');
 expect(button.attributes('disabled')).toBeDefined();
 wrapper.unmount();
});
