import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({insert:vi.fn(),patch:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()},onTableWrite:vi.fn()}));
vi.mock('../scheduleCalendarPolicy.service.js',()=>({googleScheduleAllowedForEmail:vi.fn(async()=>true),GOOGLE_SCHEDULE_DISABLED:{ok:false,skipped:true}}));
vi.mock('../googleWorkspaceAuth.service.js',()=>({GOOGLE_WORKSPACE_SCOPES:[],parseGoogleWorkspaceServiceAccountFromEnv:vi.fn(),logGoogleUnauthorizedHint:vi.fn()}));
import Google from '../googleCalendar.service.js';
const input={subjectEmail:'provider@example.test',summary:'Client session',privateClientEvent:true,stableInsertId:'stablecopy',startAt:'2030-01-01T18:00:00Z',endAt:'2030-01-01T19:00:00Z',timeZone:'America/Denver'};
beforeEach(()=>{vi.clearAllMocks();vi.spyOn(Google,'isConfigured').mockReturnValue(true);vi.spyOn(Google,'buildCalendarClientForSubject').mockReturnValue({events:m});m.insert.mockResolvedValue({data:{id:'stablecopy'}});m.patch.mockResolvedValue({data:{id:'stablecopy'}});});
it('bounds inserts and updates and disables SDK retries on advisory calendar copies',async()=>{
 expect((await Google.upsertProviderPrimaryCalendarEvent(input)).ok).toBe(true);
 expect(m.insert).toHaveBeenCalledWith(expect.objectContaining({sendUpdates:'none',requestBody:expect.objectContaining({id:'stablecopy'})}),{timeout:5000,retry:false});
 await Google.upsertProviderPrimaryCalendarEvent({...input,existingGoogleEventId:'stablecopy'});
 expect(m.patch).toHaveBeenLastCalledWith(expect.objectContaining({eventId:'stablecopy'}),{timeout:5000,retry:false});
});
it('keeps the stable recovery identity and bounded options when a timed-out insert was already saved by Google',async()=>{
 m.insert.mockRejectedValue({code:409});expect((await Google.upsertProviderPrimaryCalendarEvent(input)).googleEventId).toBe('stablecopy');
 expect(m.patch).toHaveBeenCalledWith(expect.objectContaining({eventId:'stablecopy'}),{timeout:5000,retry:false});
});
it('returns an advisory failure on timeout so local appointment completion can continue',async()=>{
 m.insert.mockRejectedValue(Error('Timed out'));expect(await Google.upsertProviderPrimaryCalendarEvent(input)).toMatchObject({ok:false,reason:'google_api_error'});
 expect(m.insert).toHaveBeenCalledTimes(1);expect(m.patch).not.toHaveBeenCalled();
});
