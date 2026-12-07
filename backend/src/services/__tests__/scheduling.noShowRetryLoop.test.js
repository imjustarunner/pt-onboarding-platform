import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';

// Regression coverage for the due no-show worker retry loop. Production symptom: nine reviews stayed
// `finalizing` and re-failed with ER_BAD_NULL_ERROR on every 15-second tick (about 51,840 attempts/day).
const m=vi.hoisted(()=>({execute:vi.fn(),connection:vi.fn(),find:vi.fn(),finalize:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute,getConnection:m.connection}}));
vi.mock('../../models/Appointment.model.js',()=>({default:{findById:m.find}}));
vi.mock('../clinicalNoteCrypto.service.js',()=>({maybeEncryptNotePayload:v=>v,maybeDecryptNotePayload:v=>v}));
vi.mock('../appointmentChange.service.js',()=>({finalizeAppointmentNoShow:m.finalize}));
import {processDueAppointmentNoShows,NO_SHOW_FINALIZATION_MAX_ATTEMPTS} from '../appointmentNoShowReview.service.js';

const START='2030-01-01 17:00:00',END='2030-01-01 18:00:00';
let reviews,events,appointments,db;
const addReview=(appointmentId,state='pending')=>{
  const id=appointmentId*10;
  reviews.set(appointmentId,{id,appointment_id:appointmentId,agency_id:453,provider_user_id:1496,declared_by_user_id:1496,declared_at:'2030-01-01 17:01:00.000',notify_at:'2030-01-01 18:10:00.000',previous_status:'scheduled',state,
    snapshot_json:JSON.stringify({facts:{},preview:{consequence:{model:'fee',feeCents:2200}},appointment:{id:appointmentId,agencyId:453,providerUserId:1496,startAt:START,endAt:END}})});
  appointments.set(appointmentId,{id:appointmentId,agencyId:453,providerUserId:1496,startAt:START,endAt:END,status:'no_show_pending'});
};
const nullColumnError=()=>Object.assign(new Error("Column 'actor_user_id' cannot be null"),{code:'ER_BAD_NULL_ERROR',errno:1048,sqlMessage:"Column 'actor_user_id' cannot be null"});
const tick=async(options={})=>{vi.setSystemTime(new Date(Date.now()+15000));return processDueAppointmentNoShows(options);};

beforeEach(()=>{
  vi.resetAllMocks();vi.useFakeTimers();vi.setSystemTime(new Date('2030-01-01T18:11:00Z'));
  reviews=new Map();events=[];appointments=new Map();
  db={beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn(),execute:vi.fn(async(sql,p=[])=>{
    if(sql.includes('GET_LOCK'))return [[{acquired:1}]];
    if(sql.includes('RELEASE_LOCK'))return [[{released:1}]];
    if(sql.includes('FROM clinical_work_archive_resources'))return [[]];
    if(sql.startsWith('SELECT appointment_id')){
      const limit=Number(sql.match(/LIMIT (\d+)/)[1]);
      const due=[...reviews.values()].filter(r=>['pending','finalizing'].includes(r.state)&&+new Date(r.notify_at.replace(' ','T')+'Z')<=Date.now()).sort((a,b)=>a.notify_at.localeCompare(b.notify_at)||a.id-b.id).slice(0,limit);
      return [due.map(r=>({appointment_id:r.appointment_id}))];
    }
    if(sql.startsWith('SELECT * FROM appointment_no_show_reviews')){const r=reviews.get(Number(p[0]));return [r?[{...r}]:[]];}
    if(sql.startsWith('SELECT COUNT(*) attempts FROM appointment_no_show_review_events'))return [[{attempts:events.filter(e=>e.reviewId===p[0]&&e.action==='no_show_finalization_failed').length}]];
    if(sql.startsWith('INSERT INTO appointment_no_show_review_events')){events.push({reviewId:p[0],appointmentId:p[1],actorId:p[3],actorType:p[4],action:p[5],metadata:JSON.parse(p[6])});return [{insertId:events.length}];}
    if(sql.startsWith('UPDATE appointment_no_show_reviews')){
      const review=[...reviews.values()].find(r=>r.id===p[p.length-1]);review.state=sql.match(/state='([^']+)'/)[1];
      if(review.state==='finalized')review.result_json=p[0];
      return [{affectedRows:1}];
    }
    throw Error('Unexpected test SQL: '+sql);
  })};
  m.execute.mockImplementation((...args)=>db.execute(...args));m.connection.mockResolvedValue(db);
  m.find.mockImplementation(async id=>({...appointments.get(Number(id))}));
  m.finalize.mockImplementation(async appointment=>{appointments.get(appointment.id).status='no_show';return {settlement:{amountCents:2200},notificationDelivery:{pending:1}};});
  vi.spyOn(console,'warn').mockImplementation(()=>{});
});
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});

