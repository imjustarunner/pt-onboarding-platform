import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {communicationPathsChanged} from './check-communications-ci-release.mjs';

test('releases preserve the verified single-instance inbox pressure cap',()=>{
 const workflow=readFileSync(new URL('../.github/workflows/deploy-backend.yml',import.meta.url),'utf8');
 for(const [flag,value] of [['concurrency',16],['max',1],['max-instances',1],['min',1]]){
  const matches=[...workflow.matchAll(new RegExp(`--${flag}=(\\d+)\\b`,'g'))];
  assert.equal(matches.length,1,`One reviewed ${flag} deployment setting required`);
  assert.equal(Number(matches[0][1]),value,`${flag} requires a measured coordinator capacity decision`);
 }
});

test('capacity workflow and evidence migration changes require communications validation',()=>{
 for(const path of ['.github/workflows/deploy-backend.yml','database/migrations/1925_inbox_evidence_lookup_indexes.sql','scripts/check-inbox-pressure-cap.test.mjs']){
  assert.equal(communicationPathsChanged([path]),true,path);
  const workflow=readFileSync(new URL('../.github/workflows/communications-read-regressions.yml',import.meta.url),'utf8');
  assert.ok(workflow.includes(path.startsWith('database/')?'database/migrations/*inbox*.sql':path));
 }
});
