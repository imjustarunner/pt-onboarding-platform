import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { prepareBundleCourse, withTrainingBundle } from '../bundleArchive.js';
import { resolvePackageMedia } from '../bundleMedia.js';
import { handbookTenant } from '../../services/handbookTenant.js';
import { loadSource } from './vm-helper.js';

const example = JSON.parse(await readFile(new URL('../__fixtures__/example.json', import.meta.url), 'utf8'));
const contract = await import('../contract.js');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+Wb1sAAAAASUVORK5CYII=', 'base64');
const first = 'handoff/courses/itsco.v1.0.0.json';
const second = 'handoff/courses/nlu.v1.0.0.json';

function variant(tenant) {
  const pkg = structuredClone(example);
  pkg.packageId = `training-bundle-${tenant}`;
  pkg.target.tenant = tenant;
  pkg.definition.tenants = [tenant];
  return pkg;
}

async function archive(files) {
  const zip = new JSZip();
  for (const [path, value] of Object.entries(files)) zip.file(path, Buffer.isBuffer(value) ? value : JSON.stringify(value));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

test('discovers actual editions alongside reference files and resolves only referenced media', async () => {
  const lesson = variant('itsco');
  lesson.presentation.lessons[0].blocks.push({ type: 'image', id: 'bundle-image', provenance: 'proposed', url: '/bundle-media/media/flower.png', alt: 'Flower' });
  const data = await archive({ [first]: lesson, [second]: variant('nlu'), 'handoff/validation.json': { schemaVersion: lesson.schemaVersion, target: lesson.target }, 'handoff/media/flower.png': png, 'handoff/media/extras.png': png });
  await withTrainingBundle(data, async ({ courses, readMedia }) => {
    assert.deepEqual(courses.map(course => course.path), [first, second]);
    const { pkg, assets } = await prepareBundleCourse(courses[0], 42, readMedia);
    assert.equal(assets.size, 1);
    const { key } = [...assets.values()][0];
    assert.match(key, /^private\/training\/packages\/42\/[a-f0-9]{64}\.png$/);
    assert.equal(pkg.presentation.lessons[0].blocks.at(-1).url, `/training-package-media/42/${key.split('/').at(-1)}`);
    assert.equal(courses[0].package.presentation.lessons[0].blocks.at(-1).url, '/bundle-media/media/flower.png');
    const definition = contract.packageDefinition(pkg, contract.packageHash(pkg));
    const resolved = await resolvePackageMedia(42, definition, async actual => {
      assert.equal(actual, key);
      return 'https://example.test/signed.png';
    });
    assert.equal(resolved.presentation.lessons[0].blocks.at(-1).url, 'https://example.test/signed.png');
    const otherCompany = await resolvePackageMedia(43, definition, () => assert.fail('A foreign company asset must never be signed'));
    assert.equal(otherCompany.presentation.lessons[0].blocks.at(-1).url, '');
  });
});

test('rejects an out-of-directory entry and mislabeled bundled bytes', async () => {
  const unsafe = await archive({ '../file.json': variant('itsco') });
  await assert.rejects(withTrainingBundle(unsafe, () => assert.fail('Unsafe archive was accepted')), error => error.status === 400);
  const lesson = variant('itsco');
  lesson.presentation.lessons[0].blocks.push({ type: 'image', id: 'bundle-image', provenance: 'proposed', url: '/bundle-media/media/flower.png', alt: 'Flower' });
  const wrong = await archive({ [first]: lesson, 'handoff/media/flower.png': Buffer.from('<svg></svg>') });
  await withTrainingBundle(wrong, ({ courses, readMedia }) => assert.rejects(prepareBundleCourse(courses[0], 42, readMedia), /mismatched media/));
});

async function controllerHarness() {
  const writes = [];
  const drafts = new Map();
  const actors = { support: { id: 7, role: 'support' }, platform: { id: 2, role: 'super_admin' } };
  const multer = Object.assign(() => ({ single: () => () => {} }), { memoryStorage: () => ({}) });
  const agencies = [{ id: 42, name: 'ITSCO', slug: 'itsco' }, { id: 61, name: 'Next Level Up', slug: 'nextlevelup' }];
  const controller = await loadSource(new URL('../../controllers/trainingBundle.controller.js', import.meta.url), {
    multer: { default: multer },
    '../config/database.js': { default: { execute: async (_, values) => [values.length ? agencies.filter(a => values.includes(a.id)) : agencies] } },
    '../models/User.model.js': { default: { getAgencies: async () => [agencies[0]] } },
    './trainingPackage.controller.js': { currentTrainingManager: async req => req.user },
    '../utils/capabilities.js': { getUserCapabilities: () => ({ canViewLibrary: true }) },
    '../services/companyReferenceDocuments.service.js': { assertReferenceAccess: async (actor, id) => {
      if (actor.id === 7) assert.equal(id, 42);
    } },
    '../services/handbookTenant.js': { handbookTenant },
    '../services/trainingPackage.service.js': {
      inspectBundleEdition: async (agencyId, pkg) => drafts.get(agencyId) || { canStage: true, packageHash: contract.packageHash(pkg) },
      stageTrainingPackage: async (agencyId, actorId, pkg, { beforeInsert }) => {
        await beforeInsert();
        writes.push({ agencyId, actorId, packageId: pkg.packageId });
        const row = { id: writes.length, status: 'draft', canStage: false, packageHash: contract.packageHash(pkg) };
        drafts.set(agencyId, row);
        return row;
      }
    },
    '../services/trainingPackageRegistry.service.js': { trainingPackagesEnabled: () => true },
    '../training-packages/bundleArchive.js': { MAX_BUNDLE_BYTES: 28 * 1024 * 1024, prepareBundleCourse, withTrainingBundle },
    '../training-packages/bundleMedia.js': { saveBundleMedia: async assets => assert.equal(assets.size, 0) }
  });
  const call = async (handler, actor, buffer, body = {}) => {
    let result;
    const req = { trainingManager: actor, file: { buffer }, body };
    const res = { set: () => res, json: data => { result = data; } };
    await handler(req, res, error => { if (error) throw error; });
    return result;
  };
  return { actors, call, controller, writes };
}

test('inspects per organization, requires the verified archive, and retries saved drafts without duplication', async () => {
  const { actors, call, controller, writes } = await controllerHarness();
  const buffer = await archive({ [first]: variant('itsco'), [second]: variant('nlu') });
  const limited = await call(controller.inspectTrainingBundle, actors.support, buffer);
  assert.equal(limited.editions[0].company.id, 42);
  assert.equal(limited.editions[1].company, null);
  assert.equal(limited.editions[1].matches.length, 0);
  assert.equal(writes.length, 0);
  const inspected = await call(controller.inspectTrainingBundle, actors.platform, buffer);
  assert.equal(inspected.editions[1].company.id, 61);
  const selections = JSON.stringify([{ path: first, agencyId: 42 }, { path: second, agencyId: 61 }]);
  await assert.rejects(call(controller.stageTrainingBundle, actors.platform, buffer, { selections, bundleHash: 'changed' }), error => error.status === 409);
  const staged = await call(controller.stageTrainingBundle, actors.platform, buffer, { selections, bundleHash: inspected.bundleHash });
  assert.equal(staged.editions[0].status, 'draft');
  assert.equal(staged.editions[1].status, 'draft');
  assert.deepEqual(writes.map(({ actorId, agencyId }) => [actorId, agencyId]), [[2, 42], [2, 61]]);
  const retried = await call(controller.stageTrainingBundle, actors.platform, buffer, { selections, bundleHash: inspected.bundleHash });
  assert.equal(retried.editions[1].id, staged.editions[1].id);
  assert.equal(writes.length, 2);
});

test('reports conflicting editions in an archive before any staging', async () => {
  const { actors, call, controller, writes } = await controllerHarness();
  const buffer = await archive({ [first]: variant('itsco'), [second]: variant('itsco') });
  const result = await call(controller.inspectTrainingBundle, actors.platform, buffer);
  assert.equal(result.editions.length, 2);
  assert(result.editions.every(row => /same training edition/.test(row.error) && !row.canStage));
  assert.equal(writes.length, 0);
});
