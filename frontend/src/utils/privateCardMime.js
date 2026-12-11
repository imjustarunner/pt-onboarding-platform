export async function cardMime(blob) {
  const type = String(blob?.type || '').split(';')[0].toLowerCase();
  if (['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(type)) return type;
  if (type && type !== 'application/octet-stream') throw new Error('The card response was not an image or PDF. Close this preview, refresh, and try again.');
  const bytes = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
  if (bytes[0] === 255 && bytes[1] === 216) return 'image/jpeg';
  if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) return 'image/png';
  if (String.fromCharCode(...bytes.slice(0, 4)) === '%PDF') return 'application/pdf';
  throw new Error('The saved card format cannot be displayed. Ask billing to review the uploaded file.');
}