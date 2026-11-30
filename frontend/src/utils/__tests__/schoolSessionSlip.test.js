import { expect, it } from 'vitest';
import { schoolSessionSlip } from '../schoolSessionSlip.js';
it('prints pickup details in school time without codes, clinical pins, billing or guardian details',()=>{
 const html=schoolSessionSlip({clientLabel:'QA <Student>',startAt:'2026-11-30T22:30:00Z',endAt:'2026-11-30T23:15:00Z',
  serviceCode:'90837',sessionPin:'PRIVATE CLINICAL PIN',diagnosis:'PRIVATE DIAGNOSIS',guardianEmail:'private@example.test'},
  {schoolName:'QA School',providerName:'QA Provider'});
 expect(html).toContain('QA &lt;Student&gt;');expect(html).toContain('3:30 PM');expect(html).toContain('45 minutes');expect(html).toContain('QA Provider');
 for(const secret of ['90837','PRIVATE','private@example.test','<Student>'])expect(html).not.toContain(secret);
});
