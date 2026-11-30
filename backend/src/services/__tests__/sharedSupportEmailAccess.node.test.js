import test from 'node:test';
import assert from 'node:assert/strict';
import pool from '../../config/database.js';
import { canWorkSharedPlatformSupportTicket, inboundSupportTargetScope, sharedPlatformSupportVisibilitySql } from '../sharedSupportEmailAccess.service.js';
import { listSupportTicketSenderOptions, supportTicketReplyRole } from '../supportTicketEmail.service.js';
import { listUserDepartmentalGroupKeys, groupKeyForIdentity } from '../departmentalGroupAccess.service.js';
test.after(() => pool.end());

const ticket = { id:9, agency_id:432, source_channel:'email', target_scope:'platform', topic:'general',
  source_email_recipients:JSON.stringify(['support@kimicain.com']) };
function fixture({ route=true, platform=true, owner=false }={}) {
  const calls=[];
  const identities=[
    {id:1,agency_id:432,identity_key:'support_group',from_email:'support@kimicain.com',kind:'shared',is_active:1},
    {id:2,agency_id:432,identity_key:'payroll',from_email:'payroll@kimicain.com',kind:'shared'},
    {id:3,agency_id:432,identity_key:'personal_5',from_email:'someone@kimicain.com',owner_user_id:5},
    {id:4,agency_id:432,identity_key:'support',from_email:'legacy@kimicain.test',kind:'shared',is_active:1}
  ];
  const db={async execute(sql,params=[]) {
    calls.push({sql,params});
    assert.equal((sql.match(/\?/g)||[]).length,params.length);
    if(sql.includes('FROM email_inbound_routes')) return [route && params[0]===432 && params.includes('support@kimicain.com') ? [{id:1}] : []];
    if(sql.includes('u.has_platform_support=1')) return [platform ? [{id:5}] : []];
    if(sql.includes('FROM agencies a')) return [owner && params[0]===432 && params[1]===5 ? [{id:432}] : []];
    if(sql.includes('FROM email_sender_identities')) return [identities];
    if(sql.startsWith('SELECT itsco_email')) return [[]];
    if(sql.includes('u.first_name,u.last_name')) return [[{id:5,role:'support',first_name:'Support',agency_name:'Kimi'}]];
    if(sql.includes('FROM information_schema.TABLES')) return [[{count:0}]];
    if(sql.startsWith('SELECT u.*,ua.')) return [[{id:5,role:'provider',status:'ACTIVE_EMPLOYEE',is_active:1,membership_active:1,
      organization_type:'life_coach',account_owner_user_id:owner?5:99}]];
    if(sql.includes('FROM users u WHERE')) return [[{id:5,role:'provider',status:'ACTIVE_EMPLOYEE',is_active:1}]];
    throw new Error(`Unexpected SQL: ${sql}`);
  }};
  return {db,calls};
}

test('only an active platform supporter and the exact stored agency support route grant shared access',async()=>{
  assert.equal(await canWorkSharedPlatformSupportTicket({ticket,userId:5,db:fixture().db}),true);
  for(const options of [{platform:false},{route:false}]) assert.equal(await canWorkSharedPlatformSupportTicket({ticket,userId:5,db:fixture(options).db}),false);
  for(const change of [{agency_id:2},{source_email_recipients:'["support@another.test"]'},
    {target_scope:'tenant'},{source_channel:'portal'},{topic:'payroll'},{topic:'credentialing'}]) {
    assert.equal(await canWorkSharedPlatformSupportTicket({ticket:{...ticket,...change},userId:5,db:fixture().db}),false);
  }
});

test('platform responders receive only the owning support sender, excluding personal and specialized mail',async()=>{
  const options=await listSupportTicketSenderOptions({ticket,actorUserId:5},fixture().db);
  assert.deepEqual(options.map(o=>o.fromEmail),['support@kimicain.com']);
  assert.equal(options[0].senderKind,'group');
});

test('the shared support Group key never converts a personal inbox into department access',()=>{
  const identity={identity_key:'support_group',kind:'shared',owner_user_id:null,from_email:'support@kimicain.com'};
  assert.equal(groupKeyForIdentity(identity),'support');
  assert.equal(groupKeyForIdentity({...identity,kind:'personal'}),null);
  assert.equal(groupKeyForIdentity({...identity,owner_user_id:532}),null);
});

test('independent owner reply permission is local; an unrelated provider stays a provider',async()=>{
  const actor={id:5,role:'provider'};
  assert.equal(await supportTicketReplyRole(actor,{...ticket,target_scope:'tenant'},fixture({owner:true}).db),'admin');
  assert.equal(await supportTicketReplyRole(actor,{...ticket,target_scope:'tenant'},fixture().db),'provider');
  assert.deepEqual(actor,{id:5,role:'provider'});
  const keys=await listUserDepartmentalGroupKeys({agencyId:432,userId:5,db:fixture({owner:true}).db});
  assert.ok(keys.includes('support'));
  assert.ok(!keys.includes('payroll'));
  assert.ok(!(await listUserDepartmentalGroupKeys({agencyId:432,userId:5,db:fixture().db})).includes('support'));
});

test('headers alone cannot escalate inbound scope; visibility requires the stored route and ticket agency',()=>{
  assert.equal(inboundSupportTargetScope({inbound_target_scope:'platform'},'platform'),'platform');
  for(const args of [[{},'platform'],[{inbound_target_scope:'platform'},'tenant'],[{inbound_target_scope:'tenant'},'platform']])
    assert.equal(inboundSupportTargetScope(...args),'tenant');
  const sql=sharedPlatformSupportVisibilitySql();
  assert.match(sql,/se\.agency_id=t\.agency_id/);
  assert.match(sql,/sr\.target_scope='platform'/);
  assert.throws(()=>sharedPlatformSupportVisibilitySql('t; DROP TABLE users'));
});
