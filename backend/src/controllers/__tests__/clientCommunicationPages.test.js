import {expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({list:vi.fn(),execute:vi.fn(async()=>[[]])}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute},onTableWrite:vi.fn()}));
vi.mock('../../models/UserCommunication.model.js',()=>({default:{listForClient:m.list}}));
vi.mock('../../models/ClientGuardian.model.js',()=>({default:{listForClient:vi.fn(async()=>[])}}));
vi.mock('../../services/providerSmsRelayIdentity.service.js',()=>({resolveRelayFamily:vi.fn()}));
vi.mock('../../services/chartCommunicationExport.service.js',()=>({ensureClientAccess:vi.fn(async()=>({ok:true,client:{id:5,email:'family@example.test'}})),isBackofficeRole:()=>true,chartCommunicationThreads:vi.fn(),chartCommunicationMessage:vi.fn()}));
vi.mock('../../services/clientConversationRecord.service.js',()=>({clientEmailThread:vi.fn(),listClientCommunicationThreads:vi.fn(async()=>[]),clientCommunicationThread:vi.fn()}));
import {listClientCommunications} from '../clientCommunications.controller.js';
it('keeps original in-app audit channels distinct from email and separates staff recipients',async()=>{
 m.list.mockResolvedValue([{id:1,channel:'in_app',delivery_status:'skipped',subject:'Schedule record updated without notification',client_id:5},
  {id:2,channel:'email',recipient_role:'provider',client_id:5},
  {id:3,channel:'email',recipient_address:'family@example.test',client_id:5}]);
 const res={json:vi.fn(),status:vi.fn()};const next=vi.fn();
 await listClientCommunications({params:{id:'5'},query:{},user:{id:7,role:'admin'}},res,next);
 expect(next).not.toHaveBeenCalled();expect(m.list).toHaveBeenCalledWith(5,{limit:200,includeInternal:false});
 const data=res.json.mock.calls[0][0];expect(data.items.find(i=>i.id===1)).toMatchObject({channel:'in_app',communicationPage:'communication-audit',hasBody:false});
 expect(data.items.find(i=>i.id===2).communicationPage).toBe('team-communications');expect(data.counts.email).toBe(1);
});
it('groups historical scheduling records by their signed operation without returning the proof or rewriting rows',async()=>{
 m.list.mockResolvedValue([1,2].map(id=>({id,agency_id:2,client_id:5,channel:'in_app',delivery_status:'skipped',metadata:{scheduleNoticeId:id},scheduling_audit_reason:'Provider chose no email or text.'})));
 m.execute.mockImplementation(async sql=>sql.includes('FROM appointment_schedule_notices')?[[1,2].map(id=>({id,agency_id:2,payload_json:JSON.stringify({facts:{reviewedCancellationToken:'synthetic-operation-proof'}})}))]:[[]]);
 const res={json:vi.fn(),status:vi.fn()},next=vi.fn();await listClientCommunications({params:{id:'5'},query:{view:'audit'},user:{id:7,role:'admin'}},res,next);
 expect(next).not.toHaveBeenCalled();const items=res.json.mock.calls[0][0].items;
 expect(items[0].operationId).toBe(items[1].operationId);expect(items[0].operationId).toMatch(/^[a-f0-9]{64}$/);
 expect(items[0].deliveryExplanation).toBe('Provider chose no email or text.');expect(JSON.stringify(items)).not.toContain('synthetic-operation-proof');
 expect(m.execute.mock.calls.every(([sql])=>sql.startsWith('SELECT'))).toBe(true);
});
