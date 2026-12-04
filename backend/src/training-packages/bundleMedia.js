import { packageMediaFields, sourceHash } from './contract.js';

export const bundledMediaPrefix = '/bundle-media/';
export const storedMediaPrefix = '/training-package-media/';
// The public uploads handler already denies access to this storage namespace.
const privateStoragePrefix = 'private/training/packages/';

const textType = (bytes, offset, text) => bytes.subarray(offset, offset + text.length).toString('ascii') === text;
const mediaTypes = {
  png: ['image/png', 'image', b => b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))],
  jpg: ['image/jpeg', 'image', b => b[0] === 255 && b[1] === 216 && b[2] === 255],
  jpeg: ['image/jpeg', 'image', b => b[0] === 255 && b[1] === 216 && b[2] === 255],
  webp: ['image/webp', 'image', b => textType(b, 0, 'RIFF') && textType(b, 8, 'WEBP')],
  mp4: ['video/mp4', 'video', b => textType(b, 4, 'ftyp')],
  webm: ['video/webm', 'video', b => b.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163]))],
  pdf: ['application/pdf', 'resource', b => textType(b, 0, '%PDF-')],
  vtt: ['text/vtt', 'captions', b => /^\uFEFF?WEBVTT[\r\n\t ]/.test(b.toString('utf8', 0, 24))]
};

export function bundleMediaAsset(path, bytes, agencyId, kind) {
  const extension = path.split('.').at(-1)?.toLowerCase();
  const [contentType, actualKind, matches] = Object.hasOwn(mediaTypes, extension) ? mediaTypes[extension] : [];
  if (!matches || (kind !== 'resource' && kind !== actualKind) || !matches(bytes)) {
    throw Object.assign(new Error(`Unsupported or mismatched media file: ${path}`), { status: 400 });
  }
  const relativeKey = `${agencyId}/${sourceHash(bytes)}.${extension}`;
  return { key: `${privateStoragePrefix}${relativeKey}`, url: `${storedMediaPrefix}${relativeKey}`, contentType, bytes };
}

export async function saveBundleMedia(assets) {
  if (!assets.size) return;
  const { default: StorageService } = await import('../services/storage.service.js');
  const bucket = await StorageService.getGCSBucket();
  for (const { key, bytes, contentType } of assets.values()) {
    try {
      await bucket.file(key).save(bytes, {
        resumable: false,
        preconditionOpts: { ifGenerationMatch: 0 },
        metadata: { contentType, cacheControl: 'private, no-store' }
      });
    } catch (error) {
      if (Number(error.code) !== 412) throw error;
    }
  }
}

export async function resolvePackageMedia(agencyId, definition, sign) {
  if (!packageMediaFields(definition).some(({ record, key }) => record[key].startsWith(storedMediaPrefix))) return definition;
  const resolved = structuredClone(definition);
  const audiencePrefix = `${storedMediaPrefix}${Number(agencyId)}/`;
  const urls = new Map();
  const signObject = sign || (async key => (await import('../services/storage.service.js')).default.getSignedUrl(key, 60));
  for (const { record, key } of packageMediaFields(resolved)) {
    const url = record[key];
    if (!url.startsWith(storedMediaPrefix)) continue;
    const object = url.slice(audiencePrefix.length);
    if (!url.startsWith(audiencePrefix) || !/^[a-f0-9]{64}\.(png|jpe?g|webp|mp4|webm|pdf|vtt)$/.test(object)) {
      record[key] = '';
      continue;
    }
    if (!urls.has(url)) urls.set(url, await signObject(`${privateStoragePrefix}${Number(agencyId)}/${object}`));
    record[key] = urls.get(url);
    if (key === 'captionsUrl') record.bundledCaptions = true;
  }
  return resolved;
}
