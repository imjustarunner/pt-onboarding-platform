import {expect,it} from 'vitest';
import {communicationPage,groupCommunicationAudit} from '../clientCommunicationPages.js';
it('keeps provider assignment notifications out of family conversations regardless of their chart ID',()=>{
 expect(communicationPage({channel:'sms',source:'notification',recipientUserRole:'provider',linkedChartRecipient:false})).toBe('team-communications');
 expect(communicationPage({channel:'email',recipientUserRole:'provider'})).toBe('team-communications');
 expect(communicationPage({channel:'sms',recipientIsGuardian:true})).toBe('sms');
 expect(communicationPage({channel:'sms',direction:'inbound',fromNumber:'+13035550100'},{guardians:[{phone:'303-555-0100'}]})).toBe('sms');
});
it('classifies old unsent scheduling rows as audit evidence and preserves the original record identifiers',()=>{
 const item={id:1,channel:'in_app',deliveryStatus:'skipped',subject:'Schedule record updated without notification'};
 expect(communicationPage(item)).toBe('communication-audit');
 const rows=[{...item,agencyId:2,sentAt:'2026-12-05 16:06:01',actorId:7},{...item,id:2,agencyId:2,sentAt:'2026-12-05 16:06:32',actorId:7}];
 const grouped=groupCommunicationAudit(rows);expect(grouped).toHaveLength(1);expect(grouped[0]).toMatchObject({recordCount:2,grouping:'recorded_minute'});expect(grouped[0].members.map(r=>r.id)).toEqual([1,2]);expect(rows).toHaveLength(2);
 expect(groupCommunicationAudit([...rows,{...rows[0],id:3,actorId:8}])).toHaveLength(2);
});
it('uses a real operation reference when available rather than treating separate actions as one',()=>{
 const rows=[{id:1,operationId:'op-a',agencyId:2},{id:2,operationId:'op-a',agencyId:2},{id:3,operationId:'op-b',agencyId:2}];
 expect(groupCommunicationAudit(rows).map(g=>[g.grouping,g.recordCount])).toEqual([['operation',2],['operation',1]]);
});
