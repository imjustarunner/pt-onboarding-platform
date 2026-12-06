import { expect, it, vi } from 'vitest';
vi.mock('../../config/clinicalDatabase.js',()=>({default:{}}));
import { chartPlanSummary } from '../clientChartPlanSummary.service.js';
it('shows imported plans as on file with review still pending',()=>{
 expect(chartPlanSummary([{id:3,title:'Imported Treatment Plan',status:'draft',source_tool_id:'client_records_import:source',effective_date:'2026-12-05'}])).toEqual({onFile:true,date:'2026-12-05',reviewPending:true,status:'draft'});
});
it('does not mistake an enrollment placeholder or discarded plan for clinical care',()=>{
 expect(chartPlanSummary([{title:'Intake Treatment Plan',status:'active'},{title:'Placeholder',status:'draft',source_tool_id:'intake_packet_bootstrap'},{title:'Discarded',status:'discarded'}])).toMatchObject({onFile:false});
});
it('keeps an active plan visible while a newer draft awaits review',()=>{
 expect(chartPlanSummary([{id:1,title:'Current plan',status:'active',effective_date:'2026-12-01'},{id:2,title:'Draft revision',status:'draft',effective_date:'2026-12-05'}])).toMatchObject({onFile:true,date:'2026-12-01',reviewPending:false});
});
