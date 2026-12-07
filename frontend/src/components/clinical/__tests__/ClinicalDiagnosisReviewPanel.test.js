import {beforeEach,it,expect,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import Panel from '../ClinicalDiagnosisReviewPanel.vue';
import api from '../../../services/api';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),post:vi.fn(),put:vi.fn()}}));
beforeEach(()=>{vi.resetAllMocks();api.get.mockResolvedValue({data:{diagnoses:[{id:4,icd10_code:'F90.2',description:'ADHD combined',is_primary:1,justification:'Reviewed evidence.',review:{evaluation_note:'Earlier clinician evaluation',qualified_evaluator_user_id:88,reviewed_at:'2026-10-01',evidenceDocumentIds:[]}}],alerts:[{code:'review',diagnosisId:4,message:'Supporting evidence review due.'}],documents:[]}});api.post.mockResolvedValue({data:{}});});
it('shows review alerts and preserves prior evaluation attribution when saving a follow-up',async()=>{const wrapper=mount(Panel,{props:{agencyId:2,clientId:3}});await flushPromises();expect(wrapper.text()).toContain('Supporting evidence review due.');expect(wrapper.text()).toContain('Clinician #88');const areas=wrapper.findAll('textarea');expect(areas[0].element.value).toBe('');await areas[1].setValue('Reviewed the existing evidence.');await wrapper.find('form').trigger('submit.prevent');await flushPromises();expect(api.post).toHaveBeenCalledWith('/medical-billing/diagnoses/4/review',expect.objectContaining({reason:'Reviewed the existing evidence.',evaluationNote:undefined}),expect.anything());expect(wrapper.text()).toContain('Diagnosis review recorded');});
it('does not expose mutation controls in a signed read-only context',async()=>{const wrapper=mount(Panel,{props:{agencyId:2,clientId:3,readOnly:true}});await flushPromises();expect(wrapper.find('form').exists()).toBe(false);expect(wrapper.text()).toContain('Reviewed evidence.');});

it.each([null,0,1])('shows supervisor restriction as opt-in for stored permission %s',async permission=>{
 api.get.mockImplementation(async url=>({data:url.endsWith('/diagnosis-policy')?{canManage:true,current:permission===null?null:{allow_non_f_primary:permission}}:{diagnoses:[],documents:[]}}));
 api.put.mockResolvedValue({data:{}});
 const wrapper=mount(Panel,{props:{agencyId:2,clientId:3,providerUserId:8}});await flushPromises();
 const form=wrapper.get('.supervisor-policy'),choice=form.get('select');
 expect(choice.element.value).toBe(permission===null ? '' : permission===0 ? 'restrict' : 'allow');
 expect(form.text()).toContain('Medicaid H0002 screening with R69');
 await choice.setValue('restrict');await form.get('textarea').setValue('Supervisor enables the Medicaid F-primary restriction.');
 await form.trigger('submit.prevent');await flushPromises();
 expect(api.put).toHaveBeenCalledWith('/medical-billing/providers/8/diagnosis-policy',expect.objectContaining({allowNonFPrimary:false,reason:'Supervisor enables the Medicaid F-primary restriction.'}),expect.anything());
 wrapper.unmount();
});
