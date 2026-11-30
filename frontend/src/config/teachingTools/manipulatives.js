import { defaultBlockPosition } from './baseTenModel.js';
export const soundWords = {
  ship: ['sh', 'i', 'p'],
  chat: ['ch', 'a', 't'],
  rain: ['r', 'ai', 'n'],
  light: ['l', 'igh', 't'],
  stop: ['s', 't', 'o', 'p'],
};
function check(condition, message) {
  if (!condition) throw Object.assign(new Error(message), { status: 400 });
}
export function soundAction(s, a, c) {
  if (a === 'setWord') {
    const segments = c.segments;
    check(
      typeof c.word === 'string' &&
        c.word.trim().length > 0 &&
        c.word.length <= 60 &&
        Array.isArray(segments) &&
        segments.length > 0 &&
        segments.length <= 12 &&
        segments.every((v) => typeof v === 'string' && v.trim() && v.length <= 12),
      'Enter one grapheme per sound box.',
    );
    Object.assign(s, {
      word: c.word.trim(),
      segments: segments.map((v) => v.trim()),
      slots: segments.map(() => null),
    });
  } else if (a === 'placeSound') {
    check(Number.isInteger(c.slot) && c.slot >= 0 && c.slot < s.slots.length, 'Choose a sound box.');
    check(
      c.tile === 'counter' ||
        c.tile === null ||
        (Number.isInteger(c.tile) && c.tile >= 0 && c.tile < s.segments.length),
      'Choose an available sound tile.',
    );
    if (c.sourceSlot !== undefined) {
      check(Number.isInteger(c.sourceSlot) && c.sourceSlot >= 0 && c.sourceSlot < s.slots.length,
        'Choose the source sound box.');
      check(c.tile !== null && s.slots[c.sourceSlot] === c.tile, 'That sound tile has moved.');
      s.slots[c.sourceSlot] = null;
    }
    if (Number.isInteger(c.tile)) s.slots = s.slots.map((v) => (v === c.tile ? null : v));
    s.slots[c.slot] = c.tile;
  } else if (a === 'soundRepresentation') {
    check(['graphemes', 'counters'].includes(c.representation), 'Choose spellings or sound counters.');
    s.representation = c.representation;
  } else if (a === 'showWord') s.showWord = c.visible === true;
  else check(false, 'Unknown sound-box action.');
}
export const blockValues = [1, 10, 100, 1000];
export function blockAction(s, a, c) {
  const validPoint = () =>
    check(
      [c.x, c.y].every((v) => Number.isInteger(v) && v >= 0 && v <= 96),
      'Place the block inside the mat.',
    );
  if (a === 'placeBlock') {
    validPoint();
    check(s.blocks.length < 220 && blockValues.includes(c.value), 'Choose a block that fits on this mat.');
    s.blocks.push({ id: s.nextId++, value: c.value, x: c.x, y: c.y });
  } else if (a === 'tradeBlocks') {
    const selected = new Set(Array.isArray(c.ids) ? c.ids : []);
    const pieces = s.blocks.filter((b) => selected.has(b.id));
    check(
      selected.size === 10 &&
        pieces.length === 10 &&
        pieces[0].value < 1000 &&
        pieces.every((b) => b.value === pieces[0].value),
      'Select ten blocks of the same value.',
    );
    const first = pieces[0];
    s.blocks = s.blocks.filter((b) => !selected.has(b.id));
    s.blocks.push({ id: s.nextId++, value: first.value * 10, ...defaultBlockPosition(first.value * 10, s.blocks.filter(b => b.value === first.value * 10).length) });
  } else {
    const block = s.blocks.find((b) => b.id === c.id);
    check(!!block, 'Choose a block on the mat.');
    if (a === 'moveBlock') {
      validPoint();
      Object.assign(block, { x: c.x, y: c.y });
    } else if (a === 'removeBlock') s.blocks = s.blocks.filter((b) => b !== block);
    else if (a === 'splitBlock') {
      check(block.value > 1 && s.blocks.length + 9 <= 220, 'Choose a larger block or clear space.');
      s.blocks = s.blocks.filter((b) => b !== block);
      const offset = s.blocks.filter(b => b.value === block.value / 10).length;
      for (let i = 0; i < 10; i++)
        s.blocks.push({
          id: s.nextId++,
          value: block.value / 10,
          ...defaultBlockPosition(block.value / 10, offset + i),
        });
    } else check(false, 'Unknown place-value action.');
  }
}
