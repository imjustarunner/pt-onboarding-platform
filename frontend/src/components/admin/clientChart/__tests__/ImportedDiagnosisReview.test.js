import {mount,flushPromises} from '@vue/test-utils';
import {it,expect,vi} from 'vitest';
import ImportedDiagnosisReview from '../ImportedDiagnosisReview.vue';
import api from '../../../../services/api';
vi.mock('../../../../services/api',()=>({default:{post:vi.fn()}}));
it('previews only this agency and bulk applies only an eligible unsigned confirmed list',async()=>{
 api.post.mockImplementation(async(_url,body)=>({data:body.apply?{disposition:'draft_corrected',auditId:91}:
  {sourceHash:'current',disposition:body.source==='confirmed'?'draft_correction':'suggestion_only'}}));
 const w=mount(ImportedDiagnosisReview,{props:{agencyId:3}});
 const input=w.get('input[type=file]');
 const records=['3:8:intake_confirmed:2','3:8:intake_suggested:2','4:9:intake_confirmed:1'].map(key=>({key,proof:['synthetic']}));
 Object.defineProperty(input.element,'files',{value:[{size:200,text:async()=>JSON.stringify({records})}]});
 await input.trigger('change');await flushPromises();
 await w.findAll('button').find(x=>x.text().includes('Check 2')).trigger('click');await flushPromises();
 expect(api.post.mock.calls).toHaveLength(2);
 await w.findAll('button').find(x=>x.text().includes('Correct 1')).trigger('click');await flushPromises();
 const [url,body]=api.post.mock.calls[2];expect(url).toBe('/clients/8/intake-note/2/diagnosis-repair');
 expect(body).toMatchObject({apply:true,source:'confirmed',reviewProof:['synthetic'],sourceHash:'current',agencyId:3});expect(w.text()).toContain('Audit #91');
});
