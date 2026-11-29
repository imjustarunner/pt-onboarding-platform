import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isolatedWorkflowMysql, recoveryMysqlEnabled } from './fixtures/isolatedWorkflowMysql.js';

const state = vi.hoisted(() => ({ db: null, context: vi.fn(), clinical: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: {
  execute: (...args) => state.db.execute(...args), getConnection: () => state.db.getConnection()
}, onTableWrite: () => () => {} }));
// Automatic module mocks avoid Vitest's manual-factory callstack fallback when
// the production service dynamically imports this dependency concurrently.
vi.mock('../dependentPortal.service.js');
vi.mock('../guardianClinicalAccess.service.js', async original => ({ ...await original(), requireClinicalScope: state.clinical }));
vi.mock('../secureMessageBoundary.service.js', () => ({
  recordSecureMessageEvent: ({ agencyId, threadId, userId, eventType, executor }) => executor.execute(
    'INSERT INTO secure_message_events(agency_id,thread_id,user_id,event_type) VALUES(?,?,?,?)', [agencyId, threadId, userId, eventType])
}));
import { openPrivateConversation, privateThreadAccess } from '../dependentPrivateConversation.service.js';
import * as personalContextFixture from '../dependentPortal.service.js';
state.context = vi.mocked(personalContextFixture.personalContext);

const migration = readFileSync(new URL('../../../../database/migrations/1894_private_personal_conversations.sql', import.meta.url), 'utf8');
const plan = readFileSync(new URL('../../../../scripts/releases/1894_private_personal_conversations.sql', import.meta.url), 'utf8');
const routineName = 'apply_private_conversations_1894_release_20261129';
const routine = plan.match(/CREATE PROCEDURE[\s\S]*?END\$\$/)[0].slice(0, -2);
const context = () => ({ clientId: 8, agencyId: 2, serviceId: 5, selected: {
  relationship_type: 'self', date_of_birth: '2010-01-01', permissions_json: {},
  service: { provider_user_id: 9, provider_name: 'Synthetic Provider', service_kind: 'counseling' }
} });

