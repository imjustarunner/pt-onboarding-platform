import assert from 'node:assert/strict';
import test from 'node:test';
import { guardianCareContextsBatch } from '../clientServiceEnrollment.service.js';

function createMockDb({ agencyRows = [], serviceRows = [] } = {}) {
  const queries = [];
  return {
    queries,
    async execute(sql, params) {
      queries.push({ sql, params });
      if (sql.includes('FROM clients c')) return [agencyRows];
      if (sql.includes('FROM client_service_enrollments e')) return [serviceRows];
      return [[]];
    }
  };
}

test('guardianCareContextsBatch executes exactly 2 SQL queries for 10 children and preserves per-child grouping', async () => {
  const clients = Array.from({ length: 10 }, (_, i) => ({
    client_id: 500 + i,
    agency_id: 10,
    client_type: 'clinical',
    permissions_json: null
  }));
  const agencyRows = clients.map((c) => ({
    client_id: c.client_id,
    agency_id: 10,
    agency_name: 'AuricWell Demo',
    agency_slug: 'auricwell-demo',
    organization_type: 'agency',
    agency_logo_url: null
  }));
  const serviceRows = clients.map((c, i) => ({
    id: 1000 + i,
    client_id: c.client_id,
    agency_id: 10,
    service_kind: 'counseling',
    label: 'Counseling',
    is_active: 1,
    provider_user_id: 200 + i,
    provider_name: `Dr. Synth ${i + 1}`,
    organization_id: null,
    organization_name: null,
    organization_type: null
  }));
  const db = createMockDb({ agencyRows, serviceRows });
  const map = await guardianCareContextsBatch(clients, db);

  assert.equal(db.queries.length, 2, 'must run exactly 2 batched SQL queries regardless of child count');
  assert.equal(map.size, 10);
  for (const c of clients) {
    const ctxs = map.get(c.client_id);
    assert.equal(ctxs.length, 1);
    assert.equal(ctxs[0].agency_id, 10);
    assert.equal(ctxs[0].services.length, 1);
    assert.equal(ctxs[0].services[0].client_id, c.client_id);
  }
});

test('guardianCareContextsBatch enforces noView / noViewOtherGuardian / billingOnly privacy and excludes restricted client IDs from SQL', async () => {
  const clients = [
    { client_id: 601, agency_id: 10, client_type: 'clinical', permissions_json: null },
    { client_id: 602, agency_id: 10, client_type: 'clinical', permissions_json: { noView: true } },
    { client_id: 603, agency_id: 10, client_type: 'clinical', permissions_json: JSON.stringify({ billingOnly: true }) },
    { client_id: 604, agency_id: 10, client_type: 'clinical', permissions_json: { noViewOtherGuardian: true } }
  ];
  const db = createMockDb({
    agencyRows: [{ client_id: 601, agency_id: 10, agency_name: 'AuricWell Demo', agency_slug: 'auricwell-demo', organization_type: 'agency', agency_logo_url: null }],
    serviceRows: [{ id: 1, client_id: 601, agency_id: 10, service_kind: 'counseling', label: 'Counseling', is_active: 1 }]
  });
  const map = await guardianCareContextsBatch(clients, db);

  assert.equal(db.queries.length, 2);
  // Ensure restricted children 602/603/604 were never even queried in SQL params
  assert.deepEqual(db.queries[0].params, [601]);
  assert.deepEqual(db.queries[1].params, [601]);
  assert.equal(map.get(601).length, 1);
  assert.deepEqual(map.get(602), []);
  assert.deepEqual(map.get(603), []);
  assert.deepEqual(map.get(604), []);
});

test('guardianCareContextsBatch runs 0 SQL queries when all children are noView or list is empty', async () => {
  const db = createMockDb();
  const map = await guardianCareContextsBatch([
    { client_id: 701, agency_id: 10, permissions_json: { noView: true } }
  ], db);
  assert.equal(db.queries.length, 0);
  assert.deepEqual(map.get(701), []);
});
