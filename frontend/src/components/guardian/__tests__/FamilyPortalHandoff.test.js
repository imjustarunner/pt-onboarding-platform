import { beforeEach, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import Shortcuts from '../FamilyBillingShortcuts.vue';
import Pending from '../FamilyPendingDocuments.vue';
import Reader from '../../billing/InsuranceCardReader.vue';
import Tab from '../GuardianPaymentInsuranceTab.vue';
import PolicyFields from '../../billing/InsurancePolicyFields.vue';
import Setup from '../../billing/SecureCardSetup.vue';
import api from '../../../services/api';
import {familyProfileHasRecordAccess} from '../../../utils/familyPortalContext';

vi.mock('../../../services/api', () => ({default:{get:vi.fn(),post:vi.fn()}}));
beforeEach(() => vi.resetAllMocks());

it('opens a billing-only sibling under the correct organization and keeps a stale roster out of Home', async () => {
  let finish;
  api.get.mockImplementationOnce(() => new Promise(resolve => {finish=resolve;}))
    .mockResolvedValue({data:{profiles:[{clientId:31,clientName:'Drew',canSaveCard:true},{clientId:32,clientName:'Sam',canSaveCard:false}]}});
  const w=mount(Shortcuts,{props:{guardianUserId:44,agencies:[{id:2,name:'Valley'}],profiles:[{client_id:31,agency_id:2}]}});
  await w.setProps({guardianUserId:45});
  await flushPromises();
  finish({data:{profiles:[{clientId:17,clientName:'Prior account',canSaveCard:true}]}});
  await flushPromises();
  expect(w.text()).not.toContain('Prior account');
  expect(w.text()).not.toContain('Drew');
  await w.findAll('button').find(b=>b.text().includes('Sam')).trigger('click');
  expect(w.emitted('billing-profile')[0][0]).toMatchObject({clientId:32,agencyId:2});
  await w.findAll('button').find(b=>b.text().includes('Add payment method')).trigger('click');
  expect(w.emitted('card-setup')).toEqual([[2]]);
  w.unmount();
});

it('shows only authorized pending documents and retries a failed list', async () => {
  const result={data:{sessions:[{items:[{id:1,clientId:31,label:'First task',sessionUrl:'/one'},{id:2,clientId:32,label:'Sibling task',sessionUrl:'/two'}]}]}};
  api.get.mockRejectedValueOnce(Error('offline')).mockResolvedValue(result);
  const w=mount(Pending,{props:{clientIds:[31]},global:{stubs:{RouterLink:true}}});
  await flushPromises();
  expect(w.get('[role=alert]').text()).toContain('could not be loaded');
  await w.get('button').trigger('click');
  await flushPromises();
  expect(w.text()).toContain('First task');
  expect(w.text()).not.toContain('Sibling task');
  await w.setProps({clientIds:[]});
  expect(w.find('li').exists()).toBe(false);
  w.unmount();
});

it('discards insurance reading results and attachments after the selected child changes', async () => {
  let finish;
  api.post.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  const w=mount(Reader,{props:{clientId:31,agencyId:2}});
  const input=w.find('input[type=file]');
  Object.defineProperty(input.element,'files',{value:[new File(['fixture'],'insurance.png',{type:'image/png'})]});
  await input.trigger('change');
  await w.setProps({clientId:32});
  finish({data:{readable:true,fields:{memberId:'OLD-FIXTURE'}}});
  await flushPromises();
  expect(w.emitted('fields')).toBeUndefined();
  expect(w.emitted('files').at(-1)).toEqual([{}]);
  expect(w.text()).not.toContain('insurance.png');
  w.unmount();
});

it.each([true,false])('honors the server card capability for a nonpayer with Medicaid, canSaveCard=%s', async allowed => {
  api.get.mockResolvedValue({data:{clients:[{canSaveCard:allowed,canManageBilling:!allowed,medicaid:true}],stripe:{publishableKey:'pk_test_fixture',connectedAccountId:'acct_fixture'}}});
  api.post.mockResolvedValue({data:{clientSecret:'synthetic',connectedAccountId:'acct_fixture',terms:'Sample terms',termsVersion:'sample'}});
  const w=mount(Setup,{props:{agencyId:2,ownerKey:44},global:{stubs:{StripeCardEntry:true}}});
  await flushPromises();
  expect(api.post.mock.calls.map(([url])=>url)).toEqual(allowed ? ['/guardian-billing/card-setup'] : []);
  expect(w.find('input[type=checkbox]').exists()).toBe(allowed);
  if(allowed) expect(w.get('input[type=checkbox]').element.checked).toBe(false);
  w.unmount();
});

it('requires review before saving OCR fields and reports when a selected card image was ineligible for storage', async () => {
  const client={clientId:31,clientName:'Synthetic child',canManageInsurance:true,canSaveCard:false,medicaid:true,responsiblePayers:[]};
  api.get.mockImplementation(async url=>({data:url.endsWith('/overview')?{clients:[client],cards:[],profiles:[],stripe:{enabled:false}}:{tasks:[{profileId:3,uploadSlots:[],cycle:'fixture'}]}}));
  api.post.mockResolvedValue({data:{profileId:3}});
  const w=mount(Tab,{props:{clientId:31,agencyId:2},global:{stubs:{InsuranceCardTasks:true,InsuranceCardReader:true,InsurancePolicyFields:true}}});
  await flushPromises();
  await w.findAll('button').find(b=>b.text()==='Add insurance').trigger('click');
  const reader=w.getComponent({name:'InsuranceCardReader'});
  const fields=w.getComponent({name:'InsurancePolicyFields'});
  expect(fields.props('familyEntry')).toBe(true);
  fields.vm.$emit('update:modelValue',{memberId:'MANUALLY-CHECKED'});
  reader.vm.$emit('fields',{memberId:'FROM-IMAGE',insurerName:'Fixture health'});
  reader.vm.$emit('files',{front:new File(['fixture'],'sample.png',{type:'image/png'})});
  await flushPromises();
  expect(fields.props('modelValue')).toMatchObject({memberId:'MANUALLY-CHECKED',insurerName:'Fixture health'});
  await w.get('form').trigger('submit');
  expect(api.post).not.toHaveBeenCalled();
  await w.get('input[required][type=checkbox]').setValue(true);
  await w.get('form').trigger('submit');
  await flushPromises();
  expect(api.post.mock.calls.map(([url])=>url)).toEqual(['/guardian-billing/insurance']);
  expect(w.text()).toContain('Only eligible card images were uploaded');
  w.unmount();
});

it('excludes a billing-only link from clinical preload for both permission formats', () => {
  for(const permissions_json of [{billingOnly:true},'{"billingOnly":true}','unreadable']) {
    expect(familyProfileHasRecordAccess({client_id:31,permissions_json})).toBe(false);
  }
});

it('saves a family policy using card details without any payer routing inputs', async () => {
  const client = { clientId: 31, clientName: 'Synthetic Student', canManageInsurance: true, canSaveCard: false, responsiblePayers: [] };
  api.get.mockResolvedValue({ data: { clients: [client], cards: [], profiles: [], stripe: { enabled: false } } });
  api.post.mockResolvedValue({ data: { profileId: 3 } });
  const w = mount(Tab, { props: { clientId: 31, agencyId: 2 }, global: {
    directives: { 'address-autocomplete': {} }, stubs: { InsuranceCardReader: true, InsuranceCardTasks: true }
  } });
  await flushPromises();
  await w.findAll('button').find(b => b.text() === 'Add insurance').trigger('click');
  const fields = w.getComponent(PolicyFields);
  expect(fields.props('familyEntry')).toBe(true);
  for (const [label, value] of [['Insurance carrier', 'Synthetic Health'], ['Member ID', 'SYNTHETIC-MEMBER'],
    ['Subscriber legal first name', 'Synthetic'], ['Subscriber legal last name', 'Parent']]) {
    await fields.findAll('label').find(l => l.text().startsWith(label)).get('input').setValue(value);
  }
  await fields.get('select[aria-label="Relationship to subscriber"]').setValue('child');
  expect(w.text()).not.toContain('Electronic payer ID'); expect(w.text()).not.toContain('Payer contact');
  await w.get('input[required][type=checkbox]').setValue(true);
  expect(w.get('form').element.checkValidity()).toBe(true);
  expect(w.findAll('button').find(b => b.text() === 'Save coverage').element.disabled).toBe(false);
  await w.get('form').trigger('submit'); await flushPromises();
  expect(api.post).toHaveBeenCalledOnce();
  expect(api.post.mock.calls[0]).toMatchObject(['/guardian-billing/insurance', { agencyId: 2, clientIds: [31], coverageConfirmed: true,
    primary: { insurerName: 'Synthetic Health', memberId: 'SYNTHETIC-MEMBER', subscriberFirstName: 'Synthetic', subscriberLastName: 'Parent', relationshipToSubscriber: 'child' } }]);
  w.unmount();
});
