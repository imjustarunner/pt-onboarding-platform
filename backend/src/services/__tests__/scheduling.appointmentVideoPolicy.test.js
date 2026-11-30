import { expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: {} }));
import { assertNluVideoSelection, appointmentVideoRoomMode } from '../../utils/appointmentVideoPolicy.js';
import { appointmentCalendarFallbacks } from '../appointmentCalendarFallback.service.js';

it.each(['mental_health', 'healthcare', null])('uses a distinct appointment room for virtual %s sessions even with a legacy personal-room choice', businessType => {
  expect(appointmentVideoRoomMode({ modality: 'TELEHEALTH', businessType, videoRoomMode: 'my_room' })).toBe('unique_session');
});
it('keeps the separate tutoring room policy scoped to learning appointments', () => {
  expect(appointmentVideoRoomMode({ modality: 'VIRTUAL', businessType: 'tutoring', videoRoomMode: 'my_room' })).toBe('my_room');
});
it.each(['learning','tutoring'])('preserves the explicit Google Meet choice for virtual %s and keeps Learning Hub as the default', businessType => {
 expect(appointmentVideoRoomMode({modality:'TELEHEALTH',businessType,videoRoomMode:'google_meet',nluVideoChoice:true})).toBe('google_meet');
 expect(appointmentVideoRoomMode({modality:'VIRTUAL',businessType})).toBe('unique_session');
 expect(appointmentVideoRoomMode({modality:'IN_PERSON',businessType,videoRoomMode:'google_meet',nluVideoChoice:true})).toBe('unique_session');
 expect(appointmentVideoRoomMode({modality:'TELEHEALTH',businessType,videoRoomMode:'none'})).toBe('none');
});
it('shows a saved appointment whose calendar facet did not save, using its canonical appointment ID and UTC time', async () => {
  const db = { execute: vi.fn().mockResolvedValue([[{ id: 18141, agency_id: 2, provider_user_id: 501, status: 'scheduled', modality: 'TELEHEALTH',
    start_at: '2026-11-20 00:00:00', end_at: '2026-11-20 01:00:00', source_timezone: 'America/Denver', client_id: 8, clinical_session_id: 77 }]]) };
  const events = await appointmentCalendarFallbacks({ providerId: 501, agencyId: 2, windowStart: '2026-11-16 00:00:00', windowEnd: '2026-11-23 00:00:00', canEdit: true }, db);
  expect(events).toMatchObject([{ id: -18141, appointmentId: 18141, providerId: 501, clinicalSessionId: 77, clientId: 8, startAt: '2026-11-20T00:00:00.000Z', canReschedule: true }]);
  expect(db.execute).toHaveBeenCalledWith(expect.stringContaining('a.start_at<? AND a.end_at>?'), [501, 0, 2, '2026-11-23 00:00:00', '2026-11-16 00:00:00']);
});
it('preserves read-only access on the fallback entry and keeps the query inside the requested provider and window', async () => {
  const db = { execute: vi.fn().mockResolvedValue([[{ id: 3, start_at: '2026-11-20 00:00:00', end_at: '2026-11-20 01:00:00', status: 'completed' }]]) };
  const events = await appointmentCalendarFallbacks({ providerId: 7, agencyId: 2, allAgencies: true, windowStart: 'start', windowEnd: 'end' }, db);
  expect(events[0]).toMatchObject({ canEdit: false, canReschedule: false });
  expect(db.execute.mock.calls[0][1]).toEqual([7, 1, 2, 'end', 'start']);
});

it('retains an authorized external meeting choice for learning while requiring office rooms for counseling',()=>{
 expect(appointmentVideoRoomMode({modality:'TELEHEALTH',businessType:'tutoring',videoRoomMode:'external'})).toBe('external');
 expect(appointmentVideoRoomMode({modality:'TELEHEALTH',businessType:'mental_health',videoRoomMode:'external'})).toBe('unique_session');
});

it('keeps archived appointments hidden even when their calendar facet is missing',async()=>{
 const db={execute:vi.fn(async sql=>sql.includes('FROM appointments a')
  ? [[{id:3,status:'scheduled',start_at:'2026-11-20 00:00:00',end_at:'2026-11-20 01:00:00'}]]
  : [[{resource_type:'appointment',resource_id:3,archive_id:14,archived_at:'2026-11-18 00:00:00'}]])};
 expect(await appointmentCalendarFallbacks({providerId:7,agencyId:2,windowStart:'start',windowEnd:'end'},db)).toEqual([]);
});

it('applies the same clinical video policy when the caller omits or supplies a different transport', () => {
 for (const videoRoomMode of [undefined, 'unique_session', 'external', 'my_room', 'none']) {
  expect(appointmentVideoRoomMode({modality:'TELEHEALTH',businessType:'mental_health',videoRoomMode,clinicalBooking:true}))
    .toBe('google_meet');
 }
 expect(appointmentVideoRoomMode({modality:'IN_PERSON',businessType:'mental_health',videoRoomMode:'none',clinicalBooking:true}))
   .toBe('none');
});

it('does not offer the NLU transport policy to another tutoring agency',()=>{expect(appointmentVideoRoomMode({modality:'TELEHEALTH',businessType:'tutoring',videoRoomMode:'google_meet'})).toBe('unique_session');});

it('separates the NLU session interface from a clinical or other selected code',()=>{
 expect(appointmentVideoRoomMode({modality:'TELEHEALTH',businessType:'mental_health',clinicalBooking:true,nluVideoChoice:true,videoRoomMode:'unique_session'})).toBe('unique_session');
 expect(appointmentVideoRoomMode({modality:'TELEHEALTH',businessType:'mental_health',clinicalBooking:true,nluVideoChoice:true,videoRoomMode:'google_meet'})).toBe('google_meet');
 expect(appointmentVideoRoomMode({modality:'TELEHEALTH',businessType:'mental_health',clinicalBooking:true,nluVideoChoice:true})).toBe('google_meet');
});

it('requires one of the two supported meeting formats for future NLU video bookings',()=>{
 const future = {nluVideoChoice:true,modality:'VIRTUAL',endAt:new Date(Date.now()+3600000)};
 for(const videoRoomMode of ['external','my_room','none']){
   expect(()=>assertNluVideoSelection({...future,videoRoomMode})).toThrow('Choose Learning Hub or Google Meet');
 }
 for(const args of [{videoRoomMode:'unique_session'}, {videoRoomMode:'google_meet'}, {audioOnly:true,videoRoomMode:'none'}, {nluVideoChoice:false,videoRoomMode:'external'}, {modality:'IN_PERSON',videoRoomMode:'none'}, {endAt:new Date(0),videoRoomMode:'none'}]){
   expect(()=>assertNluVideoSelection({...future,...args})).not.toThrow();
 }
});
