import {mount,flushPromises} from '@vue/test-utils';
import {expect,it,vi} from 'vitest';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),post:vi.fn()}}));
import api from '../../../services/api';
import Panel from '../ClientNameDuplicatesPanel.vue';
it('reviews the retained school record, completed program and current guardian access before applying a merge',async()=>{const group={key:'pair',memberCount:2,confidence:'high',members:[{id:1,full_name:'Synthetic Student',provider_name:'Provider QA',organization_name:'Current school',status:'ACTIVE'},{id:2,full_name:'Synthetic Student',organization_name:'Summer',status:'CURRENT'}]};api.get.mockResolvedValue({data:{groups:[group]}});api.post.mockImplementation(async path=>({data:path.endsWith('preview')?{keep:{id:1},others:[{id:2}],fields:[{key:'status',label:'Status',keepValue:'ACTIVE',otherValues:[{id:2,value:'CURRENT'}],chosenValue:'ACTIVE'}],affiliations:[{client_id:2,organization_id:4,organization_type:'program',organization_name:'Summer'}],guardianAccessDifferences:[{sourceClientId:2,guardianUserId:8,name:'Parent QA',currentAccessEnabled:false,priorAccessEnabled:true}]}:{ok:true}}));const w=mount(Panel,{props:{agencyId:2}});await flushPromises();await w.findAll('button').find(b=>b.text()==='Review merge').trigger('click');await flushPromises();const merge=w.findAll('button').find(b=>b.text()==='Merge client records');expect(merge.attributes('disabled')).toBeDefined();await w.findAll('label').find(label=>label.text().includes('confirmed they are the same person')).get('input').setValue(true);expect(merge.attributes('disabled')).toBeDefined();await w.findAll('label').find(label=>label.text().includes('Retain the current record')).get('input').setValue(true);await w.findAll('label').find(label=>label.text().includes('retain as completed')).get('input').setValue(true);await merge.trigger('click');await flushPromises();expect(api.post).toHaveBeenCalledWith('/clients/merge',{keepId:1,sourceIds:[2],fieldChoices:{},completedOrganizationIds:[4],guardianAccessResolution:'keep_current'},{skipGlobalLoading:true});expect(w.emitted('merged')).toHaveLength(1);w.unmount();});

it('confirms cross-agency links and offers both agency charts after the duplicate leaves the list', async () => {
  const first = { id: 1, agency_id: 2, agency_name: 'Counseling', full_name: 'Synthetic Student', status: 'ACTIVE' };
  const second = { ...first, id: 3, agency_id: 4, agency_name: 'Tutoring' };
  const group = { key: 'pair', memberCount: 2, confidence: 'high', members: [first, second] };
  api.get.mockResolvedValueOnce({ data: { groups: [group] } }).mockResolvedValueOnce({ data: { groups: [] } });
  api.post.mockImplementation(async path => ({ data: path.endsWith('preview')
    ? { crossAgency: true, records: [first, second] }
    : { ok: true, result: { linked: true } }
  }));
  const wrapper = mount(Panel);
  await flushPromises();
  await wrapper.findAll('button').find(button => button.text() === 'Review chart link').trigger('click');
  await flushPromises();
  await wrapper.findAll('label').find(label => label.text().includes('confirmed they are the same person')).get('input').setValue(true);
  await wrapper.findAll('button').find(button => button.text() === 'Link agency charts').trigger('click');
  await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/clients/merge', { keepId: 1, sourceIds: [3], confirmIdentity: true }, { skipGlobalLoading: true });
  expect(wrapper.get('[role="status"]').text()).toContain('Linked as the same client');
  await wrapper.findAll('button').find(button => button.text() === 'Open Tutoring chart').trigger('click');
  expect(wrapper.emitted('open-client')).toEqual([[second]]);
  wrapper.unmount();
});

it('preselects the most recently updated chart and changes a field without another request', async () => {
  api.post.mockClear();
  const charts = [
    { id: 1, status: 'ACTIVE', full_name: 'Synthetic Student', provider_name: 'Prior provider', updated_at: '2026-10-22T12:00:00Z' },
    { id: 2, status: 'ACTIVE', full_name: 'Synthetic Student', updated_at: '2026-11-22T12:00:00Z' }
  ];
  api.get.mockResolvedValue({ data: { groups: [{ key: 'pair', memberCount: 2, confidence: 'high', members: charts }] } });
  api.post.mockImplementation(async path => ({ data: path.endsWith('preview') ? {
    keep: { id: 2 }, others: [{ id: 1 }], fields: [{
      key: 'email', label: 'Email', keepValue: 'new@example.test',
      otherValues: [{ id: 1, value: 'old@example.test' }], chosenSourceId: 2
    }]
  } : { ok: true } }));
  const w = mount(Panel);
  await flushPromises();
  await w.findAll('button').find(button => button.text() === 'Review merge').trigger('click');
  await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/clients/merge/preview', expect.objectContaining({ keepId: 2, sourceIds: [1] }), expect.anything());
  expect(w.get('input[aria-label="Email, Chart #2"]').element.checked).toBe(true);
  await w.get('input[aria-label="Email, Chart #1"]').setValue(true);
  expect(api.post).toHaveBeenCalledTimes(1);
  await w.findAll('label').find(label => label.text().includes('confirmed they are the same person')).get('input').setValue(true);
  await w.findAll('button').find(button => button.text() === 'Merge client records').trigger('click');
  await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/clients/merge', expect.objectContaining({ keepId: 2, fieldChoices: { email: 1 } }), expect.anything());
  w.unmount();
});

it('opens the same comparison directly from two selected charts outside the duplicate list', async () => {
  vi.clearAllMocks();
  const charts = [
    { id: 71, status: 'ACTIVE', full_name: 'Synthetic Student', organization_name: 'Office' },
    { id: 72, status: 'ACTIVE', full_name: 'Synthetic Student', organization_name: 'School' }
  ];
  api.post.mockImplementation(async path => ({ data: path.endsWith('preview')
    ? { keep: { id: 71 }, others: [{ id: 72 }], fields: [] }
    : { ok: true }
  }));
  const wrapper = mount(Panel, { props: { selectedRecords: charts } });
  try {
    await flushPromises();
    expect(api.get).not.toHaveBeenCalled();
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/clients/merge/preview', {
      keepId: 71, sourceIds: [72], fieldChoices: {}
    }, { skipGlobalLoading: true });
    const merge = wrapper.findAll('button').find(button => button.text() === 'Merge client records');
    expect(merge.attributes('disabled')).toBeDefined();
    await wrapper.findAll('label').find(label => label.text().includes('confirmed they are the same person')).get('input').setValue(true);
    await merge.trigger('click');
    await flushPromises();
    expect(wrapper.emitted('merged')).toHaveLength(1);
    expect(wrapper.text()).toContain('Open combined chart');
  } finally {
    wrapper.unmount();
  }
});
