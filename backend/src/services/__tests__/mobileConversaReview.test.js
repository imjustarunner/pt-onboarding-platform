import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: {}, onTableWrite: vi.fn() }));
import { createMobileConversaStore, MOBILE_EMAIL_ACCESS_SQL, mobileCommunicationReviewVisibilitySql } from '../mobile/conversa.service.js';
import { conversaSqlite } from './helpers/conversaSqlite.js';

let db;
beforeEach(() => {
  db = conversaSqlite(`
    CREATE TABLE agencies(id INTEGER PRIMARY KEY,is_active INTEGER DEFAULT 1,is_archived INTEGER DEFAULT 0);
    CREATE TABLE users(id INTEGER PRIMARY KEY,role TEXT);
    CREATE TABLE user_agencies(user_id INTEGER,agency_id INTEGER,is_active INTEGER DEFAULT 1);
    CREATE TABLE communication_inboxes(id INTEGER PRIMARY KEY,agency_id INTEGER,kind TEXT,owner_user_id INTEGER);
    CREATE TABLE communication_conversations(id INTEGER PRIMARY KEY,agency_id INTEGER,inbox_id INTEGER,owner_user_id INTEGER,channel TEXT DEFAULT 'email',is_unknown_sender INTEGER DEFAULT 0,external_thread_id TEXT);
    CREATE TABLE communication_routing_assignments(conversation_id INTEGER,agency_id INTEGER,needs_review INTEGER);
    CREATE TABLE user_communication_contacts(owner_user_id INTEGER,agency_id INTEGER,email TEXT,trust_status TEXT);
    CREATE TABLE message_logs(agency_id INTEGER,sms_thread_key TEXT,user_id INTEGER,assigned_user_id INTEGER,number_id INTEGER);
    CREATE TABLE twilio_number_assignments(number_id INTEGER,user_id INTEGER,is_active INTEGER,sms_access_enabled INTEGER);
    INSERT INTO agencies VALUES(2,1,0),(3,1,0),(4,0,0);
    INSERT INTO users VALUES(5,'admin'),(6,'provider'),(7,'support');
    INSERT INTO user_agencies VALUES(5,2,1),(5,3,1),(5,4,1),(6,2,1),(7,2,1);
    INSERT INTO communication_inboxes VALUES(100,2,'personal',5),(101,2,'personal',6),(102,3,'personal',5),(103,2,'personal',7);
    INSERT INTO communication_conversations(id,agency_id,inbox_id,owner_user_id,is_unknown_sender) VALUES
      (1,2,100,5,0),(2,2,100,5,1),(3,2,100,5,0),(4,3,102,5,0),(5,2,101,5,0),(7,2,100,5,0),(9,4,NULL,5,0),(10,3,102,5,1),(11,2,103,7,1);
    INSERT INTO communication_conversations VALUES(6,2,NULL,5,'sms',1,'line-a');
    INSERT INTO communication_routing_assignments VALUES(3,2,1),(4,2,1),(7,3,1);
  `);
});
afterEach(() => db.close());

const permitted = (user = 5, agency = null, limit = 100) => db.raw.prepare(`SELECT c.id FROM communication_conversations c
  WHERE ${MOBILE_EMAIL_ACCESS_SQL} AND ${mobileCommunicationReviewVisibilitySql} ${agency ? 'AND c.agency_id=?' : ''}
  ORDER BY c.id DESC LIMIT ?`).all(...Array(6).fill(user), ...(agency ? [agency] : []), limit).map(row => row.id);

describe('device inbox review boundary executes before pagination', () => {
  it('excludes unknown senders and exact-tenant routing holds while retaining known authorized mail', () => {
    expect(permitted()).toEqual([7,4,1]);
    expect(permitted(5,2)).toEqual([7,1]);
    expect(permitted(5,3)).toEqual([4]);
  });
  it('does not recover global admin or support review authority from a narrowed device session', () => {
    expect(permitted(5)).not.toContain(2);
    expect(permitted(7)).toEqual([]);
    db.raw.exec("UPDATE users SET role='super_admin' WHERE id IN(5,7)");
    expect(permitted(5)).not.toContain(2);expect(permitted(7)).toEqual([]);
  });
  it('does not allow personal Safe contacts or another tenant known identities to override review', () => {
    db.raw.exec("INSERT INTO user_communication_contacts VALUES(5,2,'external@example.test','safe'),(5,3,'external@example.test','safe');");
    expect(permitted(5)).toEqual([7,4,1]);
  });
  it('does not expose an unknown SMS merely because its owner or number assignment matches', () => {
    db.raw.exec("INSERT INTO message_logs VALUES(2,'line-a',5,5,90);INSERT INTO twilio_number_assignments VALUES(90,5,1,1);");
    expect(permitted(5)).not.toContain(6);
  });
  it('retains private mailbox and current agency restrictions when a review is cleared', () => {
    db.raw.exec('UPDATE communication_conversations SET is_unknown_sender=0 WHERE id IN(2,11)');
    expect(permitted(5)).toEqual([7,4,2,1]);expect(permitted(7)).toEqual([11]);
    expect(permitted(5)).not.toContain(5);expect(permitted(5)).not.toContain(11);expect(permitted(6)).toEqual([5]);
    db.raw.exec('UPDATE user_agencies SET is_active=0 WHERE user_id=5 AND agency_id=3');
    expect(permitted(5)).toEqual([7,2,1]);
  });
  it('filters a page of held mail before selecting a later readable conversation', () => {
    const add=db.raw.prepare('INSERT INTO communication_conversations(id,agency_id,inbox_id,owner_user_id,is_unknown_sender) VALUES(?,2,100,5,1)');
    for(let id=1000;id<1250;id++)add.run(id);
    expect(permitted(5,2,2)).toEqual([7,1]);
    const count=db.raw.prepare(`SELECT COUNT(*) AS n FROM communication_conversations c WHERE c.agency_id=2
      AND ${MOBILE_EMAIL_ACCESS_SQL} AND ${mobileCommunicationReviewVisibilitySql}`).get(...Array(6).fill(5));
    expect(count.n).toBe(2);
  });
  it('applies the same bound inside real list, combined-count and standalone-count SQL', async () => {
    const sqls=[];
    const store=createMobileConversaStore({execute:async(sql)=>{sqls.push(sql);return [sql.includes('_mobile_counts')?[{id:null,_mobile_counts:[]}]:[]];}});
    await store.emails(5,{suite:'unknown'});await store.emailInbox(5,{suite:'all'});await store.emailCounts(5);
    expect(sqls).toHaveLength(3);
    for(const sql of sqls){
      const start=sql.indexOf('visible AS (');
      const visible=sql.slice(start,sql.indexOf('LIMIT 18446744073709551615',start)+26);
      expect(visible).toContain(mobileCommunicationReviewVisibilitySql);
      expect(sql).not.toContain('FROM users known');expect(sql).not.toContain("saved.trust_status='safe'");
    }
  });
});
