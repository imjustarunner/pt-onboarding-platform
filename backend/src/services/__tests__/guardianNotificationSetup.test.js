import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn(), getConnection:vi.fn() } }));
vi.mock('../../models/ClientGuardian.model.js', () => ({ default: { listForClient: vi.fn() } }));
vi.mock('../guardianAppointments.service.js', () => ({ guardianReminderPreferences: vi.fn() }));
vi.mock('../smsCompliance.service.js', () => ({ getSmsSender: vi.fn(), isSmsSuppressed: vi.fn(), recordedReminderConsent: vi.fn(), recordedProviderTextConsent: vi.fn(), resolveRegisteredSmsSender: vi.fn() }));
vi.mock('../clientTextConsent.service.js', () => ({ CLIENT_TEXT_CONSENT_VERSION:'test-version', clientTextAgreementScope:(agencyId,purpose)=>`agency:${agencyId}:affirmative-${purpose}`,clientTextPrograms:vi.fn(),clientTextDisclosure:vi.fn(()=> 'Both services disclosure'),recordAffirmativeClientTexts:vi.fn(),enableCampaignReminderPreferences:vi.fn() }));
vi.mock('../notifyreRecipientState.service.js',()=>({declineNotifyrePurpose:vi.fn(async()=>true)}));
vi.mock('../documentSigning.service.js',()=>({default:{convertHTMLToPDF:vi.fn()}}));
import DocumentSigningService from '../documentSigning.service.js';
import {declineNotifyrePurpose} from '../notifyreRecipientState.service.js';
import pool from '../../config/database.js';
import ClientGuardian from '../../models/ClientGuardian.model.js';
import { guardianReminderPreferences } from '../guardianAppointments.service.js';
import { getSmsSender, isSmsSuppressed, recordedReminderConsent, recordedProviderTextConsent, resolveRegisteredSmsSender } from '../smsCompliance.service.js';
import {clientTextPrograms,recordAffirmativeClientTexts,enableCampaignReminderPreferences} from '../clientTextConsent.service.js';
import { guardianNotificationSetup, beginGuardianSmsConsent, stopGuardianTextCategory, renderPortalTextAgreement } from '../guardianNotificationSetup.service.js';
const args = { userId: 10, clientId: 1, input:{confirm:'yes',version:'test-version',disclosure:'Both services disclosure',phone:'+13035550101',requestKey:'9c80eaa0-9019-4882-8a76-0e5561640905'} };
beforeEach(() => {
  vi.clearAllMocks();recordAffirmativeClientTexts.mockReset();recordAffirmativeClientTexts.mockResolvedValue({activated:true,outcomes:{}});
  recordedReminderConsent.mockResolvedValue(null);recordedProviderTextConsent.mockResolvedValue({source:'provider'});isSmsSuppressed.mockResolvedValue(false);
  clientTextPrograms.mockResolvedValue({reminders:{phone_number:'+13035550100',registration:{brandName:'Synthetic practice'},scope:'campaign:agency-2'},care:{phone_number:'+13035550102',registration:{brandName:'Synthetic practice'},scope:'campaign:agency-2'}});
  guardianReminderPreferences.mockResolvedValue({ agencyId: 2, isDefault: false, channels: { sms: true } });
  ClientGuardian.listForClient.mockResolvedValue([{ guardian_user_id: 10, phone: '+13035550101', relationship_type: 'guardian' }]);
  resolveRegisteredSmsSender.mockResolvedValue('+13035550100');
  getSmsSender.mockResolvedValue({ id: 4 }); pool.execute.mockResolvedValue([[]]);
});
it('keeps SMS setup pending until consent is recorded, and honors STOP even after consent', async () => {
  expect(await guardianNotificationSetup(args)).toMatchObject({ complete: false, smsStatus: 'needs_consent' });
  recordedReminderConsent.mockResolvedValue({ signerVerified: true });
  expect(await guardianNotificationSetup(args)).toMatchObject({ complete: true, smsStatus: 'enrolled' });
  isSmsSuppressed.mockResolvedValue(true);
  expect(await guardianNotificationSetup(args)).toMatchObject({ complete: false, smsStatus: 'stopped' });
  await expect(beginGuardianSmsConsent(args)).rejects.toMatchObject({ status: 409 });
  expect(recordAffirmativeClientTexts).not.toHaveBeenCalled();
});
it('allows completion with texts declined, but requires preferences to be saved', async () => {
  guardianReminderPreferences.mockResolvedValue({ agencyId: 2, isDefault: false, channels: { sms: false } });
  expect(await guardianNotificationSetup(args)).toMatchObject({ complete: true });
  guardianReminderPreferences.mockResolvedValue({ agencyId: 2, isDefault: true, channels: { sms: false } });
  expect(await guardianNotificationSetup(args)).toMatchObject({ complete: false });
});
it('creates consent only for the authenticated recipient’s stored phone and agency', async () => {
  await beginGuardianSmsConsent(args);
  expect(recordAffirmativeClientTexts).toHaveBeenCalledWith(expect.objectContaining({ agencyId:2,clientId:1,recipientUserId:10,phone:'+13035550101',source:'portal_preferences',version:'test-version',disclosure:'Both services disclosure' }));
});
it('does not read contacts or create consent after authorization fails', async () => {
  guardianReminderPreferences.mockRejectedValue(Object.assign(new Error('Denied'), { status: 403 }));
  await expect(beginGuardianSmsConsent(args)).rejects.toMatchObject({ status: 403 });
  expect(ClientGuardian.listForClient).not.toHaveBeenCalled(); expect(recordAffirmativeClientTexts).not.toHaveBeenCalled();
});
it('shows signed consent awaiting review as pending', async () => {
  pool.execute.mockImplementation(async sql=>[sql.includes('family_notification_choices')?[]:[{id:3}]]);
  expect(await guardianNotificationSetup(args)).toMatchObject({ complete: false, smsStatus: 'awaiting_review' });
});

