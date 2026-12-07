import { afterEach, describe, expect, it, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
vi.mock('../../config/database.js', () => ({ default: {} }));
import { applyNativeEmailWorkCompletion, captureNativeEmailWork, newerCanonicalHumanReplySql } from '../emailWorkCompletion.service.js';

const opened = [];
afterEach(() => { for (const db of opened.splice(0)) db.close(); });
function fixture() {
  const sql = new DatabaseSync(':memory:'); opened.push(sql);
  sql.exec(`CREATE TABLE communication_conversations(id INTEGER PRIMARY KEY,agency_id INTEGER,channel TEXT,status TEXT,owner_user_id INTEGER);
    CREATE TABLE communication_messages(id INTEGER PRIMARY KEY,conversation_id INTEGER,direction TEXT,is_internal_note INTEGER,
      is_auto_reply INTEGER,auto_reply_kind TEXT,send_status TEXT);
    CREATE TABLE support_tickets(id INTEGER PRIMARY KEY,agency_id INTEGER,status TEXT,claimed_by_user_id INTEGER,ai_draft_review_state TEXT);
    CREATE TABLE support_ticket_messages(id INTEGER PRIMARY KEY,ticket_id INTEGER,is_deleted INTEGER,is_internal INTEGER,author_role TEXT);
    CREATE TABLE support_ticket_email_messages(id INTEGER PRIMARY KEY,ticket_message_id INTEGER,ticket_id INTEGER,agency_id INTEGER,direction TEXT,is_automated_notice INTEGER);
    INSERT INTO communication_conversations VALUES(10,7,'email','needs_reply',3);
    INSERT INTO communication_messages VALUES(80,10,'inbound',0,0,NULL,'sent');
    INSERT INTO support_tickets VALUES(20,7,'open',3,'pending');
    INSERT INTO support_ticket_messages VALUES(90,20,0,0,'system_email');
    INSERT INTO support_ticket_email_messages VALUES(100,90,20,7,'inbound',0);`);
  const db = { async execute(query, values = []) {
    const statement = sql.prepare(query.replace(/<=>/g, 'IS'));
    if (/^SELECT/.test(query)) return [statement.all(...values)];
    const row = statement.run(...values); return [{ affectedRows: row.changes }];
  } };
  return {sql,db,native:()=>sql.prepare('SELECT * FROM communication_conversations').get(),
    canonical:()=>sql.prepare('SELECT * FROM support_tickets').get(),
    // Execute the same guard expression used by the sender and receipt reconciler.
    completeCanonical: (before=90) => sql.prepare(`UPDATE support_tickets SET status=CASE WHEN status='closed' THEN status
      WHEN ${newerCanonicalHumanReplySql()} THEN status ELSE 'answered' END,
      ai_draft_review_state=CASE WHEN ${newerCanonicalHumanReplySql()} THEN ai_draft_review_state ELSE 'sent' END WHERE id=20`).run(before,before)};
}

describe('email completion versus new inbound work', () => {
  it('late native completion cannot resolve a human reply that arrived during carrier submission', async () => {
    const f=fixture(), snapshot=await captureNativeEmailWork(f.native(),f.db);
    // The outbound reservation is newer than the observed incoming history.
    f.sql.exec("INSERT INTO communication_messages VALUES(81,10,'outbound',0,0,NULL,'sent'); INSERT INTO communication_messages VALUES(82,10,'inbound',0,0,NULL,'sent')");
    expect(await applyNativeEmailWorkCompletion(snapshot,'resolved',f.db)).toEqual({workStatusUpdated:false});
    expect(f.native()).toMatchObject({status:'needs_reply',owner_user_id:3});
  });

  it('native completion with no newer human activity applies without changing its owner', async () => {
    const f=fixture(), snapshot=await captureNativeEmailWork(f.native(),f.db);
    expect(snapshot.observedActivityId).toBe('80');
    f.sql.exec("INSERT INTO communication_messages VALUES(81,10,'outbound',0,0,NULL,'sent')");
    expect(await applyNativeEmailWorkCompletion(snapshot,'waiting_on_them',f.db)).toEqual({workStatusUpdated:true});
    expect(f.native()).toMatchObject({status:'waiting_on_them',owner_user_id:3});
  });

  it('automated notices and internal notes do not invent newer human work', async () => {
    const f=fixture(), snapshot=await captureNativeEmailWork(f.native(),f.db);
    f.sql.exec(`INSERT INTO communication_messages VALUES(81,10,'inbound',0,1,NULL,'sent'),
      (82,10,'internal',1,0,NULL,'sent'),(83,10,'inbound',0,0,'application_notice','sent')`);
    expect(await applyNativeEmailWorkCompletion(snapshot,'resolved',f.db)).toEqual({workStatusUpdated:true});
    expect(f.native().status).toBe('resolved');
  });

  it.each(["UPDATE communication_conversations SET owner_user_id=4", "UPDATE communication_conversations SET status='follow_up'"])(
    'preserves an explicit work change made during delivery: %s', async mutation => {
      const f=fixture(), snapshot=await captureNativeEmailWork(f.native(),f.db); f.sql.exec(mutation);
      const changed={...f.native()};
      expect(await applyNativeEmailWorkCompletion(snapshot,'resolved',f.db)).toEqual({workStatusUpdated:false});
      expect({...f.native()}).toEqual(changed);
    });

  it('a completion cannot mutate another tenant and a preparation record is not viewed activity', async () => {
    const f=fixture(); f.sql.exec("INSERT INTO communication_messages VALUES(99,10,'outbound',0,0,NULL,'preparing')");
    const snapshot=await captureNativeEmailWork(f.native(),f.db);
    expect(snapshot.observedActivityId).toBe('80');
    expect(await applyNativeEmailWorkCompletion({...snapshot,agencyId:8},'resolved',f.db)).toEqual({workStatusUpdated:false});
    expect(f.native().status).toBe('needs_reply');
  });

  it.each(['email','portal'])('canonical completion retains new %s reply work and draft review', type => {
    const f=fixture();
    f.sql.prepare('INSERT INTO support_ticket_messages VALUES(91,20,0,0,?)').run(type==='email'?'system_email':'school_staff');
    if(type==='email') f.sql.exec("INSERT INTO support_ticket_email_messages VALUES(101,91,20,7,'inbound',0)");
    f.completeCanonical();
    expect(f.canonical()).toMatchObject({status:'open',claimed_by_user_id:3,ai_draft_review_state:'pending'});
  });

  it('canonical automation, deleted mail and internal notes do not prevent a completed reply status', () => {
    const f=fixture(); f.sql.exec(`INSERT INTO support_ticket_messages VALUES(91,20,0,0,'system_email'),(92,20,0,1,'support'),(93,20,1,0,'system_email');
      INSERT INTO support_ticket_email_messages VALUES(101,91,20,7,'inbound',1),(102,93,20,7,'inbound',0)`);
    f.completeCanonical(); expect(f.canonical()).toMatchObject({status:'answered',claimed_by_user_id:3,ai_draft_review_state:'sent'});
  });

  it('canonical completion preserves an intentional closed state and ignores a different ticket', () => {
    const f=fixture(); f.sql.exec("UPDATE support_tickets SET status='closed'; INSERT INTO support_ticket_messages VALUES(91,21,0,0,'school_staff')");
    f.completeCanonical(); expect(f.canonical().status).toBe('closed');
  });
});
