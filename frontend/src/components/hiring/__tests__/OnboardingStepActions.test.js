import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../../services/api', () => ({ default: http }));

import OnboardingStepActions from '../OnboardingStepActions.vue';

const sampleSteps = {
  editable: true,
  steps: [
    {
      key: 'task-401',
      title: 'Colorado FAMLI program notice (2026)',
      required: true,
      complete: false,
      canAct: true,
      staffDecision: null,
      staffEvidence: [],
      staffAction: null
    },
    {
      key: 'handbook',
      title: 'Review the workplace handbook',
      required: true,
      complete: true,
      canAct: true,
      staffDecision: {
        type: 'staff_onboarding_waiver',
        action: 'override_waive',
        active: true,
        actorName: 'Taylor Ops',
        reason: 'Waived for prior employee rehire',
        at: '2026-12-08T12:00:00Z'
      },
      staffEvidence: [
        {
          documentId: 201,
          originalName: 'handbook-receipt.pdf',
          sha256: 'abcdef1234567890abcdef',
          actorName: 'Taylor Ops',
          at: '2026-12-08T11:30:00Z'
        }
      ],
      staffAction: {
        history: [
          {
            type: 'staff_onboarding_waiver',
            actorName: 'Taylor Ops',
            reason: 'Waived for prior employee rehire',
            at: '2026-12-08T12:00:00Z'
          }
        ]
      }
    }
  ]
};

describe('OnboardingStepActions.vue', () => {
  let wrapper;

  beforeEach(() => {
    vi.clearAllMocks();
    http.get.mockResolvedValue({ data: sampleSteps });
    http.post.mockResolvedValue({ data: { ok: true } });
    wrapper = mount(OnboardingStepActions, { props: { userId: 12, agencyId: 2 } });
  });

  afterEach(() => wrapper?.unmount());

  it('renders distinct Attach evidence, Mark complete, and Override / waive controls for each editable step', async () => {
    await flushPromises();
    const firstItem = wrapper.findAll('.osa-item')[0];
    const buttons = firstItem.findAll('.osa-controls button').map((b) => b.text());
    expect(buttons).toEqual(['Attach evidence', 'Mark complete', 'Override / waive']);

    const secondItem = wrapper.findAll('.osa-item')[1];
    expect(secondItem.findAll('.osa-controls button').map((b) => b.text())).toEqual([
      'Attach evidence',
      'Mark complete',
      'Revoke waiver'
    ]);
    expect(secondItem.text()).toContain('handbook-receipt.pdf');
    expect(secondItem.text()).toContain('Action history (1)');
  });

  it('submits Mark complete to the /complete endpoint with reason and emits changed', async () => {
    await flushPromises();
    const markBtn = wrapper.findAll('.osa-item')[0].findAll('.osa-controls button')[1];
    await markBtn.trigger('click');
    await wrapper.get('textarea').setValue('Verified signed form during staff review.');
    await wrapper.get('form').trigger('submit');
    await flushPromises();

    expect(http.post).toHaveBeenCalledWith(
      '/hiring/candidates/12/onboarding-steps/task-401/complete',
      { reason: 'Verified signed form during staff review.' },
      { params: { agencyId: 2 } }
    );
    expect(wrapper.emitted('changed')).toHaveLength(1);
  });

  it('submits Override / waive and Revoke waiver to the /override endpoint with revoke flag', async () => {
    await flushPromises();
    // Override / waive
    await wrapper.findAll('.osa-item')[0].findAll('.osa-controls button')[2].trigger('click');
    await wrapper.get('textarea').setValue('Waived per out-of-state exemption policy.');
    await wrapper.get('form').trigger('submit');
    await flushPromises();

    expect(http.post).toHaveBeenCalledWith(
      '/hiring/candidates/12/onboarding-steps/task-401/override',
      { reason: 'Waived per out-of-state exemption policy.', revoke: false },
      { params: { agencyId: 2 } }
    );

    // Revoke waiver on second step
    await wrapper.findAll('.osa-item')[1].findAll('.osa-controls button')[2].trigger('click');
    await wrapper.get('textarea').setValue('Reinstating handbook requirement for new year.');
    await wrapper.get('form').trigger('submit');
    await flushPromises();

    expect(http.post).toHaveBeenLastCalledWith(
      '/hiring/candidates/12/onboarding-steps/handbook/override',
      { reason: 'Reinstating handbook requirement for new year.', revoke: true },
      { params: { agencyId: 2 } }
    );
  });

  it('resets active form state when userId or agencyId changes', async () => {
    await flushPromises();
    await wrapper.findAll('.osa-item')[0].findAll('.osa-controls button')[1].trigger('click');
    expect(wrapper.find('form').exists()).toBe(true);
    await wrapper.setProps({ userId: 99, agencyId: 6 });
    await flushPromises();
    expect(wrapper.find('form').exists()).toBe(false);
    expect(http.get).toHaveBeenLastCalledWith(
      '/hiring/candidates/99/onboarding-steps',
      expect.objectContaining({ params: { agencyId: 6 } })
    );
  });
});
