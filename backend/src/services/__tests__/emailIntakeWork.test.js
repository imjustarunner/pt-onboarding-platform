import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
const database = vi.hoisted(() => ({ getConnection: vi.fn() }));
const route = vi.hoisted(() => vi.fn());
vi.mock('../../config/database.js', () => ({ default: database }));
vi.mock('../grasshopperVoicemail.service.js', () => ({ isGrasshopperVoicemail: () => false }));
vi.mock('../communicationRoutingProvenance.service.js', () => ({ reconcileFamilyConversationOwner: route }));
vi.mock('../clientConversationRecord.service.js', () => ({ autoFileEmailMessage: vi.fn() }));
vi.mock('../parentContact.service.js', () => ({ syncEmailParentContact: vi.fn() }));
import { persistInboundEmail } from '../inboundEmailPersistence.service.js';
import { messageInboxPolicySql, messageEvidenceKeySql } from '../messageInboxPolicy.js';

const open = [];
afterEach(() => { for (const db of open.splice(0)) db.close(); });
beforeEach(() => { route.mockReset(); });

function intake() {
  const sql = new DatabaseSync(':memory:'); open.push(sql);
  sql.function('IF', (condition, yes, no) => condition ? yes : no);
  sql.function('GREATEST', (a, b) => a > b ? a : b);
  sql.exec(`CREATE TABLE communication_inboxes(id INTEGER PRIMARY KEY,agency_id INTEGER);
    CREATE TABLE communication_conversations(id INTEGER PRIMARY KEY,agency_id INTEGER,inbox_id INTEGER,channel TEXT,
      subject TEXT,status TEXT,owner_user_id INTEGER,external_thread_id TEXT,is_unknown_sender INTEGER,archived_at TEXT,last_message_preview TEXT,last_message_at TEXT);
    CREATE TABLE communication_email_receipts(inbox_id INTEGER,delivery_hash TEXT,message_id INTEGER,PRIMARY KEY(inbox_id,delivery_hash));
    CREATE TABLE communication_messages(id INTEGER PRIMARY KEY,conversation_id INTEGER,channel TEXT,direction TEXT,from_json TEXT,to_json TEXT,cc_json TEXT,
      subject TEXT,body_text TEXT,body_html TEXT,internet_message_id TEXT,in_reply_to TEXT,references_header TEXT,is_group_email INTEGER,
      is_internal_note INTEGER,is_auto_reply INTEGER,send_status TEXT,sent_at TEXT,suppress_push INTEGER,auto_reply_kind TEXT);
    CREATE TABLE communication_attachments(id INTEGER PRIMARY KEY,message_id INTEGER,filename TEXT,content_type TEXT,size_bytes INTEGER,storage_key TEXT);
    CREATE TABLE communication_participants(id INTEGER PRIMARY KEY,conversation_id INTEGER,kind TEXT,email TEXT,display_name TEXT,is_primary INTEGER);
    INSERT INTO communication_inboxes VALUES(4,7);
    INSERT INTO communication_conversations VALUES(10,7,4,'email','Portal question','resolved',3,NULL,0,'2026-12-05','Older mail','2026-12-05');`);
  const calls = [];
  database.getConnection.mockResolvedValue({
    beginTransaction: async () => sql.exec('BEGIN'), commit: async () => sql.exec('COMMIT'), rollback: async () => { if (sql.isTransaction) sql.exec('ROLLBACK'); }, release: vi.fn(),
    execute: async (query, values = []) => {
      calls.push(query);
      const text = query.replace(/ FOR UPDATE/g, '')
        .replace(/ON DUPLICATE KEY UPDATE message_id = VALUES\(message_id\)/g, 'ON CONFLICT(inbox_id,delivery_hash) DO UPDATE SET message_id=excluded.message_id');
      const parameters = values.map(value => value instanceof Date ? value.toISOString() : value);
      const statement = sql.prepare(text);
      if (/^SELECT/.test(text)) return [statement.all(...parameters)];
      const row = statement.run(...parameters); return [{ insertId: row.lastInsertRowid, affectedRows: row.changes }];
    }
  });
  const input = { inboxId:4,agencyId:7,conversationId:10,deliveryId:'<reply-1@family.test>',fromEmail:'guardian@family.test',subject:'Re: Portal question',
    bodyText:'I still need help.',bodyHtml:'<p>I still need help.</p>',inReplyTo:'<prior@tenant.test>',receivedAt:new Date('2026-12-06T17:00:00Z') };
  const conversation = () => sql.prepare('SELECT * FROM communication_conversations WHERE id=10').get();
  return { sql,calls,input,conversation };
}

