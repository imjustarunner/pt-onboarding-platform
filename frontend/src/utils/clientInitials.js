export { generatedClientInitials } from '../navigation/clientInitials.js';
/** Display three-letter name codes consistently; never rewrite stored identity. */
export function formatClientInitials(value) {
  const raw=String(value||'').trim();
  if(/^[A-Z]{6,12}$/.test(raw)&&raw.length%3===0)return raw.match(/.{3}/g).map(chunk=>chunk[0]+chunk.slice(1).toLowerCase()).join('');
  return raw;
}
