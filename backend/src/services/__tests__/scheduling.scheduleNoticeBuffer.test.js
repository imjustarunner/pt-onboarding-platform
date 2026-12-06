import { describe, it, expect, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: {}, onTableWrite: vi.fn() }));
import { createAppointmentScheduleNoticeService } from '../appointmentScheduleNotice.service.js';
import { buildCancellationNotification } from '../appointmentCancellationNotification.service.js';
import { buildScheduleNoticeMessage, scheduleNoticeDeadline } from '../scheduleNoticeMessage.service.js';

function harness(overrides = {}) {
  let clock = new Date('2030-01-01T10:00:00Z');
  const notices = [], deliveries = [];
  const appointments = new Map([[1, { id: 1, agencyId: 2, providerUserId: 5, status: 'canceled_by_provider', startAt: '2030-01-02T17:00:00Z', endAt: '2030-01-02T18:00:00Z', sourceTimezone: 'America/Denver' }]]);
  const group = (r,p) => r.agency_id===p[0] && r.provider_id===p[1] && r.client_id===p[2] && r.status==='pending';
  const database = { execute: vi.fn(async (sql,p=[]) => {
    if (sql.includes('INSERT INTO appointment_schedule_notices')) {
      const keys=['appointment_id','agency_id','provider_id','client_id','event_type','status','payload_json','channels_json','fire_at','created_by_user_id'];
      const row=Object.fromEntries(keys.map((k,i)=>[k,p[i]])); row.id=notices.length+1;row.created_at=clock.toISOString();notices.push(row);return [{insertId:row.id}];
    }
    if (sql.includes('INSERT INTO appointment_schedule_notice_deliveries')) {
      const row={id:deliveries.length+1,batch_id:p[0],channel:p[1],message_json:p[2],status:'sending'};deliveries.push(row);return [{insertId:row.id}];
    }
    if (sql.startsWith('SELECT DISTINCT d.id')) return [deliveries.filter(d=>notices.some(n=>n.appointment_id===p[0] && n.batch_id===d.batch_id))];
    if (sql.startsWith('SELECT * FROM appointment_schedule_notices WHERE id=')) return [[notices.find(n=>n.id===p[0])].filter(Boolean)];
    if (sql.startsWith('SELECT') && sql.includes('event_type IN')) return [notices.filter(n=>n.appointment_id===p[0] && n.client_id===p[1] && ['canceled','rescheduled','no_show'].includes(n.event_type))];
    if (sql.startsWith('SELECT') && sql.includes("event_type='created'")) return [notices.filter(n=>n.appointment_id===p[0] && n.client_id===p[1] && n.event_type==='created')];
    if (sql.startsWith('SELECT') && sql.includes('WHERE agency_id=')) return [notices.filter(n=>group(n,p))];
    if (sql.startsWith('SELECT') && sql.includes('WHERE appointment_id=')) return [notices.filter(n=>n.appointment_id===p[0] && (!sql.includes("status='pending'") || n.status==='pending'))];
    if (sql.startsWith('UPDATE appointment_schedule_notices SET fire_at=')) {notices.filter(n=>sql.includes('WHERE id=')?n.id===p[1]&&n.status==='pending':group(n,p.slice(1))).forEach(n=>n.fire_at=p[0]);return [{}];}
    if (sql.startsWith("UPDATE appointment_schedule_notices SET status='pending',payload_json=")) {
      const n=notices.find(n=>n.id===p[4]);if(n?.status==='suppressed')Object.assign(n,{status:'pending',payload_json:p[0],channels_json:p[1],fire_at:p[2],created_by_user_id:p[3]});return [{affectedRows:1}];
    }
    if (sql.startsWith('UPDATE appointment_schedule_notices SET status=')) {
      const n=notices.find(n=>n.id===p.at(-1));if(n && (!sql.includes("AND status='pending'") || n.status==='pending')) {n.status=sql.match(/status='([^']+)'/)[1];if(sql.includes('batch_id=?'))n.batch_id=p[0];}return [{}];
    }
    if (sql.startsWith('UPDATE appointment_schedule_notice_deliveries SET message_json=')) {deliveries.find(d=>d.id===p[1]).message_json=p[0];return [{}];}
    if (sql.startsWith('UPDATE appointment_schedule_notice_deliveries')) {Object.assign(deliveries.find(d=>d.id===p[6]),Object.fromEntries(['status','recipient_address','communication_id','external_message_id','error_message','sent_at'].map((k,i)=>[k,p[i]])));return [{}];}
    if (sql.startsWith('UPDATE appointment_reminders') || sql.startsWith('UPDATE appointment_change_notification_queue')) return [{}];
    throw new Error(`Unimplemented test SQL: ${sql}`);
  }) };
  const deps={portalNotify:vi.fn(async()=>({created:0})),database,portalAccess:vi.fn(async()=>null),textReminderSetup:vi.fn(async()=>null),
    medicaidAttendanceNotice:vi.fn(async()=>''),tutoringResponse:vi.fn(async()=>null),joinEmail:vi.fn(async()=>null),serviceBlocked:vi.fn(async()=>false),now:()=>clock,lock:async(k,fn)=>fn(),familyRecipients:vi.fn(async()=>({hasRelationships:false,recipients:[]})),
    encrypt:s=>JSON.stringify({encrypted:Buffer.from(s).toString('base64')}),decrypt:s=>Buffer.from(JSON.parse(s).encrypted,'base64').toString(),
    appointment:vi.fn(async id=>appointments.get(Number(id))),participants:vi.fn(async()=>[{clientId:8}]),
    tenant:vi.fn(async()=>({channelsEnabled:{sms:true},changeNotify:{channels:['email','sms'],bufferMinutes:15}})),
    reviewedRecipientAllowed:vi.fn(async()=>true),operational:vi.fn(async()=>null),individualReview:vi.fn(async()=>null),individualRecipientAllowed:vi.fn(async()=>true),consent:vi.fn(async()=>({email:true,sms:true,emailAddress:'client@example.test',phoneNumber:'+15555550100',guardianUserId:9})),
    preferences:vi.fn(async()=>({isDefault:true})),normalizePhone:async p=>p,
    log:vi.fn(),communication:vi.fn(async()=>({id:10})),updateCommunication:vi.fn(),
    sendEmail:vi.fn(async()=>({id:'email-1'})),sendSms:vi.fn(async()=>({messageId:'sms-1'})),smsSender:async()=>'+15555550101',
    followUp:async()=>({nextAppointment:async()=>null}),offers:vi.fn(async()=>({ensure:vi.fn(),view:async()=>null})),
    portal:vi.fn(async()=> 'https://portal.example.test/guardian'),
    cancellationMessage:async(a,f)=>({subject:'Your appointment was canceled',text:`Your appointment was canceled. ${f.clientFacingReason || ''}`,html:'<p>Your appointment was canceled.</p>'})};
  return {service:createAppointmentScheduleNoticeService({...deps,...overrides,receipts:{issue:vi.fn(async()=>({id:1,url:'https://example.test/receipt'})),sent:vi.fn()}}),deps,notices,deliveries,appointments,advance:n=>{clock=new Date(+clock+n*60000);}};
}