describe.skipIf(!recoveryMysqlEnabled)('family communications migration and private audiences on isolated MySQL 8', () => {
  let fixture;
  beforeEach(async () => {
    vi.clearAllMocks(); state.context.mockResolvedValue(context()); state.clinical.mockResolvedValue(undefined);
    fixture = await isolatedWorkflowMysql('family_release'); state.db = fixture.db;
    for (const sql of [
      'CREATE TABLE migrations_log(migration_name VARCHAR(255),execution_time_ms INT,success BOOLEAN,error_message TEXT)',
      'CREATE TABLE dependent_portal_access(user_id INT PRIMARY KEY)',
      'CREATE TABLE users(id INT PRIMARY KEY,is_active BOOLEAN,is_archived BOOLEAN,status VARCHAR(32))',
      'CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active BOOLEAN)',
      'CREATE TABLE client_service_enrollments(id INT PRIMARY KEY,client_id INT,agency_id INT,provider_user_id INT,is_active BOOLEAN)',
      'CREATE TABLE chat_threads(id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,client_id INT,service_enrollment_id INT,thread_type VARCHAR(32),message_channel VARCHAR(32),name VARCHAR(255))',
      'CREATE TABLE chat_thread_participants(thread_id INT,user_id INT,PRIMARY KEY(thread_id,user_id))',
      'CREATE TABLE chat_messages(id INT PRIMARY KEY,thread_id INT,body TEXT)',
      'CREATE TABLE secure_message_events(id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,thread_id INT,user_id INT,event_type VARCHAR(80))'
    ]) await state.db.query(sql);
    await state.db.query('INSERT INTO dependent_portal_access VALUES(4)');
    await state.db.query("INSERT INTO users VALUES(9,1,0,'ACTIVE_EMPLOYEE'),(10,1,0,'ACTIVE_EMPLOYEE')");
    await state.db.query('INSERT INTO user_agencies VALUES(9,2,1),(10,2,1)');
    await state.db.query('INSERT INTO client_service_enrollments VALUES(5,8,2,9,1)');
    await state.db.query("INSERT INTO chat_threads VALUES(50,2,8,5,'client_secure','secure','Existing shared family')");
    await state.db.query('INSERT INTO chat_thread_participants VALUES(50,3),(50,4),(50,9)');
    await state.db.query("INSERT INTO chat_messages VALUES(1,50,'Existing synthetic shared message')");
  });
  afterEach(async () => { if (fixture) await fixture.close(); });
  async function apply() {
    expect(plan).toContain(migration);
    await state.db.query(`DROP PROCEDURE IF EXISTS ${routineName}`);
    await state.db.query(routine);
    await state.db.query(`CALL ${routineName}()`);
    await state.db.query(`DROP PROCEDURE ${routineName}`);
  }
  async function open() { await apply(); return openPrivateConversation(4, { agencyId: 2, serviceId: 5 }); }
  async function members(threadId) {
    return (await state.db.execute('SELECT user_id FROM chat_thread_participants WHERE thread_id=? ORDER BY user_id', [threadId]))[0].map(row => row.user_id);
  }
  async function count(table) { return Number((await state.db.query(`SELECT COUNT(*) AS n FROM ${table}`))[0][0].n); }

  it('replays the exact guarded migration while retaining mappings, shared messages and one success receipt', async () => {
    await apply(); await state.db.query('INSERT INTO dependent_private_conversations(thread_id,user_id,client_id,agency_id,service_id,provider_user_id) VALUES(77,4,8,2,5,9)');
    await apply(); expect(await count('dependent_private_conversations')).toBe(1); expect(await count('migrations_log')).toBe(1);
    expect(await members(50)).toEqual([3,4,9]); expect(await count('chat_messages')).toBe(1);
  });
  it('rejects another migration using 1894 before creating the mapping table', async () => {
    await state.db.query("INSERT INTO migrations_log VALUES('1894_other_feature',0,1,NULL)");
    await expect(apply()).rejects.toThrow('FAMILY_1894_MIGRATION_NUMBER_COLLISION');
    const [[row]] = await state.db.query("SELECT COUNT(*) n FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='dependent_private_conversations'");
    expect(Number(row.n)).toBe(0);
  });
  it('rejects an incompatible existing table without deleting its mapping or ledger', async () => {
    const result=await open(); await state.db.query('ALTER TABLE dependent_private_conversations ADD unexpected INT');
    await expect(apply()).rejects.toThrow('FAMILY_1894_COLUMN_SCHEMA_MISMATCH');
    expect(await count('dependent_private_conversations')).toBe(1); expect(await members(result.threadId)).toEqual([4,9]);
  });
  it('rejects a nonunique audience index', async () => {
    await state.db.query(migration.replace('UNIQUE KEY personal_provider_conversation','KEY personal_provider_conversation'));
    await expect(apply()).rejects.toThrow('FAMILY_1894_INDEX_SCHEMA_MISMATCH'); expect(await count('migrations_log')).toBe(0);
  });
  it('rejects a mismatched unsigned thread key', async () => {
    await state.db.query(migration.replace('thread_id INT NOT NULL','thread_id INT UNSIGNED NOT NULL'));
    await expect(apply()).rejects.toThrow('FAMILY_1894_COLUMN_SCHEMA_MISMATCH');
  });
  it('rejects an unexpected trigger before recording migration success', async () => {
    await state.db.query(migration);
    await state.db.query('CREATE TRIGGER unexpected_private_trigger BEFORE UPDATE ON dependent_private_conversations FOR EACH ROW SET NEW.user_id=OLD.user_id');
    await expect(apply()).rejects.toThrow('FAMILY_1894_UNEXPECTED_TRIGGER'); expect(await count('migrations_log')).toBe(0);
  });
  it('creates a separate two-person private thread and records the actual synthetic client actor', async () => {
    const result=await open(); expect(result.threadId).not.toBe(50); expect(await members(result.threadId)).toEqual([4,9]);
    expect(await members(50)).toEqual([3,4,9]); expect(await count('chat_messages')).toBe(1);
    const [[event]]=await state.db.query('SELECT user_id,event_type FROM secure_message_events');
    expect(event).toEqual({user_id:4,event_type:'private_client_provider_thread_created'});
  });
  it('deduplicates simultaneous private opens without changing the family audience', async () => {
    // The context is isolated; transactions and uniqueness use real MySQL.
    expect(vi.isMockFunction(personalContextFixture.personalContext)).toBe(true);
    await apply(); const results=await Promise.all([openPrivateConversation(4,{agencyId:2,serviceId:5}),openPrivateConversation(4,{agencyId:2,serviceId:5})]);
    expect(results[0].threadId).toBe(results[1].threadId); expect(await count('dependent_private_conversations')).toBe(1);
    expect(await count('secure_message_events')).toBe(1); expect(await members(50)).toEqual([3,4,9]);
  });
  it('denies a parent before loading private client context', async () => {
    const result=await open(); state.context.mockClear();
    await expect(privateThreadAccess(3,result.threadId)).rejects.toMatchObject({status:403}); expect(state.context).not.toHaveBeenCalled();
  });
  it('denies an unrelated provider before loading private client context', async () => {
    const result=await open(); state.context.mockClear();
    await expect(privateThreadAccess(10,result.threadId)).rejects.toMatchObject({status:403}); expect(state.context).not.toHaveBeenCalled();
  });
  it('fails closed when a third participant exists', async () => {
    const result=await open(); await state.db.execute('INSERT INTO chat_thread_participants VALUES(?,3)',[result.threadId]);
    await expect(privateThreadAccess(4,result.threadId,{forSend:true})).rejects.toMatchObject({status:403});
  });
  it('blocks sends after reassignment while preserving the original read audience', async () => {
    const result=await open(); await state.db.query('UPDATE client_service_enrollments SET provider_user_id=10');
    await expect(privateThreadAccess(4,result.threadId,{forSend:true})).rejects.toMatchObject({status:409});
    expect(await privateThreadAccess(9,result.threadId)).toMatchObject({private:true}); expect(await members(result.threadId)).toEqual([4,9]);
  });
  it('blocks sends after enrollment is deactivated', async () => {
    const result=await open(); await state.db.query('UPDATE client_service_enrollments SET is_active=0');
    await expect(privateThreadAccess(4,result.threadId,{forSend:true})).rejects.toMatchObject({status:409});
  });
  it('honors revoked clinical messaging scope', async () => {
    const result=await open(); state.clinical.mockRejectedValue(Object.assign(new Error('Clinical scope revoked'),{status:403}));
    await expect(privateThreadAccess(9,result.threadId)).rejects.toMatchObject({status:403});
  });
  it('honors revoked personal portal access', async () => {
    const result=await open(); state.context.mockRejectedValue(Object.assign(new Error('Personal access revoked'),{status:403}));
    await expect(privateThreadAccess(4,result.threadId)).rejects.toMatchObject({status:403});
  });
  it('denies a disabled recorded provider', async () => {
    const result=await open(); await state.db.query('UPDATE users SET is_active=0 WHERE id=9');
    await expect(privateThreadAccess(4,result.threadId)).rejects.toMatchObject({status:403});
  });
  it('denies a recorded provider with inactive agency membership', async () => {
    const result=await open(); await state.db.query('UPDATE user_agencies SET is_active=0 WHERE user_id=9');
    await expect(privateThreadAccess(9,result.threadId)).rejects.toMatchObject({status:403});
  });
  it('requires age 12, self relationship and current messaging permission before any private write', async () => {
    await apply();
    for(const patch of [{date_of_birth:'2016-01-01'},{date_of_birth:null},{relationship_type:'parent'},{permissions_json:{canMessage:false}}]) {
      const value=context(); Object.assign(value.selected,patch); state.context.mockResolvedValue(value);
      await expect(openPrivateConversation(4,{agencyId:2,serviceId:5})).rejects.toMatchObject({status:403});
    }
    expect(await count('dependent_private_conversations')).toBe(0);
  });
  it('rejects a mismatched personal client without altering existing audiences', async () => {
    const result=await open(); state.context.mockResolvedValue({...context(),clientId:99});
    await expect(privateThreadAccess(4,result.threadId)).rejects.toMatchObject({status:403}); expect(await members(result.threadId)).toEqual([4,9]);
  });
  it('rolls back a new open if the assignment changed before the transaction', async () => {
    await apply(); await state.db.query('UPDATE client_service_enrollments SET provider_user_id=10');
    await expect(openPrivateConversation(4,{agencyId:2,serviceId:5})).rejects.toMatchObject({status:409});
    expect(await count('dependent_private_conversations')).toBe(0); expect(await count('chat_threads')).toBe(1);
  });
  function birthdayYearsAgo(years) {
    const today=new Date().toISOString().slice(0,10);
    return String(Number(today.slice(0,4))-years)+today.slice(4);
  }
  it('allows a newly twelve-year-old through their own login, assigned provider and clinical scope', async () => {
    const value=context();value.selected.date_of_birth=birthdayYearsAgo(12);state.context.mockResolvedValue(value);
    const result=await open();expect(await members(result.threadId)).toEqual([4,9]);
    expect(state.clinical).toHaveBeenCalledWith({userId:4,clientId:8,agencyId:2,scope:'clinical_messages'});
  });
  it('refuses an eleven-year-old without creating a private thread', async () => {
    const value=context();value.selected.date_of_birth=birthdayYearsAgo(11);state.context.mockResolvedValue(value);
    await apply();await expect(openPrivateConversation(4,{agencyId:2,serviceId:5})).rejects.toMatchObject({status:403});
    expect(await count('dependent_private_conversations')).toBe(0);
  });
  it('does not use age twelve to authorize a parent relationship', async () => {
    const value=context();Object.assign(value.selected,{date_of_birth:birthdayYearsAgo(12),relationship_type:'parent'});state.context.mockResolvedValue(value);
    await apply();await expect(openPrivateConversation(4,{agencyId:2,serviceId:5})).rejects.toMatchObject({status:403});
    expect(await count('dependent_private_conversations')).toBe(0);
  });
  it('honors denied messaging permission for a twelve-year-old personal account', async () => {
    const value=context();Object.assign(value.selected,{date_of_birth:birthdayYearsAgo(12),permissions_json:{canMessage:false}});state.context.mockResolvedValue(value);
    await apply();await expect(openPrivateConversation(4,{agencyId:2,serviceId:5})).rejects.toMatchObject({status:403});
    expect(await count('dependent_private_conversations')).toBe(0);
  });
  it('requires current clinical scope for a twelve-year-old personal account', async () => {
    const value=context();value.selected.date_of_birth=birthdayYearsAgo(12);state.context.mockResolvedValue(value);
    state.clinical.mockRejectedValue(Object.assign(new Error('Clinical scope revoked'),{status:403}));
    await apply();await expect(openPrivateConversation(4,{agencyId:2,serviceId:5})).rejects.toMatchObject({status:403});
    expect(await count('dependent_private_conversations')).toBe(0);
  });
  it('requires a provider assignment for a twelve-year-old personal account', async () => {
    const value=context();value.selected.date_of_birth=birthdayYearsAgo(12);value.selected.service.provider_user_id=null;state.context.mockResolvedValue(value);
    await apply();await expect(openPrivateConversation(4,{agencyId:2,serviceId:5})).rejects.toMatchObject({status:409});
    expect(await count('dependent_private_conversations')).toBe(0);
  });
});