describe('no-show finalization retry loop',()=>{
  it('stops retrying the nine stuck appointments after one failed attempt each and records the failing column',async()=>{
    const stuck=[475,558,1377,1380,1523,1533,1558,1644,2307];
    stuck.forEach(id=>addReview(id,'finalizing'));
    m.finalize.mockRejectedValue(nullColumnError());
    const results=[];
    for(let i=0;i<240;i++)results.push(...await tick()); // one hour of 15-second worker ticks
    expect(m.finalize).toHaveBeenCalledTimes(stuck.length); // was 9 * 240 = 2,160 before the fix
    stuck.forEach(id=>expect(reviews.get(id).state).toBe('review'));
    const failures=events.filter(e=>e.action==='no_show_finalization_failed');
    expect(failures).toHaveLength(stuck.length);
    expect(failures[0].metadata).toMatchObject({code:'ER_BAD_NULL_ERROR',errno:1048,databaseMessage:"Column 'actor_user_id' cannot be null",attempt:1,outcome:'parked_for_review'});
    expect(events.filter(e=>e.action==='no_show_finalized')).toHaveLength(0);
    expect(results.filter(r=>r.reviewRequired)).toHaveLength(stuck.length);
    expect(results).toHaveLength(stuck.length); // every later tick found nothing due
  });

  it('keeps legitimate no-shows finalizing exactly once, even when stuck rows would have filled the batch',async()=>{
    [1,2,3,4,5].forEach(id=>addReview(id,'finalizing'));
    [101,102,103].forEach(id=>{addReview(id,'pending');reviews.get(id).notify_at='2030-01-01 18:10:30.000';}); // later due time than the stuck rows
    m.finalize.mockImplementation(async appointment=>{
      if(appointment.id<100)throw nullColumnError();
      appointments.get(appointment.id).status='no_show';return {settlement:{amountCents:2200}};
    });
    for(let i=0;i<10;i++)await tick({limit:5}); // old code: five stuck rows would occupy every batch slot forever
    [101,102,103].forEach(id=>{expect(reviews.get(id).state).toBe('finalized');expect(appointments.get(id).status).toBe('no_show');});
    for(const id of [101,102,103])expect(m.finalize.mock.calls.filter(([a])=>a.id===id)).toHaveLength(1);
    expect(events.filter(e=>e.action==='no_show_finalized').map(e=>e.appointmentId).sort()).toEqual([101,102,103]);
    [1,2,3,4,5].forEach(id=>expect(reviews.get(id).state).toBe('review'));
  });

  it('retries a transient failure and still finalizes once when it recovers',async()=>{
    addReview(7,'pending');
    m.finalize.mockRejectedValueOnce(Object.assign(new Error('deadlock'),{code:'ER_LOCK_DEADLOCK',errno:1213}))
      .mockRejectedValueOnce(Object.assign(new Error('deadlock'),{code:'ER_LOCK_DEADLOCK',errno:1213}))
      .mockImplementation(async()=>{appointments.get(7).status='no_show';return {settlement:{amountCents:2200}};});
    const first=await tick();expect(first).toEqual([{appointmentId:7,reviewRequired:false,retryScheduled:true,error:'ER_LOCK_DEADLOCK'}]);expect(reviews.get(7).state).toBe('finalizing');
    await tick();await tick();await tick();await tick();
    expect(m.finalize).toHaveBeenCalledTimes(3);expect(reviews.get(7).state).toBe('finalized');
    expect(events.map(e=>e.action)).toEqual(['no_show_finalization_failed','no_show_finalization_failed','no_show_finalized']);
  });

  it('parks a persistently transient failure after the bounded number of attempts',async()=>{
    addReview(8,'pending');
    m.finalize.mockRejectedValue(Object.assign(new Error('lock wait'),{code:'ER_LOCK_WAIT_TIMEOUT',errno:1205}));
    for(let i=0;i<50;i++)await tick();
    expect(m.finalize).toHaveBeenCalledTimes(NO_SHOW_FINALIZATION_MAX_ATTEMPTS);
    expect(reviews.get(8).state).toBe('review');
    expect(events.at(-1).metadata).toMatchObject({attempt:NO_SHOW_FINALIZATION_MAX_ATTEMPTS,outcome:'parked_for_review'});
  });

  it('does not store arbitrary database text (which could contain identifiers) in the audit event',async()=>{
    addReview(9,'pending');
    m.finalize.mockRejectedValue(Object.assign(new Error("Duplicate entry 'jane@example.com' for key 'uq'"),{code:'ER_DUP_ENTRY',errno:1062,sqlMessage:"Duplicate entry 'jane@example.com' for key 'uq'"}));
    await tick();
    expect(JSON.stringify(events)).not.toContain('jane@example.com');
    expect(events[0].metadata).toMatchObject({code:'ER_DUP_ENTRY',errno:1062,outcome:'parked_for_review'});
  });

  it('never finalizes a review that was already finalized or parked, no matter how often the worker ticks',async()=>{
    addReview(11,'pending');addReview(12,'review');addReview(13,'finalized');
    for(let i=0;i<5;i++)await tick();
    expect(m.finalize).toHaveBeenCalledTimes(1);expect(m.finalize.mock.calls[0][0].id).toBe(11);
  });
});
