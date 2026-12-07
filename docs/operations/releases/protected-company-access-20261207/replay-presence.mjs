// Run from repository root with Node 22 and --experimental-vm-modules.
// Loads published source from Git into memory. No listeners, accounts or database.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';

const express = createRequire(path.resolve('backend/package.json'))('express');
const revisions = [
  ['restored', '90ebe6c888e059e93bf1ecc866f51bfbdf5ac6f7', 11],
  ['package08', '55c70cd1f55c50bdc7d8b0a60e13734c48c1cfa7', 22]
];
const results = [];
for (const [build, sha, expectedHeader] of revisions) {
  const source = file => execFileSync('git', ['show', sha + ':' + file], { encoding: 'utf8' });
  const module = file => new vm.SourceTextModule(source(file), { identifier: file });
  const stub = exports => new vm.SyntheticModule(Object.keys(exports), function() {
    for (const [key, value] of Object.entries(exports)) this.setExport(key, value);
  });
  const helper = module('frontend/src/utils/requestAgencyContext.js');
  await helper.link((name, parent) => module(path.posix.join(path.posix.dirname(parent.identifier), name)));
  await helper.evaluate();
  const url = '/presence/agency/22';
  const fallback = build === 'restored' ? 11 : { id: 11 };
  const api = source('frontend/src/services/api.js');
  assert.ok(api.includes(build === 'restored' ? 'requestAgencyId(config, currentAgency?.id)' : 'requestAgencyId(config, currentAgency)'));
  const header = helper.namespace.requestAgencyId({ url }, fallback);
  const routeFile = 'backend/src/routes/presence.routes.js';
  const routeText = source(routeFile);
  const controllers = routeText.match(/import \{([^{}]+)\} from '\.\.\/controllers\/presence\.controller\.js'/s)[1];
  const route = module(routeFile);
  const unused = () => { throw new Error('Unexpected controller invocation'); };
  let scopeInput;
  await route.link(name => {
    if (name === 'express') return stub({ default: express });
    if (name.endsWith('/auth.middleware.js')) return stub({ requireSuperAdmin: unused, authenticate(req) {
      scopeInput = { header: req.headers['x-agency-id'], routeAgencyId: req.params?.agencyId ?? null };
    } });
    if (name.endsWith('/presence.controller.js')) return stub(Object.fromEntries(controllers.split(',').map(n => [n.trim(), unused])));
    throw new Error('Unexpected route dependency');
  });
  await route.evaluate();
  route.namespace.default.handle({ method: 'GET', url: '/agency/22', headers: { 'x-agency-id': String(header) } }, {}, unused);
  assert.deepEqual(scopeInput, { header: String(expectedHeader), routeAgencyId: null });
  results.push({ build, sha, requestedCompany: 22, savedCompany: 11, ...scopeInput });
}
console.log(JSON.stringify(results, null, 2));
