import { shallowMount, flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HireDocumentPreview from '../HireDocumentPreview.vue';

vi.mock('../../documents/PDFPreview.vue', () => ({ default: { name: 'PDFPreview', props: ['pdfBytes'], template: '<div />' } }));
vi.mock('../../documents/PDFDocumentFillEditor.vue', () => ({ default: { name: 'PDFDocumentFillEditor', template: '<div />' } }));

let wrapper;
const pdfResponse = () => ({ data: new Uint8Array([37, 80, 68, 70]).buffer, headers: { 'content-type': 'application/pdf' } });
function mountPreview(get, props = {}) {
  wrapper = shallowMount(HireDocumentPreview, { props: { http: { get }, url: '/fixture/preview', ...props } });
  return wrapper;
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:fixture'), revokeObjectURL: vi.fn() });
});
afterEach(() => {
  wrapper?.unmount();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('hire document preview recovery', () => {
  it('stops waiting for a hung request, cancels it, and permits a fresh retry', async () => {
    let resolveOld;
    const get = vi.fn().mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; })).mockResolvedValue(pdfResponse());
    mountPreview(get);
    const firstSignal = get.mock.calls[0][1].signal;
    await vi.advanceTimersByTimeAsync(90000);
    expect(wrapper.find('[role="alert"]').text()).toContain('taking longer than expected');
    expect(firstSignal.aborted).toBe(true);
    expect(wrapper.emitted('ready').at(-1)).toEqual([false]);
    await wrapper.find('button').trigger('click');
    await flushPromises();
    expect(get).toHaveBeenCalledTimes(2);
    expect(get.mock.calls[1][1].signal.aborted).toBe(false);
    wrapper.findComponent({ name: 'PDFPreview' }).vm.$emit('loaded');
    await flushPromises();
    resolveOld(pdfResponse());
    await flushPromises();
    await vi.advanceTimersByTimeAsync(90000);
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(wrapper.emitted('ready').at(-1)).toEqual([true]);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  });

  it('offers recovery and the full PDF when the browser renderer never becomes ready', async () => {
    mountPreview(vi.fn().mockResolvedValue(pdfResponse()));
    await flushPromises();
    await vi.advanceTimersByTimeAsync(90000);
    expect(wrapper.find('[role="alert"]').text()).toContain('taking longer than expected');
    expect(wrapper.find('a').attributes('href')).toBe('blob:fixture');
    expect(wrapper.emitted('ready').at(-1)).toEqual([false]);
  });

  it('exposes the already-downloaded PDF as soon as the inline renderer reports an error', async () => {
    const get = vi.fn().mockResolvedValue(pdfResponse());
    mountPreview(get);
    await flushPromises();
    wrapper.findComponent({ name: 'PDFPreview' }).vm.$emit('preview-error');
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain('could not be displayed here');
    const link = wrapper.get('a');
    expect(link.attributes('href')).toBe('blob:fixture');
    await link.trigger('click');
    expect(wrapper.emitted('opened')).toHaveLength(1);
    expect(get).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('passes PDF bytes to the viewer and retries a renderer failure without refetching the form', async () => {
    const get = vi.fn().mockResolvedValue(pdfResponse());
    mountPreview(get);
    await flushPromises();
    const preview = () => wrapper.findComponent({ name: 'PDFPreview' });
    expect(get.mock.calls[0][1].responseType).toBe('arraybuffer');
    expect(Array.from(preview().props('pdfBytes'))).toEqual([37, 80, 68, 70]);
    preview().vm.$emit('preview-error');
    await flushPromises();
    await wrapper.get('[role="alert"] button').trigger('click');
    expect(preview().exists()).toBe(true);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])('clears the deadline when the PDF is ready (editable=%s)', async editable => {
    mountPreview(vi.fn().mockResolvedValue(pdfResponse()), { editable });
    await flushPromises();
    wrapper.findComponent({ name: editable ? 'PDFDocumentFillEditor' : 'PDFPreview' }).vm.$emit(editable ? 'ready' : 'loaded', true);
    await vi.advanceTimersByTimeAsync(90000);
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(wrapper.emitted('ready').at(-1)).toEqual([true]);
  });

  it('aborts the old request on a document change and ignores its late response', async () => {
    let resolveOld;
    const get = vi.fn().mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; })).mockResolvedValue(pdfResponse());
    mountPreview(get);
    const firstSignal = get.mock.calls[0][1].signal;
    await wrapper.setProps({ url: '/fixture/other-preview' });
    await flushPromises();
    resolveOld(pdfResponse());
    await flushPromises();
    expect(firstSignal.aborted).toBe(true);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  });

  it('cancels pending work when the preview closes', async () => {
    const get = vi.fn(() => new Promise(() => {}));
    mountPreview(get);
    wrapper.unmount();
    expect(get.mock.calls[0][1].signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    wrapper = undefined;
  });
});
