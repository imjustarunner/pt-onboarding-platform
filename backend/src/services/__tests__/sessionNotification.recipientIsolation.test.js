import {beforeEach,it,expect,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()}}));
vi.mock('../../models/ClientGuardian.model.js',()=>({default:{listForClient:vi.fn()}}));
vi.mock('../intakeCommunicationChoices.service.js',()=>({INTAKE_COMMUNICATION_VERSION:'qa',latestIntakeCommunicationChoices:vi.fn()}));
vi.mock('../smsCompliance.service.js',()=>({recordedReminderConsent:vi.fn(async()=>null),resolveRegisteredSmsSender:vi.fn()}));
vi.mock('../familyNotificationChoices.service.js',()=>({latestFamilyEmailSchedulingChoice:vi.fn(async()=>null)}));
vi.mock('../importedGuardianNotifications.service.js',()=>({importedGuardianEmailChoice:vi.fn(async()=>null)}));
import pool from '../../config/database.js';
import ClientGuardian from '../../models/ClientGuardian.model.js';
import {latestIntakeCommunicationChoices} from '../intakeCommunicationChoices.service.js';
import {latestFamilyEmailSchedulingChoice} from '../familyNotificationChoices.service.js';
import {loadClientConsent} from '../sessionNotification.service.js';
const guardians=[{guardian_user_id:1759,access_enabled:1,email:'qa.nlu.parent@example.com'},{guardian_user_id:1785,access_enabled:1,email:'qa.nlu.coparent@example.com'}];
beforeEach(()=>{vi.clearAllMocks();pool.execute.mockResolvedValue([[{status:'ACTIVE',session_email_opt_in:1}]]);ClientGuardian.listForClient.mockResolvedValue(guardians);latestIntakeCommunicationChoices.mockImplementation(async(_c,_a,id)=>id===1785?{version:'qa',emailPreference:'no',signatureAccepted:true,signedAt:'2026-11-27',recipientEmail:guardians[1].email}:null);latestFamilyEmailSchedulingChoice.mockResolvedValue(null);});
it('does not carry a co-guardian’s decline or email into the primary parent’s recipient',async()=>{const primary=await loadClientConsent(2545,453,1759),other=await loadClientConsent(2545,453,1785);expect(primary).toMatchObject({guardianUserId:1759,email:true,emailAddress:guardians[0].email,sms:false});expect(other).toMatchObject({guardianUserId:1785,email:false,emailAddress:guardians[1].email});});
it('uses each linked recipient’s current contact, retaining their own decline',async()=>{latestIntakeCommunicationChoices.mockResolvedValue({version:'qa',emailPreference:'no',signatureAccepted:true,signedAt:'2026-11-27',recipientEmail:'old-personal@example.com'});expect(await loadClientConsent(2545,453,1759)).toMatchObject({email:false,emailAddress:guardians[0].email});});
it('retains the current recipient’s explicit preference and fails closed for missing links or failed lookups',async()=>{latestFamilyEmailSchedulingChoice.mockResolvedValue({email:false,guardianUserId:1759});expect((await loadClientConsent(2545,453,1759)).email).toBe(false);expect((await loadClientConsent(2545,453,999)).email).toBe(false);pool.execute.mockRejectedValue(Error('lookup unavailable'));expect((await loadClientConsent(2545,453,1759)).email).toBe(false);});

it('keeps a client email opt-out separate from a linked guardian’s own choice',async()=>{
 pool.execute.mockResolvedValue([[{status:'ACTIVE',session_email_opt_in:0}]]);
 expect((await loadClientConsent(2545,453)).email).toBe(false);
 expect((await loadClientConsent(2545,453,1759)).email).toBe(true);
 expect((await loadClientConsent(2545,453,1785)).email).toBe(false);
});
it('does not restore a guardian’s explicit off choice when the client email setting is on',async()=>{
 pool.execute.mockResolvedValue([[{status:'ACTIVE',session_email_opt_in:1}]]);
 latestFamilyEmailSchedulingChoice.mockResolvedValue({email:false,guardianUserId:1759});
 expect((await loadClientConsent(2545,453,1759)).email).toBe(false);
});
