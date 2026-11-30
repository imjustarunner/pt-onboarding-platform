import { mount, flushPromises } from '@vue/test-utils';
import { nextTick } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import Geoboard from '../tools/Geoboard.vue';
import { bandMeasurements } from '../../../config/teachingTools/geometry.js';
import { createInstance, applyToolAction } from '../../../config/teachingTools/instances.js';
import { ids } from '../../../config/teachingTools/catalog.js';

async function pointer(target, type, details) {
  const event = new window.MouseEvent(type, { bubbles: true, cancelable: true, ...details });
  Object.defineProperty(event, 'pointerId', { value: details.pointerId });
  target.element.dispatchEvent(event);
  await nextTick();
  await flushPromises();
}

function stateWithBand(shared = false) {
  let s = createInstance(ids.pegs, 'collaborate');
  return applyToolAction(s, { revision: s.revision, action: 'addBand', color: '#287eb4', peg: 6, shape: 'triangle', shared }, { host: true });
}
function mountBoard(props = {}) {
  const send = vi.fn();
  const view = mount(Geoboard, { props: { s: stateWithBand(), host: true, enabled: true, send, ...props } });
  const svg = view.get('.geoboard-surface');
  // Board at screen offset (100, 50), scaled by two: no offsetX or unscaled math.
  svg.element.getScreenCTM = () => ({ inverse: () => ({ a: .5, b: 0, c: 0, d: .5, e: -50, f: -25 }) });
  svg.element.setPointerCapture = vi.fn();
  return { view, svg, send };
}