describe('one durable schedule update per client after edits settle',()=>{
  it('delivers initial tutoring confirmation controls and the tutor summary, not just a portal review link',async()=>{
    const h=harness(),a=h.appointments.get(1);Object.assign(a,{status:'scheduled',businessType:'tutoring',modality:'VIRTUAL',learningContext:{subjectLabel:'Math'}});
    const base='https://nlu.example.test/api/public/appointment-response/synthetic-only';
    h.deps.tutoringResponse.mockResolvedValue({reviewUrl:base+'?action=review',tutorName:'Finley QA',links:[
      {label:'Confirm tutoring session',action:'confirm',url:base+'?action=confirm'},{label:'Cancel tutoring session',action:'cancel',url:base+'?action=cancel'},{label:'Request a different time',action:'reschedule',url:base+'?action=reschedule'}]});
    h.deps.joinEmail.mockResolvedValue({label:'Join tutoring session',url:'https://nlu.example.test/tutoring/invite#synthetic-only'});
    await h.service.queue(1,{eventType:'created'});h.advance(15);await h.service.process(1);
    const sent=h.deps.sendEmail.mock.calls[0][0];
    expect(sent.subject).toBe('Your tutoring session is scheduled');expect(sent.html).toContain('Math tutoring');expect(sent.html).toContain('Tutor: Finley QA');expect(sent.html).toContain('Virtual · 60 minutes');
    for(const action of ['confirm','cancel','reschedule'])expect(sent.html).toContain('?action='+action);
    expect(sent.html).toContain('data-appointment-join="true"');expect(sent.html).toContain('background:#173c68');
    expect(sent.html.indexOf('Request a different time')).toBeLessThan(sent.html.indexOf('Join tutoring session'));
    expect(sent.html).toContain(`data-appointment-action="secondary" href="${base}?action=review"`);expect(sent.text).not.toContain('Reply Y');
    expect(sent.text).toContain('No sign-in is needed to respond.');
    const email=h.deliveries.find(d=>d.channel==='email');expect(JSON.parse(h.deps.decrypt(email.message_json)).html).toBe(sent.html);
  });
  it('includes the authorized join destination and phone instructions in both the outgoing email and its encrypted delivery record',async()=>{
    const h=harness();h.appointments.get(1).status='scheduled';h.deps.joinEmail.mockResolvedValue({text:'Join: https://video.example.test/session\nGoogle Meet PIN: 123456789',html:'<a href="https://video.example.test/session">Join session</a>'});
    await h.service.queue(1,{eventType:'created'});h.advance(15);await h.service.process(1);
    expect(h.deps.sendEmail.mock.calls[0][0].text).toContain('Google Meet PIN');
    const email=h.deliveries.find(d=>d.channel==='email');expect(JSON.parse(h.deps.decrypt(email.message_json)).text).toContain('video.example.test/session');
    expect(h.deps.communication.mock.calls[0][0].body).toContain('video.example.test/session');
  });
  it('uses server-reviewed affiliated guardians for individual cancellation email without granting portal or SMS access',async()=>{
    const h=harness();const recipients=[{key:'guardian:9',userId:9,email:'one@example.test',operationalOnly:true},{key:'guardian:10',userId:10,email:'two@example.test',operationalOnly:true}];
    h.deps.individualReview.mockResolvedValue({appointmentId:1,signedAt:'2030-01-01 10:00:00',factsHash:'saved',providerId:5,clientId:8,contacts:recipients,recipients});
    h.deps.familyRecipients.mockResolvedValue({hasRelationships:true,recipients:[]});
    h.deps.consent.mockResolvedValue({email:false,emailAddress:null});h.deps.preferences.mockResolvedValue({isDefault:false,channels:{email:false}});
    await h.service.queue(1,{eventType:'canceled',actorUserId:5,sendImmediately:true});await h.service.process(1);
    expect(h.deps.sendEmail.mock.calls.map(([args])=>args.to)).toEqual(['one@example.test','two@example.test']);
    expect(h.deps.sendEmail.mock.calls.every(([args])=>args.templateType==='session_cancellation')).toBe(true);
    expect(JSON.parse(h.deps.decrypt(h.notices[0].payload_json)).individualCancellationReview.recipients).toEqual(recipients);
    expect(h.deps.individualRecipientAllowed).toHaveBeenCalledTimes(2);expect(h.deps.sendSms).not.toHaveBeenCalled();
    expect(h.deps.consent).toHaveBeenCalledWith(8,2,null);
  });
  it('rechecks individual cancellation current contact permission before attempting transport',async()=>{
    const h=harness(),recipient={key:'guardian:9',userId:9,email:'parent@example.test',operationalOnly:true};
    h.deps.individualReview.mockResolvedValue({appointmentId:1,contacts:[recipient],recipients:[recipient]});
    h.deps.individualRecipientAllowed.mockResolvedValue(false);h.deps.familyRecipients.mockResolvedValue({hasRelationships:true,recipients:[]});
    await h.service.queue(1,{eventType:'canceled',actorUserId:5,channels:['email'],sendImmediately:true});await h.service.process(1);
    expect(h.deps.sendEmail).not.toHaveBeenCalled();expect(h.deliveries[0].status).toBe('skipped');
  });
  it('isolates an individual cancellation from other pending school/client updates in either processing order',async()=>{
    for(const cancellationFirst of [false,true]) {
      const h=harness(),recipient={key:'guardian:9',userId:9,email:'parent@example.test',operationalOnly:true};
      h.appointments.set(2,{...h.appointments.get(1),id:2,status:'scheduled'});
      await h.service.queue(2,{eventType:'created'});
      h.deps.individualReview.mockResolvedValue({appointmentId:1,contacts:[recipient],recipients:[recipient]});
      h.deps.familyRecipients.mockResolvedValue({hasRelationships:true,recipients:[]});
      await h.service.queue(1,{eventType:'canceled',actorUserId:5,channels:['email'],sendImmediately:true});h.advance(15);
      await h.service.process(cancellationFirst?2:1);await h.service.process(cancellationFirst?1:2);
      expect(h.deps.sendEmail).toHaveBeenCalledOnce();expect(h.deps.sendEmail.mock.calls[0][0]).toMatchObject({to:recipient.email,templateType:'session_cancellation'});
      expect(h.deps.sendEmail.mock.calls[0][0].entries.map(entry=>entry.appointment.id)).toEqual([1]);
    }
  });
  it('does not derive operational authority from caller facts or broaden a normal reminder recipient selector',async()=>{
    const h=harness();h.deps.familyRecipients.mockResolvedValue({hasRelationships:true,recipients:[]});
    await h.service.queue(1,{eventType:'canceled',actorUserId:9,sendImmediately:true,facts:{individualCancellationReview:{recipients:[{email:'forged@example.test'}]}}});
    await h.service.process(1);expect(h.deps.sendEmail).not.toHaveBeenCalled();
    expect(JSON.parse(h.deps.decrypt(h.notices[0].payload_json)).individualCancellationReview).toBeUndefined();
  });
  it('admits only verified operational email despite reminder-only email settings',async()=>{
    const h=harness();h.deps.operational.mockResolvedValue({providerId:5});
    h.deps.consent.mockResolvedValue({email:false,emailAddress:'parent@example.test'});
    h.deps.preferences.mockResolvedValue({isDefault:false,channels:{email:false},schedulingChangesEnabled:true,providerPushedUpdatesEnabled:true});
    const facts={emailOnly:true,reviewedCancellation:true,reviewedCancellationToken:'11111111-1111-4111-8111-111111111111',reviewedCancellationItemKey:'appointment:1',
      notificationRecipients:[{clientId:8,mode:'guardian',channels:['email'],recipients:[{key:'guardian:9',userId:9,email:'parent@example.test'}]}]};
    await h.service.queue(1,{eventType:'canceled',sendImmediately:true,facts,actorUserId:5});await h.service.process(1);
    expect(h.deps.sendEmail).toHaveBeenCalledOnce();expect(h.deps.reviewedRecipientAllowed).toHaveBeenCalledWith(8,2,
      expect.objectContaining({userId:9}),'email',expect.objectContaining({reviewedCancellationItemKey:'appointment:1'}));
  });
  it('keeps schedule-change opt-out and current recipient denial authoritative for verified operational mail',async()=>{
    const h=harness();h.deps.operational.mockResolvedValue({providerId:5});h.deps.reviewedRecipientAllowed.mockResolvedValue(false);
    const facts={emailOnly:true,reviewedCancellation:true,reviewedCancellationToken:'11111111-1111-4111-8111-111111111111',reviewedCancellationItemKey:'appointment:1',
      notificationRecipients:[{clientId:8,mode:'guardian',channels:['email'],recipients:[{key:'guardian:9',userId:9,email:'parent@example.test',operationalOnly:true}]}]};
    h.deps.familyRecipients.mockResolvedValue({hasRelationships:true,recipients:[]});
    await h.service.queue(1,{eventType:'canceled',sendImmediately:true,facts,actorUserId:5});await h.service.process(1);
    expect(h.deps.sendEmail).not.toHaveBeenCalled();
    const other=harness();other.deps.operational.mockResolvedValue({providerId:5});other.deps.preferences.mockResolvedValue({schedulingChangesEnabled:false});
    await other.service.queue(1,{eventType:'canceled',sendImmediately:true,facts,actorUserId:5});await other.service.process(1);
    expect(other.deps.sendEmail).not.toHaveBeenCalled();
  });
  it('allows an authoritative intake contact only after saved-plan proof and fresh recipient permission',async()=>{
    const h=harness();h.deps.operational.mockResolvedValue({providerId:5});h.deps.familyRecipients.mockResolvedValue({hasRelationships:true,recipients:[]});
    h.deps.consent.mockResolvedValue({email:false,emailAddress:null});
    const facts={emailOnly:true,reviewedCancellation:true,reviewedCancellationToken:'11111111-1111-4111-8111-111111111111',reviewedCancellationItemKey:'appointment:1',
      notificationRecipients:[{clientId:8,mode:'guardian',channels:['email'],recipients:[{key:'guardian:9',userId:9,email:'parent@example.test',operationalOnly:true}]}]};
    await h.service.queue(1,{eventType:'canceled',sendImmediately:true,facts,actorUserId:5});await h.service.process(1);
    expect(h.deps.sendEmail).toHaveBeenCalledOnce();expect(h.deps.reviewedRecipientAllowed).toHaveBeenCalled();
  });
  it('uses email only for day absences even when the tenant and recipient allow texts',async()=>{
    const h=harness();await h.service.queue(1,{eventType:'canceled',sendImmediately:true,facts:{emailOnly:true,absenceSource:'cancel_day',clientFacingReason:'Weather conditions'}});
    await h.service.process(1);expect(h.deps.sendEmail).toHaveBeenCalledTimes(1);expect(h.deps.sendSms).not.toHaveBeenCalled();
  });
  it('combines a cancellation, a new booking five minutes later, and a subsequent move',async()=>{
    const h=harness();await h.service.queue(1,{eventType:'canceled',facts:{clientFacingReason:'Provider unavailable'}});
    h.advance(5);h.appointments.set(2,{...h.appointments.get(1),id:2,status:'scheduled',startAt:'2030-01-03T17:00:00Z',endAt:'2030-01-03T18:00:00Z'});
    await h.service.queue(2,{eventType:'created'});h.advance(3);
    const before={...h.appointments.get(2)};h.appointments.get(2).startAt='2030-01-04T17:00:00Z';
    await h.service.queue(2,{eventType:'moved',before});
    await h.service.process(1);expect(h.deps.sendEmail).not.toHaveBeenCalled();
    h.advance(15);await h.service.process(1);await h.service.process(1);
    expect(h.deps.sendEmail).toHaveBeenCalledTimes(1);expect(h.deps.sendSms).toHaveBeenCalledTimes(1);
    const email=h.deps.sendEmail.mock.calls[0][0];expect(email.text).toContain('January 4, 2030');expect(email.text).not.toContain('January 3, 2030');
    expect(email.text).toContain('Provider unavailable');expect(h.deps.sendSms.mock.calls[0][0].body).not.toContain('Provider unavailable');
    expect(h.notices[1].status).toBe('superseded');expect(h.notices[0].payload_json).not.toContain('Provider unavailable');
    expect(h.deliveries.every(d=>d.status==='sent'&&d.sent_at)).toBe(true);
    expect(h.deps.log.mock.calls.some(([a])=>a.appointmentId===1&&a.metadata.deliveryStatus==='sent')).toBe(true);
    expect(h.deps.log.mock.calls.some(([a])=>a.appointmentId===2&&a.metadata.deliveryStatus==='sent')).toBe(true);
  });
  it('describes a known appointment move without calling it a cancellation',async()=>{
    const h=harness(),a=h.appointments.get(1);a.status='scheduled';const before={...a};a.startAt='2030-01-04T17:00:00Z';
    await h.service.queue(1,{eventType:'moved',before});h.advance(15);await h.service.process(1);
    expect(h.deps.sendEmail.mock.calls[0][0].subject).toBe('Your appointment has moved');expect(h.deps.sendEmail.mock.calls[0][0].text).not.toContain('canceled');
  });
  it('keeps retrospective cancellations record-only, including replacement offers',async()=>{
    const h=harness();h.appointments.get(1).startAt='2029-12-31T17:00:00Z';
    await h.service.queue(1,{eventType:'canceled',facts:{followUpAction:'private_slots'}});h.advance(30);await h.service.process(1);
    expect(h.deps.offers).not.toHaveBeenCalled();expect(h.deps.sendEmail).not.toHaveBeenCalled();expect(h.notices[0].status).toBe('suppressed');
  });
  it('suppresses the earlier pending booking when the provider cancels without notifications',async()=>{
    const h=harness();h.appointments.get(1).status='scheduled';await h.service.queue(1,{eventType:'created'});
    h.appointments.get(1).status='canceled_by_provider';await h.service.queue(1,{eventType:'canceled',facts:{notificationMode:'none',suppressionReason:'Client contacted by phone'}});
    h.advance(30);await h.service.process(1);expect(h.deps.sendEmail).not.toHaveBeenCalled();expect(h.notices.map(n=>n.status)).toEqual(['superseded','suppressed']);
  });
  it('rechecks SMS consent at delivery rather than trusting queue-time consent',async()=>{
    const h=harness();await h.service.queue(1,{eventType:'canceled'});h.deps.consent.mockResolvedValue({email:true,sms:false,emailAddress:'client@example.test',phoneNumber:'+15555550100'});
    h.advance(15);await h.service.process(1);expect(h.deps.sendSms).not.toHaveBeenCalled();expect(h.deps.sendEmail).toHaveBeenCalledTimes(1);expect(h.deliveries.find(d=>d.channel==='sms').status).toBe('skipped');
  });
  it('honors the client schedule-update preference',async()=>{
    const h=harness();await h.service.queue(1,{eventType:'canceled'});h.deps.preferences.mockResolvedValue({schedulingChangesEnabled:false});
    h.advance(15);await h.service.process(1);expect(h.deps.sendEmail).not.toHaveBeenCalled();expect(h.deliveries.every(d=>d.status==='skipped')).toBe(true);
  });
  it('records uncertain transport acceptance for review and never blindly retries',async()=>{
    const h=harness();h.deps.sendEmail.mockRejectedValue(new Error('Connection lost after send'));await h.service.queue(1,{eventType:'canceled'});
    h.advance(15);await h.service.process(1);await h.service.process(1);expect(h.deps.sendEmail).toHaveBeenCalledTimes(1);expect(h.deliveries[0].status).toBe('review');
  });
  it('makes signed cancellation retries idempotent',async()=>{
    const h=harness();await h.service.queue(1,{eventType:'canceled'});await h.service.queue(1,{eventType:'canceled'});expect(h.notices).toHaveLength(1);
  });
  it('does not send another booking confirmation when approval is retried',async()=>{
    const h=harness();h.appointments.get(1).status='scheduled';await h.service.queue(1,{eventType:'created'});h.advance(15);await h.service.process(1);await h.service.queue(1,{eventType:'created'});expect(h.notices).toHaveLength(1);expect(h.deps.sendEmail).toHaveBeenCalledTimes(1);
  });
  it('does not buffer an imminent cancellation',async()=>{
    const h=harness();h.appointments.get(1).startAt='2030-01-01T10:30:00Z';await h.service.queue(1,{eventType:'canceled'});await h.service.process(1);expect(h.deps.sendEmail).toHaveBeenCalledTimes(1);
  });
  it('allows staff to stop the queued delivery and leaves an audit record',async()=>{
    const h=harness();await h.service.queue(1,{eventType:'canceled'});await h.service.control(1,{cancel:true});h.advance(15);await h.service.process(1);
    expect(h.deps.sendEmail).not.toHaveBeenCalled();expect(h.deps.log.mock.calls.at(-1)[0].metadata.deliveryStatus).toBe('suppressed');
  });
  it('caps successive edits at thirty minutes from the first queued change',()=>{
    expect(scheduleNoticeDeadline({now:new Date('2030-01-01T10:25:00Z'),firstQueuedAt:new Date('2030-01-01T10:00:00Z'),startAt:'2030-01-02T17:00:00Z'}).toISOString()).toBe('2030-01-01T10:30:00.000Z');
  });
  it('does not repeat a verified replacement already described by the moved-session message',()=>{
    const m=buildScheduleNoticeMessage([{appointment:{id:1},payload:{},cancellation:{replacementAppointmentId:2,subject:'Your appointment has moved',text:'Updated time',html:'Updated time'}},{appointment:{id:2},payload:{}}],'https://portal.example.test');
    expect(m.subject).toBe('Your appointment has moved');expect(m.text.match(/Updated time/g)).toHaveLength(1);
  });
});


