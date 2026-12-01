import {beforeEach,expect,it,vi} from 'vitest';
import {mount} from '@vue/test-utils';
import Library from '../ClinicalNoteLibrarySidebar.vue';
import Queue from '../NoteAidWorkQueuePanel.vue';
vi.mock('../../../store/agency.js',()=>({useAgencyStore:()=>({agencies:[],userAgencies:[],currentAgency:null})}));
beforeEach(()=>localStorage.clear());
it('withholds partial library counts until the complete snapshot is ready',async()=>{
 const w=mount(Library,{props:{loading:true,drafts:[{id:1,status:'draft',createdAt:'2026-11-30',clientId:5,clientName:'Synthetic Client'}]}});
 expect(w.findAll('[role=tab] em')).toHaveLength(0);
 await w.setProps({drafts:[{id:1,status:'draft',createdAt:'2026-11-30',clientId:5},{id:2,status:'draft',createdAt:'2026-11-30',clientId:6}]});
 expect(w.findAll('[role=tab] em')).toHaveLength(0);await w.setProps({loading:false});expect(w.findAll('[role=tab] em').length).toBeGreaterThan(0);w.unmount();
});
it('shows loading instead of an empty co-sign queue, then exposes the fetched notes',async()=>{
 const w=mount(Queue,{props:{items:[],showCosignMode:true,cosignLoading:true}});
 await w.findAll('[role=tab]').find(t=>t.text().includes('co-sign')).trigger('click');
 expect(w.text()).toContain('Loading notes awaiting co-sign');expect(w.text()).not.toContain('No supervisee notes');
 await w.setProps({cosignLoading:false,cosignItems:[{id:'cosign_1',clinicalNoteId:71,clientName:'Synthetic Client',providerName:'Synthetic Provider'}]});
 expect(w.text()).toContain('Synthetic Client');expect(w.text()).not.toContain('No supervisee notes');w.unmount();
});
