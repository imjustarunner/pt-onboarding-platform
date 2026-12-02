import {beforeEach,describe,it,expect,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{}}));
import {createAppointmentVirtualRooms,doxyRoomUrl,virtualRoomScope} from '../appointmentVirtualRoom.service.js';
const now=new Date('2026-11-30T10:00:00Z');
const appointment={id:1,agencyId:2,providerUserId:7,videoRoomMode:'google_meet',status:'scheduled',startAt:'2026-12-01 16:00:00'};
const scope=a=>({agencyId:a.agencyId,providerId:a.providerUserId,clientId:a.clientId||11,seriesKey:a.seriesKey||'series-a',recurring:true});
let rows,db,service;
beforeEach(()=>{
 rows=[];
 db={release:vi.fn(),getConnection:vi.fn(async()=>db),execute:vi.fn(async(sql,args)=>{
  if(sql.startsWith('SELECT GET_LOCK'))return [[{acquired:1}]];
  if(sql.startsWith('SELECT RELEASE'))return [[{released:1}]];
  const matches=r=>r.agency_id===args[0]&&r.provider_user_id===args[1]&&r.client_id===args[2]&&r.series_key===args[3];
  if(sql.startsWith('SELECT * FROM appointment_virtual_rooms'))return [rows.filter(r=>matches(r)&&(args.length===4||+r.effective_from<=+args[4])).sort((a,b)=>b.revision-a.revision).slice(0,1)];
  if(sql.startsWith('SELECT revision'))return [rows.filter(matches).sort((a,b)=>b.revision-a.revision).slice(0,1)];
  if(sql.startsWith('INSERT')){const [agency_id,provider_user_id,client_id,series_key,revision,effective_from,room_type,room_url,space_name,organizer_email,created_by_user_id,actor_kind,guest_verified_at]=args;rows.push({agency_id,provider_user_id,client_id,series_key,revision,effective_from,room_type,room_url,space_name,organizer_email,created_by_user_id,actor_kind,guest_verified_at});return [{affectedRows:1}];}
  throw Error(sql);
 })};service=createAppointmentVirtualRooms({db,scope,now:()=>now});
});
describe('client-series rooms',()=>{
 it('creates once for recurring visits and persists Google space identity and service attribution',async()=>{
  const create=vi.fn(async()=>({type:'google_meet',url:'https://meet.google.com/abc-defg-hij',spaceName:'spaces/one',organizer:'automation@example.com'}));
  const first=await service.prepare(appointment,db,create);const second=await service.prepare({...appointment,id:2,startAt:'2026-12-08 16:00:00'},db,create);
  expect(second).toMatchObject({url:first.url,spaceName:'spaces/one',revision:1});expect(create).toHaveBeenCalledOnce();expect(rows[0]).toMatchObject({created_by_user_id:null,actor_kind:'scheduling_service'});
 });
 it('never shares a room across clients, agencies, providers or distinct series',async()=>{
  const create=vi.fn(async()=>({type:'google_meet',url:`https://meet.google.com/room-${rows.length}`}));
  for(const a of [appointment,{...appointment,clientId:12},{...appointment,agencyId:3},{...appointment,providerUserId:8},{...appointment,seriesKey:'series-b'}])await service.prepare(a,db,create);
  expect(create).toHaveBeenCalledTimes(5);expect(rows).toHaveLength(5);
 });
 it('adopts the saved room rather than deleting or recreating appointments',async()=>{
  const create=vi.fn();const old={type:'google_meet',url:'https://meet.google.com/abc-defg-hij'};
  expect(await service.prepare(appointment,db,create,old)).toMatchObject(old);expect(create).not.toHaveBeenCalled();
 });
 it('replaces only future destinations, retains the prior version and rejects stale edits',async()=>{
  await service.prepare(appointment,db,async()=>({type:'google_meet',url:'https://meet.google.com/abc-defg-hij'}));
  const changeTime=new Date('2026-12-02T10:00:00Z');service=createAppointmentVirtualRooms({db,scope,now:()=>changeTime});
  await service.replace({...appointment,startAt:'2026-12-08 16:00:00'},'https://doxy.me/provider',7,1);
  expect(await service.read(appointment)).toMatchObject({type:'google_meet',revision:1});expect(await service.read({...appointment,startAt:'2026-12-08 16:00:00'})).toMatchObject({type:'doxy',revision:2});
  expect(rows[1]).toMatchObject({created_by_user_id:7,actor_kind:'authenticated_staff'});
  await expect(service.replace({...appointment,startAt:'2026-12-08 16:00:00'},'https://doxy.me/other',7,1)).rejects.toHaveProperty('status',409);
 });
 it('does not redirect an underway appointment or allocate a new shared revision for it',async()=>{
  const create=vi.fn();expect(await service.prepare({...appointment,startAt:'2026-11-30 09:00:00'},db,create)).toBeNull();expect(create).not.toHaveBeenCalled();
  await expect(service.replace({...appointment,startAt:'2026-11-30 09:00:00'},'https://doxy.me/provider',7,0)).rejects.toHaveProperty('status',409);
 });
 it('releases its series lock after failed persistence and retires only newly allocated spaces',async()=>{
  const retire=vi.fn(async()=>{}),execute=db.execute.getMockImplementation();db.execute.mockImplementation((sql,args)=>sql.startsWith('INSERT')?Promise.reject(Error('write failed')):execute(sql,args));
  await expect(service.prepare(appointment,db,async()=>({type:'google_meet',url:'https://meet.google.com/abc-defg-hij',retire}))).rejects.toThrow('write failed');expect(retire).toHaveBeenCalledOnce();expect(db.execute).toHaveBeenLastCalledWith('SELECT RELEASE_LOCK(?)',[expect.any(String)]);
 });
 it('keeps a verified repair on retry and reuses the replacement for later visits in the same series', async () => {
  const create = vi.fn(async()=>({type:'google_meet',url:'https://meet.google.com/xyz-abcd-efg',guestVerified:true}));
  const future = {...appointment,id:2,startAt:'2026-12-08 16:00:00'};
  expect(await service.regenerate(appointment,db,create,7,0,{onlyUnverified:true})).toMatchObject({generated:true});
  expect(await service.read(future)).toMatchObject({revision:1,url:'https://meet.google.com/xyz-abcd-efg'});
  expect(await service.regenerate(future,db,create,7,0,{onlyUnverified:true})).toEqual({skipped:true});
  expect(create).toHaveBeenCalledOnce();
  await expect(service.regenerate(future,db,create,7,0)).rejects.toHaveProperty('status',409);
 });
 it('keeps groups occurrence-specific and refuses inactive appointments',async()=>{
  const executor={execute:vi.fn(async()=>[[{client_id:11},{client_id:12}]])};expect(await virtualRoomScope(appointment,executor)).toMatchObject({group:true,clientId:0,recurring:false,seriesKey:'appointment:1'});executor.execute.mockClear();expect(await virtualRoomScope({...appointment,status:'canceled_by_client'},executor)).toBeNull();expect(executor.execute).not.toHaveBeenCalled();
 });
});
it.each(['http://doxy.me/room','https://doxy.me.evil.test/room','https://doxy.me@evil.test/room','https://user:password@doxy.me/room','https://doxy.me:8443/room','https://doxy.me/','javascript:alert(1)'])('rejects an unsafe or ambiguous replacement %s',url=>expect(()=>doxyRoomUrl(url)).toThrow());
it('normalizes a valid provider Doxy URL',()=>expect(doxyRoomUrl(' https://doxy.me/example-room ')).toBe('https://doxy.me/example-room'));
