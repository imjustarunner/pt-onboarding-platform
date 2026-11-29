vi.mock('../scheduleCalendarPolicy.service.js',()=>({googleScheduleAllowedForEmail:vi.fn(async()=>true),GOOGLE_SCHEDULE_DISABLED:{skipped:true}}));
import {beforeEach,describe,it,expect,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()}}));
vi.mock('../googleMeetTranscript.service.js',()=>({ensureMeetAutoTranscriptionEnabled:vi.fn()}));
import GoogleCalendarService from '../googleCalendar.service.js';
const insert=vi.fn(),patch=vi.fn(),get=vi.fn();
beforeEach(()=>{
  vi.restoreAllMocks();insert.mockReset().mockResolvedValue({data:{id:'event'}});patch.mockReset().mockResolvedValue({data:{id:'event'}});get.mockReset().mockResolvedValue({data:{description:'Hiring interview.'}});
  vi.spyOn(GoogleCalendarService,'isConfigured').mockReturnValue(true);
  vi.spyOn(GoogleCalendarService,'buildCalendarClientForSubject').mockReturnValue({events:{insert,patch,get}});
});
describe('app-owned meeting notifications',()=>{
  it('retries a stable recurring insert as a patch instead of creating duplicates',async()=>{
    insert.mockRejectedValueOnce({code:409});
    const result=await GoogleCalendarService.upsertProviderPrimaryCalendarEvent({subjectEmail:'host@example.com',stableInsertId:'reca1d0',summary:'Supervision',startAt:'2027-10-01 10:00:00',endAt:'2027-10-01 11:00:00',sendUpdates:'none',disableReminders:true});
    expect(result).toMatchObject({ok:true,googleEventId:'reca1d0'});
    expect(insert).toHaveBeenCalledOnce();expect(insert.mock.calls[0][0].requestBody.id).toBe('reca1d0');
    expect(patch.mock.calls[0][0]).toMatchObject({eventId:'reca1d0',sendUpdates:'none'});
  });
  it.each(['TEAM_MEETING','HUDDLE'])('never sends a Google guest invitation for %s',async kind=>{
    await GoogleCalendarService.createProviderScheduleEvent({subjectEmail:'host@example.com',startAt:'2026-09-28T16:00:00',endAt:'2026-09-28T17:00:00',summary:'Leadership',kind,attendeeEmails:['invitee@example.com'],sendUpdates:'all'});
    expect(insert).toHaveBeenCalledOnce();
    const args=insert.mock.calls[0][0];expect(args.sendUpdates).toBe('none');expect(args.requestBody.attendees).toBeUndefined();expect(args.requestBody.reminders).toEqual({useDefault:false,overrides:[]});
  });
  it('adds interview guests only when the saved invite is patched',async()=>{
    await GoogleCalendarService.appendToEventDescription({subjectEmail:'host@primary.com',googleEventId:'event',appendText:'Join interview:\nhttps://tenant.example/join',sendUpdates:'all',attendeeDetails:[{email:'host@primary.com',displayName:'Host'},{email:'applicant@example.org',displayName:'Applicant Name'}]});
    expect(patch.mock.calls[0][0]).toMatchObject({sendUpdates:'all',requestBody:{attendees:[{email:'applicant@example.org',displayName:'Applicant Name'}],description:expect.stringContaining('Join interview:')}});
    patch.mockClear();
    await GoogleCalendarService.appendToEventDescription({subjectEmail:'host@primary.com',googleEventId:'event',appendText:'Join interview:\nhttps://tenant.example/join',sendUpdates:'none'});
    expect(patch.mock.calls[0][0].requestBody.attendees).toBeUndefined();
    expect(patch.mock.calls[0][0].sendUpdates).toBe('none');
  });
  it('includes named tenant guests when an interview explicitly requests calendar invitations',async()=>{
    await GoogleCalendarService.createProviderScheduleEvent({subjectEmail:'host@primary.com',startAt:'2026-09-28T16:00:00',endAt:'2026-09-28T17:00:00',summary:'Interview',kind:'TEAM_MEETING',inviteGoogleGuests:true,attendeeDetails:[{email:'haley@itsco.health',displayName:'Haley Inyart'},{email:'applicant@example.org',displayName:'Applicant Name'}],sendUpdates:'all'});
    expect(insert.mock.calls[0][0]).toMatchObject({sendUpdates:'all',requestBody:{attendees:[{email:'haley@itsco.health',displayName:'Haley Inyart'},{email:'applicant@example.org',displayName:'Applicant Name'}]}});
  });
  it('does not change unrelated personal calendar invitation behavior',async()=>{
    await GoogleCalendarService.createProviderScheduleEvent({subjectEmail:'host@example.com',startAt:'2026-09-28T16:00:00',endAt:'2026-09-28T17:00:00',summary:'Personal',kind:'PERSONAL_EVENT',attendeeEmails:['invitee@example.com']});
    expect(insert.mock.calls[0][0].sendUpdates).toBe('all');expect(insert.mock.calls[0][0].requestBody.attendees).toHaveLength(1);
  });
  it('retains app join links while updating a calendar copy silently',async()=>{
    await GoogleCalendarService.upsertProviderPrimaryCalendarEvent({subjectEmail:'host@example.com',existingGoogleEventId:'event',summary:'Leadership',description:'Join with app: https://tenant.example/join/team-meeting/p',startAt:'2026-09-28T16:00:00',endAt:'2026-09-28T17:00:00',sendUpdates:'none',disableReminders:true});
    expect(patch.mock.calls[0][0]).toMatchObject({sendUpdates:'none',requestBody:{description:expect.stringContaining('/join/team-meeting/'),reminders:{useDefault:false,overrides:[]}}});
  });
  it('supervision copies do not add Google guests or erase existing guest lists on patch',async()=>{
    await GoogleCalendarService.upsertSupervisionSession({supervisionSessionId:1,hostEmail:'host@example.com',attendeeEmail:'invitee@example.com',startAt:'2026-09-28 22:00:00',endAt:'2026-09-28 23:00:00',summary:'Supervision',appJoinUrl:'https://tenant.example/join/supervision/p',existingGoogleEventId:'event'});
    expect(patch.mock.calls[0][0].sendUpdates).toBe('none');expect(patch.mock.calls[0][0].requestBody.attendees).toBeUndefined();expect(patch.mock.calls[0][0].requestBody.description).toContain('/join/supervision/p');
  });
});

