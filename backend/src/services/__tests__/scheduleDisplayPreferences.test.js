import {beforeEach,describe,expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{}}));
import {SCHEDULE_DISPLAY_HELPER_ROLES,scheduleDisplayAccess,readScheduleDisplayPreferences,saveScheduleDisplayPreferences,validateScheduleDisplayUpdate} from '../scheduleDisplayPreferences.service.js';
const staff=(id,role='provider',rest={})=>({id,role,first_name:`Staff ${id}`,last_name:'Fixture',preferred_name:null,profile_photo_path:null,is_active:1,is_archived:0,is_assistant_account:0,...rest});
let db,users,shared;
beforeEach(()=>{
 users=[staff(1,'admin'),staff(2)];shared=true;
 db={execute:vi.fn(async sql=>sql.includes('FROM users')?[users]:sql.includes('FROM agencies')?[shared?[{id:3}]:[]]:[[{schedule_display_prefs:'{"singleColorEnabled":true}',schedule_color_overrides:'{"school":"#123456"}'}]])};
});
it.each(SCHEDULE_DISPLAY_HELPER_ROLES)('allows %s to help in an active shared agency using its actual stored role',async role=>{
 users[0].role=role;
 expect(await scheduleDisplayAccess({id:1,role:'provider'},2,db)).toMatchObject({agencyId:3,target:{id:2}});
 const query=db.execute.mock.calls.at(-1);
 expect(query[0].includes('JOIN user_agencies helper')).toBe(!['super_admin','superadmin'].includes(role));
});
it.each(['provider','staff','supervisor','intern','assistant_admin','client','guardian'])('rejects delegated %s access even when request claims admin',async role=>{
 users[0].role=role;
 await expect(scheduleDisplayAccess({id:1,role:'admin'},2,db)).rejects.toMatchObject({status:403});
});
it.each(['support','admin','clinical_practice_assistant','super_admin'])('denies %s when the required active agency is absent',async role=>{
 users[0].role=role; shared=false;
 await expect(scheduleDisplayAccess({id:1},2,db)).rejects.toMatchObject({status:403});
});
it.each([{is_assistant_account:1},{is_archived:1},{is_active:0},{role:'client'}])('denies unsupported target %j',async rest=>{
 users[1]={...users[1],...rest};
 await expect(scheduleDisplayAccess({id:1},2,db)).rejects.toMatchObject({status:403});
});
it('denies inactive or automation actors and invalid identities',async()=>{
 users[0].is_active=0;await expect(scheduleDisplayAccess({id:1},2,db)).rejects.toMatchObject({status:403});
 users[0].is_active=1;users[0].is_assistant_account=1;await expect(scheduleDisplayAccess({id:1},2,db)).rejects.toMatchObject({status:403});
 await expect(scheduleDisplayAccess({id:1},'2 OR 1=1',db)).rejects.toMatchObject({status:400});
});
it('lets active staff read their own schedule-only preferences without shared agency lookup',async()=>{
 users=[staff(1)];const result=await readScheduleDisplayPreferences({id:1},1,db);
 expect(result).toMatchObject({subject:{id:1,firstName:'Staff 1'},schedule_display_prefs:{singleColorEnabled:true},schedule_color_overrides:{school:'#123456'}});
 expect(db.execute.mock.calls.some(([sql])=>sql.includes('FROM agencies'))).toBe(false);
 expect(result).not.toHaveProperty('email_enabled');
});
it('accepts single-color and individual colors, while rejecting unrelated account fields and malformed input',()=>{
 const input={schedule_display_prefs:{singleColorEnabled:true,singleColor:'#aBc123',weekStartsOn:'monday',calendarDisplayTimezone:'America/Denver'},schedule_color_overrides:{office_assigned:'#123456'}};
 expect(validateScheduleDisplayUpdate(input)).toEqual(input);
 for(const bad of [null,[],{email_enabled:false},{schedule_display_prefs:{email_enabled:false}},{schedule_display_prefs:{singleColorEnabled:'true'}},{schedule_display_prefs:{singleColor:'red'}},{schedule_display_prefs:{calendarDisplayTimezone:123}},{schedule_display_prefs:{calendarDisplayTimezone:'Invalid/Zone'}},{schedule_color_overrides:{school:'rgba(1,2,3,1)'}},{schedule_display_prefs:{holdReasons:[{code:'X',label:'X',email_enabled:false}]}}])expect(()=>validateScheduleDisplayUpdate(bad)).toThrow();
});
describe('transactional delegated edits',()=>{
 let connection;
 beforeEach(()=>{
  connection={execute:db.execute,beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn()};
  db.getConnection=vi.fn(async()=>connection);
 });
 it('locks and merges only the approved display fields and audits the actual actor and target',async()=>{
  const changes={schedule_display_prefs:{singleColorEnabled:true,singleColor:'#123456'}};
  await saveScheduleDisplayPreferences({id:1},2,changes,db);
  expect(connection.beginTransaction).toHaveBeenCalledOnce();expect(connection.commit).toHaveBeenCalledOnce();
  expect(db.execute.mock.calls.some(([sql])=>sql.includes('FOR UPDATE'))).toBe(true);
  const audit=db.execute.mock.calls.find(([sql])=>sql.includes('INSERT INTO admin_audit_log'));
  expect(audit[1].slice(0,3)).toEqual([1,2,3]);expect(JSON.parse(audit[1][3])).toMatchObject({changes});
  expect(connection.rollback).not.toHaveBeenCalled();expect(connection.release).toHaveBeenCalledOnce();
 });
 it('rolls back the preference change if the audit cannot be recorded',async()=>{
  const execute=db.execute.getMockImplementation();db.execute.mockImplementation(async(sql,...args)=>{if(sql.includes('admin_audit_log'))throw Error('audit unavailable');return execute(sql,...args);});
  await expect(saveScheduleDisplayPreferences({id:1},2,{schedule_display_prefs:{singleColorEnabled:true}},db)).rejects.toThrow('audit unavailable');
  expect(connection.commit).not.toHaveBeenCalled();expect(connection.rollback).toHaveBeenCalledOnce();expect(connection.release).toHaveBeenCalledOnce();
 });
 it('validates before opening a transaction',async()=>{
  await expect(saveScheduleDisplayPreferences({id:1},2,{sms_enabled:true},db)).rejects.toMatchObject({status:400});
  expect(db.getConnection).not.toHaveBeenCalled();
 });
});
