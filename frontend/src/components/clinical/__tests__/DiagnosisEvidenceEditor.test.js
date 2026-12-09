import {beforeEach,expect,it,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import Editor from '../DiagnosisEvidenceEditor.vue';
import api from '../../../services/api';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),post:vi.fn()}}));
let documents,links;
beforeEach(()=>{
  vi.resetAllMocks();
  documents=[]; links={11:[],12:[]};
  api.get.mockImplementation(async()=>({data:{documents:[...documents],diagnoses:[11,12].map(id=>({id,review:{evidenceDocumentIds:[...links[id]]}}))}}));
  api.post.mockImplementation(async(path,data)=>{
    if(path.endsWith('/upload')) {
      const document={id:32,original_name:'synthetic-evidence.txt'};
      documents.push(document);
      return {data:{document}};
    }
    const id=Number(path.split('/').at(-2));
    links[id].push(data.linkDocumentId);
    return {data:{}};
  });
});
const open=async(id,editable=true)=>{
  const wrapper=mount(Editor,{props:{agencyId:7,clientId:10,diagnosisId:id,diagnosisSetId:88,editable}});
  await flushPromises();return wrapper;
};
async function upload(wrapper){
  const input=wrapper.get('[type=file]');
  Object.defineProperty(input.element,'files',{value:[new File(['Synthetic report'],'synthetic-evidence.txt')]});
  await input.trigger('change');await flushPromises();
}
it('files once and links the same scoped document to two diagnoses',async()=>{
  const first=await open(11);
  await upload(first);
  expect(first.text()).toContain('Document filed and linked.');
  const second=await open(12);
  await second.get('select').setValue(32);
  await second.get('button').trigger('click');await flushPromises();
  expect(documents).toHaveLength(1);expect(links).toEqual({11:[32],12:[32]});
  expect(api.post).toHaveBeenCalledWith('/medical-billing/diagnoses/12/review',expect.objectContaining({clientId:10,agencyId:7,diagnosisSetId:88,linkDocumentId:32}),expect.anything());
  first.unmount();second.unmount();
});
it('retains a filed upload for retry if linking fails',async()=>{
  const wrapper=await open(11);
  api.post.mockResolvedValueOnce({data:{document:{id:32,original_name:'synthetic-evidence.txt'}}}).mockRejectedValueOnce(Error('Link failed'));
  await upload(wrapper);
  expect(wrapper.get('[role=alert]').text()).toContain('Link failed');
  expect(wrapper.get('select').element.value).toBe('32');
  await wrapper.get('button').trigger('click');await flushPromises();
  expect(api.post.mock.calls.filter(([url])=>url.endsWith('/upload'))).toHaveLength(1);
  expect(links[11]).toEqual([32]);wrapper.unmount();
});
it('shows recorded evidence without editing controls for read-only access',async()=>{
  const wrapper=await open(11,false);
  expect(wrapper.find('button,input,select,textarea').exists()).toBe(false);wrapper.unmount();
});
