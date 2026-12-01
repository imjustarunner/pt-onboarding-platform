import {it,expect,vi} from 'vitest';
import {repairPeopleOpsBillingAccess,STAFF_ACCESS_REPAIR_REQUEST} from '../scopedPeopleOpsBillingRepair.service.js';
function fixture(change={}){
 const people=[{id:3,email:'haley@plottwistco.com',first_name:'Haley',last_name:'Inyart',role:'staff',status:'ACTIVE',is_active:1,is_archived:0},{id:539,email:'kaitlyn@plottwistco.com',first_name:'Kaitlyn',last_name:"O'Connell",role:'staff',status:'ACTIVE',is_active:1,is_archived:0}];
 const companies=[{id:1,name:'PlotTwistCo',slug:'plottwistco',is_active:1},{id:2,name:'ITSCO',slug:'itsco',is_active:1},{id:6,name:'NLU',slug:'nlu',is_active:1},{id:377,name:'Inner Strength',slug:'tisi',is_active:1}];
 const memberships=people.flatMap(p=>companies.map(a=>({user_id:p.id,agency_id:a.id,is_active:1,agency_role:'staff'})));
 const profiles=memberships.map(m=>({...m,role_baseline:'staff',permissions_baseline:'{}',permissions_overrides:'{}',effective_role:'staff',effective_permissions:'{}',revision:0}));
 const state={people,companies,memberships,profiles,defaults:[],runs:[],...change};let insertId=100;
 const db={beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),execute:vi.fn(async(sql,args=[])=>{
  if(sql.includes('CURRENT_USER'))return [[{principal:'qa-service@localhost',database_name:'qa_test'}]];
  if(sql.startsWith('SELECT')&&sql.includes('FROM users WHERE'))return [state.people];
  if(sql.startsWith('SELECT')&&sql.includes('FROM agencies WHERE'))return [state.companies];
  if(sql.startsWith('SELECT')&&sql.includes('FROM user_agencies'))return [state.memberships];
  if(sql.startsWith('SELECT')&&sql.includes('FROM user_platform_access_defaults'))return [state.defaults];
  if(sql.startsWith('SELECT')&&sql.includes('FROM user_agency_access_audit'))return [state.runs];
  if(sql.startsWith('SELECT')&&sql.includes('FROM user_agency_access_profiles'))return [sql.includes('user_id=?')?state.profiles.filter(p=>p.user_id===args[0]&&p.agency_id===args[1]):state.profiles];
  return [{insertId:insertId++,affectedRows:1}];
 })};return {db,state};
}
it('preflights exactly eight grants without writes or a transaction',async()=>{const {db}=fixture();const out=await repairPeopleOpsBillingAccess({db});expect(out.writes).toBe(0);expect(out.plan).toHaveLength(8);expect(out.plan.filter(p=>p.grant==='has_hiring_access')).toHaveLength(4);expect(out.plan.filter(p=>p.grant==='has_billing_access')).toHaveLength(4);expect(db.beginTransaction).not.toHaveBeenCalled();expect(db.execute.mock.calls.every(([sql])=>sql.startsWith('SELECT'))).toBe(true);});
it('applies only four-company grants with automation, not a human audit actor',async()=>{
 const {db}=fixture();const result=await repairPeopleOpsBillingAccess({db,apply:true});expect(result.recordsChanged).toBe(8);expect(result.globalRolesChanged).toBe(0);expect(db.commit).toHaveBeenCalledOnce();expect(db.rollback).not.toHaveBeenCalled();
 const audits=db.execute.mock.calls.filter(([sql])=>sql.startsWith('INSERT INTO user_agency_access_audit'));
 expect(audits).toHaveLength(8);for(const [sql,params] of audits){expect(sql).toContain("0,'owner_scoped_repair'");expect(JSON.parse(params[3]).automationActor).toMatchObject({requestId:STAFF_ACCESS_REPAIR_REQUEST,actorUserId:null,kind:'codex_scoped_operation'});}
 expect(db.execute.mock.calls.filter(([sql])=>sql.startsWith('UPDATE users'))).toHaveLength(0);
});
it.each(['identity','superadmin','inactive','company'])('rejects a scope/identity mismatch before mutation (%s)',async kind=>{
 const f=fixture();if(kind==='identity')f.state.people[0].email='different@example.test';if(kind==='superadmin')f.state.people[0].role='super_admin';if(kind==='inactive')f.state.people[1].is_active=0;if(kind==='company')f.state.companies.pop();
 await expect(repairPeopleOpsBillingAccess({db:f.db,apply:true})).rejects.toThrow();expect(f.db.beginTransaction).not.toHaveBeenCalled();
});
it('does not activate dormant platform-wide permissions by adding the PT affiliation',async()=>{const f=fixture();f.state.memberships.find(m=>m.user_id===3&&m.agency_id===1).is_active=0;f.state.defaults=[{user_id:3,enabled:1,permissions_json:'{"has_hiring_access":true}'}];await expect(repairPeopleOpsBillingAccess({db:f.db,apply:true})).rejects.toThrow('platform-wide');expect(f.db.beginTransaction).not.toHaveBeenCalled();});
it('does not reapply an operation after it was already recorded',async()=>{const f=fixture();f.state.runs=f.state.memberships.map(m=>({user_id:m.user_id,agency_id:m.agency_id}));const result=await repairPeopleOpsBillingAccess({db:f.db,apply:true});expect(result.recordsChanged).toBe(0);expect(f.db.execute.mock.calls.some(([sql])=>sql.startsWith('INSERT'))).toBe(false);});
it('rolls back rather than overwrite concurrent company permission edits',async()=>{const f=fixture();const original=f.db.execute.getMockImplementation();f.db.execute.mockImplementation(async(sql,args)=>sql.includes('FROM user_agency_access_profiles WHERE user_id=?')?[[{...f.state.profiles[0],revision:99}]]:original(sql,args));await expect(repairPeopleOpsBillingAccess({db:f.db,apply:true})).rejects.toThrow('permissions changed');expect(f.db.rollback).toHaveBeenCalledOnce();expect(f.db.commit).not.toHaveBeenCalled();});
