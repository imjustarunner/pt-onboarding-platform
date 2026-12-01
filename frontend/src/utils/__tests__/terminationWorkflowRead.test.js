import {beforeEach,afterEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({get:vi.fn()}));
vi.mock('../../services/api',()=>({default:{get:m.get}}));
import {readTerminationWorkflow} from '../terminationWorkflowRead.js';
beforeEach(()=>{vi.clearAllMocks();vi.useFakeTimers();});afterEach(()=>vi.useRealTimers());
const args={clientId:5,agencyId:2};
it('retries a transient GET once and returns the saved context',async()=>{
 m.get.mockRejectedValueOnce({response:{status:500}}).mockResolvedValueOnce({data:{workflows:[{id:3}]}});
 const result=readTerminationWorkflow(args);await vi.advanceTimersByTimeAsync(200);expect(await result).toEqual({workflows:[{id:3}]});expect(m.get).toHaveBeenCalledTimes(2);
});
it.each([401,403,404,409])('does not retry an HTTP %s',async status=>{
 const error={response:{status}};m.get.mockRejectedValue(error);await expect(readTerminationWorkflow(args)).rejects.toEqual(error);expect(m.get).toHaveBeenCalledTimes(1);
});
it('stops after two failures and preserves the error',async()=>{
 const error={response:{status:503}};m.get.mockRejectedValue(error);const result=expect(readTerminationWorkflow(args)).rejects.toEqual(error);await vi.advanceTimersByTimeAsync(200);await result;expect(m.get).toHaveBeenCalledTimes(2);
});
it('does not retry or apply data after another queue item is selected',async()=>{
 let current=true;m.get.mockRejectedValueOnce({response:{status:500}});const result=readTerminationWorkflow({...args,isCurrent:()=>current});await Promise.resolve();current=false;await vi.advanceTimersByTimeAsync(200);expect(await result).toBeNull();expect(m.get).toHaveBeenCalledTimes(1);
});
