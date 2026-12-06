import {expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));vi.mock('../../config/clinicalDatabase.js',()=>({default:{}}));
import {chartDocumentationContext} from '../chartDocumentationContext.service.js';
import {chartRecordDate} from '../../utils/chartRecordDate.js';
it('binds chart viewing to the actual appointment provider and local service date',async()=>{
 const db={execute:vi.fn(async()=>[[{provider_user_id:9,start_at:'2026-12-02T02:00:00Z',source_timezone:'America/Denver'}]])};
 const result=await chartDocumentationContext({actor:{id:7,role:'admin'},agencyId:2,clientId:5,appointmentId:12},{db});
 expect(result).toEqual({providerUserId:9,dateOfService:'2026-12-01'});expect(db.execute.mock.calls[0][1]).toEqual([12,2,5]);
 db.execute.mockResolvedValue([[]]);await expect(chartDocumentationContext({actor:{id:7},agencyId:99,clientId:5,appointmentId:12},{db})).rejects.toHaveProperty('status',404);
});
it('accepts real historical calendar dates and rejects impossible record dates',()=>{
 expect(chartRecordDate('2025-01-01')).toBe('2025-01-01');expect(chartRecordDate('2024-02-29')).toBe('2024-02-29');
 for(const invalid of ['2026-02-29','2026-11-31','today','2026-01-01T00:00:00Z'])expect(()=>chartRecordDate(invalid)).toThrow('valid record date');
});
