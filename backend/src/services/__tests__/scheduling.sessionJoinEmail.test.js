vi.mock('../../models/Agency.model.js',()=>({default:{findById:vi.fn(async id=>({id,slug:Number(id)===6?'nlu':'other'}))}}));
import {it,expect,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()},onTableWrite:vi.fn()}));
import {appointmentJoinEmail,appointmentGoogleConference} from '../appointmentJoinEmail.service.js';
import {buildScheduleNoticeMessage} from '../scheduleNoticeMessage.service.js';
import {guardianAppointmentJoin} from '../guardianVirtualJoin.js';
const appointment={id:1,agencyId:6,providerUserId:20,status:'scheduled',modality:'TELEHEALTH',businessType:'tutoring',videoRoomMode:'external',externalMeetingUrl:'https://video.example.test/session'};
const client={client_id:22,agency_id:6};
const context={url:path=>'https://tenant.example/'+path};
function fixture(){const db={execute:vi.fn(async()=>[[{id:9}]])},authorize=vi.fn(async()=>client),conference=vi.fn();return {db,authorize,conference,guestLink:vi.fn(async()=>null)};}
it('uses the same saved external destination in the reminder and the authorized portal join',async()=>{
 const d=fixture();const result=await appointmentJoinEmail({appointment,clientId:22,to:'guardian@example.test',context},d);
 expect(result.url).toBe(await guardianAppointmentJoin(appointment,client,d.db,{includeFutureDestination:true}));expect(result.text).toContain(appointment.externalMeetingUrl);expect(result.text).not.toContain('/tutoring-session/');expect(d.conference).not.toHaveBeenCalled();
});
it('omits room links and telephone credentials for contacts, disabled relationships, and limited service access',async()=>{
 for(const mode of ['contact','revoked','limited','billing']){
  const d=fixture();if(mode==='contact')d.db.execute.mockResolvedValue([[]]);
  if(mode==='revoked')d.authorize.mockRejectedValue(Object.assign(Error('Denied'),{status:403}));
  if(mode==='limited')d.authorize.mockResolvedValue({...client,portal_access:{limited:true}});
  if(mode==='billing')d.authorize.mockResolvedValue({...client,permissions_json:{billingOnly:true}});
  expect(await appointmentJoinEmail({appointment:{...appointment,includeGoogleDialIn:true},clientId:22,to:'other@example.test',context},d)).toBeNull();expect(d.conference).not.toHaveBeenCalled();
 }
});
it('includes verified phone instructions for the selected Google Meet only, never a stale calendar room for native tutoring',async()=>{
 const d=fixture();d.db.execute.mockImplementation(async sql=>sql.includes('private_meet_url')?[[{private_meet_url:'https://meet.google.com/abc-defg-hij'}]]:sql.includes('google_meet_link')?[[{google_meet_link:'https://meet.google.com/klm-nopq-rst'}]]:[[{id:9}]]);
 d.conference.mockResolvedValue({status:'available',phones:[{number:'+15555550100',pin:'123456789',telephoneUrl:'tel:+15555550100'}]});
 const native={...appointment,videoRoomMode:'unique_session',externalMeetingUrl:null,providerScheduleEventId:55,includeGoogleDialIn:true};
 const input={appointment:native,clientId:22,to:'guardian@example.test',context};
 const nativeResult=await appointmentJoinEmail(input,d);
 expect(nativeResult.url).toContain('/tutoring/appointment/1');expect(nativeResult.text).not.toContain('PIN');expect(d.conference).not.toHaveBeenCalled();
 const google={...native,videoRoomMode:'google_meet'};
 const result=await appointmentJoinEmail({...input,appointment:google},d);
 expect(result.url).toBe('https://meet.google.com/abc-defg-hij');expect(result.text).toContain('Google Meet PIN: 123456789');
 d.conference.mockResolvedValue({status:'not_verified',phones:[]});expect((await appointmentJoinEmail({...input,appointment:google},d)).text).not.toContain('PIN');
});
it('never includes joining details for canceled or in-person appointments',async()=>{
 for(const changed of [{status:'canceled_by_provider'},{modality:'IN_PERSON'}]){const d=fixture();expect(await appointmentJoinEmail({appointment:{...appointment,...changed},clientId:22,to:'guardian@example.test',context},d)).toBeNull();expect(d.db.execute).not.toHaveBeenCalled();}
});
it('uses an actual attached counseling room for native client sessions',async()=>{
 const db={execute:vi.fn(async()=>[[{guest_invite_token:'synthetic-room-token'}]])};
 const native={...appointment,agencyId:2,businessType:'mental_health',videoRoomMode:'unique_session',externalMeetingUrl:null};
 expect(await guardianAppointmentJoin(native,client,db)).toBe('/counseling/invite/synthetic-room-token');
 expect(await guardianAppointmentJoin({...native,status:'canceled_by_provider'},client,db)).toBeNull();
 expect(db.execute).toHaveBeenCalledTimes(1);
});