it('allows explicit document texts without enabling appointment texts', async () => {
  guardianReminderPreferences.mockResolvedValue({agencyId:2,isDefault:false,channels:{sms:false}});
  pool.execute.mockImplementation(async sql => [sql.includes('family_notification_choices') ? [{choices_json:{documents:'both',appointments:'email'}}] : []]);
  expect(await guardianNotificationSetup(args)).toMatchObject({complete:false,smsStatus:'needs_consent'});
  await beginGuardianSmsConsent(args);
  expect(recordAffirmativeClientTexts).toHaveBeenCalledTimes(1);
});
it('does not use old reminder preference when all saved text choices are declined', async () => {
  pool.execute.mockResolvedValue([[{choices_json:{documents:'email',appointments:'off'}}]]);
  await expect(beginGuardianSmsConsent(args)).rejects.toMatchObject({status:409});
  expect(recordAffirmativeClientTexts).not.toHaveBeenCalled();
});

it.each([{confirm:'no'},{version:'old'},{phone:'+13035550199'},{disclosure:'changed'},{requestKey:''}])('requires an affirmative current disclosure and unchanged phone: %j',async patch=>{
 await expect(beginGuardianSmsConsent({...args,input:{...args.input,...patch}})).rejects.toMatchObject({status:409});
 expect(recordAffirmativeClientTexts).not.toHaveBeenCalled();
});
it('keeps setup incomplete when reminders are active but provider texting is not',async()=>{
 recordedReminderConsent.mockResolvedValue({source:'reminders'});recordedProviderTextConsent.mockResolvedValue(null);
 expect(await guardianNotificationSetup(args)).toMatchObject({complete:false,smsStatus:'needs_consent'});
});

it('records an agreement for each authorized profile through the common consent service',async()=>{
 recordAffirmativeClientTexts.mockResolvedValue({activated:true});
 expect(await beginGuardianSmsConsent({...args,input:{...args.input,clientIds:[1,2]}})).toMatchObject({activated:true,clients:[{clientId:1,activated:true},{clientId:2,activated:true}]});
 expect(guardianReminderPreferences.mock.calls.map(([a])=>a.clientId)).toEqual([1,2]);
 expect(recordAffirmativeClientTexts.mock.calls.map(([evidence])=>[evidence.clientId,evidence.recipientUserId,evidence.phone])).toEqual([[1,10,args.input.phone],[2,10,args.input.phone]]);
});
it('does not activate any profile if a displayed profile fails authorization during preflight',async()=>{
 guardianReminderPreferences.mockResolvedValueOnce({agencyId:2,channels:{sms:true}}).mockRejectedValueOnce(Object.assign(new Error('Denied'),{status:403}));
 await expect(beginGuardianSmsConsent({...args,input:{...args.input,clientIds:[1,2]}})).rejects.toMatchObject({status:403});
 expect(recordAffirmativeClientTexts).not.toHaveBeenCalled();
});

it('retains a confirmation review result when another profile completes successfully',async()=>{
 recordAffirmativeClientTexts.mockResolvedValueOnce({activated:true,outcomes:{care:{confirmation:'review'}}}).mockResolvedValueOnce({activated:true,outcomes:{care:{confirmation:'accepted'}}});
 expect(await beginGuardianSmsConsent({...args,input:{...args.input,clientIds:[1,2]}})).toMatchObject({outcomes:{care:{confirmation:'review'}}});
});
it('retains the original welcome receipt when later profiles reuse the subscription', async () => {
  recordAffirmativeClientTexts.mockResolvedValueOnce({ activated: true, outcomes: { care: { confirmation: 'accepted' } } })
    .mockResolvedValueOnce({ activated: true, outcomes: { care: { confirmation: 'not_repeated' } } });
  expect(await beginGuardianSmsConsent({ ...args, input: { ...args.input, clientIds: [1, 2] } }))
    .toMatchObject({ outcomes: { care: { confirmation: 'accepted' } } });
});