describe('geoboard direct manipulation', () => {
  it('stretches continuously in transformed coordinates, then commits exactly one snapped peg', async () => {
    const { view, svg, send } = mountBoard();
    try {
      await pointer(view.get('[data-band="1"] [data-vertex="0"]'), 'pointerdown', { button: 0, pointerId: 8, clientX: 318, clientY: 268 });
      await pointer(svg, 'pointermove', { pointerId: 8, clientX: 388, clientY: 338 });
      expect(view.get('[data-band="1"] polygon').attributes('points')).toContain('144,144');
      expect(send).not.toHaveBeenCalled();
      expect(view.find('.snap-target').exists()).toBe(true);
      await pointer(svg, 'pointerup', { pointerId: 8, clientX: 460, clientY: 410 });
      expect(send).toHaveBeenCalledExactlyOnceWith('vertex', { band: 1, index: 0, peg: 12 });
    } finally { view.unmount(); }
  });
  it('selects an edge without adding a corner until it is pulled', async () => {
    const { view, svg, send } = mountBoard();
    try {
      const edge = view.get('[data-band="1"] [data-edge="0"]');
      await pointer(edge, 'pointerdown', { button: 0, pointerId: 2, clientX: 460, clientY: 268 });
      await pointer(svg, 'pointerup', { pointerId: 2, clientX: 460, clientY: 268 });
      expect(send).not.toHaveBeenCalled();
      await pointer(edge, 'pointerdown', { button: 0, pointerId: 2, clientX: 460, clientY: 268 });
      await pointer(svg, 'pointermove', { pointerId: 2, clientX: 460, clientY: 126 });
      await pointer(svg, 'pointerup', { pointerId: 2, clientX: 460, clientY: 126 });
      expect(send).toHaveBeenCalledExactlyOnceWith('addVertex', { band: 1, index: 0, peg: 2 });
    } finally { view.unmount(); }
  });
  it('cancels on permission revocation and never edits a locked student band', async () => {
    const { view, svg, send } = mountBoard({ host: false, s: stateWithBand(false) });
    try {
      const vertex = view.get('[data-band="1"] [data-vertex="0"]');
      expect(vertex.attributes('tabindex')).toBe('-1');
      await pointer(vertex, 'pointerdown', { button: 0, pointerId: 3, clientX: 318, clientY: 268 });
      await pointer(svg, 'pointermove', { pointerId: 3, clientX: 460, clientY: 410 });
      await pointer(svg, 'pointerup', { pointerId: 3, clientX: 460, clientY: 410 });
      expect(send).not.toHaveBeenCalled();
      await view.setProps({ s: stateWithBand(true) });
      await pointer(vertex, 'pointerdown', { button: 0, pointerId: 4, clientX: 318, clientY: 268 });
      await pointer(svg, 'pointermove', { pointerId: 4, clientX: 460, clientY: 410 });
      await view.setProps({ enabled: false });
      await pointer(svg, 'pointerup', { pointerId: 4, clientX: 460, clientY: 410 });
      expect(send).not.toHaveBeenCalled();
      expect(view.find('.snap-target').exists()).toBe(false);
    } finally { view.unmount(); }
  });
  it('moves authorized corners by arrow keys and cancels dragging with Escape', async () => {
    const { view, svg, send } = mountBoard({ host: false, s: stateWithBand(true) });
    try {
      const vertex = view.get('[data-band="1"] [data-vertex="0"]');
      await vertex.trigger('keydown', { key: 'ArrowRight' });
      expect(send).toHaveBeenCalledWith('vertex', { band: 1, index: 0, peg: 7 });
      send.mockClear();
      await pointer(vertex, 'pointerdown', { button: 0, pointerId: 5, clientX: 318, clientY: 268 });
      await pointer(svg, 'pointermove', { pointerId: 5, clientX: 460, clientY: 410 });
      await svg.trigger('keydown', { key: 'Escape' });
      await pointer(svg, 'pointerup', { pointerId: 5, clientX: 460, clientY: 410 });
      expect(send).not.toHaveBeenCalled();
    } finally { view.unmount(); }
  });
  it('adds a tray band without implicitly sharing, once after drag-and-click', async () => {
    const { view, send } = mountBoard();
    try {
      const supply = view.get('[aria-label="Add blue rubber band"]');
      supply.element.setPointerCapture = vi.fn();
      await pointer(supply, 'pointerdown', { button: 0, pointerId: 6, clientX: 10, clientY: 800 });
      await pointer(supply, 'pointerup', { pointerId: 6, clientX: 460, clientY: 410 });
      await supply.trigger('click');
      expect(send).toHaveBeenCalledExactlyOnceWith('addBand', { color: '#287eb4', peg: 12, shape: 'triangle', shared: false });
      send.mockClear();
      await supply.trigger('click');
      expect(send).toHaveBeenCalledExactlyOnceWith('addBand', { color: '#287eb4', peg: 6, shape: 'triangle', shared: false });
    } finally { view.unmount(); }
  });
  it('hides measurements in assessment and keeps tutor controls out of student view', () => {
    const { view } = mountBoard({ host: false, s: { ...stateWithBand(true), measure: true, mode: 'assess' } });
    try {
      expect(view.find('.measurement-strip').exists()).toBe(false);
      expect(view.find('.geo-inspector').exists()).toBe(false);
      expect(view.find('.band-supply').exists()).toBe(false);
    } finally { view.unmount(); }
  });
});

describe('geoboard measurements', () => {
  it('measures a simple square in either winding and counts a segment once', () => {
    expect(bandMeasurements([0, 2, 12, 10], 5)).toEqual({ length: 8, area: 4 });
    expect(bandMeasurements([10, 12, 2, 0], 5)).toEqual({ length: 8, area: 4 });
    expect(bandMeasurements([0, 14], 5)).toEqual({ length: Math.sqrt(20), area: null });
  });
  it('does not invent an area for crossed, repeated, collinear or invalid vertices', () => {
    for (const pegs of [[0, 12, 2, 10], [0, 2, 12, 2], [0, 1, 2], [], [0]]) expect(bandMeasurements(pegs, 5).area).toBeNull();
    expect(bandMeasurements([0, 25], 5)).toEqual({ length: 0, area: null });
    expect(bandMeasurements(null, 5)).toEqual({ length: 0, area: null });
    expect(bandMeasurements([0, 1], 0)).toEqual({ length: 0, area: null });
  });
});
