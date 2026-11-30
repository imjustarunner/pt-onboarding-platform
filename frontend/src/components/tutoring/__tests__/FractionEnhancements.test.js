import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import FractionTiles from '../tools/FractionTiles.vue';
import { ids } from '../../../config/teachingTools/catalog.js';
import { applyToolAction, createInstance } from '../../../config/teachingTools/instances.js';
import { fractionLabel, sumFractionPieces, fractionDimensions, snapFractionPiece, boundedFractionCoordinate } from '../../../config/teachingTools/fractionMath.js';

function stateWith(...pieces) {
  let state = createInstance(ids.fractions, 'collaborate');
  for (const p of pieces) state = applyToolAction(state, { action: 'addPiece', revision: state.revision, shape: 'bar', d: 2, x: 10, y: 20, ...p }, { host: true });
  return state;
}

describe('fraction teaching refinements', () => {
  it('distinguishes exact values from rounded decimal and percentage labels', () => {
    expect(fractionLabel(1)).toBe('1');
    expect(fractionLabel(12)).toBe('1/12');
    expect(fractionLabel(8, 'decimal')).toBe('0.125');
    expect(fractionLabel(3, 'decimal')).toBe('≈0.333');
    expect(fractionLabel(8, 'percent')).toBe('12.5%');
    expect(fractionLabel(3, 'percent')).toBe('≈33.33%');
    expect(fractionLabel(25, 'percent')).toBe('4%');
  });
  it('adds fractions exactly and includes only shaded sectors in divided circles', () => {
    expect(sumFractionPieces([{ d: 2, shape: 'bar' }, { d: 4, shape: 'bar' }, { d: 4, shape: 'bar' }])).toBe('1');
    expect(sumFractionPieces([{ d: 3, shape: 'circle' }, { d: 6, shape: 'circle' }])).toBe('1/2');
    expect(sumFractionPieces([{ d: 10, shape: 'partitioned-circle', shaded: [0, 1, 2] }])).toBe('3/10');
    expect(sumFractionPieces([])).toBe('0');
    expect(sumFractionPieces(Array.from({ length: 120 }, () => ({ d: 7, shape: 'circle' })))).toBe('120/7');
  });
  it('keeps denominator-scaled geometry and snaps thirds without whole-unit rounding', () => {
    const whole = fractionDimensions({ d: 1, shape: 'bar' }).width;
    expect(fractionDimensions({ d: 4, shape: 'bar' }).width * 4).toBe(whole);
    const other = { id: 1, shape: 'bar', d: 3, x: 10, y: 20, rotation: 0 };
    const moving = { id: 2, shape: 'bar', d: 3, x: 44, y: 21, rotation: 0 };
    const snapped = snapFractionPiece(moving, [other], 3);
    expect(snapped.x).toBeCloseTo(10 + 100 / 3, 10);
    expect(snapped.y).toBe(20);
    expect(boundedFractionCoordinate(snapped.x, 400)).toBe(43.333);
    expect(snapFractionPiece({ ...moving, rotation: 15 }, [other], 3).guides).toEqual([]);
  });
  it('provides visual denominator previews and click insertion without learner creation controls', async () => {
    const send = vi.fn();
    const view = mount(FractionTiles, { props: { s: stateWith(), host: true, enabled: true, send } });
    expect(view.findAll('.supply-piece')).toHaveLength(12);
    expect(view.findAll('.supply-preview')).toHaveLength(12);
    await view.get('.supply-piece[aria-label="Add one third bar"]').trigger('click');
    expect(send).toHaveBeenCalledWith('addPiece', expect.objectContaining({ d: 3, shape: 'bar' }));
    await view.setProps({ host: false });
    expect(view.find('[aria-label="Fraction palette"]').exists()).toBe(false);
    expect(view.find('[aria-label="Fraction properties"]').exists()).toBe(false);
    view.unmount();
  });
  it('allows precise keyboard movement and rotation while honoring individual locks', async () => {
    const state = stateWith();
    state.pieces = [{ id: 1, d: 3, shape: 'bar', x: 43.333, y: 20, rotation: 0 }];
    const send = vi.fn();
    const view = mount(FractionTiles, { props: { s: state, host: false, enabled: true, send } });
    await view.get('[data-piece="1"]').trigger('keydown', { key: 'ArrowRight' });
    expect(send).toHaveBeenLastCalledWith('movePiece', { piece: 1, x: 44.333, y: 20, rotation: 0 });
    await view.get('[data-piece="1"]').trigger('keydown', { key: 'R', shiftKey: true });
    expect(send).toHaveBeenLastCalledWith('movePiece', { piece: 1, x: 43.333, y: 20, rotation: 90 });
    send.mockClear();
    await view.setProps({ s: { ...state, pieces: [{ ...state.pieces[0], locked: true }] } });
    await view.get('[data-piece="1"]').trigger('keydown', { key: 'ArrowRight' });
    expect(send).not.toHaveBeenCalled();
    view.unmount();
  });
  it('keeps tutor/learner assessment state separate from optional sums', () => {
    const state = { ...stateWith({ d: 4 }), mode: 'assess' };
    const view = mount(FractionTiles, { props: { s: state, host: false, enabled: true, send: vi.fn() } });
    expect(view.find('.fraction-total').exists()).toBe(false);
    expect(view.find('[aria-label="Selected fraction"]').exists()).toBe(false);
    view.unmount();
  });
});
