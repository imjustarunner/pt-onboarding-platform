import{beforeEach,it,expect,vi}from'vitest';
const m=vi.hoisted(()=>({db:{execute:vi.fn(),beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn()}}));
vi.mock('../../config/database.js',()=>({default:{getConnection:async()=>m.db}}));
import{notifyPendingAgreementSigners}from'../supervisionAgreementNotice.service.js';
let row,notices,assigned,member;
beforeEach(()=>{vi.clearAllMocks();row={id:503,agency_id:2,assignment_id:125,supervisor_user_id:20,supervisee_user_id:21};notices=[];assigned=true;member=true;m.db.execute.mockImplementation(async(sql,params)=>{
 if(sql.startsWith('SELECT * FROM supervision_agreements'))return [[row]];
 if(sql.includes('FROM supervisor_assignments'))return [assigned?[{id:125}]:[]];
 if(sql.includes('FROM users u'))return [member?[{id:params[0]}]:[]];
 if(sql.startsWith('SELECT id FROM notifications'))return [notices.filter(n=>n.agreementId===params[0]&&n.userId===params[1])];
 if(sql.startsWith('INSERT INTO notifications')){notices.push({agreementId:params[3],userId:params[1],message:params[0]});return[{insertId:notices.length}];}
 return[[]];
});});
it('creates one private in-app notice per unsigned signer and never repeats it on refresh',async()=>{await notifyPendingAgreementSigners(503);await notifyPendingAgreementSigners(503);expect(notices.map(n=>n.userId)).toEqual([20,21]);expect(notices[0].message).not.toContain('answers');expect(m.db.execute.mock.calls.find(([sql])=>sql.startsWith('SELECT *'))[0]).toContain('FOR UPDATE');expect(m.db.commit).toHaveBeenCalledTimes(2);});
it('notifies only the remaining signer after the supervisee signs and resolves their old notice',async()=>{row.supervisee_signed_at='2026-12-01';await notifyPendingAgreementSigners(503,m.db);expect(notices.map(n=>n.userId)).toEqual([20]);expect(m.db.execute.mock.calls.some(([sql,params])=>sql.startsWith('UPDATE notifications')&&params[1]===21)).toBe(true);expect(m.db.commit).not.toHaveBeenCalled();expect(m.db.release).not.toHaveBeenCalled();});
it('does not notify revoked agreements, replaced assignments or inactive recipients',async()=>{row.revoked_at='2026-12-01';await notifyPendingAgreementSigners(503);expect(notices).toEqual([]);row.revoked_at=null;assigned=false;await notifyPendingAgreementSigners(503);expect(notices).toEqual([]);assigned=true;member=false;await notifyPendingAgreementSigners(503);expect(notices).toEqual([]);});
it('rolls back notification creation atomically on failure',async()=>{m.db.execute.mockRejectedValueOnce(new Error('Database unavailable'));await expect(notifyPendingAgreementSigners(503)).rejects.toThrow('Database unavailable');expect(m.db.rollback).toHaveBeenCalledOnce();expect(m.db.commit).not.toHaveBeenCalled();expect(m.db.release).toHaveBeenCalledOnce();});
