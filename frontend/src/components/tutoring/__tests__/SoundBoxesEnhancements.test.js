import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SoundBoxes from '../tools/SoundBoxes.vue';
import { createInstance, applyToolAction } from '../../../config/teachingTools/instances.js';
import { ids } from '../../../config/teachingTools/catalog.js';

const mounted = [];
const originalHitTest = document.elementFromPoint;
afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount());
  document.elementFromPoint = originalHitTest;
  vi.restoreAllMocks();
});
function setup({ host = true, enabled = true, state = {} } = {}) {
  let s = { ...createInstance(ids.sounds, 'collaborate'), ...state };
  let view;
  const send = vi.fn(async (action, payload) => {
    s = applyToolAction(s, { action, ...payload, revision: s.revision }, { host });
    await view.setProps({ s });
    return s;
  });
  view = mount(SoundBoxes, { props: { s, host, enabled, send }, attachTo: document.body });
  mounted.push(view);
  return { view, send, state: () => s };
}
async function pointer(wrapper, type, values = {}) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...values });
  Object.defineProperty(event, 'pointerId', { value: values.pointerId ?? 1 });
  wrapper.element.dispatchEvent(event);
  await nextTick();
  await nextTick();
}
async function drag(source, target, { cancel = false } = {}) {
  document.elementFromPoint = vi.fn(() => target?.element || null);
  await pointer(source, 'pointerdown', { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
  await pointer(source, 'pointermove', { pointerId: 1, clientX: 100, clientY: 80 });
  if (cancel) await pointer(source, 'pointercancel', { pointerId: 1 });
  else await pointer(source, 'pointerup', { pointerId: 1, clientX: 100, clientY: 80 });
  await nextTick();
}

describe('Sound boxes: direct manipulation and instructional representation', () => {
  it('renders authored digraphs as one movable tile and one sound position', () => {
    const { view } = setup({ host: false });
    expect(view.findAll('[data-slot]')).toHaveLength(3);
    const sh = view.get('[data-sound-tile="0"]');
    expect(sh.text()).toBe('sh');
    expect(view.findAll('[data-sound-tile]')).toHaveLength(4); // Three spelling tiles plus counter.
    expect(view.find('.sound-inspector').exists()).toBe(false);
  });

  it('supports click placement while retaining selected spelling and unsaved tutor edits', async () => {
    const { view, state } = setup();
    await view.get('.sound-word-form input').setValue('that');
    await view.get('[data-sound-tile="0"]').trigger('click');
    await view.get('[data-slot="0"]').trigger('click');
    expect(state().slots).toEqual([0, null, null]);
    expect(view.get('[data-sound-tile="0"]').attributes('aria-pressed')).toBe('true');
    expect(view.get('.sound-word-form input').element.value).toBe('that');
    await view.get('.sound-return').trigger('click');
    await view.get('[data-slot="0"]').trigger('click');
    expect(state().slots[0]).toBeNull();
  });

  it('previews a dragged grapheme without changing shared state and commits only the dropped sound', async () => {
    const { view, send, state } = setup({ host: false });
    const source = view.get('[data-sound-tile="0"]');
    const target = view.get('[data-slot="1"]');
    document.elementFromPoint = vi.fn(() => target.element);
    await pointer(source, 'pointerdown', { button: 0, pointerId: 7, clientX: 10, clientY: 10 });
    await pointer(source, 'pointermove', { pointerId: 7, clientX: 80, clientY: 40 });
    expect(target.classes()).toContain('is-target');
    expect(document.querySelector('.sound-drag-ghost')?.textContent).toBe('sh');
    expect(send).not.toHaveBeenCalled();
    await pointer(source, 'pointerup', { pointerId: 7, clientX: 80, clientY: 40 });
    expect(send).toHaveBeenCalledExactlyOnceWith('placeSound', { slot: 1, tile: 0 });
    expect(state().slots).toEqual([null, 0, null]);
    expect(document.querySelector('.sound-drag-ghost')).toBeNull();
  });

  it('cancels a drag without changing a sound or leaving a floating ghost', async () => {
    const { view, send } = setup();
    await drag(view.get('[data-sound-tile="0"]'), view.get('[data-slot="0"]'), { cancel: true });
    expect(send).not.toHaveBeenCalled();
    expect(document.querySelector('.sound-drag-ghost')).toBeNull();
    expect(view.find('.is-target').exists()).toBe(false);
  });

  it('moves an existing counter atomically rather than duplicating it', async () => {
    const { view, state, send } = setup({ host: false, state: { slots: ['counter', null, null] } });
    await drag(view.get('[data-slot="0"]'), view.get('[data-slot="2"]'));
    expect(send).toHaveBeenCalledExactlyOnceWith('placeSound', { slot: 2, tile: 'counter', sourceSlot: 0 });
    expect(state().slots).toEqual([null, null, 'counter']);
  });

  it('returns a placed grapheme to the tray by dragging it back', async () => {
    const { view, state } = setup({ host: false, state: { slots: [0, null, null] } });
    await drag(view.get('[data-slot="0"]'), view.get('[data-sound-return]'));
    expect(state().slots).toEqual([null, null, null]);
  });

  it('provides keyboard movement and a local return action without clearing the activity', async () => {
    const { view, state } = setup({ host: false, state: { slots: [0, 1, null] } });
    await view.get('[data-slot="0"]').trigger('keydown', { key: 'ArrowRight', shiftKey: true });
    expect(state().slots).toEqual([null, 0, null]);
    expect(document.activeElement).toBe(view.get('[data-slot="1"]').element);
    await view.get('[data-slot="1"]').trigger('keydown', { key: 'Backspace' });
    expect(state().slots).toEqual([null, null, null]);
    expect(view.findAll('[data-slot]')).toHaveLength(3);
  });

  it('keeps written spellings out of the counter-only student display, preserving existing work', () => {
    const { view, state } = setup({ host: false, state: { representation: 'counters', slots: [0, null, 'counter'] } });
    expect(view.findAll('[data-sound-tile]')).toHaveLength(1);
    expect(view.text()).not.toContain('ship');
    expect(view.get('[data-slot="0"]').attributes('aria-label')).toContain('sound counter');
    expect(view.findAll('.sound-slot .sound-counter')).toHaveLength(2);
    expect(state().slots).toEqual([0, null, 'counter']);
    // This is visual presentation, not an answer-security boundary. The state still contains segments.
  });

  it('lets only tutors choose counter representation and retains the current slots', () => {
    const s = { ...createInstance(ids.sounds, 'practice'), slots: [0, null, null] };
    expect(() => applyToolAction(s, { revision: 0, action: 'soundRepresentation', representation: 'counters' }, { host: false })).toThrow();
    const changed = applyToolAction(s, { revision: 0, action: 'soundRepresentation', representation: 'counters' }, { host: true });
    expect(changed.representation).toBe('counters');
    expect(changed.slots).toEqual([0, null, null]);
  });

  it('stops gestures when editing is revoked and does not submit a stale action', async () => {
    const { view, send } = setup();
    const source = view.get('[data-sound-tile="0"]');
    document.elementFromPoint = vi.fn(() => view.get('[data-slot="0"]').element);
    await pointer(source, 'pointerdown', { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    await pointer(source, 'pointermove', { pointerId: 1, clientX: 100, clientY: 80 });
    await view.setProps({ enabled: false });
    await pointer(source, 'pointerup', { pointerId: 1, clientX: 100, clientY: 80 });
    expect(send).not.toHaveBeenCalled();
    expect(document.querySelector('.sound-drag-ghost')).toBeNull();
  });

  it('rejects empty authored sound units without silently splitting a word into letters', async () => {
    const { view, send } = setup();
    await view.get('.sound-word-form input[placeholder]').setValue('sh | | p');
    await view.get('.sound-word-form').trigger('submit');
    expect(send).not.toHaveBeenCalled();
    expect(view.get('[role="alert"]').text()).toContain('1–12 sound spellings');
  });

  it('keeps repeated spellings as independent tokens, including a twelve-position activity', () => {
    const { view } = setup({ state: { word: 'custom', segments: Array.from({ length: 12 }, () => 'sh'), slots: Array(12).fill(null) } });
    expect(view.findAll('[data-slot]')).toHaveLength(12);
    expect(view.findAll('[data-sound-tile]').filter(tile => tile.text() === 'sh')).toHaveLength(12);
  });
});
