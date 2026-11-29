import {expect,it} from 'vitest';
import {sessionCommunicationTimeline, appointmentNotificationItems} from '../sessionCommunicationTimeline.js';
it('shows failed, skipped and queued notification outcomes even without a successful-send log',()=>{
 const rows=sessionCommunicationTimeline(['failed','skipped','pending'].map((status,index)=>({id:index+1,status,channel:'email',scheduledFor:'2026-11-14 20:00:00',errorMessage:status==='failed'?'Mailbox rejected the email':null})),[]);
 expect(rows.map(row=>row.metadata.deliveryStatus)).toEqual(['failed','skipped','pending']);expect(rows[0].metadata.reason).toBe('Mailbox rejected the email');
});
it('replaces an outbound send log with its actual delivery row while retaining replies',()=>{
 const rows=sessionCommunicationTimeline([{id:4,status:'sent',channel:'email',sentAt:'2026-11-13 20:00:00'}],[{id:9,reminderId:4,direction:'outbound',bodyPreview:'Friendly reminder',metadata:{recipient:'parent@example.test'}},{id:10,reminderId:4,direction:'inbound',kind:'notification_reply',metadata:{body:'Thanks!'}}]);
 expect(rows).toHaveLength(2);expect(rows[0]).toMatchObject({category:'notifications',bodyPreview:'Friendly reminder',metadata:{deliveryStatus:'sent',recipient:'parent@example.test'}});expect(rows[1]).toMatchObject({category:'replies',metadata:{body:'Thanks!'}});
});

it('keeps a confirmed delivery receipt when the reminder job recorded the handoff as sent', () => {
  const [row] = sessionCommunicationTimeline(
    [{ id: 4, status: 'sent', channel: 'email', sentAt: '2026-11-21 16:00:00' }],
    [{ reminderId: 4, direction: 'outbound', metadata: { deliveryStatus: 'delivered', deliveredAt: '2026-11-21 16:00:03' } }]
  );
  expect(row.metadata).toMatchObject({ deliveryStatus: 'delivered', deliveredAt: '2026-11-21 16:00:03' });
});

it('shows booking delivery receipts and skipped reminders while excluding replies', () => {
  const items = appointmentNotificationItems([{ id: 4, channel: 'sms', status: 'skipped', skipReason: 'no_consent' }], [
    { id: 7, direction: 'outbound', channel: 'email', bodyPreview: 'Confirmation', metadata: { eventType: 'created', deliveryStatus: 'sent' } },
    { id: 8, direction: 'inbound', channel: 'sms', metadata: { deliveryStatus: 'received' } }
  ]);
  expect(items).toHaveLength(2);
  expect(items[0]).toMatchObject({ channel: 'sms', status: 'skipped', reason: 'Recorded text consent is missing or was withdrawn.' });
  expect(items[1]).toMatchObject({ label: 'Booking confirmation', channel: 'email', status: 'sent', bodyPreview: 'Confirmation' });
});

it('shows saved email availability and open evidence instead of the old text-message draft',()=>{const [row]=sessionCommunicationTimeline([{id:4,status:'sent',channel:'email',messageBody:'Reply Y to confirm.'}],[{reminderId:4,direction:'outbound',bodyPreview:'Reply Y to confirm.',metadata:{bodyRendered:true,emailRecordAvailable:true,communicationId:10,openedAt:'2026-11-29 10:00:00',openTrackingAvailable:true}}]);expect(row.bodyPreview).not.toContain('Reply Y');expect(row.metadata).toMatchObject({communicationId:10,openedAt:'2026-11-29 10:00:00',openTrackingAvailable:true});});

it('presents a saved portal notice distinctly from scheduling activity while using the existing storage kind',()=>{const [row]=sessionCommunicationTimeline([],[{id:3,kind:'other',channel:'in_app',direction:'outbound',metadata:{portalNotice:true,deliveryStatus:'sent'}}]);expect(row).toMatchObject({kind:'Portal schedule update',channel:'in_app',metadata:{deliveryStatus:'sent'}});});
