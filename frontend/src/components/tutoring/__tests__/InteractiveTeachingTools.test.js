import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import ToolPicker from '../tools/ToolPicker.vue';
import Activity from '../tools/TeachingToolActivity.vue';
import { ids, tools } from '../../../config/teachingTools/catalog.js';
import { applyToolAction, createInstance, timerRemaining } from '../../../config/teachingTools/instances.js';
import { bandMeasurements } from '../../../config/teachingTools/geometry.js';
import { plannedActivities, suggestedMode } from '../../../config/teachingTools/planning.js';

function exercise(id) {
  let current = createInstance(id);
  const change = (host, action, details = {}, now = 1000) => {
    current = applyToolAction(current, { revision: current.revision, action, ...details }, { host, now });
    return current;
  };
  return {
    tutor: (...args) => change(true, ...args),
    student: (...args) => change(false, ...args),
    get: () => current,
  };
}
describe('teaching-tool activities', () => {
  it.each(tools)('renders $title in the student board without tutor controls', (tool) => {
    const view = mount(Activity, { props: { s: createInstance(tool.id), editable: true, send: vi.fn() } });
    expect(view.get('section').attributes('aria-label')).toBe(tool.title);
    if (tool.id === ids.timer) expect(view.find('[aria-label="Instruction mode"]').exists()).toBe(false);
    else expect(view.text()).toContain('Watch your tutor');
    expect(view.find('select[aria-label="Fraction shape"]').exists()).toBe(false);
    view.unmount();
  });
  it('ranks by instructional grade and supports explicit discovery outside that grade', async () => {
    const view = mount(ToolPicker, { props: { grade: 'Grade 11' } });
    expect(view.text()).not.toContain('Fraction tiles');
    await view.get('input[type=search]').setValue('fraction strips');
    await view.get('button[aria-label="Add Fraction tiles"]').trigger('click');
    expect(view.emitted('choose')).toEqual([[ids.fractions]]);
    await view.get('input[type=search]').setValue('');
    await view.setProps({ grade: 'Grade 4' });
    expect(view.text()).toContain('Fraction tiles');
    const category = view
      .findAll('label')
      .find((l) => l.text().startsWith('Category'))
      .get('select');
    await category.setValue('Geometry');
    expect(view.text()).toContain('Geoboard');
    expect(view.text()).not.toContain('Two-sided counters');
  });
  it('allows three +1 jumps and negative and fractional markers only on configured ticks', () => {
    const x = exercise(ids.line);
    expect(() => x.student('jump', { value: 3 })).toThrow();
    x.tutor('mode', { mode: 'collaborate' });
    for (const value of [3, 4, 5]) x.student('jump', { value });
    expect(x.get().jumps).toEqual([
      [2, 3],
      [3, 4],
      [4, 5],
    ]);
    x.tutor('range', { min: -2, max: 2, step: 0.5 });
    x.student('marker', { value: -1.5 });
    expect(() => x.student('marker', { value: 1.25 })).toThrow();
  });
  it('uses equal-whole denominators, locks tutor configuration and freezes the submitted attempt', () => {
    const x = exercise(ids.fractions);
    for (const d of [2, 4, 4]) x.tutor('addPiece', { d, shape: 'bar', x: 0, y: 0 });
    x.tutor('palette', { d: 4, color: '#876543' });
    x.tutor('mode', { mode: 'assess' });
    x.student('movePiece', { piece: 3, x: 120, y: 30, rotation: 90 });
    expect(x.get().pieces.reduce((total, p) => total + 1 / p.d, 0)).toBe(1);
    expect(() => x.student('palette', { d: 4, color: '#000000' })).toThrow();
    x.student('submit');
    expect(() => x.student('movePiece', { piece: 3, x: 30, y: 30, rotation: 0 })).toThrow();
    expect(() =>
      applyToolAction(x.get(), { revision: 0, action: 'mode', mode: 'practice' }, { host: true }),
    ).toThrow(/changed/);
  });
  it('shares bands individually, calculates a closed polygon and restores a moved vertex', () => {
    const x = exercise(ids.pegs);
    for (const color of ['#c25b39', '#248871']) x.tutor('addBand', { color });
    x.tutor('mode', { mode: 'collaborate' });
    x.tutor('grantBand', { band: 1, shared: true });
    x.student('addVertex', { band: 1, index: 1, peg: 6 });
    x.student('addVertex', { band: 1, index: 2, peg: 5 });
    expect(bandMeasurements(x.get().bands[0].pegs, 5)).toEqual({ length: 4, area: 1 });
    expect(() => x.student('vertex', { band: 2, index: 1, peg: 8 })).toThrow();
    x.student('vertex', { band: 1, index: 1, peg: 2 });
    x.tutor('restoreBand', { band: 1 });
    expect(x.get().bands[0].pegs).toEqual([0, 1, 6, 5]);
    expect(bandMeasurements([0, 6, 1, 5], 5).area).toBeNull();
  });
  it('shows eight counters grouped for addition, then five total with three turned over for subtraction', async () => {
    const x = exercise(ids.counters);
    x.tutor('mode', { mode: 'practice' });
    const send = vi.fn();
    const view = mount(Activity, { props: { s: x.get(), editable: true, send } });
    expect(view.findAll('.group').map((g) => g.findAll('.disc').length)).toEqual([5, 3]);
    x.tutor('problem', { left: 5, right: 3, operator: '−' });
    for (const piece of [1, 2, 3]) x.student('flip', { piece });
    await view.setProps({ s: x.get() });
    expect(view.findAll('.disc')).toHaveLength(5);
    expect(view.findAll('.disc[aria-pressed="true"]')).toHaveLength(3);
    expect(view.find('output').exists()).toBe(false);
    await view.get('button[aria-label="Counter 1"]').trigger('click');
    expect(send).toHaveBeenCalledWith({ revision: x.get().revision, action: 'flip', piece: 0 });
  });
  it('keeps one timer deadline across readers, pause and restart, and supports a custom sand color', () => {
    const x = exercise(ids.timer);
    x.tutor('resetTimer', { seconds: 15 });
    x.tutor('sandColor', { color: '#995522' });
    x.tutor('start', {}, 1000);
    expect(timerRemaining(x.get(), 4500)).toBe(11500);
    x.tutor('pause', {}, 5000);
    expect(timerRemaining(x.get(), 7000)).toBe(11000);
    x.tutor('start', {}, 8000);
    expect(timerRemaining(x.get(), 20000)).toBe(0);
    x.tutor('restartTimer', {}, 25000);
    expect(timerRemaining(x.get(), 25000)).toBe(15000);
    expect(() => x.student('resetTimer', { seconds: 10 })).toThrow();
  });
  it('preserves an observed zero, leaves missing cells blank, and keeps label attachments when the tutor moves the target', () => {
    const x = exercise(ids.table);
    x.tutor('row');
    x.tutor('mode', { mode: 'collaborate' });
    x.student('cell', { row: 2, column: 'value', value: 0 });
    x.tutor('sortRows');
    expect(x.get().rows.map((r) => r.value)).toEqual([0, null]);
    const y = exercise(ids.labels);
    y.tutor('mode', { mode: 'practice' });
    y.student('attach', { target: 1, label: 2 });
    y.tutor('positionTarget', { target: 1, x: 55, y: 63 });
    expect(y.get().labels[0].targetId).toBe(y.get().targets[0].id);
    expect(() => y.student('positionTarget', { target: 1, x: 22, y: 53 })).toThrow();
  });
  it('validates dated plans and suggests a mode from a reviewed rating', () => {
    const a = { toolId: ids.pegs, day: '2026-12-01', mode: 'practice' };
    expect(plannedActivities([a])).toEqual([a]);
    expect(plannedActivities([{ ...a, instructionalGrade: 'K' }])[0].instructionalGrade).toBe(0);
    expect(() => plannedActivities([{ ...a, instructionalGrade: 13 }])).toThrow(/grade/);
    expect(() => plannedActivities([a, a])).toThrow(/already/);
    expect(() => plannedActivities([{ ...a, day: '2026-02-30' }])).toThrow(/date/);
    expect(['not_observed', 'developing', 'nearly_secure', 'secure'].map(suggestedMode)).toEqual([
      'demonstrate',
      'collaborate',
      'practice',
      'assess',
    ]);
  });
});

