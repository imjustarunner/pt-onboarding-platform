import {beforeEach,expect,it,vi} from 'vitest';
import {createHash} from 'node:crypto';
const m=vi.hoisted(()=>({review:vi.fn(),access:vi.fn(),participants:vi.fn(),markUnread:vi.fn(),trust:vi.fn(),contact:vi.fn(),canSee:vi.fn(),clientAccess:vi.fn(),membership:vi.fn(),connection:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{getConnection:m.connection}}));
vi.mock('../communicationReviewerAccess.service.js',()=>({resolveCommunicationReviewer:m.review}));
vi.mock('../communicationAccess.service.js',()=>({requireConversationAccess:m.access}));
vi.mock('../../models/CommunicationConversation.model.js',()=>({default:{listParticipants:m.participants,markUnread:m.markUnread}}));
vi.mock('../../models/UserCommunicationContact.model.js',()=>({default:{upsertSafe:m.trust}}));
vi.mock('../../models/AgencyContact.model.js',()=>({default:{findById:m.contact}}));
vi.mock('../contactAccess.service.js',()=>({userCanSeeContact:m.canSee}));
vi.mock('../clientRecordAccess.service.js',()=>({resolveClientRecordAccess:m.clientAccess}));
vi.mock('../clientServiceEnrollment.service.js',()=>({clientAgencyMembership:m.membership}));
import {resolveUnknownSenderConversation} from '../resolveUnknownSender.service.js';
let db;
beforeEach(()=>{
 vi.resetAllMocks();m.review.mockResolvedValue({principal:{id:5,role:'support',scopedAgencyId:2}});
 m.access.mockResolvedValue({id:44,agency_id:2});m.participants.mockResolvedValue([{email:'sender@example.test',is_primary:1,display_name:'Synthetic sender'}]);
 m.trust.mockResolvedValue({id:8});m.clientAccess.mockResolvedValue({ok:true});m.membership.mockResolvedValue(true);
 db={beginTransaction:vi.fn(),execute:vi.fn(async sql=>sql.startsWith('SELECT')?[[{is_unknown_sender:1}]]:[{affectedRows:1}]),commit:vi.fn(),rollback:vi.fn(),release:vi.fn()};m.connection.mockResolvedValue(db);
});
const run=patch=>resolveUnknownSenderConversation({user:{id:5,role:'support'},userId:5,role:'support',agencyId:2,conversationId:44,mode:'known_only',...patch});
it('requires a current tenant reviewer before creating contacts or reading message participants',async()=>{
 m.review.mockRejectedValue(Object.assign(Error('provider in resource tenant'),{status:403}));
 await expect(run()).rejects.toMatchObject({status:403});
 expect(m.trust).not.toHaveBeenCalled();expect(m.participants).not.toHaveBeenCalled();expect(m.connection).not.toHaveBeenCalled();
});
it('requires the persisted conversation tenant and existing mailbox permission',async()=>{
 m.access.mockResolvedValue({id:44,agency_id:3});await expect(run()).rejects.toMatchObject({status:404});expect(m.trust).not.toHaveBeenCalled();
 m.access.mockRejectedValue(Object.assign(Error('private mailbox'),{status:404}));await expect(run()).rejects.toMatchObject({status:404});expect(m.trust).not.toHaveBeenCalled();
});
it('does not accept an unauthenticated actor or an unrelated sender override',async()=>{
 await expect(run({user:null})).rejects.toMatchObject({status:403});
 await expect(run({email:'different@example.test'})).rejects.toMatchObject({status:409});expect(m.trust).not.toHaveBeenCalled();
});
it('does not attach a client from another tenant or an unauthorized contact',async()=>{
 m.membership.mockResolvedValue(false);await expect(run({clientId:9})).rejects.toMatchObject({status:403});expect(m.trust).not.toHaveBeenCalled();
 m.contact.mockResolvedValue({id:10,agency_id:3,is_active:1});await expect(run({mode:'existing_contact',existingContactId:10})).rejects.toMatchObject({status:404});expect(m.trust).not.toHaveBeenCalled();
});
it('clears only the reviewed resource and journals the real reviewer in the same transaction',async()=>{
 expect(await run()).toMatchObject({conversationId:44,markedUnread:true});
 const update=db.execute.mock.calls.find(([sql])=>sql.startsWith('UPDATE'));expect(update[0]).toContain('AND agency_id = ?');expect(update[1]).toEqual([44,2]);
 const journal=db.execute.mock.calls.find(([sql])=>sql.startsWith('INSERT INTO communication_sender_review_events'));expect(journal[1]).toEqual([2,44,5,'known_only',createHash('sha256').update('sender@example.test').digest('hex'),1]);
 expect(db.commit).toHaveBeenCalledOnce();expect(db.rollback).not.toHaveBeenCalled();
 expect(m.markUnread).toHaveBeenCalledWith(44,5);expect(m.review).toHaveBeenCalledTimes(2);
});
it('rolls back shared promotion when its attribution cannot be recorded',async()=>{
 const execute=db.execute.getMockImplementation();db.execute.mockImplementation((sql,p)=>sql.startsWith('INSERT INTO communication_sender_review_events')?Promise.reject(Error('journal unavailable')):execute(sql,p));
 await expect(run()).rejects.toThrow('journal unavailable');expect(db.rollback).toHaveBeenCalledOnce();expect(db.commit).not.toHaveBeenCalled();expect(m.markUnread).not.toHaveBeenCalled();
});
