import {mount} from '@vue/test-utils';
import {beforeEach,describe,expect,it} from 'vitest';
import ClaimWorkTable from '../ClaimWorkTable.vue';
import {billingDate,workClaimId,workItemKey,submissionTypeLabel,claimStatusLabel,claimStatusTone} from '../../../utils/billingWorkspace.js';
const organizations=[{id:1,name:'Synthetic Practice',slug:'synthetic'}];
const note={id:null,key:'note:71',source:'note',agency_id:1,client_id:101,client_name:'DEMO QA Client',clinical_note_id:71,date_of_service:'2026-10-22',service_code:'H0002',provider_user_id:7,provider_name:'DEMO QA Clinician',billing_provider_user_id:8,billing_provider_name:'DEMO QA Supervisor',supervisor_user_id:8,supervisor_name:'DEMO QA Supervisor',stage:'ready_to_submit',amount_cents:10200,place_of_service:'10',diagnosis_codes:['R69'],units:1};
beforeEach(()=>localStorage.clear());
describe('unified claim work table',()=>{
 it('keeps signed-note status distinct from verified submission readiness',()=>{
  for(const stage of ['ready','ready_to_submit']){expect(claimStatusLabel(stage)).toBe('Final checks required');expect(claimStatusTone(stage)).toBe('warning');}
  const w=mount(ClaimWorkTable,{props:{items:[note],organizations}});
  expect(w.find('tbody .badge').classes()).toContain('warning');expect(w.text()).toContain('Open Review claim to check insurance');expect(w.text()).not.toContain('Ready to submit');w.unmount();
 });
 it('shows approved notes by patient and links patient billing and both providers',()=>{const w=mount(ClaimWorkTable,{props:{items:[note],organizations,multipleOrganizations:true}});expect(w.text()).toContain('Oct 22, 2026');expect(w.text()).toContain('Final checks required');expect(w.text()).toContain('$102.00');expect(w.findAll('.column-picker label').map(l=>l.text())).toContain('Diagnoses');expect(w.find('.patient-link').attributes('href')).toBe('/synthetic/admin/clients/101?tab=billing&agencyId=1');expect(w.findAll('a').map(a=>a.attributes('href'))).toContain('/synthetic/admin/users/8');expect(w.text()).not.toContain('Claim #null');w.unmount();});
 it('shows the clearinghouse status under the work stage',()=>{const w=mount(ClaimWorkTable,{props:{items:[{...note,claimmd_last_status:'A2'}],organizations}});expect(w.text()).toContain('Accepted for processing');w.unmount();});
 it('keeps pre-claim rows distinct and opens progress without a stage-changing control',async()=>{const rows=[{...note,stage:'draft',key:'draft:12',clinical_note_id:null,draft_id:12},{...note,stage:'pending_review',key:'note:72',clinical_note_id:72}];const w=mount(ClaimWorkTable,{props:{items:rows,organizations}});expect(w.findAll('tbody tr')).toHaveLength(2);expect(workItemKey(rows[0])).not.toBe(workItemKey(rows[1]));expect(workClaimId(rows[0])).toBe(0);const actions=w.findAll('tbody button.action');await actions[0].trigger('click');expect(w.emitted('open')[0][0]).toEqual(rows[0]);expect(w.find('tbody select').exists()).toBe(false);w.unmount();});
 it('emits organization sorting and saves only column preferences',async()=>{const w=mount(ClaimWorkTable,{props:{items:[note],organizations,multipleOrganizations:true,preferenceKey:'billing-columns:test'}});await w.findAll('th button').find(b=>b.text().startsWith('Organization')).trigger('click');expect(w.emitted('sort')).toEqual([['organization']]);const units=w.findAll('.column-picker label').find(l=>l.text()==='Units');await units.find('input').setValue(true);expect(w.findAll('th').map(th=>th.text())).toContain('Units ↕');expect(localStorage.getItem('billing-columns:test:roles-v2')).not.toContain('DEMO');expect(JSON.parse(localStorage.getItem('billing-columns:test:roles-v2'))).toContain('units');w.unmount();});
 it('formats date-only service dates without a timezone shift and distinguishes claim frequencies',()=>{expect(billingDate('2026-11-03')).toBe('Nov 3, 2026');expect(submissionTypeLabel({claim_frequency_code:7})).toBe('Replacement / corrected');expect(submissionTypeLabel({claim_frequency_code:8})).toBe('Void / cancellation');expect(submissionTypeLabel({resubmission_type:'original_retry'})).toContain('rejection');});
});

it('switches to coded clients and can omit the patient column from both display and download',async()=>{
 const w=mount(ClaimWorkTable,{props:{items:[{...note,client_initials:'TeEx'}],organizations,clientDisplay:'initials'}});
 expect(w.text()).toContain('TeEx');expect(w.text()).not.toContain(note.client_name);
 await w.setProps({clientDisplay:'chart'});expect(w.text()).toContain('Chart #101');expect(w.text()).not.toContain('TeEx');
 await w.setProps({clientDisplay:'hidden'});expect(w.find('a.patient-link').exists()).toBe(false);
 expect(w.vm.exportColumns()).not.toContain('client_name');w.unmount();
});

it('shows the clinical assignment on unsigned work and leaves an unknown billing identity empty', () => {
  localStorage.setItem('old-columns', JSON.stringify(['provider_name', 'supervisor_name']));
  const row = {...note, stage: 'note_needed', assigned_supervisor_names: 'Avery Mentor',
    billing_provider_name: null, billing_provider_user_id: null, supervisor_name: null, supervisor_user_id: null};
  const wrapper = mount(ClaimWorkTable, {props: {items: [row], organizations, preferenceKey: 'old-columns'}});
  expect(wrapper.findAll('tbody td').map(cell => cell.text())).toEqual([
    'DEMO QA Clinician', '—', 'Avery Mentor', '—', 'View progress →'
  ]);
  wrapper.unmount();
});
