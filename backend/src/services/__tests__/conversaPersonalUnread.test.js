import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { personalConversationUnreadSql } from '../groupEmailConversationPolicy.js';
import { chatUnreadPredicate } from '../conversaReadState.service.js';
import { authoritativeConversationTicketSql } from '../conversationTicketPolicy.js';

// Executes the real predicates on disposable in-memory rows. Only MySQL's
// null-safe equality operator and scalar GREATEST spelling are translated;
// the separate integration gate must exercise the full MySQL statements.
const sqlite = sql => sql.replaceAll('<=>', 'IS').replaceAll('GREATEST(', 'MAX(');
let db;
beforeEach(() => {
  db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE communication_conversations(id INTEGER PRIMARY KEY,agency_id INTEGER,channel TEXT,support_ticket_id INTEGER,external_thread_id TEXT);
    CREATE TABLE communication_conversation_reads(conversation_id INTEGER,user_id INTEGER,last_read_at TEXT,forced_unread INTEGER,last_read_message_id INTEGER,last_read_sms_message_id INTEGER);
    CREATE TABLE communication_messages(id INTEGER PRIMARY KEY,conversation_id INTEGER,direction TEXT,is_internal_note INTEGER,send_status TEXT,sent_at TEXT,created_at TEXT);
    CREATE TABLE support_tickets(id INTEGER PRIMARY KEY,agency_id INTEGER,source_channel TEXT,created_at TEXT,claimed_by_user_id INTEGER,status TEXT);
    CREATE TABLE support_ticket_reads(ticket_id INTEGER,user_id INTEGER,last_read_at TEXT,forced_unread INTEGER,last_read_message_id INTEGER);
    CREATE TABLE support_ticket_messages(id INTEGER PRIMARY KEY,ticket_id INTEGER,author_user_id INTEGER,is_deleted INTEGER,created_at TEXT);
    CREATE TABLE message_logs(id INTEGER PRIMARY KEY,agency_id INTEGER,sms_thread_key TEXT,direction TEXT,created_at TEXT);
    CREATE TABLE chat_messages(id INTEGER PRIMARY KEY,thread_id INTEGER,sender_user_id INTEGER,parent_message_id INTEGER);
    CREATE TABLE chat_thread_reads(thread_id INTEGER,user_id INTEGER,last_read_message_id INTEGER,forced_unread INTEGER DEFAULT 0);
    CREATE TABLE chat_message_views(message_id INTEGER,user_id INTEGER);
    CREATE TABLE secure_message_events(thread_id INTEGER,message_id INTEGER,actor_user_id INTEGER,event_type TEXT);
    INSERT INTO communication_conversations VALUES(1,2,'email',NULL,NULL);
    INSERT INTO communication_messages VALUES(10,1,'inbound',0,'received','2026-12-06 12:00:00','2026-12-06 12:00:00');
    INSERT INTO communication_messages VALUES(11,1,'inbound',0,'received','2026-12-06 12:00:00','2026-12-06 12:00:00');
    INSERT INTO communication_conversation_reads VALUES(1,7,'2026-12-06 12:00:00',0,10,NULL);
  `);
});
afterEach(() => db.close());
const unread = (userId=7, mobile=false) => Number(db.prepare(sqlite(`SELECT ${personalConversationUnreadSql(userId,{ticketAlias:mobile?null:'t'})} AS unread
  FROM communication_conversations c LEFT JOIN support_tickets t ON t.id=c.support_ticket_id AND ${authoritativeConversationTicketSql()} WHERE c.id=1`)).get().unread);
describe('personal read parity', () => {
  it('keeps a second same-second incoming message unread on desktop and mobile', () => {
    expect(unread()).toBe(1); expect(unread(7,true)).toBe(1);
    db.exec('UPDATE communication_conversation_reads SET last_read_message_id=11');
    expect(unread()).toBe(0); expect(unread(7,true)).toBe(0);
  });
  it('honors historical timestamp receipts until an ID receipt exists', () => {
    db.exec('UPDATE communication_conversation_reads SET last_read_message_id=NULL');
    expect(unread()).toBe(0);
    db.exec("INSERT INTO communication_messages VALUES(12,1,'inbound',0,'received','2026-12-06 12:00:01','2026-12-06 12:00:01')");
    expect(unread()).toBe(1);
  });
  it('keeps each person independent and honors explicit unread', () => {
    db.exec('UPDATE communication_conversation_reads SET last_read_message_id=11');
    expect(unread()).toBe(0); expect(unread(8)).toBe(1);
    db.exec('UPDATE communication_conversation_reads SET forced_unread=1'); expect(unread()).toBe(1);
  });
  it('does not create unread obligations for unsent, cancelled, internal-note or outbound rows', () => {
    db.exec(`UPDATE communication_conversation_reads SET last_read_message_id=11;
      INSERT INTO communication_messages VALUES(12,1,'inbound',0,'preparing',NULL,'2026-12-06 12:00:01');
      INSERT INTO communication_messages VALUES(13,1,'inbound',0,'cancelled',NULL,'2026-12-06 12:00:02');
      INSERT INTO communication_messages VALUES(14,1,'inbound',1,'received',NULL,'2026-12-06 12:00:03');
      INSERT INTO communication_messages VALUES(15,1,'outbound',0,'sent',NULL,'2026-12-06 12:00:04');`);
    expect(unread()).toBe(0); expect(unread(7,true)).toBe(0);
  });
  it('uses canonical ticket read position independent of claim and resolved work state', () => {
    db.exec(`INSERT INTO support_tickets VALUES(50,2,'email','2026-12-06 12:00:00',9,'resolved');
      UPDATE communication_conversations SET support_ticket_id=50;
      INSERT INTO support_ticket_messages VALUES(1001,50,NULL,0,'2026-12-06 12:00:00');
      INSERT INTO support_ticket_messages VALUES(1002,50,NULL,0,'2026-12-06 12:00:00');
      INSERT INTO support_ticket_reads VALUES(50,7,'2026-12-06 12:00:00',0,1001);
      UPDATE communication_conversation_reads SET last_read_message_id=11;`);
    expect(unread()).toBe(1); expect(unread(7,true)).toBe(1);
    db.exec('UPDATE support_ticket_reads SET last_read_message_id=1002');
    expect(unread()).toBe(0); expect(unread(7,true)).toBe(0);
    db.exec("UPDATE support_tickets SET claimed_by_user_id=NULL,status='open'");
    expect(unread()).toBe(0);
  });
  it('keeps a legacy app-ticket association out of email personal state', () => {
    db.exec(`INSERT INTO support_tickets VALUES(50,2,'app','2026-12-06 12:00:00',NULL,'open');
      UPDATE communication_conversations SET support_ticket_id=50;
      UPDATE communication_conversation_reads SET last_read_message_id=11;`);
    expect(unread()).toBe(0); expect(unread(7,true)).toBe(0);
  });
  it('uses personal view receipts as well as the thread watermark', () => {
    db.exec(`INSERT INTO chat_messages VALUES(20,3,8,NULL),(21,3,8,NULL),(22,3,7,NULL);
      INSERT INTO chat_thread_reads(thread_id,user_id,last_read_message_id) VALUES(3,7,20);
      INSERT INTO chat_message_views VALUES(21,7);`);
    const query=()=>db.prepare(`SELECT COUNT(*) AS n FROM chat_messages m LEFT JOIN chat_thread_reads r ON r.thread_id=m.thread_id AND r.user_id=7
      WHERE ${chatUnreadPredicate({userId:7,readAlias:'r'})}`).get().n;
    expect(query()).toBe(0);
    db.exec('INSERT INTO chat_messages VALUES(23,3,8,NULL)'); expect(query()).toBe(1);
    db.exec('INSERT INTO chat_message_views VALUES(23,9)'); expect(query()).toBe(1);
  });
  it('keeps subject/root counts aligned with personal receipts without treating a passive secure audit event as a read', () => {
    db.exec(`INSERT INTO chat_messages VALUES(20,3,8,NULL),(21,3,8,20),(22,3,8,20),(23,3,7,20);
      INSERT INTO chat_thread_reads(thread_id,user_id,last_read_message_id) VALUES(3,7,20);
      INSERT INTO chat_message_views VALUES(21,7);
      INSERT INTO secure_message_events VALUES(3,22,7,'message_opened');`);
    const counts = userId => db.prepare(`SELECT COALESCE(m.parent_message_id,m.id) AS root_id,COUNT(*) AS n
      FROM chat_messages m WHERE ${chatUnreadPredicate({ userId })}
      GROUP BY COALESCE(m.parent_message_id,m.id)`).all();
    expect(counts(7).map(row => ({ ...row }))).toEqual([{ root_id: 20, n: 1 }]);
    expect(counts(9).map(row => ({ ...row }))).toEqual([{ root_id: 20, n: 4 }]);
    db.exec('INSERT INTO chat_message_views VALUES(22,7)');
    expect(counts(7)).toEqual([]);
    db.exec('INSERT INTO chat_messages VALUES(24,3,8,20)');
    expect(counts(7).map(row => ({ ...row }))).toEqual([{ root_id: 20, n: 1 }]);
  });
  it('honors explicit unread over old view receipts only beyond the rewound position', () => {
    db.exec(`INSERT INTO chat_messages VALUES(20,3,8,NULL),(21,3,8,NULL),(22,3,7,NULL);
      INSERT INTO chat_thread_reads VALUES(3,7,20,1);
      INSERT INTO chat_message_views VALUES(20,7),(21,7);`);
    const counts = readAlias => db.prepare(`SELECT COUNT(*) AS n FROM chat_messages m
      LEFT JOIN chat_thread_reads r ON r.thread_id=m.thread_id AND r.user_id=7
      WHERE ${chatUnreadPredicate({ userId: 7, readAlias })}`).get().n;
    expect(counts('r')).toBe(1); expect(counts(null)).toBe(1);
    db.exec('UPDATE chat_thread_reads SET forced_unread=0');
    expect(counts('r')).toBe(0); expect(counts(null)).toBe(0);
  });
  it('acknowledges one secure subject without clearing an unopened subject or another viewer', () => {
    db.exec(`INSERT INTO chat_messages VALUES(20,3,8,NULL),(21,3,8,20),(30,3,8,NULL),(31,3,8,30);
      INSERT INTO chat_message_views VALUES(20,7),(21,7);`);
    const roots = userId => db.prepare(`SELECT COALESCE(m.parent_message_id,m.id) AS root_id,COUNT(*) AS n
      FROM chat_messages m WHERE ${chatUnreadPredicate({ userId })}
      GROUP BY COALESCE(m.parent_message_id,m.id) ORDER BY root_id`).all().map(row => ({ ...row }));
    expect(roots(7)).toEqual([{ root_id: 30, n: 2 }]);
    expect(roots(9)).toEqual([{ root_id: 20, n: 2 }, { root_id: 30, n: 2 }]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM chat_thread_reads').get().n).toBe(0);
  });
});
