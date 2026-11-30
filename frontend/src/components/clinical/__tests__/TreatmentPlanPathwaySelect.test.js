import { mount, flushPromises } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';
const state=vi.hoisted(()=>({context:{derivedTier:'bachelors',organizationSlug:'itsco'}}));
vi.mock('../../../services/api.js',()=>({default:{get:vi.fn(async()=>({data:state.context}))}}));
vi.mock('vue-router',()=>({useRoute:()=>({params:{organizationSlug:'nlu'}})}));
import Selector from '../TreatmentPlanPathwaySelect.vue';
it('loads the organization and provider default and shows the facilitator version as selected', async()=>{
  state.context={derivedTier:'bachelors',organizationSlug:'itsco'};
  const wrapper=mount(Selector,{props:{agencyId:7}});
  await flushPromises();
  expect(wrapper.findAll('button')).toHaveLength(1);
  expect(wrapper.find('button').text()).toBe('Facilitator');
  expect(wrapper.find('button').attributes('aria-pressed')).toBe('true');
  expect(wrapper.emitted('update:modelValue').at(-1)).toEqual(['h0004_plan']);
  wrapper.unmount();
});
it('allows NLU master-level category 3 staff to select all three templates',async()=>{
  state.context={derivedTier:'intern_plus',organizationSlug:'nlu'};
  const wrapper=mount(Selector,{props:{agencyId:6,credentialTier:'intern_plus',modelValue:'h0004_plan'}});
  await flushPromises();
  expect(wrapper.findAll('button')).toHaveLength(3);
  expect(wrapper.findAll('button')[1].attributes('aria-pressed')).toBe('true');
  await wrapper.findAll('button')[2].trigger('click');
  expect(wrapper.emitted('update:modelValue').at(-1)).toEqual(['tpt_plan']);
  wrapper.unmount();
});
it('does not offer the facilitator version to ITSCO providers',async()=>{
  state.context={derivedTier:'intern_plus',organizationSlug:'itsco'};
  const wrapper=mount(Selector,{props:{agencyId:7,credentialTier:'intern_plus',modelValue:'h0004_plan'}});
  await flushPromises();
  expect(wrapper.findAll('button').map(b=>b.text())).toEqual(['Clinical']);
  expect(wrapper.emitted('update:modelValue').at(-1)).toEqual(['psychotherapy_plan']);
  wrapper.unmount();
});
