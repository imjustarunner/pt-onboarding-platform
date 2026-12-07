import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { isolatedWorkflowMysql, recoveryMysqlEnabled } from './fixtures/isolatedWorkflowMysql.js';
import { acceptNotifyreDelivery, reconcilePendingNotifyreDeliveries } from '../notifyreDeliveryReconciliation.service.js';
import { dispatchClinicalSmsAttempt } from '../clinicalSmsAttempt.service.js';
import MessageLog from '../../models/MessageLog.model.js';

const state = vi.hoisted(() => ({ db: null }));
vi.mock('../../config/database.js', () => ({ onTableWrite: vi.fn(), default: { execute: (...args) => state.db.execute(...args), getConnection: () => state.db.getConnection() } }));

describe.skipIf(!recoveryMysqlEnabled)('authenticated Notifyre delivery reconciliation on InnoDB', () => {
  const sender = { id: 91, agency_id: 101 };
  const from = '+12025550111', to = '+12025550131';
  let fixture, db, schema;
  const event = (id, status = 'delivered', recipient = to) => ({ id: 'notifyre:'+id, type: 'sms_sent', status, from, to: recipient });
  const accept = (id, status, recipient) => acceptNotifyreDelivery(event(id, status, recipient), sender, db);
  const seed = async (sid, { agency=101, number=91, direction='OUTBOUND', status='sent', recipient=to, meta={provider:'notifyre'} } = {}) => {
    const [r]=await db.execute('INSERT INTO message_logs (agency_id,number_id,user_id,direction,from_number,to_number,twilio_message_sid,delivery_status,metadata) VALUES (?,?,701,?,?,?,?,?,?)',
      [agency,number,direction,from,recipient,sid,status,JSON.stringify(meta)]);
    return r.insertId;
  };
  const native = async id => (await db.execute('SELECT delivery_status FROM message_logs WHERE id=?',[id]))[0][0].delivery_status;
  const due = () => db.execute("UPDATE notifyre_delivery_events SET next_attempt_at=UTC_TIMESTAMP(6) WHERE disposition='pending'");

  beforeAll(async()=>{
    fixture=await isolatedWorkflowMysql('notifyre_reconciliation');state.db=db=fixture.db;
    [[{name:schema}]]=await db.query('SELECT DATABASE() name');
    await db.query(`CREATE TABLE message_logs(id INT PRIMARY KEY AUTO_INCREMENT, agency_id INT, number_id INT, user_id INT,
      direction VARCHAR(10), from_number VARCHAR(20), to_number VARCHAR(20), twilio_message_sid VARCHAR(64),
      delivery_status VARCHAR(32), metadata JSON, INDEX(twilio_message_sid), INDEX(from_number)) ENGINE=InnoDB`);
    for (const migration of ['1642_notifyre_webhook_receipts','1945_notifyre_delivery_reconciliation']) {
      const sql=await readFile(new URL('../../../../database/migrations/'+migration+'.sql',import.meta.url),'utf8');
      for(const stmt of sql.replace(/^--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean))await db.query(stmt);
    }
    vi.spyOn(MessageLog,'syncParentContact').mockResolvedValue();
  });
  beforeEach(async()=>{await db.query('DELETE FROM notifyre_delivery_events');await db.query('DELETE FROM message_logs');});
  afterAll(async()=>{vi.restoreAllMocks();await fixture?.close();});

  it('persists an early event, binds the exact accepted attempt, and recovers in a new Node process without another transport call',async()=>{
    const id=await seed(null,{status:'unknown',meta:{clinicalSmsAttempt:{version:1,outcome:'awaiting_provider'}}});
    let calls=0;
    await dispatchClinicalSmsAttempt({attemptId:id,send:async()=>{
      calls++;expect((await accept('Early')).disposition).toBe('pending');
      return {provider:'notifyre',sid:'notifyre:Early',status:'queued'};
    },persist:outcome=>MessageLog.recordClinicalSmsOutcome(id,{agencyId:101,userId:701,...outcome})});
    expect(await native(id)).toBe('sent');await due();
    // The child loads the production recovery entry point with a fresh pool.
    const service=new URL('../notifyreDeliveryReconciliation.service.js',import.meta.url).href;
    const config=new URL('../../config/database.js',import.meta.url).href;
    const code=`import {reconcilePendingNotifyreDeliveries as run} from ${JSON.stringify(service)};import db from ${JSON.stringify(config)};try{if(await run()!==1)process.exitCode=2;}finally{await db.end();}`;
    const user='nr_test_'+randomBytes(8).toString('hex'), password=randomBytes(24).toString('hex');
    await db.query("CREATE USER ?@'%' IDENTIFIED BY ?",[user,password]);
    try {
      await db.query("GRANT SELECT,UPDATE ON ??.* TO ?@'%'",[schema,user]);
      await promisify(execFile)(process.execPath,['--input-type=module','-e',code],{env:{
        PATH:process.env.PATH,NODE_ENV:'test',SKIP_DB_CONNECT:'1',DB_HOST:'127.0.0.1',
        DB_PORT:process.env.RECOVERY_TEST_MYSQL_PORT,DB_USER:user,DB_PASSWORD:password,DB_NAME:schema
      }});
    } finally { await db.query("DROP USER ?@'%'",[user]); }
    expect(await native(id)).toBe('delivered');expect(calls).toBe(1);expect(await accept('Early')).toEqual({duplicate:true});
    expect(await reconcilePendingNotifyreDeliveries({database:db})).toBe(0);
  });
  it('receives a signed HTTP callback inside carrier submission before the native link commits', async () => {
    const { default: express } = await import('express');
    const { default: router } = await import('../../routes/notifyre.routes.js');
    const { sendNotifyreSms } = await import('../notifyre.service.js');
    const secret = randomBytes(32).toString('hex');
    const registration = {
      provider: 'notifyre', purposes: ['care'], approved: true, numberLinked: true,
      brandId: 'fixture', campaignId: 'fixture', resellerId: 'fixture', keywordOwner: 'application',
      brandName: 'Synthetic', legalName: 'Synthetic', supportContact: 'Synthetic support',
      website: 'https://example.invalid', privacyUrl: 'https://example.invalid/privacy',
      termsUrl: 'https://example.invalid/terms', evidenceUrl: 'https://example.invalid/evidence'
    };
    await db.query('CREATE TABLE agencies (id INT, name TEXT, phone_number TEXT, slug TEXT, feature_flags JSON)');
    await db.query('CREATE TABLE twilio_numbers (id INT, agency_id INT, number_purpose TEXT, phone_number TEXT, is_active INT, status TEXT)');
    await db.query('CREATE TABLE sms_sender_registrations (number_id INT, campaign_id TEXT, registration_json JSON)');
    await db.execute("INSERT INTO twilio_numbers VALUES (91,101,'clinical_care',?,1,'active')", [from]);
    await db.execute("INSERT INTO sms_sender_registrations VALUES (91,'fixture',?)", [JSON.stringify(registration)]);
    vi.stubEnv('AURICWELL_ENABLED','false');
    vi.stubEnv('NOTIFYRE_WEBHOOK_SECRET',secret);
    vi.stubEnv('NOTIFYRE_CLIENT_CAMPAIGNS_JSON', JSON.stringify({101:{brandId:'fixture',campaignId:'fixture'}}));
    const app = express();
    app.use('/notifyre', router);
    const server = app.listen(0, '127.0.0.1');
    try {
      await once(server, 'listening');
      const post = (status, signingKey = secret) => {
        const body = JSON.stringify({ Event:'sms_sent', Payload:{ ID:'HTTP-Race', FromNumber:from,
          Recipient:{ ToNumber:to, DeliveryStatus:status } } });
        const time = Math.floor(Date.now()/1000);
        const signature = createHmac('sha256',signingKey).update(time+'.'+body).digest('hex');
        return fetch('http://127.0.0.1:'+server.address().port+'/notifyre/webhook', {
          method:'POST', headers:{'Content-Type':'application/json','Notifyre-Signature':'t='+time+',v='+signature}, body
        });
      };
      const id = await seed(null,{status:'pending',meta:{clinicalSmsAttempt:{version:1,outcome:'awaiting_provider'}}});
      expect((await post('delivered','other-test-key')).status).toBe(403);
      expect((await db.query('SELECT COUNT(*) n FROM notifyre_delivery_events'))[0][0].n).toBe(0);
      let calls = 0, early;
      const fetchImpl = async (_url, request) => {
        calls++;
        expect(JSON.parse(request.body).Recipients).toEqual([{type:'mobile_number',value:to}]);
        early = await post('delivered');
        return Response.json({success:true,payload:{smsMessageID:'HTTP-Race'}});
      };
      await dispatchClinicalSmsAttempt({
        attemptId:id, send:()=>sendNotifyreSms({from,to,body:'Synthetic',agencyId:101,purpose:'care',registration},{
          fetchImpl, env:{...process.env,NOTIFYRE_ENABLED:'true',NOTIFYRE_API_TOKEN:'synthetic',NOTIFYRE_BAA_REFERENCE:'synthetic'}
        }), persist:outcome=>MessageLog.recordClinicalSmsOutcome(id,{agencyId:101,userId:701,...outcome})
      });
      expect(early.status).toBe(200);
      expect(await early.json()).toMatchObject({disposition:'pending'});
      expect(await native(id)).toBe('sent');
      await due();
      expect(await reconcilePendingNotifyreDeliveries({database:db})).toBe(1);
      expect(await (await post('delivered')).json()).toEqual({duplicate:true});
      expect(await (await post('queued')).json()).toMatchObject({disposition:'retained'});
      expect(await native(id)).toBe('delivered');
      expect(calls).toBe(1);
    } finally {
      vi.unstubAllEnvs();
      await new Promise(resolve=>server.close(resolve));
    }
  });
  it('serializes duplicate callbacks, concurrent workers and reordered intermediate statuses',async()=>{
    const id=await seed('notifyre:Race');
    const results=await Promise.all(Array.from({length:8},()=>accept('Race')));
    expect(results.filter(x=>x.disposition==='applied')).toHaveLength(1);
    await Promise.all([accept('Race','queued'),accept('Race','sent'),accept('Race','failed')]);
    await MessageLog.markSent(id,'notifyre:Race',{provider:'notifyre'});
    expect(await native(id)).toBe('delivered');
    await accept('Later');const other=await seed('notifyre:Later');await due();
    const counts=await Promise.all([1,2,3].map(()=>reconcilePendingNotifyreDeliveries({database:db})));
    expect(counts.reduce((a,b)=>a+b,0)).toBe(1);expect(await native(other)).toBe('delivered');
  });
  it('requires exact case, agency, registered sender, provider, direction and recipient',async()=>{
    const rows=await Promise.all([seed('notifyre:case'),seed('notifyre:Case',{agency:102}),
      seed('notifyre:Case',{number:92}),seed('notifyre:Case',{direction:'INBOUND'}),
      seed('notifyre:Case',{recipient:'+12025550132'}),seed('notifyre:Case',{meta:{provider:'vonage'}})]);
    expect((await accept('Case')).disposition).toBe('pending');
    const right=await seed('notifyre:Case');expect((await accept('Case')).disposition).toBe('applied');
    expect(await native(right)).toBe('delivered');expect(await Promise.all(rows.map(native))).toEqual(rows.map(()=>'sent'));
  });
  it('recognizes the legacy exact metadata SID but holds ambiguous matches and conflicting canonical identifiers',async()=>{
    const old=await seed(null,{meta:{sid:'notifyre:Legacy'}});expect((await accept('Legacy')).disposition).toBe('applied');expect(await native(old)).toBe('delivered');
    await MessageLog.markSent(old,'notifyre:Legacy',{provider:'notifyre'});
    expect(await native(old)).toBe('delivered');
    const a=await seed('notifyre:Double'),b=await seed(null,{meta:{sid:'notifyre:Double'}});
    expect((await accept('Double')).disposition).toBe('review');expect([await native(a),await native(b)]).toEqual(['sent','sent']);
    const c=await seed('notifyre:Different',{meta:{sid:'notifyre:Conflict'}});
    expect((await accept('Conflict')).disposition).toBe('pending');expect(await native(c)).toBe('sent');
  });
  it('never treats a partial submission, unknown status or opaque pre-cutover receipt as proof of delivery',async()=>{
    const id=await seed(null,{status:'unknown',meta:{sid:'notifyre:Partial',clinicalSmsAttempt:{outcome:'uncertain',providerReceiptId:'notifyre:Partial'}}});
    expect((await accept('Partial')).disposition).toBe('pending');expect(await native(id)).toBe('unknown');
    const unknown=await seed('notifyre:Unknown');expect((await accept('Unknown','new_provider_state')).disposition).toBe('review');expect(await native(unknown)).toBe('sent');
    const key=createHash('sha256').update('sms_sent:notifyre:Old:delivered').digest('hex');
    await db.execute('INSERT INTO notifyre_webhook_receipts(event_key,completed_at) VALUES (?,UTC_TIMESTAMP())',[key]);
    const historical=await seed('notifyre:Old');expect(await accept('Old')).toEqual({duplicate:true});expect(await native(historical)).toBe('sent');
  });
  it('rolls back the native write when the journal write fails, then processes the retained event once',async()=>{
    await accept('Interrupt');const id=await seed('notifyre:Interrupt');await due();
    await db.query("CREATE TRIGGER interrupt_completion BEFORE UPDATE ON notifyre_delivery_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='synthetic interruption'");
    try { await expect(reconcilePendingNotifyreDeliveries({database:db})).rejects.toThrow('synthetic interruption'); }
    finally { await db.query('DROP TRIGGER interrupt_completion'); }
    expect(await native(id)).toBe('sent');expect(await reconcilePendingNotifyreDeliveries({database:db})).toBe(1);expect(await native(id)).toBe('delivered');
  });
});