describe('reviewed cancellation delivery scope',()=>{
  const targets=[{key:'client',userId:11,email:'client@example.test',phone:'+15555550111'},
    {key:'guardian:12',userId:12,email:'parent@example.test',phone:'+15555550112'}];
  const facts={reviewedCancellation:true,notificationRecipients:[{clientId:8,mode:'both',channels:['email','sms'],recipients:targets}]};
  it('sends separately to each selected contact with separate receipts and current permissions',async()=>{
    const h=harness();await h.service.queue(1,{eventType:'canceled',facts});h.advance(15);await h.service.process(1);
    expect(h.deps.sendEmail.mock.calls.map(([a])=>a.to)).toEqual(['client@example.test','parent@example.test']);
    expect(h.deps.sendSms.mock.calls.map(([a])=>a.to)).toEqual(['+15555550111','+15555550112']);
    expect(h.deliveries).toHaveLength(4);expect(h.deps.reviewedRecipientAllowed).toHaveBeenCalledTimes(4);
    await h.service.process(1);expect(h.deps.sendEmail).toHaveBeenCalledTimes(2);
  });
  it('does not add unreviewed bookings to a reviewed cancellation email',async()=>{
    const h=harness();await h.service.queue(1,{eventType:'canceled',facts});
    h.appointments.set(2,{...h.appointments.get(1),id:2,status:'scheduled',startAt:'2030-01-04T17:00:00Z'});await h.service.queue(2,{eventType:'created'});
    h.advance(15);await h.service.process(1);
    expect(h.deps.sendEmail.mock.calls.every(([a])=>!a.text.includes('January 4'))).toBe(true);
    expect(h.notices[1].status).toBe('pending');
  });
  it('honors email-only and per-contact revocation without falling back to another address',async()=>{
    const h=harness();h.deps.reviewedRecipientAllowed.mockImplementation(async(c,a,r)=>r.key==='client');
    await h.service.queue(1,{eventType:'canceled',facts:{...facts,notificationRecipients:[{...facts.notificationRecipients[0],channels:['email']}]}});
    h.advance(15);await h.service.process(1);expect(h.deps.sendEmail).toHaveBeenCalledTimes(1);expect(h.deps.sendSms).not.toHaveBeenCalled();
    expect(h.deliveries.map(d=>d.status)).toEqual(['sent','skipped']);
  });
  it('records no-contact choice without sending to the default recipient',async()=>{
    const h=harness();await h.service.queue(1,{eventType:'canceled',facts:{...facts,notificationRecipients:[{clientId:8,mode:'none',channels:[],recipients:[]}]}});
    h.advance(15);await h.service.process(1);expect(h.deps.sendEmail).not.toHaveBeenCalled();expect(h.notices[0].status).toBe('suppressed');
  });
});

