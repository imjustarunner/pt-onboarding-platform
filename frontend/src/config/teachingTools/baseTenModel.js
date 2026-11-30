/** All block coordinates use the persisted 0..96 mat space. */
export const baseTenValues = [1, 10, 100, 1000];
export const baseTenNames = ['Unit', 'Rod', 'Flat', 'Thousand cube'];
export function defaultBlockPosition(value, index = 0) {
  const column = 3 - baseTenValues.indexOf(value);
  const base = (column * 200 + 26 - 10) / 7.6;
  let across, down;
  if (value === 1) { across=(index%8)*2.4; down=Math.floor(index/8)%11*8; }
  else if (value === 10) { across=(index%2)*10.5; down=Math.floor(index/2)%14*6; }
  else { across=(index%2)*10.5; down=Math.floor(index/2)%3*34; }
  return {x:Math.min(96,Math.max(0,Math.round(base+across))),y:Math.min(96,Math.round(8+down))};
}
export function blocksForTrade(blocks, selected = []) {
  const chosen = blocks.filter(b => selected.includes(b.id));
  if (chosen.length && (chosen[0].value === 1000 || chosen.some(b => b.value !== chosen[0].value))) return [];
  const values = chosen.length ? [chosen[0].value] : [1,10,100];
  for (const value of values) {
    const matching = blocks.filter(b => b.value===value);
    if (matching.length>=10) return [...chosen.filter(b=>b.value===value),...matching.filter(b=>!selected.includes(b.id))].slice(0,10).map(b=>b.id);
  }
  return [];
}
