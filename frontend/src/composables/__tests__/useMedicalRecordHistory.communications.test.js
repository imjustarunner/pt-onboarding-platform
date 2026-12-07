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

it('requests filed forms for this client and keeps respondent, signature and upload dates distinct',async()=>{
 api.get.mockImplementation(async(path,options)=>{
   if(path==='/clinical-forms/filed'){
     if(options.params.clientId!==5)throw Error('Missing client');
     return {data:{forms:[{id:9,version:2,category:'Clinical form',title:'Filed form',signedAt:'2026-12-01',respondent:'Synthetic caregiver',reviewStatus:'pending'}]}};
   }
   return {data:path.endsWith('chart-artifacts')?{artifacts:[
     {kind:'uploaded_document',viewKey:'phi-8',title:'Uploaded history',uploadedAt:'2026-12-06',source:'phi'},
     {kind:'signed_form',viewKey:'phi-2',title:'Prior form',signedAt:'2026-11-30',uploadedAt:'2026-12-01',hasSignature:true},
     {kind:'disclosure',viewKey:'disclosure-html',source:'smart_disclosure_live',hasSignature:false}
   ]}:{}};
 });
 scope=effectScope();const history=scope.run(()=>useMedicalRecordHistory(ref(5),ref(2)));await flushPromises();
 expect(history.unavailable.value).toEqual([]);
 expect(history.entries.value).toHaveLength(3);
 expect(history.entries.value.find(r=>r.sourceId===9)).toMatchObject({respondent:'Synthetic caregiver',recordStatus:'Awaiting review',service_date:'2026-12-01',dateLabel:'Signed'});
 expect(history.entries.value.find(r=>r.sourceId==='phi-8')).toMatchObject({service_date:'2026-12-06',dateLabel:'Uploaded',recordStatus:'Uploaded document'});
 expect(history.entries.value.find(r=>r.sourceId==='phi-2')).toMatchObject({dateLabel:'Signed',service_date:'2026-11-30',uploadedAt:'2026-12-01'});
});
