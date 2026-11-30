import { mount, flushPromises } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DragLabels from '../tools/DragLabels.vue';
import { createInstance, applyToolAction } from '../../../config/teachingTools/instances.js';
import { ids } from '../../../config/teachingTools/catalog.js';

async function pointer(target, type, details) {
  const event = new window.MouseEvent(type, { bubbles: true, cancelable: true, ...details });
  Object.defineProperty(event, 'pointerId', { value: details.pointerId });
  target.element.dispatchEvent(event);
  await nextTick(); await flushPromises();
}
function board(props = {}) {
  const send = vi.fn();
  const view = mount(DragLabels, { props: { s: createInstance(ids.labels, 'collaborate', 'geometry'), host: false, enabled: true, send, ...props }, attachTo: document.body });
  const scene = view.get('.diagram');
  scene.element.getBoundingClientRect = () => ({ left: 100, top: 50, width: 800, height: 400, right: 900, bottom: 450 });
  view.get('.label-tray').element.getBoundingClientRect = () => ({ left: 0, top: 500, width: 800, height: 70, right: 800, bottom: 570 });
  return { view, send, scene };
}
afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = ''; });

describe('diagram labeling interactions', () => {
  it('drags a visible ghost, highlights a target, and attaches once on release', async () => {
    const { view, send } = board();
    try {
      const target = view.get('[data-target="1"]');
      document.elementFromPoint = vi.fn(() => target.element);
      const label = view.get('[data-tray-label="2"]');
      await pointer(label, 'pointerdown', { button: 0, pointerId: 1, clientX: 60, clientY: 530 });
      await pointer(label, 'pointermove', { pointerId: 1, clientX: 500, clientY: 130 });
      expect(document.body.querySelector('.label-drag-ghost')?.textContent).toContain('Vertex');
      expect(target.classes()).toContain('hovered');
      expect(send).not.toHaveBeenCalled();
      await pointer(label, 'pointerup', { pointerId: 1, clientX: 500, clientY: 130 });
      await label.trigger('click');
      expect(send).toHaveBeenCalledExactlyOnceWith('attach', { label: 2, target: 1 });
      expect(document.body.querySelector('.label-drag-ghost')).toBeNull();
    } finally { view.unmount(); }
  });
  it('supports select-then-tap without choosing an implicit label, and selection can be cleared', async () => {
    const { view, send } = board();
    try {
      await view.get('[data-target-pin="1"]').trigger('click');
      expect(send).not.toHaveBeenCalled();
      await view.get('[data-tray-label="2"]').trigger('click');
      await view.get('[aria-label="Clear label selection"]').trigger('click');
      await view.get('[data-target-pin="1"]').trigger('click');
      expect(send).not.toHaveBeenCalled();
      await view.get('[data-tray-label="2"]').trigger('click');
      await view.get('[data-target-pin="1"]').trigger('click');
      expect(send).toHaveBeenCalledExactlyOnceWith('attach', { label: 2, target: 1 });
    } finally { view.unmount(); }
  });
  it('returns a placed label to the tray without deleting it', async () => {
    let s = createInstance(ids.labels, 'collaborate', 'geometry');
    s = applyToolAction(s, { revision: s.revision, action: 'attach', label: 2, target: 1 }, { host: true });
    const { view, send } = board({ s });
    try {
      document.elementFromPoint = vi.fn(() => view.get('.label-tray').element);
      const label = view.get('[data-label-id="2"]');
      await pointer(label, 'pointerdown', { button: 0, pointerId: 2, clientX: 500, clientY: 100 });
      await pointer(label, 'pointermove', { pointerId: 2, clientX: 200, clientY: 530 });
      expect(view.get('.label-tray').classes()).toContain('return-target');
      await pointer(label, 'pointerup', { pointerId: 2, clientX: 200, clientY: 530 });
      expect(send).toHaveBeenCalledExactlyOnceWith('detachLabel', { label: 2 });
    } finally { view.unmount(); }
  });
  it('previews a tutor target move continuously with correct scaled coordinates and preserves the grab offset', async () => {
    const { view, send } = board({ host: true });
    try {
      await view.get('.arrange-toggle input').setValue(true);
      const pin = view.get('[data-target-pin="1"]');
      await pointer(pin, 'pointerdown', { button: 0, pointerId: 3, clientX: 504, clientY: 130 });
      await pointer(pin, 'pointermove', { pointerId: 3, clientX: 584, clientY: 170 });
      expect(view.get('[data-target="1"]').attributes('style')).toContain('left: 60%');
      expect(view.get('[data-target="1"]').attributes('style')).toContain('top: 29%');
      expect(send).not.toHaveBeenCalled();
      await pointer(pin, 'pointerup', { pointerId: 3, clientX: 584, clientY: 170 });
      expect(send).toHaveBeenCalledExactlyOnceWith('positionTarget', { target: 1, x: 60, y: 29 });
    } finally { view.unmount(); }
  });
  it('stops an in-flight placement when editing is revoked and does not expose tutor settings', async () => {
    const { view, send } = board();
    try {
      expect(view.find('.label-inspector').exists()).toBe(false);
      const label = view.get('[data-tray-label="2"]');
      document.elementFromPoint = vi.fn(() => view.get('[data-target="1"]').element);
      await pointer(label, 'pointerdown', { button: 0, pointerId: 4, clientX: 60, clientY: 530 });
      await pointer(label, 'pointermove', { pointerId: 4, clientX: 500, clientY: 130 });
      await view.setProps({ enabled: false });
      await pointer(label, 'pointerup', { pointerId: 4, clientX: 500, clientY: 130 });
      expect(send).not.toHaveBeenCalled();
      expect(document.body.querySelector('.label-drag-ghost')).toBeNull();
    } finally { view.unmount(); }
  });
  it('allows only a tutor in arrange mode to nudge target pins by keyboard', async () => {
    const { view, send } = board({ host: true });
    try {
      const pin = view.get('[data-target-pin="1"]');
      await pin.trigger('keydown', { key: 'ArrowRight' });
      expect(send).not.toHaveBeenCalled();
      await view.get('.arrange-toggle input').setValue(true);
      await pin.trigger('keydown', { key: 'ArrowRight', shiftKey: true });
      expect(send).toHaveBeenCalledExactlyOnceWith('positionTarget', { target: 1, x: 55, y: 19 });
    } finally { view.unmount(); }
  });
});
