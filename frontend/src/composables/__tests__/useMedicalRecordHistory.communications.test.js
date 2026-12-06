import {afterEach,expect,it,vi} from 'vitest';
import {effectScope,ref} from 'vue';
import {flushPromises} from '@vue/test-utils';
const api=vi.hoisted(()=>({get:vi.fn()}));
vi.mock('../../services/api',()=>({default:api}));
import {useMedicalRecordHistory} from '../useMedicalRecordHistory.js';
let scope;
afterEach(()=>scope?.stop());
it('retains real family communication while excluding old unsent scheduling rows and staff assignment notices',async()=>{
 api.get.mockImplementation(async path=>({data:path.endsWith('/communications')?{
  guardians:[{email:'family@example.test',phone:'+13035550100'}],items:[
   {id:1,clientId:5,channel:'in_app',subject:'Schedule record updated without notification',deliveryStatus:'skipped'},
   {id:2,clientId:5,channel:'email',subject:'Provider assignment',recipientUserRole:'provider'},
   {id:3,clientId:5,channel:'email',subject:'Family email',recipientAddress:'family@example.test'},
   {id:'ml-4',clientId:5,channel:'sms',subject:'Family text',toNumber:'+13035550100'},
   {id:5,clientId:6,channel:'email',subject:'Another chart',recipientIsGuardian:true}
  ]}:{} }));
 scope=effectScope();const history=scope.run(()=>useMedicalRecordHistory(ref(5),ref(2)));await flushPromises();
 expect(history.entries.value.map(row=>row.title)).toEqual(['Family email','Family text']);
 expect(history.unavailable.value).toEqual([]);
 expect(api.get.mock.calls.every(([,config])=>config.params.agencyId===2)).toBe(true);
});
