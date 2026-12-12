import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute}}));
import {assertClientServiceSchedulingActive} from '../clientServiceSchedulingGuard.service.js';
const input={agencyId:377,providerUserId:501,clientId:81,businessType:'mental_health',source:'reserved_office_session:abc'};
const operationId = '11111111-1111-4111-8111-111111111111';
beforeEach(()=>{vi.resetAllMocks();m.execute.mockImplementation(async(sql,args)=>[
 sql.includes('FROM client_service_enrollments') && args[0]===81&&args[1]===377&&args[2]===501&&args[3]==='counseling'?[{id:9}]:[]]);});
it('blocks resumed background booking of the ended service without blocking another agency, provider or service',async()=>{
 await expect(assertClientServiceSchedulingActive(input)).rejects.toMatchObject({status:409,code:'CLIENT_SERVICE_ENDED'});
 await expect(assertClientServiceSchedulingActive({...input,ignoreCancellationOperationId:operationId}))
  .rejects.toMatchObject({status:409,code:'CLIENT_SERVICE_ENDED'});
 for(const patch of [{agencyId:2},{providerUserId:502},{businessType:'learning'}])await expect(assertClientServiceSchedulingActive({...input,...patch})).resolves.toBeUndefined();
});
it('stops a canceled series without preventing an unrelated new series or tutoring service',async()=>{
 m.execute.mockImplementation(async (sql, [client, agency, provider, kind, ignoreIfNull, ignoreId, source]) => {
  const stopped = sql.includes('FROM guardian_service_cancellations')
   && client === input.clientId && agency === input.agencyId && provider === input.providerUserId
   && kind === 'counseling' && source === input.source
   && (ignoreIfNull === null || ignoreId !== operationId);
  return [stopped ? [{ id: operationId }] : []];
 });
 const cancellationLookup = expect.stringMatching(/FROM guardian_service_cancellations[\s\S]+AND \(\? IS NULL OR id<>\?\)[\s\S]+series_kind='source' AND series_key=\?/);
 await expect(assertClientServiceSchedulingActive(input)).rejects.toMatchObject({status:409,code:'CLIENT_SERIES_ENDED'});
 expect(m.execute).toHaveBeenCalledWith(cancellationLookup, [
  81, 377, 501, 'counseling', null, null, input.source, null, null, input.source, null
 ]);
 await expect(assertClientServiceSchedulingActive({...input,source:'reserved_office_session:new'})).resolves.toBeUndefined();
 await expect(assertClientServiceSchedulingActive({...input,businessType:'learning'})).resolves.toBeUndefined();
 await expect(assertClientServiceSchedulingActive({...input,ignoreCancellationOperationId:operationId})).resolves.toBeUndefined();
 expect(m.execute).toHaveBeenLastCalledWith(cancellationLookup, [
  81, 377, 501, 'counseling', operationId, operationId, input.source, null, null, input.source, null
 ]);
 await expect(assertClientServiceSchedulingActive({...input,ignoreCancellationOperationId:'22222222-2222-4222-8222-222222222222'}))
  .rejects.toMatchObject({status:409,code:'CLIENT_SERIES_ENDED'});
});
