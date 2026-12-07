import { mount, flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
const actor = vi.hoisted(() => ({ role: 'admin' }));
vi.mock('../../../services/api', () => ({ default: api }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => ({ user: actor }) }));
import Panel from '../PhiDocumentsPanel.vue';
let wrapper;
beforeEach(() => { vi.resetAllMocks();actor.role='admin';api.get.mockResolvedValue({ data: [] }); api.post.mockResolvedValue({ data: {} }); });
afterEach(() => wrapper?.unmount());
async function select(files) {
  wrapper = mount(Panel, { props: { clientId: 30, section: 'files', ownOnly: true } }); await flushPromises();
  const input = wrapper.find('input[type=file]'); Object.defineProperty(input.element, 'files', { value: files });
  await input.trigger('change'); await flushPromises();
}
it('uploads a 16 MB packet as its original multipart file', async () => {
  const file = new File(['synthetic'], 'packet.pdf', { type: 'application/pdf' }); Object.defineProperty(file, 'size', { value: 16 * 1024 * 1024 });
  await select([file]);
  expect(wrapper.text()).toContain('25 MB per file');
  expect(api.post).toHaveBeenCalledTimes(1); expect(api.post.mock.calls[0][0]).toBe('/phi-documents/clients/30/upload');
  expect(api.post.mock.calls[0][1].get('file').name).toBe('packet.pdf');
});
it('rejects an oversized selection before uploading any of its files', async () => {
  const small = new File(['synthetic'], 'small.pdf', { type: 'application/pdf' });
  const large = new File(['synthetic'], 'large.pdf', { type: 'application/pdf' }); Object.defineProperty(large, 'size', { value: 26 * 1024 * 1024 });
  await select([small, large]);
  expect(api.post).not.toHaveBeenCalled(); expect(wrapper.text()).toContain('No files were uploaded.');
});
it('keeps a saved file visible as a follow-up problem instead of encouraging a duplicate upload',async()=>{api.post.mockResolvedValue({data:{document:{id:4364},operationalFollowupPending:true}});await select([new File(['synthetic'],'school-file.pdf',{type:'application/pdf'})]);expect(api.post).toHaveBeenCalledOnce();expect(wrapper.text()).toContain('The file was saved, but Support follow-up is pending');expect(wrapper.text()).toContain('Do not upload it again');});
it('explains an own-upload-only school document list without implying that no packet exists',async()=>{
 actor.role='school_staff';wrapper=mount(Panel,{props:{clientId:30,section:'files',ownOnly:true}});await flushPromises();expect(wrapper.text()).toContain('This ROI level only allows documents you uploaded');expect(wrapper.text()).not.toContain('No packets found');expect(api.get).toHaveBeenCalledWith('/phi-documents/clients/30');expect(api.get.mock.calls.some(([path])=>path.includes('enrollment-receipts'))).toBe(false);
});
it('retains the ordinary empty list message outside the restricted school view',async()=>{wrapper=mount(Panel,{props:{clientId:30,section:'files'}});await flushPromises();expect(wrapper.text()).toContain('No packets found');expect(wrapper.text()).not.toContain('This ROI level only allows');});
it('preserves a school document denial without treating it as an empty receipt list or requesting another document scope',async()=>{
 actor.role='school_staff';api.get.mockRejectedValue({response:{status:403,data:{error:{message:'Not authorized'}}}});wrapper=mount(Panel,{props:{clientId:30,section:'files',ownOnly:true}});await flushPromises();expect(wrapper.text()).toContain('Other referral documents are not available with your current access');expect(wrapper.text()).not.toContain('No packets found');expect(api.get).toHaveBeenCalledTimes(1);expect(api.post).not.toHaveBeenCalled();
});

const chartFiles = [1,2].map(id=>({id,client_id:30,document_type:'other',mime_type:'application/pdf',scan_status:'clean',original_name:'File '+id+'.pdf'}));
const job = (id,status) => ({id:100+id,client_id:30,phi_document_id:id,status,extractionMode:'whole_document',...(status==='completed'?{result_text:'Synthetic text'}:{})});
async function openFiles(){
 api.get.mockImplementation(async url=>({data:url==='/phi-documents/clients/30'?chartFiles:url==='/phi-documents/clients/31'?[]:{requests:[]}}));
 wrapper=mount(Panel,{props:{clientId:30,section:'files'}});await flushPromises();
}
const extract = id => wrapper.get('[data-document-id="'+id+'"]').findAll('button').find(b=>/Extract Text|Extracting/.test(b.text()));
it('extracts a second file while the first is running and retries a failed file independently',async()=>{
 let release;
 api.post.mockImplementation(async (url,body)=>{
   if(url.endsWith('/ocr')) return {data:{request:job(body.phiDocumentId,'queued')}};
   if(url.endsWith('/101/process')) return new Promise(resolve=>{release=()=>resolve({data:{request:{...job(1,'failed'),error_message:'Retry this file'}}});});
   return {data:{request:job(2,'completed')}};
 });
 await openFiles();await extract(1).trigger('click');await flushPromises();
 expect(extract(1).attributes('disabled')).toBeDefined();expect(extract(2).attributes('disabled')).toBeUndefined();
 await extract(2).trigger('click');await flushPromises();expect(wrapper.get('[data-document-id="2"]').text()).toContain('Extraction ready.');
 release();await flushPromises();expect(wrapper.get('[data-document-id="1"]').text()).toContain('Retry this file');
 api.post.mockResolvedValueOnce({data:{request:job(1,'completed')}});
 await extract(1).trigger('click');await flushPromises();expect(wrapper.get('[data-document-id="1"]').text()).toContain('Extraction ready.');
});
it('does not start processing after the clinician switches away from the requesting chart',async()=>{
 let release;api.post.mockImplementation(async()=>await new Promise(resolve=>{release=resolve;}));
 await openFiles();await extract(1).trigger('click');await wrapper.setProps({clientId:31});release({data:{request:job(1,'queued')}});await flushPromises();
 expect(api.post).toHaveBeenCalledTimes(1);expect(wrapper.text()).not.toContain('File 1.pdf');
});

it('reports an unavailable chart document list when a response is malformed',async()=>{
  api.get.mockResolvedValue({data:{unexpected:true}});
  wrapper=mount(Panel,{props:{clientId:30,section:'files'}});
  await flushPromises();
  expect(wrapper.text()).toContain('Failed to load packets');
  expect(wrapper.findAll('[data-document-id]')).toHaveLength(0);
});

it('offers the private check on a manual upload and enables extraction only after a clean result',async()=>{
  const doc={...chartFiles[0],scan_status:null,uploaded_by_user_id:9,storage_path:'phi-documents/2/30/a.pdf'};
  api.get.mockImplementation(async url=>({data:url==='/phi-documents/clients/30'?[doc]:{requests:[]}}));
  api.post.mockImplementation(async()=>{doc.scan_status='clean';return {data:{status:'clean'}};});
  wrapper=mount(Panel,{props:{clientId:30,section:'files'}});
  await flushPromises();
  const row=wrapper.get('[data-document-id="1"]');
  expect(row.text()).not.toContain('Extract Text');
  await row.findAll('button').find(b=>b.text()==='Check file').trigger('click');
  await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/phi-documents/clients/30/uploads/1/check',{});
  expect(extract(1).attributes('disabled')).toBeUndefined();
});