it('lets the contact-card agreement request the campaign in one click while updating reminders inside the consent transaction',async()=>{
 guardianReminderPreferences.mockResolvedValue({agencyId:2,isDefault:true,channels:{sms:false,email:false}});
 await beginGuardianSmsConsent({...args,input:{...args.input,campaignChoice:true}});
 const [evidence,options]=recordAffirmativeClientTexts.mock.calls[0];
 expect(evidence).toMatchObject({source:'portal_preferences',restoreCategories:true,clientId:1,recipientUserId:10});
 const db={execute:vi.fn()};await options.beforeRecord(db);expect(enableCampaignReminderPreferences).toHaveBeenCalledWith({...evidence,defaultEmail:false},db);
});
it.each(['reminders','care'])('turns off only the selected %s category with a recipient-bound automation audit',async purpose=>{
 const db={execute:vi.fn(async()=>[[{acquired:1}]]),beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn()};pool.getConnection.mockResolvedValue(db);
 expect(await stopGuardianTextCategory({...args,input:{...args.input,purpose}})).toEqual({saved:true,purpose,status:'off'});
 expect(declineNotifyrePurpose).toHaveBeenCalledWith(expect.objectContaining({scope:'campaign:agency-2',phone:args.input.phone,purpose,evidence:expect.objectContaining({source:'portal_text_category_off',recipientUserId:10})}),db);
 expect(db.execute.mock.calls.some(([sql])=>sql.includes("VALUES ('client_text_category_off',NULL"))).toBe(true);
 expect(db.commit).toHaveBeenCalledOnce();expect(db.release).toHaveBeenCalledOnce();
});
it('rejects a category change after the saved phone changes',async()=>{
 await expect(stopGuardianTextCategory({...args,input:{...args.input,purpose:'care',phone:'+13035550199'}})).rejects.toMatchObject({status:409});
 expect(declineNotifyrePurpose).not.toHaveBeenCalled();
});

it('uses the exact Spanish category disclosure and only enables the selected kind of texting', async()=>{
  const {categoryConsents}=await guardianNotificationSetup({...args,locale:'es'});
  expect(categoryConsents.care.disclosure).toContain('NOPROVIDER');
  expect(categoryConsents.reminders.disclosure).toContain('NOREMIND');
  await expect(beginGuardianSmsConsent({...args,input:{...args.input,campaignChoice:true,purpose:'care',...categoryConsents.reminders}})).rejects.toMatchObject({status:409});
  expect(recordAffirmativeClientTexts).not.toHaveBeenCalled();
  await beginGuardianSmsConsent({...args,input:{...args.input,campaignChoice:true,purpose:'care',...categoryConsents.care}});
  expect(recordAffirmativeClientTexts).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    locale:'es',purposes:['care'],disclosure:categoryConsents.care.disclosure
  }));
  expect(enableCampaignReminderPreferences).not.toHaveBeenCalled();
});

it('keeps provider-text opt-out distinct when its sender scope differs from reminders', async () => {
  const programs = await clientTextPrograms();
  clientTextPrograms.mockResolvedValue({...programs,care:{...programs.care,scope:'campaign:provider'}});
  recordedReminderConsent.mockResolvedValue({signerVerified:true});
  pool.execute.mockImplementation(async sql => [sql.includes('sms_recipient_permissions')
    ? [{scope_key:'campaign:provider',purpose:'care',status:'opted_out'}] : []]);
  expect(await guardianNotificationSetup(args)).toMatchObject({
    programStatuses:{reminders:'enrolled',care:'off'}
  });
});

it('renders only the saved agreement for the current authorized account and category', async () => {
  pool.execute.mockImplementation(async sql => [sql.includes('sms_permission_events') ? [{
    purpose:'care',evidence_json:{locale:'es',disclosure:'Mensajes opcionales <de prueba>',version:'test-version',
      collectedAt:'2026-12-11T01:00:00.000Z',recipientName:'Synthetic signer'}
  }] : []]);
  DocumentSigningService.convertHTMLToPDF.mockResolvedValue(Buffer.from('synthetic PDF'));
  await renderPortalTextAgreement({...args,purpose:'care'});
  expect(pool.execute.mock.calls.find(([sql])=>sql.includes('sms_permission_events'))[1])
    .toEqual(['agency:2:affirmative-care',args.input.phone,'1','10']);
  expect(DocumentSigningService.convertHTMLToPDF).toHaveBeenCalledWith(expect.stringContaining('Mensajes opcionales &lt;de prueba&gt;'),{disableFallback:true});
  expect(DocumentSigningService.convertHTMLToPDF.mock.calls[0][0]).toContain('<html lang="es">');
  expect(DocumentSigningService.convertHTMLToPDF.mock.calls[0][0]).not.toContain(args.input.phone);
  guardianReminderPreferences.mockRejectedValueOnce(Object.assign(new Error('Denied'),{status:403}));
  await expect(renderPortalTextAgreement({...args,purpose:'care'})).rejects.toMatchObject({status:403});
  expect(DocumentSigningService.convertHTMLToPDF).toHaveBeenCalledTimes(1);
});