it('preserves place value through grouping and splitting and refuses to trade mixed denominations',()=>{
 const mat=exercise(ids.blocks);
 mat.tutor('mode',{mode:'collaborate'});
 for(let i=0;i<10;i++) mat.student('placeBlock',{value:1,x:i*3,y:10});
 mat.student('tradeBlocks',{ids:mat.get().blocks.map(b=>b.id)});
 expect(mat.get().blocks.map(b=>b.value)).toEqual([10]);
 mat.student('splitBlock',{id:mat.get().blocks[0].id});
 expect(mat.get().blocks.map(b=>b.value)).toEqual(Array(10).fill(1));
 mat.student('placeBlock',{value:10,x:1,y:1});
 expect(()=>mat.student('tradeBlocks',{ids:mat.get().blocks.slice(1).map(b=>b.id)})).toThrow();
});
it('keeps a digraph together when a student moves it between sound boxes',()=>{
 const word=exercise(ids.sounds);
 word.tutor('setWord',{word:'ship',segments:['sh','i','p']});
 word.tutor('mode',{mode:'practice'});
 word.student('placeSound',{slot:2,tile:0});
 word.student('placeSound',{slot:0,tile:0});
 expect(word.get().slots).toEqual([0,null,null]);
 expect(word.get().segments[0]).toBe('sh');
 expect(()=>word.student('setWord',{word:'x',segments:['x']})).toThrow();
});
it('applies the per-tile lock and keeps the original piece when a copy moves',()=>{
 const tray=exercise(ids.fractions);
 tray.tutor('mode',{mode:'collaborate'});
 tray.tutor('addPiece',{shape:'bar',d:4,x:12,y:20});
 tray.tutor('duplicatePiece',{piece:1});
 tray.tutor('lockPiece',{piece:1,locked:true});
 expect(()=>tray.student('movePiece',{piece:1,x:42,y:36,rotation:0})).toThrow();
 tray.student('movePiece',{piece:2,x:42,y:36,rotation:0});
 expect(tray.get().pieces.map(b=>b.x)).toEqual([12,42]);
 expect(()=>tray.student('removePiece',{piece:1})).toThrow();
});


