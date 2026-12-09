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