it('keeps deferred notices held through retries, then releases the reviewed email exactly once',async()=>{
 const h=harness();
 await h.service.queue(1,{eventType:'canceled',facts:{notificationMode:'none',suppressionReason:'Review later'}});
 h.advance(3000);await h.service.process(1);expect(h.deps.sendEmail).not.toHaveBeenCalled();
 await h.service.queue(1,{eventType:'canceled',facts:{notificationMode:'send'}});expect(h.notices[0].status).toBe('suppressed');
 const facts={notificationMode:'send',reviewedCancellation:true,reviewedDeferredCancellation:true,reasonCategory:'weather',clientFacingReason:'Weather conditions',notificationRecipients:[{clientId:8,mode:'guardian',channels:['email'],recipients:[{key:'guardian:9',userId:9,email:'parent@example.test',phone:'',role:'guardian'}]}]};
 await h.service.queue(1,{eventType:'canceled',facts,actorUserId:5,sendImmediately:true});
 expect(h.notices).toHaveLength(1);expect(h.notices[0].status).toBe('pending');expect(h.deps.sendEmail).not.toHaveBeenCalled();
 await h.service.process(1);await h.service.queue(1,{eventType:'canceled',facts,actorUserId:5});await h.service.process(1);
 expect(h.deps.sendEmail).toHaveBeenCalledTimes(1);expect(h.deps.sendEmail.mock.calls[0][0].to).toBe('parent@example.test');
 expect(h.deps.sendSms).not.toHaveBeenCalled();
});
it('does not fall back to an unreviewed recipient when an appointment gains another client',async()=>{
 const h=harness();h.deps.participants.mockResolvedValue([{clientId:8},{clientId:99}]);
 await expect(h.service.queue(1,{eventType:'canceled',facts:{reviewedCancellation:true,notificationRecipients:[{clientId:8,mode:'guardian',channels:['email'],recipients:[]}]}})).rejects.toMatchObject({status:409});
 expect(h.notices.some(n=>n.client_id===99)).toBe(false);expect(h.deps.sendEmail).not.toHaveBeenCalled();
});

