import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import InterviewPhotoDocuments from '../InterviewPhotoDocuments.vue';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../../services/api', () => ({ default: api }));
let wrapper;
afterEach(() => {
  wrapper?.unmount();
  vi.resetAllMocks();
});

it('saves a camera frame to the selected interview and reloads its document list', async () => {
  api.get.mockResolvedValueOnce({ data: { data: [] } }).mockResolvedValueOnce({
    data: { data: [{ id: 44, capturedBy: 'QA Interviewer', createdAt: '2026-12-02T15:00:00Z' }] }
  });
  api.post.mockResolvedValue({ data: { data: { id: 44 } } });
  const capturePhoto = vi.fn().mockResolvedValue(new Blob(['photo'], { type: 'image/jpeg' }));
  wrapper = mount(InterviewPhotoDocuments, { props: { interviewId: 7, capturePhoto } });
  await flushPromises();
  await wrapper.get('button').trigger('click');
  await flushPromises();
  expect(capturePhoto).toHaveBeenCalledTimes(1);
  expect(api.post.mock.calls[0][0]).toBe('/hiring/interview-hub/interviews/7/photos');
  expect(api.post.mock.calls[0][1].get('photo').type).toBe('image/jpeg');
  expect(wrapper.get('[role="status"]').text()).toBe('Photo saved to the interview record.');
  expect(wrapper.text()).toContain('QA Interviewer');
});

it('requires a usable camera frame and keeps the stored document view available to staff', async () => {
  api.get.mockResolvedValue({ data: { data: [] } });
  wrapper = mount(InterviewPhotoDocuments, { props: { interviewId: 7, capturePhoto: async () => null } });
  await wrapper.get('button').trigger('click');
  await flushPromises();
  expect(wrapper.get('[role="alert"]').text()).toContain('Turn on your camera');
  expect(api.post).not.toHaveBeenCalled();
  await wrapper.setProps({ capturePhoto: null });
  expect(wrapper.text()).not.toContain('Take my photo');
});
