import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({default:{},onTableWrite:vi.fn()}));
import { currentFamilyRoutingCandidates, reconcileFamilyConversationOwner, recordExplicitAssignment } from '../communicationRoutingProvenance.service.js';

const client = {id:7,agency_id:2,provider_id:12,organization_id:22,status:'ACTIVE'};
const service = (id,provider,extra={}) => ({id,client_id:7,agency_id:2,provider_user_id:provider,service_kind:'counseling',organization_id:22,is_active:1,service_status:'active',...extra});
describe('current care routing context', () => {
  it('uses current service ownership and ignores the historical appointment provider', () => {
    expect(currentFamilyRoutingCandidates({client,agencyId:2,appointment:{provider_user_id:12,business_type:'mental_health'},services:[service(3,19)]})).toEqual({ids:[19],reason:null});
  });
  it('never resurrects a stale chart provider after its service ends', () => {
    expect(currentFamilyRoutingCandidates({client,agencyId:2,services:[service(3,12,{is_active:0})]})).toMatchObject({ids:[],reason:'current_service_unavailable'});
  });
  it('keeps an explicitly unassigned service for support review', () => {
    expect(currentFamilyRoutingCandidates({client,agencyId:2,services:[service(3,null)]})).toMatchObject({ids:[],reason:'current_service_unassigned'});
  });
  it('does not select another school context', () => {
    expect(currentFamilyRoutingCandidates({client,agencyId:2,appointment:{business_type:'mental_health',school_organization_id:23},services:[service(3,19)]})).toMatchObject({ids:[],reason:'current_service_unavailable'});
  });
  it('respects the exact service enrollment recorded on a learning appointment', () => {
    expect(currentFamilyRoutingCandidates({client,agencyId:2,appointment:{business_type:'learning',learning_context_json:'{"serviceEnrollmentId":4}'},services:[service(3,19,{service_kind:'tutoring'}),service(4,20,{service_kind:'tutoring'})]})).toEqual({ids:[20],reason:null});
  });
  it('keeps multiple current assignments distinct instead of choosing the first', () => {
    expect(currentFamilyRoutingCandidates({client,agencyId:2,services:[service(3,19),service(4,20)]})).toEqual({ids:[19,20],reason:null});
  });
  it('does not use a different agency legacy provider or an ended legacy assignment', () => {
    expect(currentFamilyRoutingCandidates({client,agencyId:9})).toMatchObject({ids:[]});
    expect(currentFamilyRoutingCandidates({client,agencyId:2,assignments:[{provider_user_id:12,organization_id:22,is_active:0}]})).toMatchObject({ids:[]});
  });
  it('can use a unique legacy chart assignment when no service or ended assignment exists', () => {
    expect(currentFamilyRoutingCandidates({client,agencyId:2})).toEqual({ids:[12],reason:null});
  });
  it('requires support review when the clinical chart is terminated', () => {
    expect(currentFamilyRoutingCandidates({client:{...client,status:'TERMINATED'},agencyId:2,services:[service(3,19)]})).toMatchObject({ids:[],reason:'client_care_unavailable'});
  });
});

