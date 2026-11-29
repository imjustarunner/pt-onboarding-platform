import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute},onTableWrite:()=>()=>{}}));
import {ensureMedicalRecordAccess} from '../billingReportAccess.service.js';
beforeEach(()=>{vi.clearAllMocks();m.execute.mockImplementation(async sql=>sql.includes('FROM user_agencies')?[[{user_id:8}]]:sql.includes('FROM supervisor_assignments sa')?[[{ok:1}]]:[[]]);});
async function read(){const res={status:vi.fn().mockReturnThis(),json:vi.fn()};const ok=await ensureMedicalRecordAccess({user:{id:8,role:'provider'}},res,{agencyId:2,clientId:17});return{res,ok};}
it('allows clinical supervision while requiring agency membership and the exact client relationship',async()=>{
 const{ok}=await read();expect(ok).toBe(true);const [sql,args]=m.execute.mock.calls.find(([sql])=>sql.includes('FROM supervisor_assignments sa'));
 expect(sql).toContain("sa.supervisor_type='clinical'");expect(sql).toContain('assignment.is_active=1');expect(args).toEqual([17,8,2]);
});
it('does not open another client chart for an unrelated provider',async()=>{m.execute.mockImplementation(async sql=>sql.includes('FROM user_agencies')?[[{user_id:8}]]:[[]]);const{res,ok}=await read();expect(ok).toBe(false);expect(res.status).toHaveBeenCalledWith(403);});
it('does not use clinical supervision to bypass agency membership',async()=>{m.execute.mockResolvedValue([[]]);const{ok}=await read();expect(ok).toBe(false);expect(m.execute.mock.calls.some(([sql])=>sql.includes('FROM supervisor_assignments sa'))).toBe(false);});
