import { expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
vi.mock('../../../composables/useClientSessionSnapshots.js',()=>({useClientSessionSnapshots:()=>({snapshots:{value:{}}}),sessionSnapshotKey:client=>`${client.agency_id}:${client.id}`,sessionDateLabel:value=>value || '—'}));
import Header from '../ClientHeaderSummary.vue';
it('opens family messages even when the unread count is zero',async()=>{
 const w=mount(Header,{props:{client:{id:12,agency_id:2},dependent:true,providedSnapshot:{clientId:12,agencyId:2,unreadFamilyMessages:0,lastCompletedAt:'2026-12-01'}}});
 expect(w.text()).toContain('2026-12-01');await w.get('button').trigger('click');expect(w.emitted('messages')).toHaveLength(1);w.unmount();
});
