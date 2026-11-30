import { mount, flushPromises } from '@vue/test-utils';
import { ref } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SandTimer from '../tools/SandTimer.vue';
import { createInstance, applyToolAction } from '../../../config/teachingTools/instances.js';
import { ids } from '../../../config/teachingTools/catalog.js';

const mounted = [], extraNodes = [];
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(100000); });
afterEach(() => { mounted.splice(0).forEach(view => view.unmount()); extraNodes.splice(0).forEach(node => node.remove()); vi.useRealTimers(); vi.restoreAllMocks(); });
function setup({ host = true, state = {}, provide, send: suppliedSend } = {}) {
  let s = { ...createInstance(ids.timer), ...state }, view;
  const send = suppliedSend || vi.fn(async (action, payload) => {
    s = applyToolAction(s, { revision: s.revision, action, ...payload }, { host, now: Date.now() });
    await view.setProps({ s });
    return s;
  });
  view = mount(SandTimer, { props: { s, host, enabled: true, send }, global: { provide: provide || {} }, attachTo: document.body });
  mounted.push(view);
  return { view, send, state: () => s };
}

describe('Sand timer: shared-clock rendering and compact controls', () => {
  it('starts ready and renders an actual hourglass without any learner settings', () => {
    const { view } = setup({ host: false });
    expect(view.get('[role="timer"]').text()).toBe('1:00');
    expect(view.get('[role="status"]').text()).toBe('Ready when you are');
    expect(view.find('.timer-hourglass').exists()).toBe(true);
    expect(view.findAll('button')).toHaveLength(0);
    expect(view.find('.timer-settings').exists()).toBe(false);
    expect(view.find('.stream').exists()).toBe(false);
  });

  it('renders elapsed time from the saved start timestamp, then pauses and resumes correctly', async () => {
    const { view, state } = setup();
    await view.get('[aria-label="Start timer"]').trigger('click');
    expect(state().startedAt).toBe(100000);
    await vi.advanceTimersByTimeAsync(12500);
    expect(view.get('[role="timer"]').text()).toBe('0:48');
    expect(view.find('.stream').exists()).toBe(true);
    await view.get('[aria-label="Pause timer"]').trigger('click');
    expect(state().remainingMs).toBe(47500);
    await vi.advanceTimersByTimeAsync(4000);
    expect(view.get('[role="timer"]').text()).toBe('0:48');
    expect(view.find('.stream').exists()).toBe(false);
    await view.get('[aria-label="Resume timer"]').trigger('click');
    await vi.advanceTimersByTimeAsync(7500);
    expect(view.get('[role="timer"]').text()).toBe('0:40');
  });

  it('expires once, stops moving sand, and retains the finished timer without a destructive reset', async () => {
    const { view, send } = setup({ state: { duration: 1, remainingMs: 1000, startedAt: 100000 } });
    await vi.advanceTimersByTimeAsync(1500);
    expect(view.get('[role="timer"]').text()).toBe('0:00');
    expect(view.get('[role="status"]').text()).toBe('Time is up');
    expect(view.find('.stream').exists()).toBe(false);
    expect(view.get('.timer-top-sand').attributes('height')).toBe('0');
    expect(view.get('.timer-play').attributes('disabled')).toBeDefined();
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10000);
    expect(view.get('[role="timer"]').text()).toBe('0:00');
  });

  it('distinguishes restart-and-run from reset-and-pause', async () => {
    const { view, state } = setup({ state: { remainingMs: 15000 } });
    await view.get('[aria-label="Restart timer"]').trigger('click');
    expect(state()).toMatchObject({ remainingMs: 60000, startedAt: 100000 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(view.get('[role="timer"]').text()).toBe('0:59');
    await view.get('[aria-label="Reset timer"]').trigger('click');
    expect(state()).toMatchObject({ remainingMs: 60000, startedAt: null });
    expect(view.get('[role="status"]').text()).toBe('Ready when you are');
  });

  it('uses saved timestamps when reopened instead of starting a new local countdown', async () => {
    const { view } = setup({ host: false, state: { duration: 120, remainingMs: 90000, startedAt: 85000 } });
    expect(view.get('[role="timer"]').text()).toBe('1:15');
    await vi.advanceTimersByTimeAsync(1000);
    expect(view.get('[role="timer"]').text()).toBe('1:14');
    const other = setup({ host: false, state: { duration: 120, remainingMs: 90000, startedAt: 85000 } });
    expect(other.view.get('[role="timer"]').text()).toBe('1:14');
  });

  it('can hide the digital countdown while the visual hourglass keeps running', async () => {
    const { view } = setup({ host: false, state: { digital: false, startedAt: 100000 } });
    const before = view.get('.timer-top-sand').attributes('height');
    expect(view.find('[role="timer"]').exists()).toBe(false);
    await vi.advanceTimersByTimeAsync(20000);
    expect(Number(view.get('.timer-top-sand').attributes('height'))).toBeLessThan(Number(before));
    expect(view.get('.timer-status').text()).toBe('Running');
  });

  it('gives immediate pending feedback and restores controls after a failed operation without inventing a running state', async () => {
    let reject;
    const send = vi.fn(() => new Promise((_, no) => { reject = no; }));
    const { view } = setup({ send });
    await view.get('[aria-label="Start timer"]').trigger('click');
    expect(view.get('.timer-play').text()).toBe('Starting…');
    expect(view.get('.timer-play').attributes('disabled')).toBeDefined();
    expect(view.get('[role="status"]').text()).toBe('Ready when you are');
    reject(new Error('Connection interrupted.'));
    await flushPromises();
    expect(view.get('.timer-play').text()).toBe('Start');
    expect(view.get('[role="alert"]').text()).toBe('Connection interrupted.');
    expect(view.find('.stream').exists()).toBe(false);
  });

  it('places playback in the selected-tool tray and configuration only in the tutor inspector', () => {
    const inspector = document.createElement('div'), tray = document.createElement('div');
    document.body.append(inspector, tray);
    extraNodes.push(inspector, tray);
    const { view } = setup({ provide: { 'teaching-tool-controls': { canvas: ref(true), selected: ref(true), host: ref(true), inspector: ref(inspector), tray: ref(tray) } } });
    expect(view.find('.timer-transport').exists()).toBe(false);
    expect(tray.querySelector('[aria-label="Start timer"]')).not.toBeNull();
    expect(inspector.querySelector('[aria-label="Timer presets"]')).not.toBeNull();
    expect(inspector.querySelector('[aria-label="Start timer"]')).toBeNull();
  });

  it('validates custom duration and displays hours without truncation', async () => {
    const { view, send } = setup({ state: { duration: 7200, remainingMs: 7200000 } });
    expect(view.get('[role="timer"]').text()).toBe('2:00:00');
    await view.get('.timer-custom input').setValue('1.5');
    await view.get('.timer-custom').trigger('submit');
    expect(send).not.toHaveBeenCalled();
    expect(view.get('[role="alert"]').text()).toContain('whole number');
  });
});
