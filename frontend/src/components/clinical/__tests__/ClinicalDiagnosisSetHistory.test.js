import { expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import api from '../../../services/api';
import ClinicalDiagnosisSetHistory from '../ClinicalDiagnosisSetHistory.vue';

vi.mock('../../../services/api', () => ({ default: { get: vi.fn() } }));
vi.mock('vue-router', () => ({ useRoute: () => ({ params: {} }), useRouter: () => ({}) }));

it('shows a retry for incomplete chart data and only reports an empty set after a complete response', async () => {
  api.get.mockResolvedValueOnce({ data: { canSetCurrent: true } })
    .mockResolvedValueOnce({ data: { diagnoses: [], diagnosisSets: [], canSetCurrent: false } });
  const wrapper = mount(ClinicalDiagnosisSetHistory, { props: { agencyId: 10, clientId: 101 } });
  await flushPromises();
  expect(wrapper.get('[role="alert"]').text()).toContain('Could not load diagnosis history');
  expect(wrapper.text()).not.toContain('No confirmed current diagnoses');
  expect(wrapper.text()).not.toContain('Edit current set');
  await wrapper.get('[role="alert"] button').trigger('click');
  await flushPromises();
  expect(wrapper.text()).toContain('No confirmed current diagnoses');
  expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  wrapper.unmount();
});

it.each([true,false])('keeps dated history and attribution visible, clinical write access = %s',async canSetCurrent=>{
  const set = {id:22,key:'chart:22',source:'chart',actorUserId:73,diagnoses:[],serviceDate:'2026-12-09',
    effectiveDate:'2026-12-10',recordedAt:'2026-12-12T01:15:00Z'};
  api.get.mockResolvedValue({data:{diagnosisSource:{kind:'reviewed_chart',setId:22},canSetCurrent,
    diagnoses:[],diagnosisSets:[set],authors:{73:'Jordan Sample'}}});
  const wrapper=mount(ClinicalDiagnosisSetHistory,{props:{agencyId:10,clientId:101},global:{stubs:{ClientClinicalContextEditor:true}}});
  await flushPromises();
  const button = name=>wrapper.findAll('button').find(b=>b.text()===name);
  expect(!!button('Add diagnosis')).toBe(canSetCurrent);
  expect(!!button('Edit current set')).toBe(canSetCurrent);
  await button('History').trigger('click');
  const history=wrapper.get('section[aria-label="Diagnosis set history"]');
  for(const expected of ['Service date Dec 9, 2026','Effective date Dec 10, 2026','Updated Dec 11, 2026','Jordan Sample'])
    expect(history.text()).toContain(expected);
  expect(history.text()).not.toContain('Staff #');
  if(canSetCurrent){
    await button('Add diagnosis').trigger('click');
    expect(wrapper.find('client-clinical-context-editor-stub').exists()).toBe(true);
    expect(history.text()).toContain('Updated Dec 11, 2026');
  }
  wrapper.unmount();
});

it('names the clinician on a current intake source without a chart edit',async()=>{
  api.get.mockResolvedValueOnce({data:{canSetCurrent:false,diagnoses:[],diagnosisSets:[],
    diagnosisSource:{kind:'signed_intake',id:45,actorUserId:38,serviceDate:'2026-12-09',signedAt:'2026-12-12T01:15:00Z'},
    authors:{38:'River Example'}}});
  const wrapper=mount(ClinicalDiagnosisSetHistory,{props:{agencyId:10,clientId:101}});
  await flushPromises();
  for (const text of ['Service date Dec 9, 2026','Signed Dec 11, 2026','River Example']) expect(wrapper.text()).toContain(text);
  wrapper.unmount();
});