it('renders a labeled twelfth and a thirty-part circle with opt-in sector labels', async () => {
  const x = exercise(ids.fractions);
  x.tutor('addPiece', { d: 12, shape: 'bar', x: 10, y: 20 });
  x.tutor('addPiece', { d: 30, shape: 'partitioned-circle', x: 50, y: 30 });
  const send = vi.fn(async ({ action, ...details }) => {
    x.tutor(action, details);
    await view.setProps({ s: x.get() });
  });
  const view = mount(Activity, { props: { s: x.get(), host: true, editable: true, send } });
  try {
    expect(view.get('[data-piece="1"] text').text()).toBe('1/12');
    const circle = view.get('[data-piece="2"]');
    expect(circle.findAll('[data-sector]')).toHaveLength(30);
    expect(circle.findAll('text')).toHaveLength(0);
    const sector = circle.get('[data-sector="29"]');
    await sector.trigger('keydown', { key: 'Enter' });
    expect(sector.attributes('aria-pressed')).toBe('true');
    await sector.trigger('keydown', { key: ' ' });
    expect(sector.attributes('aria-pressed')).toBe('false');
    await view.get('[aria-label="Fraction shape"]').setValue('partitioned-circle');
    await view.findAll('button').find(button => button.text() === 'Add divided circle').trigger('click');
    expect(x.get().pieces.at(-1)).toMatchObject({ d: 10, shape: 'partitioned-circle' });
    await view.findAll('label').find(label => label.text() === 'Circle labels').get('input').setValue(true);
    expect(circle.findAll('text')).toHaveLength(30);
  } finally {
    view.unmount();
  }
});

it('keeps the chosen sound tile and unsaved word fields across placements', async () => {
  const x = exercise(ids.sounds);
  const send = vi.fn(async ({ action, ...details }) => {
    x.tutor(action, details);
    await view.setProps({ s: x.get() });
  });
  const view = mount(Activity, { props: { s: x.get(), host: true, editable: true, send } });
  try {
    const field = view.findAll('label').find(label => label.text() === 'Word').get('input');
    await field.setValue('that');
    const tile = view.findAll('.sound-tiles button').find(button => button.text() === 'sh');
    await tile.trigger('click');
    await view.get('[data-slot="0"]').trigger('click');
    expect(view.get('[data-slot="0"]').text()).toBe('sh');
    expect(tile.attributes('aria-pressed')).toBe('true');
    expect(field.element.value).toBe('that');
    await view.findAll('.sound-tiles button').find(button => button.text() === 'Erase sound').trigger('click');
    await view.get('[data-slot="0"]').trigger('click');
    expect(x.get().slots[0]).toBeNull();
  } finally {
    view.unmount();
  }
});
