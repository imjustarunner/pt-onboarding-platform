import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
vi.mock('../../../services/api', () => ({ default: { get: vi.fn() } }));
vi.mock('../../../utils/communicationAttachments', () => ({ downloadAttachment: vi.fn() }));
import api from '../../../services/api';
import { downloadAttachment } from '../../../utils/communicationAttachments';
import AuthorizedChatAttachment from '../AuthorizedChatAttachment.vue';

const RealURL = globalThis.URL;
const createObjectURL = vi.fn(), revokeObjectURL = vi.fn();
const attachment = (id = 12) => ({ id, downloadPath: `/chat/attachments/${id}`, privatePreview: true,
  mime_type: 'image/png', original_filename: 'Synthetic-photo.png', file_url: 'https://example.invalid/old-public-object' });
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
let wrappers = [];
const render = props => { const wrapper = mount(AuthorizedChatAttachment, { props: { attachment: attachment(), scopeKey: 'user7:agency8:thread41', ...props } }); wrappers.push(wrapper); return wrapper; };
beforeEach(() => {
  vi.resetAllMocks(); vi.stubGlobal('IntersectionObserver', undefined);
  vi.stubGlobal('URL', class extends RealURL { static createObjectURL = createObjectURL; static revokeObjectURL = revokeObjectURL; });
  createObjectURL.mockReturnValue('blob:synthetic-private-preview');
  api.get.mockResolvedValue({ data: new Blob(['synthetic image']) });
});
afterEach(() => { wrappers.forEach(wrapper => wrapper.unmount()); wrappers = []; vi.unstubAllGlobals(); });

describe('authorized attachment preview', () => {
  it('fetches through the authenticated API and renders only the returned blob', async () => {
    const wrapper = render(); await flushPromises();
    expect(api.get).toHaveBeenCalledWith('/chat/attachments/12', expect.objectContaining({ responseType: 'blob', signal: expect.any(AbortSignal), skipGlobalLoading: true }));
    expect(wrapper.get('img').attributes('src')).toBe('blob:synthetic-private-preview');
    expect(wrapper.html()).not.toContain('old-public-object');
    expect(createObjectURL.mock.calls[0][0].type).toBe('image/png');
  });
  it('shows an error without falling back to the old public URL on denial', async () => {
    api.get.mockRejectedValueOnce({ response: { status: 403 } });
    const wrapper = render(); await flushPromises();
    expect(wrapper.find('img').exists()).toBe(false); expect(createObjectURL).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain('Preview unavailable'); expect(wrapper.html()).not.toContain('example.invalid');
  });
  it('discards a late attachment response after the conversation changes', async () => {
    const old = deferred(), next = deferred(); api.get.mockReset().mockReturnValueOnce(old.promise).mockReturnValueOnce(next.promise);
    const wrapper = render(); const oldSignal = api.get.mock.calls[0][1].signal;
    await wrapper.setProps({ scopeKey: 'user7:agency9:thread52', attachment: attachment(13) });
    expect(oldSignal.aborted).toBe(true);
    old.resolve({ data: new Blob(['old context']) }); await flushPromises(); expect(createObjectURL).not.toHaveBeenCalled();
    next.resolve({ data: new Blob(['new context']) }); await flushPromises(); expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(wrapper.find('img').exists()).toBe(true);
  });
  it('revokes a displayed blob when the actor or tenant scope changes', async () => {
    const wrapper = render(); await flushPromises();
    api.get.mockReturnValueOnce(new Promise(() => {}));
    await wrapper.setProps({ scopeKey: 'user9:agency8:thread41' });
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:synthetic-private-preview'); expect(wrapper.find('img').exists()).toBe(false);
  });
  it('clears visible media and aborts reads when its session is suspended', async () => {
    const wrapper = render(); await flushPromises(); const signal = api.get.mock.calls[0][1].signal;
    await wrapper.setProps({ enabled: false });
    expect(signal.aborted).toBe(true); expect(revokeObjectURL).toHaveBeenCalled(); expect(wrapper.find('img').exists()).toBe(false);
    await wrapper.get('button').trigger('click'); expect(downloadAttachment).not.toHaveBeenCalled();
  });
  it('releases resources on unmount and ignores a late response afterward', async () => {
    const pending = deferred(); api.get.mockReturnValueOnce(pending.promise); const wrapper = render();
    const signal = api.get.mock.calls[0][1].signal; wrapper.unmount();
    pending.resolve({ data: new Blob(['late']) }); await flushPromises();
    expect(signal.aborted).toBe(true); expect(createObjectURL).not.toHaveBeenCalled(); wrappers = [];
  });
  it('does not auto-preview secure-family attachments or active SVG content', async () => {
    render({ attachment: { ...attachment(), privatePreview: false } });
    render({ attachment: { ...attachment(), mime_type: 'image/svg+xml' } });
    await flushPromises(); expect(api.get).not.toHaveBeenCalled();
  });
  it('does not fetch or download a non-attachment URL', async () => {
    const wrapper = render({ attachment: { ...attachment(), downloadPath: '/admin/export' } });
    await flushPromises(); await wrapper.get('button').trigger('click');
    expect(api.get).not.toHaveBeenCalled(); expect(downloadAttachment).not.toHaveBeenCalled();
  });
  it('waits until media approaches the visible region', async () => {
    let observerCallback; const observe = vi.fn(), disconnect = vi.fn();
    vi.stubGlobal('IntersectionObserver', class { constructor(callback) { observerCallback = callback; } observe = observe; disconnect = disconnect; });
    render(); await flushPromises(); expect(observe).toHaveBeenCalled(); expect(api.get).not.toHaveBeenCalled();
    observerCallback([{ isIntersecting: true }]); await flushPromises();
    expect(api.get).toHaveBeenCalledTimes(1); expect(disconnect).toHaveBeenCalled();
  });
  it('keeps explicit download on the authorized route', async () => {
    const wrapper = render(); await flushPromises(); await wrapper.get('button').trigger('click');
    expect(downloadAttachment).toHaveBeenCalledWith('/chat/attachments/12', 'Synthetic-photo.png');
  });
});
