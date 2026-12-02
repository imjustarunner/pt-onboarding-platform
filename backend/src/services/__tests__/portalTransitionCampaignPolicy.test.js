import {it,expect,vi} from 'vitest';
import {transitionWindow,transitionEnabled,transitionPractice,transitionCandidateAllowed,dispatchTransitionWindow} from '../portalTransitionCampaignPolicy.js';
import {familyNotificationCategory} from '../../utils/familyNotificationChoices.js';
import {redactPrivateBillingUrl} from '../../utils/sanitizeRequest.js';

it.each([
  ['2026-12-01T15:59:59Z',null],['2026-12-01T16:00:00Z','2026-12-01:09'],
  ['2026-12-01T16:29:59Z','2026-12-01:09'],['2026-12-01T16:30:00Z',null],
  ['2026-12-01T22:00:00Z','2026-12-01:15'],['2026-12-01T23:00:00Z',null],
  ['2027-03-14T15:00:00Z','2027-03-14:09'],['2027-07-04T21:00:00Z','2027-07-04:15'],
  ['2027-11-07T16:00:00Z','2027-11-07:09']
])('uses approved Mountain windows including weekends and DST: %s',(date,key)=>expect(transitionWindow(new Date(date))).toBe(key));
it('needs both activation and an attributable approval reference',()=>{
  expect(transitionEnabled({})).toBe(false);
  expect(transitionEnabled({PORTAL_TRANSITION_CAMPAIGN_ENABLED:'true'})).toBe(false);
  expect(transitionEnabled({PORTAL_TRANSITION_CAMPAIGN_ENABLED:'true',PORTAL_TRANSITION_CAMPAIGN_APPROVAL_REFERENCE:'owner-chat-20261201'})).toBe(true);
  expect(transitionPractice('unrelated')).toBeNull();
  expect(transitionPractice('nlu').from).toBe('support@nextleveluplcc.com');
});
const candidate={agency_slug:'itsco',email:'family@example.test',access_enabled:1,permissions_json:{},has_password:0,has_signed_in:0};
it.each([{has_password:1},{has_signed_in:'1'},{previous_invite:1},{ambiguous_email:1},{email:'testing@itsco.health'},
  {email:'qa@example.com'},{access_enabled:0},{permissions_json:'bad'},
  ...['noContact','no_contact','contactRestricted','revoked','relationshipRevoked','noView','noViewOtherGuardian','pendingGuardianVerification','coGuardianInviteRestricted','billingOnly'].map(key=>({permissions_json:{[key]:true}}))
])('excludes unsafe or already-activated audiences %j',patch=>expect(transitionCandidateAllowed({...candidate,...patch})).toBe(false));
it('accepts an authorized pending family and uses enrollment email preferences',()=>{
  expect(transitionCandidateAllowed(candidate)).toBe(true);
  expect(familyNotificationCategory('portal_transition_campaign')).toBe('enrollment');
  expect(redactPrivateBillingUrl('/api/public/portal-transition-texts/private-token?phone=secret')).toBe('/api/public/portal-transition-texts/[REDACTED]');
});

function fixture() {
  let time=new Date('2026-12-01T16:00:00Z');
  const items=Array.from({length:120},(_,i)=>({id:i+1,agency_id:i%2?2:6,state:'queued'}));
  const windows=new Map();
  const store={
    openWindow:vi.fn(async key=>{if(!windows.has(key))windows.set(key,{attempts:0,cutoff:items.length});return windows.get(key);}),
    claimNext:vi.fn(async key=>{const run=windows.get(key);if(run.attempts>=50)return null;
      const item=items.find(i=>i.id<=run.cutoff&&['queued','held'].includes(i.state)&&i.last_window!==key);
      if(!item)return null;run.attempts++;Object.assign(item,{state:'sending',last_window:key});return item;}),
    finish:vi.fn(async(item,state)=>{item.state=state;}),completeWindow:vi.fn(async key=>{windows.get(key).completed_at=true;})
  };
  const prepare=vi.fn(async()=>({ready:true}));
  const deliver=vi.fn(async item=>({id:'provider-'+item.id}));
  const canRun=vi.fn(async()=>true);
  return {items,store,prepare,deliver,canRun,now:()=>time,setTime:value=>{time=new Date(value);}};
}
it('caps the shared batch at 50, persists completion across repeats, and sends the next 50 at 3 PM',async()=>{
  const f=fixture();await dispatchTransitionWindow(f);
  expect(f.deliver).toHaveBeenCalledTimes(50);
  expect(new Set(f.deliver.mock.calls.map(([i])=>i.agency_id)).size).toBe(2);
  await dispatchTransitionWindow(f);expect(f.deliver).toHaveBeenCalledTimes(50);
  f.setTime('2026-12-01T22:00:00Z');await dispatchTransitionWindow(f);expect(f.deliver).toHaveBeenCalledTimes(100);
  f.setTime('2026-12-02T16:00:00Z');await dispatchTransitionWindow(f);expect(f.deliver).toHaveBeenCalledTimes(120);
});
it('new arrivals wait for the next scheduled window, even when today’s first batch has room',async()=>{
  const f=fixture();f.items.splice(5);await dispatchTransitionWindow(f);
  f.items.push({id:6,state:'queued'});await dispatchTransitionWindow(f);expect(f.deliver).toHaveBeenCalledTimes(5);
  f.setTime('2026-12-01T22:00:00Z');await dispatchTransitionWindow(f);expect(f.deliver).toHaveBeenCalledTimes(6);
});
it('holds definite blocks, skips changed eligibility and never retries uncertain delivery',async()=>{
  const f=fixture();f.items.splice(3);
  f.prepare.mockImplementation(async item=>item.id===1?{ready:false,ineligible:true,reason:'signed_in'}:{ready:true});
  f.deliver.mockImplementation(async item=>{if(item.id===2)throw Error('provider timed out');return {skipped:true,reason:'preferences_changed'};});
  await dispatchTransitionWindow(f);expect(f.items.map(i=>i.state)).toEqual(['waiting','unknown','held']);
  f.setTime('2026-12-01T22:00:00Z');await dispatchTransitionWindow(f);
  expect(f.deliver.mock.calls.filter(([item])=>item.id===2)).toHaveLength(1);
});
it('stops before dispatch when the window closes during preparation',async()=>{
  const f=fixture();f.prepare.mockImplementation(async()=>{f.setTime('2026-12-01T16:30:00Z');return {ready:true};});
  await dispatchTransitionWindow(f);expect(f.deliver).not.toHaveBeenCalled();expect(f.items[0].state).toBe('held');
});
it('does not run on a retired revision or outside the scheduled window',async()=>{
  const f=fixture();f.canRun.mockResolvedValue(false);await dispatchTransitionWindow(f);expect(f.store.openWindow).not.toHaveBeenCalled();
  f.canRun.mockResolvedValue(true);f.setTime('2026-12-01T20:00:00Z');await dispatchTransitionWindow(f);expect(f.store.openWindow).not.toHaveBeenCalled();
});
