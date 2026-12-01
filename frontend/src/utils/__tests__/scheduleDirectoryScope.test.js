import {expect,it,vi} from 'vitest';
import {loadScheduleDirectory} from '../teamScheduleAccess.js';
it('finds a provider outside the current practice and merges dual agency memberships under one person',async()=>{
 const api={get:vi.fn(async(_url,{params})=>({data:{staff:params.agencyId===2?[{id:7,displayName:'Jordan Example'}]:[{id:7,displayName:'Jordan Example'},{id:19,displayName:'Kimberly "Kimi" Example'}]}}))};
 const result=await loadScheduleDirectory(api,[2,6,6]);
 expect(api.get).toHaveBeenCalledTimes(2);expect(result.people).toHaveLength(2);
 expect(result.people.find(p=>p.id===19).first_name).toContain('Kimi');
 expect(result.people.find(p=>p.id===7).agency_ids).toBe('2,6');
 expect(api.get).toHaveBeenCalledWith('/staff/directory',{params:{agencyId:6,activeOnly:true,schedulePicker:true},skipGlobalLoading:true});
});
it('keeps authorized results and reports a failed organization instead of silently saying no matches',async()=>{
 const api={get:vi.fn(async(_url,{params})=>{if(params.agencyId===6)throw Error('Denied');return {data:{staff:[{id:7,displayName:'Jordan'}]}};})};
 const result=await loadScheduleDirectory(api,[2,6]);expect(result.failedAgencyIds).toEqual([6]);expect(result.people[0].agency_ids).toBe('2');
});
it('limits simultaneous directory requests when All organizations is selected',async()=>{
 let active=0,peak=0;
 const api={get:vi.fn(async()=>{active++;peak=Math.max(peak,active);await Promise.resolve();active--;return {data:{staff:[]}};})};
 await loadScheduleDirectory(api,Array.from({length:25},(_,i)=>i+1));expect(api.get).toHaveBeenCalledTimes(25);expect(peak).toBe(4);
});
