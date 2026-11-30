import bank from './soundWordBank.generated.js';
export const soundWordCount = Object.keys(bank).length;
export const wordGroups = Object.freeze({
  'Short vowels': 'cat map sat bed red sit pin dog hop sun cup',
  'Digraphs': 'ship fish chat chin thin that brush wish shell chop',
  'Consonant blends': 'stop clap frog trap swim stamp splash string',
  'Vowel teams': 'rain train boat snow beach feet light night cloud',
  'Silent e': 'cake bike hope shape shine write phone',
  'Advanced spellings': 'match bridge thumb knock through thought speech bread',
});
// Reviewed spelling candidates for common single-syllable words absent from
// the conservative dictionary alignment. Still confirm local pronunciation.
const curated = {
 kept:'k|e|p|t', name:'n|a_e|m', late:'l|a_e|t', lake:'l|a_e|k', game:'g|a_e|m', tape:'t|a_e|p', gate:'g|a_e|t', plate:'p|l|a_e|t', plane:'p|l|a_e|n', flame:'f|l|a_e|m', skate:'s|k|a_e|t',
 time:'t|i_e|m', side:'s|i_e|d', ride:'r|i_e|d', kite:'k|i_e|t', line:'l|i_e|n', mine:'m|i_e|n', slide:'s|l|i_e|d', home:'h|o_e|m', rope:'r|o_e|p', note:'n|o_e|t', bone:'b|o_e|n', cone:'c|o_e|n', stone:'s|t|o_e|n', spring:'s|p|r|i|ng', school:'s|ch|oo|l', knife:'kn|i_e|f', remake:'r|e|m|a_e|k', preheat:'p|r|e|h|ea|t'
};
export function suggestSounds(word) {
  const key = String(word || '').trim().toLowerCase();
  const entry = Object.hasOwn(curated,key) ? curated[key] : Object.hasOwn(bank, key) ? bank[key] : null;
  return entry ? entry.split('|') : null;
}
export function parseWordList(value) {
  const words = String(value || '').split(/[\s,;]+/).filter(Boolean);
  if (words.length > 100) throw new Error('Enter up to 100 words per practice list.');
  if (words.some(w => !/^[a-zA-Z]{1,60}$/.test(w))) throw new Error('Enter English words using letters only, separated by spaces, commas, or new lines.');
  return [...new Set(words.map(w => w.toLowerCase()))].map(word => ({word, segments: suggestSounds(word), reviewed:false}));
}