it('notifies both guardians and identifies the other parent without sharing their private cancellation reason',async()=>{
 const h=harness({cancellationMessage:buildCancellationNotification});const recipients=[{key:'guardian:9',userId:9,email:'one@example.test',phone:'+15555550101'},{key:'guardian:10',userId:10,email:'two@example.test',phone:'+15555550102'}];
 h.deps.familyRecipients.mockResolvedValue({hasRelationships:true,recipients});
 h.deps.consent.mockImplementation(async(c,a,id)=>({guardianUserId:id,email:true,sms:true,emailAddress:recipients.find(r=>r.userId===id).email,phoneNumber:recipients.find(r=>r.userId===id).phone}));
 h.deps.portalAccess.mockImplementation(async({to})=>to==='one@example.test'
   ? {label:'Set up your AuricWell account',url:'https://portal.example.test/setup'} : null);
 h.deps.textReminderSetup.mockImplementation(async({userId})=>userId===10?'https://portal.example.test/reminder-settings':null);
 h.appointments.get(1).status='canceled_by_guardian';
 await h.service.queue(1,{eventType:'canceled',facts:{cancellationActorRole:'guardian',cancellationActorUserId:9,clientFacingReason:'Private family explanation'},actorUserId:9});h.advance(15);await h.service.process(1);await h.service.process(1);
 expect(h.deps.sendSms).toHaveBeenCalledTimes(2);expect(h.deps.sendEmail).toHaveBeenCalledTimes(2);
 expect(h.deps.sendSms.mock.calls[0][0]).toMatchObject({to:'+15555550101',body:expect.stringContaining('canceled by you')});
 expect(h.deps.sendSms.mock.calls[1][0]).toMatchObject({to:'+15555550102',body:expect.stringContaining('another parent or guardian')});
 for(const [message] of h.deps.sendSms.mock.calls){expect(message.body).toContain('https://auricwell.com');expect(message.body).not.toContain('Private family explanation');}
 for(const [message] of h.deps.sendEmail.mock.calls)expect(message.text).not.toContain('Private family explanation');
 const emails=h.deps.sendEmail.mock.calls.map(([message])=>message);
 const actorEmail=emails.find(message=>message.to==='one@example.test');
 const otherEmail=emails.find(message=>message.to==='two@example.test');
 expect(actorEmail.html).toContain('https://portal.example.test/setup');
 expect(actorEmail.html).not.toContain('reminder-settings');
 expect(otherEmail.html).toContain('https://portal.example.test/reminder-settings');
 expect(otherEmail.html).not.toContain('https://portal.example.test/setup');
 expect(otherEmail.text).toContain('If you need to reschedule or do not have another appointment scheduled');
 expect(h.deliveries).toHaveLength(4);expect(h.deliveries.every(row=>row.status==='sent')).toBe(true);
});
it('keeps the other guardian eligible when one guardian has declined texts',async()=>{
 const h=harness();h.deps.familyRecipients.mockResolvedValue({hasRelationships:true,recipients:[{key:'guardian:9',userId:9,phone:'+15555550101',email:'one@example.test'},{key:'guardian:10',userId:10,phone:'+15555550102',email:'two@example.test'}]});
 h.deps.consent.mockImplementation(async(c,a,id)=>({guardianUserId:id,email:false,sms:id===10,phoneNumber:id===10?'+15555550102':'+15555550101'}));
 await h.service.queue(1,{eventType:'canceled',facts:{clientFacingReason:'Provider unavailable'}});h.advance(15);await h.service.process(1);
 expect(h.deps.sendSms).toHaveBeenCalledTimes(1);expect(h.deps.sendSms.mock.calls[0][0].body).toContain('canceled by your provider');expect(h.deps.sendSms.mock.calls[0][0].body).toContain('https://auricwell.com');
});

