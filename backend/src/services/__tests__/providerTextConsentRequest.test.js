import { expect, it, vi } from 'vitest';

vi.mock('../staffVerbalReminderConsent.service.js',()=>({staffReminderConsentContext:vi.fn()}));
vi.mock('../guardianNotificationSetup.service.js',()=>({guardianNotificationSetup:vi.fn()}));
vi.mock('../clientPortalContext.service.js',()=>({clientFamilyPortalUrl:vi.fn()}));
vi.mock('../clientPortalEmail.service.js',()=>({clientEmailContext:vi.fn(),sendClientPortalEmail:vi.fn()}));
import { createProviderTextConsentRequest } from '../providerTextConsentRequest.service.js';

const actor = {id:3,role:'admin'};
const input = {actor,clientId:7,agencyId:2,recipientId:12,expectedEmail:'adult@example.test'};
const recipient = {id:12,relationship:'self',email:input.expectedEmail,textChoices:{care:{canEnroll:true}}};
const setup = {categoryConsents:{care:{version:'example'}},programStatuses:{care:'needs_consent'}};

function fixture({person=recipient,settings=setup,result={id:42}}={}) {
  const deps = {
    staffConsent: vi.fn().mockResolvedValue({agencyId:2,recipients:[person]}),
    portalSetup: vi.fn().mockResolvedValue(settings),
    portalUrl: vi.fn().mockResolvedValue('https://auricwell.com/practice/guardian'),
    emailContext: vi.fn().mockResolvedValue({tenant:{id:2}}),
    sendEmail: vi.fn().mockResolvedValue(result)
  };
  return {...deps,request:createProviderTextConsentRequest(deps)};
}

it('emails a sign-in-required link to the exact client’s provider-texting choice', async () => {
  const test = fixture();
  expect(await test.request(input)).toEqual({status:'submitted',communicationId:42,agencyId:2});
  expect(test.staffConsent).toHaveBeenCalledWith(actor,7,{agencyId:2,guardianId:12});
  expect(test.portalSetup).toHaveBeenCalledWith({userId:12,clientId:7,agencyId:2});
  expect(test.sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    userId:12,to:'adult@example.test',generatedByUserId:3,
    text:expect.stringContaining('/practice/guardian?panel=notifications&clientId=7#provider-texting-2')
  }));
});

it.each([
  {person:{...recipient,relationship:'guardian'}},
  {person:{...recipient,email:'changed@example.test'}},
  {person:{...recipient,stopped:true}},
  {settings:{...setup,programStatuses:{care:'enrolled'}}}
])('refuses to send when this exact client can no longer use the agreement', async options => {
  const test = fixture(options);
  await expect(test.request(input)).rejects.toMatchObject({status:409});
  expect(test.sendEmail).not.toHaveBeenCalled();
});

it('returns the actual queued result', async () => {
  const test = fixture({result:{id:42,queued:true}});
  expect(await test.request(input)).toMatchObject({status:'queued'});
});
