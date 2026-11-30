import {readFileSync} from 'node:fs';
import mysql from 'mysql2/promise';
import {afterAll,beforeAll,beforeEach,describe,expect,it} from 'vitest';
const port=Number(process.env.BULK_SCHEDULER_TEST_MYSQL_PORT);
const suite=port>0?describe:describe.skip;
const migration=readFileSync(new URL('../../../../database/migrations/1901_itsco_open_session_booking.sql',import.meta.url),'utf8');
suite('native MySQL ITSCO booking rollout',()=>{
 let db;
 const name=`bulk_scheduler_rollout_test_${process.pid}`;
 const prior={keep:{value:'preserved'},clientSessionBookingRollout:{revision:9,entries:[{providerUserId:7,enabled:false}],history:[{event:'original'}]}};
 beforeAll(async()=>{
  if(port===3306||port===3307)throw new Error('Use a dedicated disposable MySQL port');
  db=await mysql.createConnection({host:'127.0.0.1',port,user:'root',password:''});
  await db.query(`CREATE DATABASE ${name}`);await db.query(`USE ${name}`);
  await db.query('CREATE TABLE agencies (id INT PRIMARY KEY,slug VARCHAR(80),feature_flags JSON)');
 });
 beforeEach(async()=>{
  await db.query('DELETE FROM agencies');
  await db.execute('INSERT INTO agencies VALUES (2,?,?),(3,?,?)',['itsco',JSON.stringify(prior),'nlu',JSON.stringify(prior)]);
 });
 afterAll(async()=>{if(db){await db.query(`DROP DATABASE IF EXISTS ${name}`);await db.end();}});
 const read=async id=>{const [[row]]=await db.execute('SELECT feature_flags FROM agencies WHERE id=?',[id]);return row.feature_flags;};
 it('opens existing and future providers with actual JSON booleans, retaining unrelated settings',async()=>{
  await db.query(migration);const settings=await read(2);
  expect(settings.clientSessionBookingRollout).toMatchObject({enabledForAllProviders:true,providerActivationRequired:false,revision:10,entries:[]});
  expect(settings.keep).toEqual(prior.keep);
 });
 it('preserves original history and previous cohort entries in an explicitly attributed annotation',async()=>{
  await db.query(migration);const policy=(await read(2)).clientSessionBookingRollout;
  expect(policy.history[0]).toEqual(prior.clientSessionBookingRollout.history[0]);
  expect(policy.history[1]).toMatchObject({actorType:'schema_migration',operation:'1901_itsco_open_session_booking',previousEntries:prior.clientSessionBookingRollout.entries});
  expect(policy.history[1]).not.toHaveProperty('updatedByUserId');
 });
 it('is idempotent and preserves an intentional pause recorded after cutover',async()=>{
  await db.query(migration);const settings=await read(2);
  settings.clientSessionBookingRollout.entries=[{providerUserId:7,enabled:false,note:'Later pause'}];
  await db.execute('UPDATE agencies SET feature_flags=? WHERE id=2',[JSON.stringify(settings)]);
  await db.query(migration);expect(await read(2)).toEqual(settings);
 });
 it('does not affect another agency or an ID with the wrong slug',async()=>{
  await db.query(migration);expect(await read(3)).toEqual(prior);
  await db.execute('UPDATE agencies SET slug=?,feature_flags=? WHERE id=2',['itscollc',JSON.stringify(prior)]);
  await db.query(migration);expect(await read(2)).toEqual(prior);
 });
 it('initializes missing rollout settings without needing credential or user-table access',async()=>{
  await db.query('UPDATE agencies SET feature_flags=NULL WHERE id=2');await db.query(migration);
  expect((await read(2)).clientSessionBookingRollout).toMatchObject({enabledForAllProviders:true,providerActivationRequired:false,revision:1,entries:[]});
 });
});
