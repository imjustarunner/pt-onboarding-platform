import { beforeEach,describe,it,expect,vi } from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),getConnection:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:m,onTableWrite:vi.fn()}));
import User from '../../models/User.model.js';
let state,candidate,db,logs;
beforeEach(()=>{
  vi.restoreAllMocks();vi.clearAllMocks();logs=[];state={id:715,status:'PENDING_SETUP',is_active:0,is_archived:0};candidate={role:'provider',is_assistant_account:0,stage:'hired',membership_active:1};
  db={execute:m.execute,beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn()};m.getConnection.mockResolvedValue(db);
  m.execute.mockImplementation(async(sql,p)=>{
    if(sql.includes('SELECT u.role'))return [[candidate].filter(Boolean)];
    if(sql.includes('SELECT id, status'))return [[{...state}]];
    if(sql.startsWith('UPDATE users')){state.status=p[0];if(sql.includes('is_active = TRUE'))state.is_active=1;return [{affectedRows:1}];}
    if(sql.includes('SELECT id, first_name'))return [[{id:8,first_name:'QA',last_name:'Operator',role:'staff'}]];
    if(sql.startsWith('INSERT INTO user_activity_log')){logs.push(p);return [{insertId:1}];}
    throw Error(`Unexpected test SQL: ${sql}`);
  });
  vi.spyOn(User,'findById').mockImplementation(async()=>({...state}));
});
const open=()=>User.updateStatus(715,state.status==='PREHIRE_OPEN'?'PREHIRE_OPEN':'PENDING_SETUP',8,{agencyId:2,source:'hiring_send_prehire',reason:'Prepare approved pre-hire packet.',ensurePrehireAccess:true});
describe('restricted candidate access when preparing pre-hire',()=>{
  it('repairs the reported pending-but-inactive state atomically and records its real before/after state',async()=>{
    expect(await open()).toMatchObject({status:'PENDING_SETUP',is_active:1,is_archived:0});expect(db.commit).toHaveBeenCalledOnce();
    expect(logs).toHaveLength(1);expect(JSON.parse(logs[0][3])).toMatchObject({source:'hiring_send_prehire',targetId:715,before:{isActive:0},after:{isActive:1,status:'PENDING_SETUP'},actor:{id:8}});
    const update=m.execute.mock.calls.find(([sql])=>sql.startsWith('UPDATE users'))[0];expect(update).not.toMatch(/role\s*=|has_.*access\s*=|passwordless_token/);
  });
  it.each(['PROSPECTIVE','PREHIRE_OPEN'])('supports the intended open hiring states without activating staff (%s)',async status=>{
    state.status=status;expect((await open()).status).toBe(status==='PROSPECTIVE'?'PENDING_SETUP':'PREHIRE_OPEN');
  });
  it.each([{status:'ACTIVE_EMPLOYEE'},{status:'INACTIVE_EMPLOYEE'},{status:'PREHIRE_REVIEW'},{is_archived:1}])('does not reopen a different lifecycle or archived account %j',async patch=>{
    Object.assign(state,patch);await expect(open()).rejects.toMatchObject({status:409});expect(db.rollback).toHaveBeenCalled();expect(logs).toHaveLength(0);expect(state.is_active).toBe(0);
  });
  it.each([{role:'client_guardian'},{is_assistant_account:1},{stage:'not_hired'},{membership_active:0}])('rejects non-candidates and revoked membership %j',async patch=>{
    Object.assign(candidate,patch);await expect(open()).rejects.toMatchObject({status:409});expect(state.is_active).toBe(0);
  });
  it('does not change inactive flags for unrelated status updates',async()=>{
    await User.updateStatus(715,'PENDING_SETUP',8);expect(state.is_active).toBe(0);
  });
  it('cannot use the restricted hiring option to activate an employee',async()=>{
    await expect(User.updateStatus(715,'ACTIVE_EMPLOYEE',8,{ensurePrehireAccess:true})).rejects.toMatchObject({status:409});expect(m.getConnection).not.toHaveBeenCalled();
  });
});
