import {beforeEach,it,expect,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()},onTableWrite:vi.fn()}));
import {googleMeetingConference,currentGoogleConference,googleDialInContent} from '../googleMeetingConference.service.js';
import {optionalGoogleMeetingDialIn} from '../googleMeetingDialIn.service.js';
const spaces = vi.hoisted(() => ({ create: vi.fn(), get: vi.fn(), patch: vi.fn() }));
vi.mock('../../utils/googleApis.js', () => ({ google: { meet: () => ({ spaces }) } }));
vi.mock('../googleWorkspaceAuth.service.js', () => ({ buildImpersonatedJwtClient: async () => ({}) }));
import { allowGoogleSessionGuests, createGoogleSession } from '../auricwell/sessionTransports.js';
const raw={conferenceData:{entryPoints:[{entryPointType:'video',uri:'https://meet.google.com/abc-defg-hij'},{entryPointType:'phone',uri:'tel:+1-555-555-0100',pin:'123 456 789',label:'US'}]}};
it('keeps only Google-provided phone details attached to a valid Google Meet conference',()=>{
 const info=googleMeetingConference(raw);expect(info.phones[0]).toMatchObject({number:'+1-555-555-0100',pin:'123456789'});
 expect(googleDialInContent({...info,status:'available'}).html).toContain('Google Meet PIN');
 expect(googleDialInContent({...info,status:'not_verified'})).toBeNull();
 expect(googleMeetingConference({conferenceData:{entryPoints:[raw.conferenceData.entryPoints[1]]}}).phones).toEqual([]);
 expect(googleMeetingConference({hangoutLink:'javascript:alert(1)',conferenceData:{entryPoints:[raw.conferenceData.entryPoints[1]]}}).phones).toEqual([]);
});
it('reports availability from the current event without changing Google settings or creating conferences',async()=>{
 const event=vi.fn(async()=>({ok:true,event:{status:'confirmed',startAt:'2030-01-01T18:00:00Z',endAt:'2030-01-01T19:00:00Z',googleConference:googleMeetingConference(raw)}}));
 const input={providerUserId:20,eventId:'g-event',startAt:'2030-01-01 18:00:00',endAt:'2030-01-01 19:00:00',meetLink:'https://meet.google.com/abc-defg-hij'};
 const d={user:async()=>({email:'synthetic@example.test'}),event};
 expect((await currentGoogleConference(input,d)).status).toBe('available');
 expect(event).toHaveBeenCalledWith({subjectEmail:'synthetic@example.test',eventId:'g-event'});
 expect((await currentGoogleConference({...input,startAt:'2030-01-01 20:00:00'},d)).status).toBe('not_verified');
 event.mockResolvedValue({ok:true,event:{status:'cancelled'}});expect((await currentGoogleConference(input,d)).status).toBe('not_available');
 event.mockResolvedValue({ok:false});expect((await currentGoogleConference(input,d)).status).toBe('not_verified');
});
it('includes Google phone details only for an opted-in Google meeting and an invited recipient',async()=>{
 const event={id:1,agency_id:6,provider_id:20,google_event_id:'google-id',google_meet_link:raw.conferenceData.entryPoints[0].uri,platform_video_link:0,meeting_settings_json:{includeGoogleDialIn:true}};
 const db={execute:vi.fn(async()=>[[{id:1}]])},conference=vi.fn(async()=>({...googleMeetingConference(raw),status:'available'})),authorize=vi.fn(async()=>true);
 expect((await optionalGoogleMeetingDialIn(event,9,{db,conference,authorize})).provider).toBe('google_meet');
 authorize.mockResolvedValueOnce(false);expect(await optionalGoogleMeetingDialIn(event,9,{db,conference,authorize})).toBeNull();
 db.execute.mockResolvedValue([[]]);expect(await optionalGoogleMeetingDialIn(event,99,{db,conference,authorize})).toBeNull();
 conference.mockClear();
 expect(await optionalGoogleMeetingDialIn({...event,platform_video_link:1},9,{db,conference,authorize})).toBeNull();
 expect(await optionalGoogleMeetingDialIn({...event,meeting_settings_json:{}},9,{db,conference,authorize})).toBeNull();
 expect(conference).not.toHaveBeenCalled();
});

it('creates one appointment space with open guest entry and automatic artifacts disabled', async () => {
 const url = raw.conferenceData.entryPoints[0].uri;
 spaces.create.mockResolvedValue({ data: { meetingUri: url, name: 'spaces/abc', config:{ accessType:'OPEN' } } });
 await expect(createGoogleSession('provider@example.test',{privateAccess:true,guestAccess:true})).resolves.toMatchObject({url});
 expect(spaces.create.mock.calls.at(-1)[1]).toEqual({timeout:20000,retry:false});
 expect(spaces.create.mock.calls.at(-1)[0].requestBody.config).toMatchObject({
  accessType:'OPEN', moderation:'ON',
  artifactConfig:{recordingConfig:{autoRecordingGeneration:'OFF'},transcriptionConfig:{autoTranscriptionGeneration:'OFF'}}
 });
});

it('opens an existing appointment space only if Google confirms the stored Meet link', async () => {
 const expectedLink = raw.conferenceData.entryPoints[0].uri;
 const request = {organizer:'provider@example.test', meetingCode:'abc-defg-hij', expectedLink};
 spaces.get.mockResolvedValue({data:{meetingUri:expectedLink,name:'spaces/abc',config:{accessType:'RESTRICTED'}}});
 spaces.patch.mockResolvedValue({data:{config:{accessType:'OPEN'}}});
 await expect(allowGoogleSessionGuests(request)).resolves.toBeUndefined();
 expect(spaces.patch).toHaveBeenCalledWith(expect.objectContaining({name:'spaces/abc',updateMask:'config.accessType'}),expect.anything());
 spaces.patch.mockClear();
 await expect(allowGoogleSessionGuests({...request,expectedLink:'https://meet.google.com/xyz-abcd-efg'})).rejects.toHaveProperty('status',503);
 expect(spaces.patch).not.toHaveBeenCalled();
});