it('keeps an NLU QA booked family join link on its agency path',async()=>{
 const d=fixture();
 const destination='/tutoring/appointment/422?clientId=22&serviceId=1038';
 d.join=vi.fn(async()=>destination);
 const qa={...appointment,id:422,agencyId:453};
 const tenantContext={...context,tenant:{id:453,slug:'nlu-qa-demo',feature_flags:{qaSandbox:{syntheticOnly:true,program:'tutoring'}}}};
 const result=await appointmentJoinEmail({appointment:qa,clientId:22,to:'guardian@example.test',context:tenantContext},d);
 expect(result.url).toBe('https://app.nextleveluplcc.com/nlu-qa-demo'+destination);
});

it('resolves a queued SMS recipient by the exact guardian identity rather than a shared delivery inbox',async()=>{
 const d=fixture();d.join=vi.fn(async()=>'/tutoring/appointment/422?clientId=22');
 d.guestLink=vi.fn(async()=> 'https://app.nextleveluplcc.com/nlu-qa-demo/tutoring/invite#synthetic');
 const qa={...appointment,id:422,agencyId:453};
 const result=await appointmentJoinEmail({appointment:qa,clientId:22,recipientUserId:1759,context:{...context,tenant:{id:453,slug:'nlu-qa-demo'}}},d);
 expect(d.db.execute.mock.calls[0][0]).toContain('WHERE u.id=?');
 expect(d.db.execute.mock.calls[0][1]).toEqual([22,422,1759]);
 expect(d.guestLink).toHaveBeenCalledWith(qa,22,9,d.db);
 expect(result.url).toContain('/tutoring/invite#');
});

it('delivers a private Meet URL only to an authorized recipient and never falls back to an in-app room', async () => {
 const d=fixture();
 const meet='https://meet.google.com/abc-defg-hij';
 const google={...appointment,businessType:'mental_health',videoRoomMode:'google_meet',providerScheduleEventId:55};
 d.db.execute.mockImplementation(async sql=>sql.includes('private_meet_url') ? [[{private_meet_url:meet}]] : [[{id:9}]]);
 expect((await appointmentJoinEmail({appointment:google,clientId:22,to:'guardian@example.test',context},d)).url).toBe(meet);
 expect(d.conference).toHaveBeenCalledWith(google);
 expect(d.db.execute.mock.calls.find(([sql])=>sql.includes('private_meet_url'))[1]).toEqual([google.id,google.agencyId,google.providerUserId]);
 d.db.execute.mockClear();
 d.authorize.mockResolvedValue({...client,permissions_json:{billingOnly:true}});
 expect(await appointmentJoinEmail({appointment:google,clientId:22,to:'other@example.test',context},d)).toBeNull();
 expect(d.db.execute.mock.calls.some(([sql])=>sql.includes('private_meet_url'))).toBe(false);
 expect(await guardianAppointmentJoin(google,client,d.db)).toBeNull();
 expect(d.db.execute.mock.calls.some(([sql])=>sql.includes('counseling_sessions'))).toBe(false);
});

it('uses the same private Meet destination in tutoring emails and the family portal without a native invitation fallback',async()=>{
 const d=fixture(),meet='https://meet.google.com/abc-defg-hij';
 const google={...appointment,videoRoomMode:'google_meet',externalMeetingUrl:null};
 d.db.execute.mockImplementation(async sql=>sql.includes('private_meet_url')?[[{private_meet_url:meet}]]:[[{id:9}]]);
 const message=await appointmentJoinEmail({appointment:google,clientId:22,to:'guardian@example.test',context},d);
 expect(message).toMatchObject({url:meet,label:'Join tutoring session'});
 expect(await guardianAppointmentJoin({...google,googleMeetLink:meet},client,d.db,{includeFutureDestination:true})).toBe(meet);
 expect(d.guestLink).not.toHaveBeenCalled();
 expect(message.html).not.toContain('tutoring/invite');
});

