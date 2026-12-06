import {beforeEach,expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{}}));
vi.mock('../appointmentServiceSetting.service.js',()=>({resolveAppointmentServiceSetting:vi.fn(async()=>({isSchool:true}))}));
import {schoolAttendanceYear,recordSchoolSessionAttendance} from '../schoolSessionAttendance.service.js';
import {resolveAppointmentServiceSetting} from '../appointmentServiceSetting.service.js';
const appointment={id:31,agencyId:2,providerUserId:14,startAt:'2026-12-07 19:00:00',sourceTimezone:'America/Denver'};
let db,conn,count,created;
beforeEach(()=>{
 count=0;created=true;resolveAppointmentServiceSetting.mockResolvedValue({isSchool:true});
 conn={beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn(),execute:vi.fn(async sql=>{
  if(sql.includes('INSERT IGNORE')){if(created)count++;return [{affectedRows:created?1:0}];}
  if(sql.includes('SELECT appointment_id'))return [Array.from({length:count},(_,i)=>({appointmentId:i+1}))];
  return [{affectedRows:1}];
 })};db={getConnection:vi.fn(async()=>conn)};
});
it('uses the existing last-Monday-in-July school rollover in the appointment timezone',()=>{
 expect(schoolAttendanceYear('2026-07-27T05:59:00Z')).toBe('2025-2026');
 expect(schoolAttendanceYear('2026-07-27T06:00:00Z')).toBe('2026-2027');
});
it('counts a late school cancellation and holds a client lock until commit',async()=>{
 const result=await recordSchoolSessionAttendance({appointment,clientId:7,eventKind:'late_cancel',canceledAt:'2026-12-07 18:00:00'},db);
 expect(result).toMatchObject({count:1,year:'2026-2027',school:true});
 expect(conn.execute).toHaveBeenCalledWith(expect.stringContaining('FOR UPDATE'),[7,2]);expect(conn.commit).toHaveBeenCalledOnce();
});
it('does not count an on-time cancellation or an office visit',async()=>{
 expect(await recordSchoolSessionAttendance({appointment,clientId:7,eventKind:'late_cancel',canceledAt:'2026-12-06 19:00:00'},db)).toBeNull();
 resolveAppointmentServiceSetting.mockResolvedValue({isSchool:false});
 expect(await recordSchoolSessionAttendance({appointment,clientId:7,eventKind:'no_show'},db)).toBeNull();expect(db.getConnection).not.toHaveBeenCalled();
});
it('warns at two and asks for team review at three, without automatically changing client status',async()=>{
 count=1;expect((await recordSchoolSessionAttendance({appointment,clientId:7,eventKind:'no_show'},db)).count).toBe(2);
 expect((await recordSchoolSessionAttendance({appointment,clientId:7,eventKind:'no_show'},db)).message).toContain('No automatic waitlist change');
 expect(conn.execute.mock.calls.some(([sql])=>/UPDATE clients|UPDATE client_/.test(sql))).toBe(false);
});
it('does not repeat a strike or warning on a retried appointment',async()=>{
 count=2;created=false;expect((await recordSchoolSessionAttendance({appointment,clientId:7,eventKind:'no_show'},db)).count).toBe(2);
 expect(conn.execute.mock.calls.some(([sql])=>sql.includes('INSERT INTO notifications'))).toBe(false);
});
