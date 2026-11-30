import {it,expect,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()}}));
import {appointmentBookingHistory} from '../appointmentBookingHistory.service.js';
it('returns recorded actors and allowlisted changes without copying audit secrets or altering evidence',async()=>{
 const metadata={before:{startAt:'old'},after:{startAt:'new',token:'private'},password:'private'};
 const execute=vi.fn().mockResolvedValueOnce([[{id:7,first_name:'Avery',last_name:'Lane'}]]).mockResolvedValueOnce([[{id:8,user_id:7,first_name:'Avery',last_name:'Lane',created_at:'2026-11-29',action_type:'appointment_updated',metadata:JSON.stringify(metadata)}]]);
 const result=await appointmentBookingHistory({id:17,agencyId:2,createdByUserId:7,updatedByUserId:7,source:'staff_grid'},{execute});
 expect(result.booking.createdByName).toBe('Avery Lane');expect(result.history[0]).toMatchObject({actorName:'Avery Lane',before:{startAt:'old'},after:{startAt:'new'}});expect(JSON.stringify(result)).not.toContain('private');expect(execute.mock.calls[1][1]).toEqual([2,'17','17']);expect(execute.mock.calls.every(([sql])=>sql.startsWith('SELECT'))).toBe(true);
});
