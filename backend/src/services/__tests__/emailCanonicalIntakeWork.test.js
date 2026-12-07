import { afterEach, expect, it, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
vi.mock('../../config/database.js', () => ({ default: {} }));
vi.mock('../schoolGmailOwnership.service.js', () => ({ applySchoolGmailOwnership: vi.fn() }));
vi.mock('../sharedSupportEmailAccess.service.js', () => ({ inboundSupportTargetScope: () => 'tenant' }));
vi.mock('../../utils/supportTicketCrypto.js', () => ({ decryptTicketRow: row => row, decryptTicketMessageRow: row => row }));
vi.mock('../supportEmailEncryption.js', () => ({ encryptSupportEmailText: plain => ({ plain,ciphertext:null,iv:null,authTag:null,keyId:null }) }));
vi.mock('../supportTicketEmail.service.js', () => ({ preserveSupportTicketEmailCanonical: vi.fn(), resolveSupportTicketEmailThread: async ticket => ({canonicalTicketId:ticket.id}) }));
vi.mock('../unifiedEmail/ticketInboundAttachments.service.js', () => ({ listTicketAttachments: vi.fn(),markTicketInboundAttachmentsComplete: vi.fn(),persistGmailAttachmentsForTicket: vi.fn() }));
import { ingestSupportTicketEmail } from '../supportTicketEmailInbound.service.js';

const opened=[];
afterEach(()=>{ for(const sql of opened.splice(0)) sql.close(); });
function fixture() {
  const sql=new DatabaseSync(':memory:');opened.push(sql);
  sql.function('GET_LOCK',()=>1);sql.function('RELEASE_LOCK',()=>1);
  sql.exec(`CREATE TABLE support_tickets(id INTEGER PRIMARY KEY,agency_id INTEGER,school_organization_id INTEGER,client_id INTEGER,
    source_channel TEXT,created_by_source_key TEXT,source_email_from TEXT,source_email_message_id TEXT,source_email_thread_id TEXT,
    source_email_subject TEXT,subject TEXT,topic TEXT,claimed_by_user_id INTEGER,status TEXT,updated_at TEXT,
    ai_draft_response TEXT,ai_draft_status TEXT,ai_draft_review_state TEXT,ai_draft_metadata_json TEXT);
    CREATE TABLE support_ticket_messages(id INTEGER PRIMARY KEY,ticket_id INTEGER,author_user_id INTEGER,author_role TEXT,
      body TEXT,body_ciphertext TEXT,body_iv TEXT,body_auth_tag TEXT,encryption_key_id TEXT,is_internal INTEGER,created_at TEXT,is_deleted INTEGER DEFAULT 0);
    CREATE TABLE support_ticket_email_messages(id INTEGER PRIMARY KEY,ticket_id INTEGER,ticket_message_id INTEGER,agency_id INTEGER,
      direction TEXT,send_status TEXT,from_email TEXT,from_name TEXT,to_json TEXT,cc_json TEXT,subject TEXT,internet_message_id TEXT,
      internet_message_id_hash TEXT,in_reply_to TEXT,references_header TEXT,gmail_message_id TEXT,gmail_thread_id TEXT,sent_at TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,is_automated_notice INTEGER,communication_id INTEGER,client_request_key TEXT,UNIQUE(agency_id,internet_message_id_hash));
    CREATE TABLE communication_conversations(id INTEGER PRIMARY KEY,agency_id INTEGER,support_ticket_id INTEGER,archived_at TEXT);
    CREATE TABLE communication_messages(id INTEGER PRIMARY KEY,conversation_id INTEGER,internet_message_id TEXT);
    INSERT INTO support_tickets(id,agency_id,school_organization_id,source_channel,source_email_from,source_email_message_id,
      source_email_thread_id,claimed_by_user_id,status,subject,ai_draft_metadata_json)
      VALUES(20,7,7,'email','requester@family.test','<original@family.test>','thread-20',3,'closed','Portal help','{}');
    INSERT INTO communication_conversations VALUES(10,7,20,'2026-12-05');`);
  const execute=async(query,values=[])=>{
    if(query.includes('GET_LOCK('))return [[{acquired:1}]];
    if(query.includes('RELEASE_LOCK('))return [[{released:1}]];
    const translated=query.replace(/ FOR UPDATE/g,'').replace(/CAST\(\? AS JSON\)/g,'json(?)');
    const params=values.map(value=>value instanceof Date?value.toISOString():value);
    const statement=sql.prepare(translated);
    if(/^SELECT/.test(translated))return [statement.all(...params)];
    const result=statement.run(...params);return [{insertId:result.lastInsertRowid,affectedRows:result.changes}];
  };
  const db={execute,beginTransaction:async()=>sql.exec('BEGIN'),commit:async()=>sql.exec('COMMIT'),rollback:async()=>{if(sql.isTransaction)sql.exec('ROLLBACK');},release:vi.fn()};
  const generateDraft=vi.fn().mockResolvedValue(null),notifySchoolReply=vi.fn().mockResolvedValue(null),notifySupport=vi.fn().mockResolvedValue(null),captureExternalReplyReview=vi.fn().mockResolvedValue(null);
  const dependencies={database:{execute,getConnection:async()=>db},persistAttachments:async()=>({complete:true}),generateDraft,
    syncInbox:vi.fn().mockResolvedValue(null),notifySchoolReply,notifySupport,review:{captureExternalReplyReview}};
  const input={agencyId:7,threadId:'thread-20',inReplyTo:'<original@family.test>',messageId:'<new@family.test>',fromEmail:'requester@family.test',
    bodyText:'Please help with the portal.',subject:'Re: Portal help',recipients:['support@tenant.test'],gmailMessageId:'g-1',payload:{headers:[]},receivedAt:new Date('2026-12-06T17:00:00Z')};
  return {sql,input,dependencies,generateDraft,notifySchoolReply,notifySupport,captureExternalReplyReview};
}

it('a new canonical human reply reopens the same ticket and preserves its explicit claimant',async()=>{
  const f=fixture();const result=await ingestSupportTicketEmail(f.input,f.dependencies);
  expect(result.ticketId).toBe(20);
  expect(f.sql.prepare('SELECT status,claimed_by_user_id FROM support_tickets').get()).toMatchObject({status:'open',claimed_by_user_id:3});
  expect(f.sql.prepare('SELECT COUNT(*) n FROM support_tickets').get().n).toBe(1);
  expect(f.sql.prepare('SELECT is_automated_notice FROM support_ticket_email_messages').get().is_automated_notice).toBe(0);
  expect(f.generateDraft).toHaveBeenCalledOnce();expect(f.notifySupport).toHaveBeenCalledOnce();
});

it('canonical automation is stored with its own provenance without reopening, drafting or notifying',async()=>{
  const f=fixture();await ingestSupportTicketEmail({...f.input,headers:{autoSubmitted:'auto-generated'}},f.dependencies);
  expect(f.sql.prepare('SELECT status,claimed_by_user_id FROM support_tickets').get()).toMatchObject({status:'closed',claimed_by_user_id:3});
  expect(f.sql.prepare('SELECT archived_at FROM communication_conversations').get().archived_at).toBe('2026-12-05');
  expect(f.sql.prepare('SELECT is_automated_notice FROM support_ticket_email_messages').get().is_automated_notice).toBe(1);
  expect(f.generateDraft).not.toHaveBeenCalled();expect(f.notifySchoolReply).not.toHaveBeenCalled();expect(f.notifySupport).not.toHaveBeenCalled();
});

it('retrying a stored automated receipt without headers cannot turn it into human work',async()=>{
  const f=fixture();await ingestSupportTicketEmail({...f.input,headers:{autoSubmitted:'auto-generated'}},f.dependencies);
  const replay=await ingestSupportTicketEmail(f.input,f.dependencies);
  expect(replay.duplicate).toBe(true);expect(f.generateDraft).not.toHaveBeenCalled();expect(f.notifySupport).not.toHaveBeenCalled();
  expect(f.sql.prepare('SELECT status FROM support_tickets').get().status).toBe('closed');
  expect(f.sql.prepare('SELECT COUNT(*) n FROM support_ticket_messages').get().n).toBe(1);
});

it('a human staff copy retains its existing reply review and does not become an automated notice',async()=>{
  const f=fixture();await ingestSupportTicketEmail({...f.input,fromEmail:'support@tenant.test',staffCopy:true,staffUserId:2},f.dependencies);
  expect(f.sql.prepare('SELECT status FROM support_tickets').get().status).toBe('closed');
  expect(f.sql.prepare('SELECT direction,is_automated_notice FROM support_ticket_email_messages').get()).toMatchObject({direction:'outbound',is_automated_notice:0});
  expect(f.captureExternalReplyReview).toHaveBeenCalledOnce();expect(f.generateDraft).not.toHaveBeenCalled();
});
