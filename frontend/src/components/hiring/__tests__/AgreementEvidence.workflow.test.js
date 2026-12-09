import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../../services/api', () => ({ default: http }));

import AgreementEvidence from '../AgreementEvidence.vue';

let wrapper;

beforeEach(() => {
  vi.clearAllMocks();
  http.get.mockResolvedValue({ data: [] });
  http.post.mockResolvedValue({
    data: {
      ok: true,
      message: 'Signed agreement recorded.',
      evidence: {
        source: 'externally_signed',
        version: 1,
        sha256: '1234567890abcdef1234567890abcdef',
        signedDate: '2026-11-28',
        countersigned: true,
        uploaderName: 'Morgan Reviewer',
        uploadedAt: '2026-12-09T12:00:00Z'
      }
    }
  });
});

afterEach(() => wrapper?.unmount());

it('sends preSend, stepKey, templateId, and countersigned flag when attaching prior agreement before send', async () => {
  wrapper = mount(AgreementEvidence, {
    props: { userId: 7, agencyId: 2, stepKey: 'agreement', templateId: 55, templateVersion: '2026-v1', preSend: true }
  });
  await wrapper.get('button').trigger('click');
  await flushPromises();

  const fileInput = wrapper.get('input[type=file]');
  Object.defineProperty(fileInput.element, 'files', { value: [new File(['%PDF-1.5'], 'prior.pdf', { type: 'application/pdf' })] });
  await fileInput.trigger('change');
  await wrapper.get('input[type=date]').setValue('2026-11-28');
  await wrapper.get('textarea').setValue('Reviewed countersigned prior employment agreement PDF.');

  const checkboxes = wrapper.findAll('input[type=checkbox]');
  await checkboxes[0].setValue(true); // reviewed
  await checkboxes[1].setValue(true); // countersigned

  await wrapper.get('form').trigger('submit');
  await flushPromises();

  const body = http.post.mock.calls[0][1];
  expect(body.get('preSend')).toBe('true');
  expect(body.get('stepKey')).toBe('agreement');
  expect(body.get('templateId')).toBe('55');
  expect(body.get('templateVersion')).toBe('2026-v1');
  expect(body.get('countersigned')).toBe('true');
  expect(wrapper.text()).toContain('Recorded agreement evidence (v1)');
  expect(wrapper.text()).toContain('Countersigned');
  expect(wrapper.text()).toContain('Morgan Reviewer');
});