it('queues a guardian cancellation immediately so the other guardian is informed promptly',async()=>{
 const h=harness();h.appointments.get(1).status='canceled_by_guardian';
 await h.service.queue(1,{eventType:'canceled',facts:{cancellationActorRole:'guardian',cancellationActorUserId:9}});
 await h.service.process(1);expect(h.deps.sendSms).toHaveBeenCalledOnce();
 expect(h.deps.sendSms.mock.calls[0][0].body).toContain('https://auricwell.com');
});
it('preserves a linked replacement notice rather than describing it as an ordinary cancellation',()=>{
 const text='Your appointment has moved to the replacement time.';
 const result=buildScheduleNoticeMessage([{appointment:{id:1,status:'canceled_by_provider'},payload:{facts:{}},cancellation:{replacementAppointmentId:2,text,html:'<p>'+text+'</p>',subject:'Your appointment has moved'}}],'https://portal.example.test');
 expect(result.text).toContain(text);expect(result.text).not.toContain('canceled by');
});


describe('reviewed no-show outcome and QA transport acceptance', () => {
  it('sends a newly signed ended no-show once without treating it as a canceled visit', async () => {
    const h = harness();
    Object.assign(h.appointments.get(1), { status: 'no_show', startAt: '2030-01-01T08:00:00Z', endAt: '2030-01-01T09:00:00Z' });
    const facts = { eventType: 'no_show', reviewedAttendanceOutcome: true, followUpAction: 'none', notificationMode: 'send' };
    await h.service.queue(1, { eventType: 'no_show', facts });
    await h.service.queue(1, { eventType: 'no_show', facts });
    expect(h.notices).toHaveLength(1); expect(h.notices[0].status).toBe('pending');
    await h.service.process(1); await h.service.process(1);
    expect(h.deps.sendEmail).toHaveBeenCalledTimes(1);
  });
  it.each([
    { status: 'no_show', startAt: '2030-01-01T08:00:00Z', endAt: '2030-01-01T09:00:00Z', reviewed: false },
    { status: 'no_show', startAt: '2030-01-01T09:00:00Z', endAt: '2030-01-01T11:00:00Z', reviewed: true },
    { status: 'scheduled', startAt: '2030-01-01T08:00:00Z', endAt: '2030-01-01T09:00:00Z', reviewed: true }
  ])('keeps old/unreviewed or unfinished no-show sends suppressed: %j', async ({ reviewed, ...appointment }) => {
    const h = harness(); Object.assign(h.appointments.get(1), appointment);
    await h.service.queue(1, { eventType: 'no_show', facts: { reviewedAttendanceOutcome: reviewed } });
    h.advance(20); await h.service.process(1);
    expect(h.deps.sendEmail).not.toHaveBeenCalled(); expect(h.notices[0].status).toBe('suppressed');
  });
  it('records accepted demo-only QA redirection at its physical inbox, without claiming inbox delivery', async () => {
    const h = harness(); h.appointments.get(1).agencyId = 450;
    h.deps.sendEmail.mockResolvedValue({ id: 'gmail-accepted', redirected: true, testInboxRedirect: { agencyId: 450, deliveredTo: ['testing@itsco.health'] } });
    await h.service.queue(1, { eventType: 'canceled', channels: ['email'] }); h.advance(15); await h.service.process(1);
    expect(h.deliveries[0]).toMatchObject({ status: 'sent', external_message_id: 'gmail-accepted', recipient_address: 'testing@itsco.health' });
    expect(h.deliveries[0].delivered_at).toBeUndefined();
  });
});

it('queues one isolated guardian operation summary, skips staff-recipient review, and deduplicates a retry',async()=>{
 const h=harness();h.appointments.get(1).status='canceled_by_client';
 h.deps.familyRecipients.mockResolvedValue({hasRelationships:true,recipients:[{key:'guardian:9',userId:9,role:'guardian',email:'guardian@example.test'}]});
 const facts={cancellationActorRole:'guardian',cancellationActorUserId:9,guardianCancellationOperationId:'operation-1',guardianSummary:{count:26,endsService:true,totalFeeCents:0},clientFacingReason:'Changing provider',followUpAction:'none'};
 await h.service.queue(1,{eventType:'canceled',facts,actorUserId:9,channels:['email']});await h.service.queue(1,{eventType:'canceled',facts,actorUserId:9,channels:['email']});
 expect(h.notices).toHaveLength(1);expect(h.deps.individualReview).not.toHaveBeenCalled();await h.service.process(1);expect(h.deps.sendEmail).toHaveBeenCalledTimes(1);
});
it('can send one service-ending summary from an already canceled past anchor without repeating its earlier cancellation email',async()=>{
 const h=harness();h.appointments.get(1).status='canceled_by_client';
 h.deps.familyRecipients.mockResolvedValue({hasRelationships:true,recipients:[{key:'guardian:9',userId:9,role:'guardian',email:'guardian@example.test'}]});
 const options={eventType:'canceled',actorUserId:9,channels:['email'],facts:{cancellationActorUserId:9,clientFacingReason:'Changing provider',followUpAction:'none'}};
 await h.service.queue(1,options);h.advance(15);await h.service.process(1);expect(h.deps.sendEmail).toHaveBeenCalledTimes(1);
 h.advance(60*48);
 const ending={...options,facts:{...options.facts,guardianCancellationOperationId:'ending-1',guardianSummary:{count:0,endsService:true,totalFeeCents:0}}};
 await h.service.queue(1,ending);await h.service.queue(1,ending);
 expect(h.notices).toHaveLength(2);expect(h.notices[1].status).toBe('pending');
 h.advance(15);await h.service.process(2);expect(h.deps.sendEmail).toHaveBeenCalledTimes(2);
 await h.service.queue(1,ending);expect(h.notices).toHaveLength(2);
});
it('suppresses already-queued email and text updates when the service ends before delivery',async()=>{
 const h=harness();h.deps.serviceBlocked.mockResolvedValue(false);
 await h.service.queue(1,{eventType:'canceled',facts:{clientFacingReason:'Changing schedule'}});
 h.deps.serviceBlocked.mockResolvedValue(true);h.advance(15);await h.service.process(1);
 expect(h.notices[0].status).toBe('suppressed');expect(h.deps.sendEmail).not.toHaveBeenCalled();expect(h.deps.sendSms).not.toHaveBeenCalled();
});
it('keeps the saved service-ending confirmation email-only after texts have stopped',async()=>{
 const h=harness();await h.service.queue(1,{eventType:'canceled',facts:{guardianCancellationOperationId:'ending-1',guardianSummary:{endsService:true},cancellationActorRole:'guardian'}});
 await h.service.process(1);expect(h.deps.sendEmail).toHaveBeenCalledTimes(1);expect(h.deps.sendSms).not.toHaveBeenCalled();
});