let state, db;
beforeEach(() => {
  state={conversation:{id:44,agency_id:2,channel:'email',owner_user_id:null,support_ticket_id:null},previous:null,
    client:{...client},services:[service(3,19)],assignments:[],links:[],eligible:19,ticket:null,writes:[]};
  db={execute:vi.fn(async (sql,p=[])=>{
    if(sql.includes('FROM communication_conversations c')) return [[state.conversation].filter(row=>row && row.id===p[0] && row.agency_id===p[1])];
    if(sql.includes('SELECT id,source_channel FROM support_tickets'))return [[state.ticket].filter(row=>row && row.id===p[0] && row.agency_id===p[1])];
    if(sql.startsWith('SELECT * FROM communication_routing_assignments'))return [state.previous?[{agency_id:2,...state.previous}]:[]];
    if(sql.startsWith('SELECT entity_id FROM communication_links'))return [state.links];
    if(sql.includes('SELECT c.* FROM clients'))return [[state.client].filter(Boolean)];
    if(sql.includes('FROM appointments a LEFT JOIN'))return [[{business_type:'mental_health',learning_context_json:null,school_organization_id:22}]];
    if(sql.includes('FROM client_service_enrollments e'))return [state.services];
    if(sql.includes('FROM client_provider_assignments p'))return [state.assignments];
    if(sql.includes('SELECT u.id FROM users u'))return [state.eligible ? [{id:state.eligible}]:[]];
    state.writes.push([sql,p]);
    if(sql.startsWith('UPDATE communication_conversations')) {
      expect(p.slice(1)).toEqual([44,2,state.conversation.owner_user_id]);
      state.conversation.owner_user_id=p[0];
    }
    return [{affectedRows:1,insertId:1}];
  })};
});
const route=overrides=>reconcileFamilyConversationOwner({database:db,conversationId:44,agencyId:2,clientId:7,appointmentId:20,sourceCommunicationId:51,...overrides});
describe('atomic assignment provenance boundary', () => {
  it('assigns a new family conversation before the transaction can commit it',async()=>{
    expect(await route()).toEqual({ownerUserId:19,source:'automatic_clinical',needsReview:false,reviewReason:null});
    expect(state.conversation.owner_user_id).toBe(19);
    expect(state.writes.some(([sql,p])=>sql.includes('INSERT INTO communication_routing_events')&&p[6]===null&&p[7]==='family_reply_router')).toBe(true);
    expect(db.execute.mock.calls.filter(([sql])=>sql.startsWith('SELECT')).every(([sql])=>sql.includes('FOR UPDATE'))).toBe(true);
  });
  it('moves only a recorded automatic assignment to the current provider',async()=>{
    state.conversation.owner_user_id=12;state.previous={source:'automatic_clinical',owner_user_id:12,client_id:7,needs_review:0};
    expect(await route()).toMatchObject({ownerUserId:19,needsReview:false});
    const event=state.writes.find(([sql])=>sql.includes('INSERT INTO communication_routing_events'))[1];
    expect(event).toEqual([44,2,7,'automatic_assignment',12,19,null,'family_reply_router',null,51]);
  });
  it.each([12,null])('preserves an explicit support assignment, including deliberate unassignment: %s',async owner=>{
    state.conversation.owner_user_id=owner;state.previous={source:'explicit_support',owner_user_id:owner,client_id:7,needs_review:0,review_reason:null};
    expect(await route()).toMatchObject({ownerUserId:owner,source:'explicit_support',needsReview:false});
    expect(state.writes).toEqual([]);
    expect(db.execute.mock.calls.some(([sql])=>sql.includes('SELECT c.* FROM clients'))).toBe(false);
  });
  it('preserves non-null legacy ownership and makes the missing provenance reviewable',async()=>{
    state.conversation.owner_user_id=12;
    expect(await route()).toMatchObject({ownerUserId:12,source:'legacy_unknown',needsReview:true,reviewReason:'unverified_existing_assignment'});
    expect(state.writes.some(([sql])=>sql.startsWith('UPDATE communication_conversations'))).toBe(false);
  });
  it('detects an out-of-band owner change rather than overriding it',async()=>{
    state.conversation.owner_user_id=20;state.previous={source:'automatic_clinical',owner_user_id:12,client_id:7};
    expect(await route()).toMatchObject({ownerUserId:20,source:'legacy_unknown',needsReview:true});
  });
  it('clears an ineligible automatic owner and retains the mail for support review',async()=>{
    state.conversation.owner_user_id=12;state.previous={source:'automatic_clinical',owner_user_id:12,client_id:7};state.eligible=null;
    expect(await route()).toMatchObject({ownerUserId:null,needsReview:true,reviewReason:'current_provider_ineligible'});
  });
  it('refuses to guess between current providers',async()=>{
    state.services.push(service(4,20));
    expect(await route()).toMatchObject({ownerUserId:null,needsReview:true,reviewReason:'multiple_current_providers'});
  });
  it('does not use canonical ticket ownership as clinical routing authority',async()=>{
    state.conversation.support_ticket_id=90;state.ticket={id:90,agency_id:2,source_channel:'email'};state.conversation.owner_user_id=12;
    expect(await route()).toMatchObject({ownerUserId:12,source:'explicit_support',needsReview:false,reviewReason:null});
    const ticketReads=db.execute.mock.calls.filter(([sql])=>sql.includes('FROM support_tickets'));
    expect(ticketReads).toHaveLength(1);expect(ticketReads[0][0]).not.toMatch(/FOR UPDATE|FOR SHARE/);
    expect(ticketReads[0][1]).toEqual([90,2]);
    expect(state.writes.some(([sql])=>sql.startsWith('UPDATE communication_conversations') || sql.includes('UPDATE support_tickets'))).toBe(false);
  });
  it('leaves a legacy related app ticket independent from native family ownership',async()=>{
    state.conversation.support_ticket_id=90;state.ticket={id:90,agency_id:2,source_channel:'app'};
    expect(await route()).toMatchObject({ownerUserId:19,source:'automatic_clinical',needsReview:false});
  });
  it.each([null,{id:90,agency_id:3,source_channel:'email'}])('does not route an absent or cross-tenant ticket association: %s',async ticket=>{
    state.conversation.support_ticket_id=90;state.ticket=ticket;
    await expect(route()).rejects.toMatchObject({status:409,code:'COMMUNICATION_ROUTING_REVIEW_REQUIRED'});
    expect(state.writes).toEqual([]);
  });
  it('fails before writes for a different client or tenant',async()=>{
    state.previous={source:'automatic_clinical',owner_user_id:null,client_id:8};
    await expect(route()).rejects.toMatchObject({status:409});expect(state.writes).toEqual([]);
    await expect(route({agencyId:3})).rejects.toMatchObject({status:404});expect(state.writes).toEqual([]);
    state.previous={source:'automatic_clinical',owner_user_id:null,client_id:7,agency_id:3};
    await expect(route()).rejects.toMatchObject({status:409});expect(state.writes).toEqual([]);
  });
  it('does not attach the reply to an existing thread filed to another child',async()=>{
    state.links=[{entity_id:8}];await expect(route()).rejects.toMatchObject({status:409});expect(state.writes).toEqual([]);
  });
  it('propagates journal failures so the caller rolls the message and assignment transaction back',async()=>{
    const execute=db.execute.getMockImplementation();
    db.execute.mockImplementation((sql,p)=>sql.includes('INSERT INTO communication_routing_events')?Promise.reject(Error('synthetic journal outage')):execute(sql,p));
    await expect(route()).rejects.toThrow('synthetic journal outage');
  });
  it('records explicit ownership with the actual prior owner and authenticated actor',async()=>{
    state.conversation.owner_user_id=19;
    await recordExplicitAssignment({database:db,conversationId:44,agencyId:2,ownerUserId:19,previousOwnerUserId:12,actorUserId:5});
    const event=state.writes.find(([sql])=>sql.includes('INSERT INTO communication_routing_events'))[1];
    expect(event).toEqual([44,2,null,'explicit_assignment',12,19,5,'user',null,null]);
  });
  it('refuses to certify a mismatched assignment or invent its prior owner',async()=>{
    await expect(recordExplicitAssignment({database:db,conversationId:44,agencyId:2,ownerUserId:19,previousOwnerUserId:null,actorUserId:5})).rejects.toMatchObject({status:409});
    await expect(recordExplicitAssignment({database:db,conversationId:44,agencyId:2,ownerUserId:null,actorUserId:5})).rejects.toMatchObject({status:400});
    expect(state.writes).toEqual([]);
  });
});