describe('real native intake transaction and shared classification', () => {
  it('new human correspondence reopens the same work item and retains its owner', async () => {
    const f = intake(); const result = await persistInboundEmail(f.input);
    expect(result.conversationId).toBe(10); expect(f.conversation()).toMatchObject({status:'needs_reply',owner_user_id:3,archived_at:null});
    expect(f.sql.prepare('SELECT COUNT(*) n FROM communication_conversations').get().n).toBe(1);
    expect(f.sql.prepare('SELECT COUNT(*) n FROM communication_email_receipts').get().n).toBe(1);
    const lock = f.calls.findIndex(query => query.includes('WHERE id=? AND agency_id=? FOR UPDATE'));
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(lock).toBeLessThan(f.calls.findIndex(query => query.startsWith('INSERT INTO communication_messages')));
  });

  it('duplicate receipt and HTML enrichment never reopen a subsequently resolved email', async () => {
    const f = intake(); await persistInboundEmail({...f.input,bodyHtml:null});
    f.sql.exec("UPDATE communication_conversations SET status='resolved',archived_at='2026-12-06'");
    const replay = await persistInboundEmail(f.input);
    expect(replay.duplicate).toBe(true); expect(f.conversation()).toMatchObject({status:'resolved',archived_at:'2026-12-06'});
    expect(f.sql.prepare('SELECT COUNT(*) n FROM communication_messages').get().n).toBe(1);
    expect(f.sql.prepare('SELECT body_html FROM communication_messages').get().body_html).toBe(f.input.bodyHtml);
  });

  it.each([{isAutoReply:true},{headers:{autoSubmitted:'auto-replied'}},{autoReplyKind:'school_group_notification'},{internalNote:true}])(
    'persists informational or internal content without reopening resolved work: %j', async options => {
      const f = intake(); await persistInboundEmail({...f.input,...options});
      expect(f.conversation()).toMatchObject({status:'resolved',archived_at:'2026-12-05',owner_user_id:3});
      expect(f.sql.prepare('SELECT COUNT(*) n FROM communication_messages').get().n).toBe(1);
    });

  it('exact routing runs within the transaction only for a new receipt', async () => {
    const f = intake(), routingContext={clientId:22,appointmentId:33,sourceCommunicationId:44};
    route.mockImplementation(async value => {
      expect(f.sql.isTransaction).toBe(true);
      expect(value).toMatchObject({conversationId:10,agencyId:7,...routingContext});
    });
    await persistInboundEmail({...f.input,routingContext}); await persistInboundEmail({...f.input,routingContext});
    expect(route).toHaveBeenCalledTimes(1);
  });

  it('routing failure rolls back message and receipt so retry remains recoverable', async () => {
    const f=intake(); route.mockRejectedValue(new Error('routing storage unavailable'));
    await expect(persistInboundEmail({...f.input,routingContext:{clientId:22}})).rejects.toThrow('routing storage unavailable');
    expect(f.sql.prepare('SELECT COUNT(*) n FROM communication_messages').get().n).toBe(0);
    expect(f.sql.prepare('SELECT COUNT(*) n FROM communication_email_receipts').get().n).toBe(0);
    expect(f.conversation().status).toBe('resolved');
  });

  it('refuses a conversation from a different inbox or agency before persistence', async () => {
    const f=intake(); await expect(persistInboundEmail({...f.input,agencyId:8})).rejects.toThrow('Inbox not found');
    expect(f.sql.prepare('SELECT COUNT(*) n FROM communication_messages').get().n).toBe(0);
  });

  it('a registered employee address is human correspondence unless exact automation evidence exists', () => {
    const sql = new DatabaseSync(':memory:'); open.push(sql);
    sql.function('JSON_UNQUOTE', value => value);
    sql.function('REGEXP', (pattern,value) => new RegExp(pattern,'i').test(String(value || '')) ? 1 : 0);
    sql.function('CONCAT_WS', {varargs:true}, (separator,...values) => values.filter(value=>value!==null).join(separator));
    sql.function('LOCATE',(search,value)=>String(value || '').indexOf(search)+1);
    sql.exec(`CREATE TABLE communication_conversations(id INTEGER,agency_id INTEGER,channel TEXT,subject TEXT,external_thread_id TEXT,support_ticket_id INTEGER);
      CREATE TABLE communication_messages(conversation_id INTEGER,direction TEXT,is_internal_note INTEGER,is_auto_reply INTEGER,auto_reply_kind TEXT,
        from_json TEXT,to_json TEXT,cc_json TEXT,subject TEXT,in_reply_to TEXT,internet_message_id TEXT);
      CREATE TABLE email_sender_identities(agency_id INTEGER,from_email TEXT);
      CREATE TABLE user_communications(agency_id INTEGER,channel TEXT,delivery_status TEXT,template_type TEXT,subject TEXT,metadata TEXT,inbox_message_key INTEGER);
      CREATE TABLE support_tickets(id INTEGER,agency_id INTEGER,source_channel TEXT,subject TEXT,source_email_from TEXT,source_email_recipients TEXT);
      CREATE TABLE support_ticket_email_messages(ticket_id INTEGER,direction TEXT,from_email TEXT,from_name TEXT,internet_message_id TEXT);
      CREATE TABLE communication_links(conversation_id INTEGER,entity_id INTEGER,entity_type TEXT);
      CREATE TABLE clients(id INTEGER,agency_id INTEGER,created_via_dev_fill INTEGER);
      CREATE TABLE agencies(id INTEGER,slug TEXT);
      INSERT INTO communication_conversations VALUES(10,7,'email','Provider assignment','thread-10',NULL);
      INSERT INTO email_sender_identities VALUES(7,'support@tenant.test');
      INSERT INTO communication_messages VALUES(10,'inbound',0,0,NULL,'{"email":"support@tenant.test"}','[]','[]','Provider assignment',NULL,'<notice@tenant.test>');
      INSERT INTO agencies VALUES(7,'ordinary-agency');`);
    const category = messageInboxPolicySql({userId:2}).category
      .replaceAll(messageEvidenceKeySql('pm.internet_message_id'),'length(pm.internet_message_id)')
      .replace(/COLLATE utf8mb4_unicode_ci/g,'COLLATE NOCASE');
    const classify = () => sql.prepare(`SELECT ${category} AS category FROM communication_conversations c`).get().category;
    expect(classify()).toBe('correspondence');
    sql.prepare('INSERT INTO user_communications VALUES(7,?,?,?,?,?,?)').run('email','sent','client_assigned','Provider assignment',
      JSON.stringify({internetMessageId:'<notice@tenant.test>',threadId:'thread-10'}),'<notice@tenant.test>'.length);
    expect(classify()).toBe('provider_assignments');
    sql.exec(`INSERT INTO communication_messages VALUES(10,'inbound',0,0,NULL,'{"email":"support@tenant.test"}','[]','[]',
      'Re: Provider assignment','<notice@tenant.test>','<human-reply@tenant.test>')`);
    expect(classify()).toBe('correspondence');
    sql.exec("DELETE FROM communication_messages WHERE internet_message_id='<human-reply@tenant.test>'; DELETE FROM user_communications; UPDATE communication_messages SET is_auto_reply=1");
    expect(classify()).toBe('email_notifications');
  });
});