it('preserves another agency’s system-created Google calendar join and phone instructions',async()=>{
 const d=fixture(),google='https://meet.google.com/klm-nopq-rst';
 d.db.execute.mockImplementation(async sql=>sql.includes('google_meet_link')?[[{google_meet_link:google}]]:[[{id:9}]]);
 d.conference.mockResolvedValue({status:'available',phones:[{number:'+15555550100',pin:'123456789',telephoneUrl:'tel:+15555550100'}]});
 const a={...appointment,agencyId:2,videoRoomMode:'unique_session',externalMeetingUrl:null,providerScheduleEventId:55,includeGoogleDialIn:true};
 const result=await appointmentJoinEmail({appointment:a,clientId:22,to:'guardian@example.test',context},d);
 expect(result.url).toBe(google);expect(result.text).toContain('Google Meet PIN: 123456789');
 expect(d.guestLink).not.toHaveBeenCalled();
});

it('renders the authorized Join online appointment as a button in a moved appointment email', async () => {
 const d = fixture();
 const moved = {...appointment,businessType:'consulting',startAt:'2026-11-30 19:00:00',endAt:'2026-11-30 20:00:00'};
 d.join = vi.fn(async () => 'https://video.example.test/session?from=email&view=family');
 const join = await appointmentJoinEmail({appointment:moved,clientId:22,to:'guardian@example.test',context},d);
 const payload = {eventType:'moved',originalStartAt:'2026-11-30 18:00:00',facts:{}};
 const message = buildScheduleNoticeMessage([{appointment:moved,payload,actionHtml:join.html,actionText:join.text}],'https://tenant.example/appointments');
 expect(message.subject).toBe('Your appointment has moved');
 expect(message.html).toMatch(/data-appointment-join="true" href="https:\/\/video\.example\.test\/session\?from=email&amp;view=family"[^>]*background:#16457c[^>]*>Join online appointment<\/a>/);
 expect(message.text).toContain('https://video.example.test/session?from=email&view=family');
});

it('uses the clinical family host for a relative authorized joining destination',async()=>{
 const d=fixture();d.join=vi.fn(async()=>'/guardian/appointments/1/join?clientId=22&agencyId=6');
 const scoped={clinical:true,url:path=>'https://auricwell.com/itsco/'+path};
 const result=await appointmentJoinEmail({appointment,clientId:22,to:'guardian@example.test',context:scoped},d);
 expect(result.url).toBe('https://auricwell.com/itsco/guardian/appointments/1/join?clientId=22&agencyId=6');expect(result.html).toContain('data-appointment-join="true"');expect(result.html).not.toContain('app.itsco.health');
});


it('gives an authorized email recipient a portal appointment link when Meet is still being prepared', async () => {
 const d = fixture();
 const google = { ...appointment, videoRoomMode: 'google_meet' };
 d.db.execute.mockImplementation(async sql => sql.includes('private_meet_url') ? [[]] : [[{ id: 9 }]]);
 d.prepareMeet = vi.fn().mockRejectedValue(new Error('Calendar temporarily unavailable'));
 const input = { appointment: google, clientId: 22, recipientUserId: 9, to: 'guardian@example.test', context };
 const result = await appointmentJoinEmail(input, d);
 expect(result).toMatchObject({ label: 'Open appointment in AuricWell', url: 'https://tenant.example/guardian?panel=appointments&clientId=22&appointmentId=1' });
 expect(d.db.execute.mock.calls[0][0]).toContain('u.id=? AND LOWER(u.email)=LOWER(?)');
 expect(d.db.execute.mock.calls[0][1]).toEqual([22, 1, 9, 'guardian@example.test']);
 expect(result.text).toContain('latest join information');
 expect(d.conference).not.toHaveBeenCalled();

 d.db.execute.mockResolvedValueOnce([[]]);
 expect(await appointmentJoinEmail({ ...input, to: 'unrelated@example.test' }, d)).toBeNull();
 d.authorize.mockResolvedValueOnce({ ...client, permissions_json: { canViewAppointments: false } });
 expect(await appointmentJoinEmail(input, d)).toBeNull();
});
