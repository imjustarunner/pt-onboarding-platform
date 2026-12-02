import {beforeEach,expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()},onTableWrite:vi.fn()}));
import pool from '../../config/database.js';
import Inbox from '../../models/CommunicationInbox.model.js';
import Conversation from '../../models/CommunicationConversation.model.js';
import {communicationReadQuery} from '../communicationReadQuery.js';
import {createMobileConversaStore} from '../mobile/conversa.service.js';
beforeEach(()=>vi.resetAllMocks());
const identity={agency_id:10,id:1,identity_key:'support',display_name:'Support',from_email:'support@example.invalid'};
it('shares only in-flight sender work, evicts failures and retries on the next request',async()=>{
 const failure=Object.assign(new Error('Synthetic unavailable'),{code:'ECONNRESET'});
 pool.execute.mockRejectedValueOnce(failure);
 const results=await Promise.allSettled(Array.from({length:12},()=>Inbox.ensureFromSenderIdentities(10)));
 expect(results.every(r=>r.status==='rejected'&&r.reason===failure)).toBe(true);expect(pool.execute).toHaveBeenCalledTimes(1);
 pool.execute.mockResolvedValueOnce([[identity]]).mockResolvedValueOnce([{affectedRows:1}]);
 await expect(Inbox.ensureFromSenderIdentities(10)).resolves.toBeUndefined();expect(pool.execute).toHaveBeenCalledTimes(3);
});
it('bounds deadlock retries, never retries other errors, and never caches a persistent failure',async()=>{
 const deadlock=Object.assign(new Error('Synthetic deadlock'),{code:'ER_LOCK_DEADLOCK'});
 pool.execute.mockResolvedValueOnce([[identity]]).mockRejectedValueOnce(deadlock).mockRejectedValueOnce(deadlock).mockResolvedValueOnce([{affectedRows:1}]);
 await Inbox.ensureFromSenderIdentities(10);expect(pool.execute).toHaveBeenCalledTimes(4);
 pool.execute.mockReset().mockResolvedValueOnce([[identity]]).mockRejectedValue(deadlock);
 await expect(Inbox.ensureFromSenderIdentities(10)).rejects.toBe(deadlock);expect(pool.execute).toHaveBeenCalledTimes(4);
 const unavailable=Object.assign(new Error('Synthetic unavailable'),{code:'ECONNRESET'});
 pool.execute.mockReset().mockResolvedValueOnce([[identity]]).mockRejectedValue(unavailable);
 await expect(Inbox.ensureFromSenderIdentities(10)).rejects.toBe(unavailable);expect(pool.execute).toHaveBeenCalledTimes(2);
 pool.execute.mockReset().mockResolvedValue([[]]);await Inbox.ensureFromSenderIdentities(10);expect(pool.execute).toHaveBeenCalledTimes(1);
});
it('fails the shared summary statement and recovers with correspondence and notices from one fresh read',async()=>{
 const failure=Object.assign(new Error('Synthetic timeout'),{code:'ER_QUERY_TIMEOUT'});
 pool.execute.mockRejectedValueOnce(failure);await expect(Conversation.attentionSummary({agencyId:10,userId:1})).rejects.toBe(failure);
 pool.execute.mockReset().mockResolvedValueOnce([[
  {category:'correspondence',channel:'email',inbox_id:1,unread_count:7,total:9},
  {category:'provider_assignments',channel:'email',inbox_id:1,notice_unread_count:2,total:3},
  {category:'provider_assignments',channel:'email',inbox_id:2,notice_unread_count:1,total:4},
  {category:'enrollment_packets',channel:'email',inbox_id:1,notice_unread_count:0,total:2}
 ]]);
 const summary=await Conversation.attentionSummary({agencyId:10,userId:1});
 expect(summary.unread).toBe(7);expect(summary.channels.all).toBe(9);
 expect(summary.reviewByCategory).toEqual({provider_assignments:3,enrollment_packets:0,email_notifications:0});
 expect(pool.execute).toHaveBeenCalledTimes(1);
 expect(pool.execute.mock.calls[0][0]).toContain('MAX_EXECUTION_TIME(12000)');
});
it('propagates inbox/list and mobile count failures and permits a fresh request',async()=>{
 const failure=Object.assign(new Error('Synthetic timeout'),{code:'ER_QUERY_TIMEOUT'});
 pool.execute.mockRejectedValueOnce(failure);await expect(Inbox.listForAgency({agencyId:10,userId:1})).rejects.toBe(failure);
 pool.execute.mockRejectedValueOnce(failure);await expect(Conversation.list({agencyId:10,userId:1})).rejects.toBe(failure);
 const execute=vi.fn(async sql=>{if(sql.includes('COUNT(*) AS total'))throw failure;return [[]];});const store=createMobileConversaStore({execute});
 await expect(store.emailInbox(1,{agencyId:10})).rejects.toBe(failure);execute.mockResolvedValue([[{id:null,_mobile_counts:[]}]]);await expect(store.emailInbox(1,{agencyId:10})).resolves.toEqual([[],[]]);
});

it('uses parameterized text reads and rejects placeholder mismatches before executing SQL',async()=>{
 const db={query:vi.fn(async()=>[[{n:1}]]),execute:vi.fn()};
 await communicationReadQuery(db,'SELECT ? AS n',["quote\" and question? and apostrophe'"]);
 expect(db.query).toHaveBeenCalledWith('SELECT ? AS n',["quote\" and question? and apostrophe'"]);expect(db.execute).not.toHaveBeenCalled();
 expect(()=>communicationReadQuery(db,"SELECT '?' AS n",[])).toThrow('placeholder mismatch');
});

it('rejects an incomplete combined mobile result instead of inventing empty badges',async()=>{
 const execute=vi.fn(async()=>[[]]);const store=createMobileConversaStore({execute});
 await expect(store.emailInbox(1,{agencyId:10})).rejects.toMatchObject({code:'COMMUNICATIONS_READ_RESULT_INVALID'});
 execute.mockResolvedValue([[{id:null,_mobile_counts:'[]'}]]);await expect(store.emailInbox(1,{agencyId:10})).resolves.toEqual([[],[]]);
});
