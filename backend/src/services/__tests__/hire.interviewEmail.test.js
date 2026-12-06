import {interviewCalendarJoinUrl,interviewCalendarReference} from '../../utils/interviewCalendarLink.js';
vi.mock('../meetingRecipientIdentity.service.js',()=>({resolveMeetingRecipient:async({user})=>({email:user.email,displayName:[user.first_name,user.last_name].filter(Boolean).join(' '),calendarAccountEmail:user.email})}));
import { describe, it, expect, vi, beforeEach } from 'vitest';
const m = vi.hoisted(() => ({ sender: vi.fn(), send: vi.fn(), wrap: vi.fn(), agency: vi.fn(), execute:vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: { execute: m.execute } }));
vi.mock('../../models/Agency.model.js', () => ({ default: { findById: m.agency } }));
vi.mock('../../models/IntakeSubmission.model.js', () => ({ default: {} }));
vi.mock('../../models/IntakeLink.model.js', () => ({ default: {} }));
vi.mock('../../models/HiringJobDescription.model.js', () => ({ default: {} }));
vi.mock('../storage.service.js', () => ({ default: {} }));
vi.mock('../hiringInterviewSender.service.js', () => ({ resolveInterviewSender: m.sender }));
vi.mock('../tenantEmailChrome.service.js', () => ({ wrapOutboundHtmlWithTenantChrome: m.wrap }));
vi.mock('../unifiedEmail/unifiedEmailSender.service.js', () => ({ sendEmailFromIdentity: m.send }));
vi.mock('../publicJobDescription.service.js', () => ({ buildJobDescriptionAttachmentForEmail: async () => null, buildPublicJobDescriptionUrl: () => '', peopleOperationsFromDisplayName: a => `${a.name} People Operations` }));
import { sendHiringInterviewInviteEmail, prepareHiringInterviewInviteEmail } from '../hiringInterviewInviteEmail.service.js';
const args = { agencyId: 4, candidate: { id: 30, email: 'candidate@example.org', first_name: 'A & B' }, title: 'Interview invitation', whenLabel: 'October 2, 1 pm MDT', publicJoinUrl: 'https://plotlinepo.com/interview/tenant/video/guest', interviewerRows: [{ first_name: 'Elena', last_name: 'Cruz' }, { first_name: 'Alex', last_name: 'Rivera' }] };
beforeEach(() => { vi.clearAllMocks();m.execute.mockResolvedValue([[]]); m.agency.mockResolvedValue({ name: 'Tenant' }); m.sender.mockResolvedValue({ id: 7, from_email: 'po@tenant.org', reply_to: 'unrelated@tenant.org' }); m.wrap.mockImplementation(async ({ html }) => `<header>Tenant header</header>${html}<footer>Tenant footer</footer>`); m.send.mockResolvedValue({ id: 'provider-message' }); });
describe('branded interview invitation', () => {
  it('includes local 12-hour time and working calendar links with the candidate join link', async () => {
    await sendHiringInterviewInviteEmail({ ...args, startsAt: '2026-09-19 21:00:00', endsAt: '2026-09-19 22:00:00', timezone: 'America/Denver', interviewId: 9, eventId: 240 });
    const email = m.send.mock.calls[0][0];
    expect(email.html).toContain('3:00 PM MDT');
    expect(email.html).toContain('Thank you for your interest in Tenant');
    expect(email.html).toContain('calendar.google.com/calendar/render');
    expect(email.html).toContain('outlook.live.com');
    expect(email.html).toContain(`https://plotlinepo.com/api/team-meetings/${interviewCalendarReference(240)}/calendar.ics`);
    expect(email.html).toContain('Do not share or forward');
    expect(email.html).toContain('No account or sign-in is needed');
    expect(email.text).toContain('No account or sign-in is needed');
    const calendar = email.attachments.find(a => a.filename === 'interview.ics');
    const ics = Buffer.from(calendar.contentBase64, 'base64').toString().replace(/\r\n /g,'');
    expect(ics).toContain('DTSTART:20260919T210000Z');
    expect(ics).toContain(`URL:${interviewCalendarJoinUrl(args.publicJoinUrl,240)}`);
    expect(ics).not.toContain(args.publicJoinUrl);
  });
  it('previews sender, branding, and all interviewers without sending', async () => { const preview = await sendHiringInterviewInviteEmail({ ...args, preview: true }); expect(preview.from).toBe('po@tenant.org'); expect(preview.html).toContain('Tenant header'); expect(preview.html).toContain('Tenant footer'); expect(preview.html).toContain('Elena Cruz'); expect(preview.html).toContain('Alex Rivera'); expect(preview.html).toContain('A &amp; B'); expect(m.send).not.toHaveBeenCalled(); });
  it('uses PO From and Reply-To with the normal signature and tenant branding pipeline', async () => { await sendHiringInterviewInviteEmail(args); expect(m.send.mock.calls[0][0]).toMatchObject({ senderIdentityId: 7, replyToOverride: 'po@tenant.org', fromDisplayNameOverride: 'Tenant People Operations', templateType: 'hiring_interview_invite' }); expect(m.send.mock.calls[0][0].html).toContain('Join Interview'); expect(m.send.mock.calls[0][0].html).not.toContain('<header>'); });
  it('does not fall back to a platform sender if PO is unavailable', async () => { m.sender.mockRejectedValue(new Error('Configure PO')); await expect(sendHiringInterviewInviteEmail(args)).rejects.toThrow('Configure PO'); expect(m.send).not.toHaveBeenCalled(); });
  it('prepares the exact candidate body for a review copy without sending or changing the recipient', async () => {
    const options = { ...args, jobTitle: 'Mental Health Provider <Denver>', interviewerRows: [{ first_name: 'Haley', last_name: 'Inyart', email: 'haley@tenant.org' }] };
    const prepared = await prepareHiringInterviewInviteEmail(options);
    expect(m.send).not.toHaveBeenCalled();
    expect(prepared.to).toBe(args.candidate.email);
    expect(prepared.html).toContain('Mental Health Provider &lt;Denver&gt;');
    expect(prepared.html).toContain('mailto:haley@tenant.org');
    expect(prepared.html).toContain(`href="${args.publicJoinUrl}"`);
    expect(prepared.html).not.toContain('Sign in with your invited account');
    await sendHiringInterviewInviteEmail(options);
    expect(m.send.mock.calls[0][0].html).toBe(prepared.html);
  });

});

it.each(['accepted','declined'])('honors the candidate’s %s response',async rsvp=>{m.execute.mockResolvedValue([[{provider_schedule_event_id:240,rsvp}]]);await sendHiringInterviewInviteEmail({...args,interviewId:9});if(rsvp==='declined')expect(m.send).not.toHaveBeenCalled();else expect(m.send.mock.calls[0][0].html).not.toContain('rsvp=1');});
