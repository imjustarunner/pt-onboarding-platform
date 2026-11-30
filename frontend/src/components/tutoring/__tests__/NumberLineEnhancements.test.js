import { mount, flushPromises } from '@vue/test-utils';
import { nextTick } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import NumberLine from '../tools/NumberLine.vue';
import { numberLineTicks, numberLineValueAt, numberLineLabel } from '../../../config/teachingTools/numberLineModel.js';
import { createInstance, applyToolAction } from '../../../config/teachingTools/instances.js';
import { ids } from '../../../config/teachingTools/catalog.js';
async function pointer(target, type, details) {
  const event = new window.MouseEvent(type, { bubbles: true, cancelable: true, ...details });
  Object.defineProperty(event, 'pointerId', { value: details.pointerId });
  target.element.dispatchEvent(event); await nextTick(); await flushPromises();
}
function board(props = {}) {
  const send = vi.fn();
  const view = mount(NumberLine, { props: { s: createInstance(ids.line, 'collaborate'), host: true, enabled: true, send, ...props } });
  const svg = view.get('.number-line-graphic'), axis = view.get('.number-line-graphic > g');
  axis.element.getScreenCTM = () => ({ inverse: () => ({ a: .5, b: 0, c: 0, d: .5, e: -50, f: -25 }) });
  svg.element.setPointerCapture = vi.fn();
  return { view, svg, axis, send };
}

describe('number line values and formatting', () => {
  it('uses exact configured decimals, reduces fractions, and normalizes minus signs', () => {
    expect(numberLineTicks({ min: -1, max: 1, step: .25 })).toEqual([-1, -.75, -.5, -.25, 0, .25, .5, .75, 1]);
    expect(numberLineLabel(.125, 'fraction')).toBe('1/8');
    expect(numberLineLabel(-1.5, 'fraction')).toBe('−3/2');
    expect(numberLineLabel(.333, 'fraction')).toBe('333/1000');
    expect(numberLineLabel(-.5)).toBe('−0.5');
    expect(numberLineLabel(-0, 'fraction')).toBe('0');
  });
  it('snaps and clamps to tick positions without float drift', () => {
    const s = { min: -.3, max: .3, step: .1 };
    expect(numberLineValueAt(320, s)).toBe(0);
    expect(numberLineValueAt(44 - 500, s)).toBe(-.3);
    expect(numberLineValueAt(596 + 500, s)).toBe(.3);
    expect(numberLineTicks(s)).toEqual([-.3, -.2, -.1, 0, .1, .2, .3]);
    expect(numberLineTicks({ min: 0, max: 10, step: 0 })).toEqual([]);
    expect(numberLineLabel(Infinity, 'fraction')).toBe('—');
  });
  it('updates either end of a signed jump but rejects collapsed and off-tick edits', () => {
    let s = createInstance(ids.line, 'collaborate');
    const run = (action, details, host = true) => { s = applyToolAction(s, { revision: s.revision, action, ...details }, { host }); return s; };
    run('range', { min: -2, max: 2, step: .5 });
    run('jump', { from: -1, value: 1 }, false);
    run('updateJump', { index: 0, from: -1.5, value: -.5 }, false);
    expect(s.jumps).toEqual([[-1.5, -.5]]);
    expect(() => run('updateJump', { index: 0, from: 1, value: 1 }, false)).toThrow(/different ticks/);
    expect(() => run('updateJump', { index: 0, from: .25, value: 1 }, false)).toThrow(/marked tick/);
    expect(() => run('lineDisplay', { notation: 'fraction', jumpLabels: true }, false)).toThrow(/tutor/);
    run('mode', { mode: 'demonstrate' });
    expect(() => run('updateJump', { index: 0, from: -1, value: 1 }, false)).toThrow();
  });
});

