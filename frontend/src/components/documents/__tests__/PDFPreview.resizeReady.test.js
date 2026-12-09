import { mount, flushPromises } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';
import Preview from '../PDFPreview.vue';

const pdf = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('../../../utils/inlinePdf.js', () => ({ openInlinePdf: pdf.open }));

it('reports readiness when a resize supersedes the initial page draw', async () => {
  const renders = [];
  const page = {
    getViewport: () => ({ width: 200, height: 300 }),
    render: () => {
      let resolve, reject;
      const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
      const task = { promise, resolve, cancel: () => reject(new Error('render cancelled')) };
      renders.push(task);
      return task;
    }
  };
  const doc = { numPages: 1, getPage: async () => page, destroy: vi.fn() };
  pdf.open.mockReturnValue({ promise: Promise.resolve(doc), destroy: async () => {} });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect() {} });
  const wrapper = mount(Preview, { props: { pdfBytes: Uint8Array.of(37) } });
  try {
    await flushPromises();
    expect(renders).toHaveLength(1);
    window.dispatchEvent(new Event('resize'));
    await flushPromises();
    expect(renders).toHaveLength(2);
    renders[1].resolve();
    await flushPromises();
    expect(wrapper.emitted('loaded')).toEqual([[{ totalPages: 1 }]]);
    expect(wrapper.emitted('preview-error')).toBeUndefined();
  } finally {
    wrapper.unmount();
    canvas.mockRestore();
    vi.unstubAllGlobals();
  }
});
