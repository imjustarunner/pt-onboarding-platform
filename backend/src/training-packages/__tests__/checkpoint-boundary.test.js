import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadSource } from './vm-helper.js';
import { validateCheckpoint, packageHash, packageDefinition } from '../contract.js';

const p = JSON.parse(readFileSync(new URL('../__fixtures__/pilot.json', import.meta.url), 'utf8'));
const revision = packageHash(p), definition = packageDefinition(p);
async function harness() {
  const calls = [];
  const controller = await loadSource(new URL('../../controllers/companyDocumentLearning.controller.js', import.meta.url), {
    '../config/database.js': { default: { execute: async () => [[{ id: 1 }]] } },
    '../models/User.model.js': { default: { findById: async () => ({ id: 10, role: 'provider', status: 'ACTIVE', is_active: 1, is_archived: 0 }) } },
    '../services/companyReferenceDocuments.service.js': { assertReferenceAccess: async (actor, agencyId) => { if (agencyId !== 1) throw Object.assign(new Error('Wrong company'), { status: 403 }); } },
    '../services/companyDocumentLearning.service.js': { saveGuideCheckpoint: async (agencyId, userId, enrollmentId, payload) => { const result = validateCheckpoint(payload, definition, revision); calls.push({ agencyId, userId, enrollmentId, payload }); return result; } }
  });
  async function request(handler, overrides = {}) {
    let result, error;
    const req = { query: {}, params: { id: '100' }, user: { id: 10, role: 'provider' }, portalUser: { id: 10, status: 'ONBOARDING' }, body: { slideId: 'safety-and-purpose:1', expectedCourseRevision: revision, agencyId: 1 }, ...overrides };
    await handler(req, { set() {}, json(value) { result = value; } }, e => { error = e; });
    return { result, error };
  }
  return { controller, request, calls };
}
test('authenticated checkpoint accepts the actual UI agencyId envelope after authorized scope resolution', async () => {
  const { controller, request, calls } = await harness();
  const response = await request(controller.checkpoint);
  assert.equal(response.error, undefined); assert.equal(response.result.slideId, 'safety-and-purpose:1');
  assert.equal(calls[0].agencyId, 1); assert.equal(calls[0].userId, 10); assert.equal(Object.hasOwn(calls[0].payload, 'agencyId'), false);
  const bad = await request(controller.checkpoint, { body: { slideId: 'safety-and-purpose:1', expectedCourseRevision: revision, agencyId: 1, userId: 999 } });
  assert.equal(bad.error.status, 400); assert.equal(calls.length, 1);
});
test('portal checkpoint accepts the UI envelope while token company/user remain authoritative', async () => {
  const { controller, request, calls } = await harness();
  const response = await request(controller.portalLearning('checkpoint'), { body: { slideId: 'safety-and-purpose:1', expectedCourseRevision: revision, agencyId: 999 } });
  assert.equal(response.error, undefined); assert.equal(response.result.slideId, 'safety-and-purpose:1');
  assert.equal(calls[0].agencyId, 1); assert.equal(calls[0].userId, 10); assert.equal(Object.hasOwn(calls[0].payload, 'agencyId'), false);
  const bad = await request(controller.portalLearning('checkpoint'), { body: { slideId: 'safety-and-purpose:1', expectedCourseRevision: revision, agencyId: 999, admin: true } });
  assert.equal(bad.error.status, 400); assert.equal(calls.length, 1);
});