it('keeps an exact authenticated appointment link for every visit in a delayed multi-appointment digest',()=>{
 const entries=[290,295,324].map(id=>({appointment:{id,startAt:'2030-01-02T18:15:00Z',sourceTimezone:'America/Denver'},payload:{eventType:'created',initialBooking:true,facts:{}},portalUrl:`https://portal.example.test/guardian?clientId=2545&serviceId=1038&appointmentId=${id}`}));
 const message=buildScheduleNoticeMessage(entries,entries.at(-1).portalUrl);
 for(const id of [290,295,324]){expect(message.text).toContain(`appointmentId=${id}`);expect(message.html).toContain(`appointmentId=${id}`);}
 expect(message.html).toContain('Review my latest appointment');expect(message.text).not.toContain('clinical');
 expect(message.html).toContain('serviceId=1038&amp;appointmentId=324');
});

it('keeps the established digest and recipient protections while linking its main action to the latest queued appointment',async()=>{
 const h=harness();h.deps.portal.mockImplementation(async(agencyId,clientId,appointmentId,appointment)=>`https://portal.example.test/guardian?clientId=${clientId}&appointmentId=${appointment.id}`);
 h.appointments.get(1).status='scheduled';h.appointments.set(2,{...h.appointments.get(1),id:2,startAt:'2030-01-03T17:00:00Z'});
 await h.service.queue(1,{eventType:'created'});await h.service.queue(2,{eventType:'created'});h.advance(16);await h.service.process(1);
 expect(h.deps.sendEmail).toHaveBeenCalledOnce();const message=h.deps.sendEmail.mock.calls[0][0];
 expect(message.text).toContain('appointmentId=1');expect(message.text).toContain('appointmentId=2');
 expect(message.text).toContain('Review your current schedule: https://portal.example.test/guardian?clientId=8&appointmentId=2');
 expect(h.deps.portal).toHaveBeenCalledWith(2,8,2,expect.objectContaining({id:2}));
 await h.service.process(2);expect(h.deps.sendEmail).toHaveBeenCalledOnce();
});

it('sends one next-session booking confirmation for a 26-session recurring selection, even when queued in reverse order', async () => {
 const h=harness(); const appointments=Array.from({length:26},(_,i)=>({id:i+1,agencyId:2,providerUserId:5,status:'scheduled',startAt:new Date(Date.UTC(2030,0,2+i*7,17)).toISOString(),endAt:new Date(Date.UTC(2030,0,2+i*7,18)).toISOString(),sourceTimezone:'America/Denver'}));
 for(const a of appointments)h.appointments.set(a.id,a);
 const {recurringBookingNoticeFacts}=await import('../../utils/recurringBookingNotice.js');
 const facts=recurringBookingNoticeFacts('synthetic-series',appointments,new Date('2030-01-01T10:00:00Z'));
 for(const a of [...appointments].reverse())await h.service.queue(a.id,{eventType:'created',facts});
 expect(h.notices.filter(n=>n.status==='pending').map(n=>n.appointment_id)).toEqual([1]);
 expect(h.notices.filter(n=>n.status==='superseded')).toHaveLength(25);
 h.advance(16);for(const n of h.notices)await h.service.process(n.id);
 expect(h.deps.sendEmail).toHaveBeenCalledOnce();expect(h.deps.sendSms).toHaveBeenCalledOnce();
 const email=h.deps.sendEmail.mock.calls[0][0];expect(email.subject).toBe('Your next recurring appointment is scheduled');expect(email.text).toContain('January 2, 2030');expect(email.text).not.toContain('January 9, 2030');
 expect(h.deps.sendSms.mock.calls[0][0].body).toContain('next recurring appointment is scheduled');expect(h.deps.sendSms.mock.calls[0][0].body).not.toContain('updated');
 expect(h.deps.communication.mock.calls).toHaveLength(2);expect(h.deps.communication.mock.calls[0][0].metadata).toMatchObject({appointmentIds:[1],scheduleNoticeType:'appointment_scheduled'});
 for(const a of appointments)await h.service.queue(a.id,{eventType:'created',facts});
 h.advance(16);for(const n of h.notices)await h.service.process(n.id);expect(h.deps.sendEmail).toHaveBeenCalledOnce();
});

it('labels a new booking as scheduled in email, SMS, and history metadata, and keeps actual later moves distinct', async () => {
 const h=harness(),a=h.appointments.get(1);a.status='scheduled';await h.service.queue(1,{eventType:'created'});h.advance(16);await h.service.process(1);
 expect(h.deps.sendEmail.mock.calls[0][0].subject).toBe('Your appointment is scheduled');expect(h.deps.sendSms.mock.calls[0][0].body).not.toContain('updated');
 expect(h.deps.communication.mock.calls[0][0].metadata.scheduleNoticeType).toBe('appointment_scheduled');
 const before={...a};a.startAt='2030-01-05T17:00:00Z';await h.service.queue(1,{eventType:'moved',before});h.advance(16);await h.service.process(2);
 expect(h.deps.sendEmail.mock.calls[1][0].subject).toBe('Your appointment has moved');expect(h.deps.communication.mock.calls[2][0].metadata.scheduleNoticeType).toBe('appointment_rescheduled');
});

it('preserves independent bookings and identifies a multi-booking confirmation without calling it a change', () => {
 const entries=[1,2].map(id=>({appointment:{id,startAt:'2030-01-02T17:00:00Z'},payload:{eventType:'created',initialBooking:true,facts:{}}}));
 const message=buildScheduleNoticeMessage(entries,'https://portal.example.test/guardian');expect(message.subject).toBe('Your appointments are scheduled');expect(message.sms).not.toContain('updated');
 const updated=buildScheduleNoticeMessage([{...entries[0],payload:{eventType:'updated',initialBooking:false,facts:{}}}],'https://portal.example.test/guardian');expect(updated.subject).toBe('Your appointment details have been updated');
});

it('does not send an outdated booking confirmation if delivery resumes after the appointment has started',async()=>{
 const h=harness();h.appointments.get(1).status='scheduled';await h.service.queue(1,{eventType:'created'});h.advance(60*48);await h.service.process(1);
 expect(h.notices[0].status).toBe('skipped');expect(h.deps.sendEmail).not.toHaveBeenCalled();expect(h.deps.sendSms).not.toHaveBeenCalled();
});

