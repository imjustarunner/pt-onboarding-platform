import { promisify } from 'node:util';
import yauzl from 'yauzl';
import { packageMedia, sourceHash, validateTrainingPackage } from './contract.js';
import { bundleMediaAsset, bundledMediaPrefix, storedMediaPrefix } from './bundleMedia.js';

export const MAX_BUNDLE_BYTES = 28 * 1024 * 1024;
const MAX_ARCHIVE_CONTENT = 96 * 1024 * 1024;
const MAX_JSON_BYTES = 2 * 1024 * 1024;
const MAX_MEDIA_BYTES = 20 * 1024 * 1024;
const MAX_ENTRIES = 600;
const MAX_COURSES = 40;
const openZip = promisify(yauzl.fromBuffer);
const fail = message => Object.assign(new Error(message), { status: 400 });
const validPath = path => path.length <= 260 && !/[\\:\u0000-\u001f]/.test(path)
  && path.replace(/\/$/, '').split('/').every(part => part && part !== '.' && part !== '..');

function readDirectory(zip) {
  return new Promise((resolve, reject) => {
    const entries = new Map();
    let total = 0;
    zip.on('error', reject);
    zip.once('end', () => resolve(entries));
    zip.on('entry', entry => {
      const name = entry.fileName;
      total += entry.uncompressedSize;
      const symlink = ((entry.externalFileAttributes >>> 16) & 0o170000) === 0o120000;
      if (entries.has(name) || !validPath(name) || symlink || entry.isEncrypted() || total > MAX_ARCHIVE_CONTENT) {
        reject(fail('The ZIP has unsafe paths, duplicate entries, encrypted files, or too much uncompressed content.'));
        return;
      }
      entries.set(name, entry);
      zip.readEntry();
    });
    zip.readEntry();
  });
}

async function bytesFor(zip, entry, maximum) {
  if (!entry || entry.uncompressedSize > maximum) throw fail('A ZIP entry is missing or exceeds its size limit.');
  const stream = await promisify(zip.openReadStream.bind(zip))(entry);
  const chunks = [];
  let bytes = 0;
  for await (const chunk of stream) {
    bytes += chunk.length;
    if (bytes > maximum) throw fail('A ZIP entry exceeds its size limit.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, bytes);
}

export async function withTrainingBundle(buffer, action) {
  if (!buffer?.length || buffer.length > MAX_BUNDLE_BYTES) throw fail('Choose a training ZIP under 28 MiB.');
  let zip;
  try {
    zip = await openZip(buffer, { lazyEntries: true, strictFileNames: true, validateEntrySizes: true, autoClose: false });
    if (zip.entryCount > MAX_ENTRIES) throw fail('A training ZIP may contain at most 600 files and folders.');
    const entries = await readDirectory(zip).catch(error => { throw error.status ? error : fail('This ZIP has an invalid file directory.'); });
    const courses = [];
    for (const [path, entry] of entries) {
      if (!/\.json$/i.test(path)) continue;
      if (entry.uncompressedSize > MAX_JSON_BYTES) {
        if (/\.v\d+\.\d+\.\d+\.json$/i.test(path)) courses.push({ path, error: 'Course JSON exceeds 2 MiB.' });
        continue;
      }
      let value;
      try {
        value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await bytesFor(zip, entry, MAX_JSON_BYTES)));
      } catch {
        if (/\.v\d+\.\d+\.\d+\.json$/i.test(path)) courses.push({ path, error: 'The course JSON could not be read.' });
        continue;
      }
      if (typeof value?.schemaVersion === 'string' && value.schemaVersion.startsWith('plotline.training-package/')
        && value.target && (value.book || value.presentation || value.release)) {
        courses.push({ path, package: value });
      }
    }
    if (!courses.length || courses.length > MAX_COURSES) throw fail('A training ZIP must contain between 1 and 40 course packages.');
    return await action({
      hash: sourceHash(buffer), courses,
      readMedia: (path, root) => {
        const entry = entries.get(path) || (root && entries.get(`${root}/${path}`));
        if (!entry) throw fail(`The ZIP is missing the referenced media file: ${path}`);
        return bytesFor(zip, entry, MAX_MEDIA_BYTES);
      }
    });
  } catch (error) {
    if (!zip) throw fail('This file is not a readable training ZIP.');
    throw error;
  } finally {
    zip?.close();
  }
}

export async function prepareBundleCourse(course, agencyId, readMedia) {
  const pkg = validateTrainingPackage(course.package);
  const assets = new Map();
  const loaded = new Map();
  const directories = course.path.split('/');
  const archiveRoot = directories.length > 1 ? directories[0] : '';
  for (const { record, key, kind } of packageMedia(pkg)) {
    const url = record[key];
    if (url.startsWith(storedMediaPrefix)) throw fail('Use bundle-media references for files included in this ZIP.');
    if (!url.startsWith(bundledMediaPrefix)) continue;
    const path = url.slice(bundledMediaPrefix.length);
    if (!validPath(path) || path.endsWith('/') || /[%?#]/.test(path)) throw fail('Invalid bundle media path.');
    if (!loaded.has(path)) loaded.set(path, await readMedia(path, archiveRoot));
    const asset = bundleMediaAsset(path, loaded.get(path), agencyId, kind);
    record[key] = asset.url;
    assets.set(asset.key, asset);
  }
  return { pkg, assets };
}