describe('number line direct interactions', () => {
  it('drags a marker correctly with board scale and offset, committing only on release', async () => {
    const { view, svg, send } = board();
    try {
      await pointer(svg, 'pointerdown', { button: 0, pointerId: 1, clientX: 408.8, clientY: 254 });
      await pointer(svg, 'pointermove', { pointerId: 1, clientX: 740, clientY: 254 });
      expect(view.get('.marker-hit').attributes('aria-valuenow')).toBe('5');
      expect(send).not.toHaveBeenCalled();
      await pointer(svg, 'pointerup', { pointerId: 1, clientX: 740, clientY: 254 });
      expect(send).toHaveBeenCalledExactlyOnceWith('marker', { value: 5 });
    } finally { view.unmount(); }
  });
  it('draws a jump between ticks and supports endpoint adjustment by keyboard', async () => {
    const { view, svg, send } = board();
    try {
      await view.findAll('button').find(b => b.text() === 'Draw jump').trigger('click');
      await pointer(svg, 'pointerdown', { button: 0, pointerId: 2, clientX: 408.8, clientY: 254 });
      await pointer(svg, 'pointermove', { pointerId: 2, clientX: 740, clientY: 254 });
      expect(view.get('.jump-preview text').text()).toBe('+3');
      await pointer(svg, 'pointerup', { pointerId: 2, clientX: 740, clientY: 254 });
      expect(send).toHaveBeenCalledExactlyOnceWith('jump', { from: 2, value: 5 });
      send.mockClear();
      await view.setProps({ s: { ...createInstance(ids.line, 'collaborate'), jumps: [[2, 5]] } });
      await pointer(view.get('.jump-hit'), 'pointerdown', { button: 0, pointerId: 3, clientX: 500, clientY: 180 });
      await view.get('[aria-label="Jump 1 end"]').trigger('keydown', { key: 'ArrowRight' });
      expect(send).toHaveBeenCalledExactlyOnceWith('updateJump', { index: 0, from: 2, value: 6 });
    } finally { view.unmount(); }
  });
  it('gives leftward jumps a non-degenerate arrowhead', () => {
    const { view } = board({ s: { ...createInstance(ids.line, 'collaborate'), jumps: [[5, 2]] } });
    try {
      const numbers = view.get('.number-line-jump > path:nth-child(2)').attributes('d').match(/-?\d+(?:\.\d+)?/g).map(Number);
      const [ax, ay, bx, by, cx, cy] = numbers;
      expect(Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax))).toBeGreaterThan(10);
      expect(view.get('.jump-label').text()).toBe('−3');
    } finally { view.unmount(); }
  });
  it('supports negative/fractional arrow navigation, Home and End without leaking tutor settings', async () => {
    const s = { ...createInstance(ids.line, 'collaborate'), min: -1, max: 1, step: .25, marker: -.25, notation: 'fraction' };
    const { view, send } = board({ s, host: false });
    try {
      expect(view.find('.line-settings').exists()).toBe(false);
      expect(view.get('.marker-hit').attributes('aria-valuetext')).toBe('−1/4');
      await view.get('.marker-hit').trigger('keydown', { key: 'ArrowRight' });
      expect(send).toHaveBeenLastCalledWith('marker', { value: 0 });
      await view.get('.marker-hit').trigger('keydown', { key: 'Home' });
      expect(send).toHaveBeenLastCalledWith('marker', { value: -1 });
      await view.get('.marker-hit').trigger('keydown', { key: 'End' });
      expect(send).toHaveBeenLastCalledWith('marker', { value: 1 });
    } finally { view.unmount(); }
  });
  it('uses the rotated axis transform for vertical dragging', async () => {
    const { view, svg, axis, send } = board({ s: { ...createInstance(ids.line, 'collaborate'), orientation: 'vertical' } });
    try {
      axis.element.getScreenCTM = () => ({ inverse: () => ({ a: 0, b: .5, c: -.5, d: 0, e: 665, f: -38 }) });
      await pointer(svg, 'pointerdown', { button: 0, pointerId: 4, clientX: 280, clientY: 1021.2 });
      await pointer(svg, 'pointermove', { pointerId: 4, clientX: 280, clientY: 469.2 });
      await pointer(svg, 'pointerup', { pointerId: 4, clientX: 280, clientY: 469.2 });
      expect(send).toHaveBeenCalledExactlyOnceWith('marker', { value: 7 });
      expect(axis.attributes('transform')).toBe('translate(-12 640) rotate(-90)');
    } finally { view.unmount(); }
  });
  it('rejects disabled interaction and cancels stale or revoked gestures', async () => {
    const { view, svg, send } = board({ enabled: false });
    try {
      await pointer(svg, 'pointerdown', { button: 0, pointerId: 5, clientX: 408.8, clientY: 254 });
      await view.get('.marker-hit').trigger('keydown', { key: 'ArrowRight' });
      expect(send).not.toHaveBeenCalled();
      await view.setProps({ enabled: true });
      await pointer(svg, 'pointerdown', { button: 0, pointerId: 5, clientX: 408.8, clientY: 254 });
      await pointer(svg, 'pointermove', { pointerId: 5, clientX: 740, clientY: 254 });
      await view.setProps({ s: { ...createInstance(ids.line, 'collaborate'), revision: 1 } });
      await pointer(svg, 'pointerup', { pointerId: 5, clientX: 740, clientY: 254 });
      expect(send).not.toHaveBeenCalled();
      await pointer(svg, 'pointerdown', { button: 0, pointerId: 6, clientX: 408.8, clientY: 254 });
      await pointer(svg, 'pointermove', { pointerId: 6, clientX: 740, clientY: 254 });
      await view.setProps({ enabled: false });
      await pointer(svg, 'pointerup', { pointerId: 6, clientX: 740, clientY: 254 });
      expect(send).not.toHaveBeenCalled();
    } finally { view.unmount(); }
  });
});