it('does not count an earlier booking email as sent by a later explicit no-send cancellation',async()=>{const h=harness();await h.service.queue(1,{eventType:'created'});h.advance(61);await h.service.process(1);h.deliveries.push({id:999,status:'sent',channel:'email'});h.appointments.get(1).status='canceled_by_provider';const result=await h.service.queue(1,{eventType:'canceled',facts:{notificationMode:'none'}});expect(result.sent).toBe(0);expect(result.deliveries).toEqual([]);expect(h.deliveries.some(row=>row.status==='sent')).toBe(true);});

it('sends the finalized no-show provider copy separately, with no guardian addresses or receipt tokens in its message',async()=>{
 const h=harness();h.advance(1931);h.appointments.get(1).status='no_show';h.deps.providerRecipient=vi.fn(async()=>({key:'provider:5',role:'provider',userId:5,email:'provider@example.test',authorized:true}));
 // The service captures dependency methods at construction, so replace its
 // recipient dependency through the shared mutable object used by the harness.
 h.service=createAppointmentScheduleNoticeService({...h.deps,providerRecipient:h.deps.providerRecipient});
 await h.service.queue(1,{eventType:'no_show',sendImmediately:true,facts:{reviewedAttendanceOutcome:true,noShowReviewFinalized:true,copyProvider:true,reasonCategory:'attendance_no_show'}});await h.service.process(1);
 expect(h.deps.sendEmail).toHaveBeenCalledTimes(2);const copy=h.deps.sendEmail.mock.calls.find(([args])=>args.to==='provider@example.test')[0];expect(copy.text).toContain('appointment #1');expect(copy.text).not.toContain('client@example.test');expect(copy.text).not.toContain('/receipt');
});

it('keeps a no-show due now separate from another appointment and sends even if a greeting lookup fails',async()=>{
 const h=harness();
 Object.assign(h.appointments.get(1),{status:'no_show',businessType:'tutoring',startAt:'2030-01-01T08:00:00Z',endAt:'2030-01-01T09:00:00Z'});
 h.appointments.set(2,{...h.appointments.get(1),id:2,businessType:'counseling',status:'scheduled',startAt:'2030-01-02T12:00:00Z',endAt:'2030-01-02T13:00:00Z'});
 h.deps.missedNoticeNames=vi.fn(async()=>{throw Object.assign(new Error('greeting unavailable'),{code:'LOOKUP_FAILED'});});
 h.deps.providerRecipient=vi.fn(async()=>({key:'provider:5',role:'provider',userId:5,email:'provider@example.test',authorized:true}));
 h.service=createAppointmentScheduleNoticeService(h.deps);
 await h.service.queue(2,{eventType:'created'});
 const reminderDate=h.notices[0].fire_at;
 await h.service.queue(1,{eventType:'no_show',sendImmediately:true,channels:['email'],facts:{reviewedAttendanceOutcome:true,noShowReviewFinalized:true,copyProvider:true}});
 await h.service.process(2);
 expect(h.notices[0].fire_at).toBe(reminderDate);
 expect(h.deps.sendEmail.mock.calls.map(([message])=>message.to)).toEqual(['client@example.test','provider@example.test']);
 expect(h.deps.sendEmail.mock.calls.every(([message])=>message.entries[0].appointment.id===1)).toBe(true);
});

it('adds an appointment button and fallback when delivering an already reviewed plain-text family letter',async()=>{
 const h=harness();h.deps.familyRecipients.mockResolvedValue({hasRelationships:true,recipients:[{key:'guardian:9',userId:9,role:'guardian',email:'guardian@example.test'}]});
 h.deps.portal.mockResolvedValue('https://auricwell.com/itsco/guardian?panel=appointments&clientId=8&appointmentId=1');
 const letter={subject:'Reviewed cancellation',text:'Your appointment was canceled. Review your current appointments.'};
 await h.service.queue(1,{eventType:'canceled',facts:{clientFacingReason:'Schedule change',followUpAction:'none',reviewedMessage:{guardian:letter}},sendImmediately:true});await h.service.process(1);
 const sent=h.deps.sendEmail.mock.calls[0]?.[0];expect(sent).toBeTruthy();expect(sent.text).toContain(letter.text);expect(sent.text).toContain('https://auricwell.com/itsco/guardian');expect(sent.html).toContain('data-appointment-action="primary"');expect(sent.html).toContain('data-appointment-fallback="true"');expect(sent.html).toContain('https://auricwell.com/itsco/guardian');
});

it('gives an authorized pending family its existing recipient-checked setup action on a reviewed cancellation letter',async()=>{
 const h=harness();h.deps.consent.mockResolvedValue({email:true,emailAddress:'guardian@example.test',guardianUserId:9});h.deps.familyRecipients.mockResolvedValue({hasRelationships:true,recipients:[{key:'guardian:9',userId:9,role:'guardian',email:'guardian@example.test'}]});
 const setup={label:'Set up your portal now',url:'https://auricwell.com/api/public/appointment-response/portal-setup/synthetic-only'};
 h.deps.portalAccess.mockResolvedValue(setup);
 const letter={subject:'Reviewed cancellation',text:'Your appointment was canceled.'};
 await h.service.queue(1,{eventType:'canceled',facts:{clientFacingReason:'Schedule change',followUpAction:'none',reviewedMessage:{guardian:letter}},sendImmediately:true});await h.service.process(1);
 const sent=h.deps.sendEmail.mock.calls[0]?.[0];expect(sent).toBeTruthy();expect(sent.text).toContain(letter.text);expect(sent.text).toContain(setup.url);expect(sent.html).toContain('Set up your portal now');expect(sent.html).toContain(setup.url);
 expect(h.deps.portalAccess).toHaveBeenCalledWith(expect.objectContaining({clientId:8,to:'guardian@example.test'}));
 const delivery=h.deliveries.find(row=>row.channel==='email');expect(JSON.parse(h.deps.decrypt(delivery.message_json)).html).toContain(setup.url);
});

it.each(['occurrence','future'])('keeps the no-email/text choice suppressed through the buffered delivery worker for %s scope',async scope=>{
 const h=harness();h.appointments.get(1).status='canceled_by_organization';
 const result=await h.service.queue(1,{eventType:'canceled',actorUserId:9,facts:{notificationMode:'none',clientFacingReason:'',cancellationScope:scope,followUpAction:'none'}});
 expect(result.pending).toBe(0);expect(result.sent).toBe(0);expect(result.suppressed).toBeGreaterThan(0);
 h.advance(120);await h.service.process(1);expect(h.deps.sendEmail).not.toHaveBeenCalled();expect(h.deps.sendSms).not.toHaveBeenCalled();expect(h.notices.every(row=>row.status==='suppressed')).toBe(true);
 expect(h.deps.communication).not.toHaveBeenCalled();
 expect(h.deps.log).toHaveBeenCalledWith(expect.objectContaining({createdByUserId:9,metadata:expect.objectContaining({deliveryStatus:'suppressed'})}));
});