describe('calendar recovery for saved appointments', () => {
  const htmlLink = 'https://calendar.google.com/calendar/event?eid=test';
  const recovery = {
    subjectEmail: 'host@example.com', existingGoogleEventId: 'old-event', stableInsertId: 'clientff',
    summary: 'Client session', privateClientEvent: true, recoverMissing: true,
    startAt: new Date('2027-10-01T16:00:00Z'), endAt: new Date('2027-10-01T17:00:00Z')
  };

  it('uses the existing copy without writing to Google', async () => {
    const getLinked = vi.spyOn(GoogleCalendarService, 'getEvent').mockResolvedValue({
      ok: true, event: { status: 'confirmed', startAt: recovery.startAt, endAt: recovery.endAt, htmlLink }
    });
    const result = await GoogleCalendarService.upsertProviderPrimaryCalendarEvent(recovery);
    expect(getLinked).toHaveBeenCalledWith({ subjectEmail: recovery.subjectEmail, eventId: 'old-event' });
    expect(result).toMatchObject({ ok: true, existing: true, htmlLink });
    expect(insert).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
  });

  it('recreates a missing private copy with a stable ID and reuses it on retry without sending guest updates', async () => {
    const getLinked = vi.spyOn(GoogleCalendarService, 'getEvent').mockResolvedValueOnce({ ok: false, reason: 'event_not_found' });
    insert.mockResolvedValueOnce({ data: { id: 'restored', htmlLink } });
    await expect(GoogleCalendarService.upsertProviderPrimaryCalendarEvent(recovery)).resolves.toMatchObject({
      ok: true, googleEventId: 'restored', htmlLink
    });
    const args = insert.mock.calls[0][0];
    expect(args).toMatchObject({ sendUpdates: 'none', requestBody: { summary: 'Client session', attendees: [], visibility: 'private' } });
    expect(args.requestBody.id).toMatch(/^clientffd[a-f0-9]{20}$/);
    getLinked.mockResolvedValueOnce({ ok: false, reason: 'event_not_found' }).mockResolvedValueOnce({
      ok: true, event: { status: 'confirmed', startAt: recovery.startAt, endAt: recovery.endAt, htmlLink }
    });
    insert.mockRejectedValueOnce({ code: 409 });
    await expect(GoogleCalendarService.upsertProviderPrimaryCalendarEvent(recovery)).resolves.toMatchObject({
      ok: true, googleEventId: args.requestBody.id, htmlLink
    });
    expect(insert.mock.calls[1][0].requestBody.id).toBe(args.requestBody.id);
    expect(patch).not.toHaveBeenCalled();
  });

  it('avoids insertion when verification fails or Google has a different time', async () => {
    vi.spyOn(GoogleCalendarService, 'getEvent')
      .mockResolvedValueOnce({ ok: false, reason: 'google_api_error' })
      .mockResolvedValueOnce({ ok: true, event: { status: 'confirmed', startAt: '2027-10-01T15:00:00Z', endAt: recovery.endAt } });
    await expect(GoogleCalendarService.upsertProviderPrimaryCalendarEvent(recovery)).resolves.toMatchObject({ reason: 'google_api_error' });
    await expect(GoogleCalendarService.upsertProviderPrimaryCalendarEvent(recovery)).resolves.toMatchObject({ reason: 'google_calendar_time_mismatch' });
    expect(insert).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
  });
});
