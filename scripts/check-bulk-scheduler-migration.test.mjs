import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {migrationContext,migrationDescription,migrationStatusProblem,waitForMigration} from './check-bulk-scheduler-migration.mjs';
const success={id:7,context:migrationContext,state:'success',creator:{login:'imjustarunner'},description:migrationDescription,target_url:'https://console.cloud.google.com/sql/instances/ptonboard-mysql/operations?project=ptonboard-dev'};
test('accepts only the verified exact SQL, target and actual coordinator identity',()=>assert.equal(migrationStatusProblem([success]),null));
test('keeps a missing or pending migration staged',()=>{
 assert.ok(migrationStatusProblem([]));assert.ok(migrationStatusProblem([{...success,state:'pending'}]));
});
test('does not accept a different SQL digest',()=>assert.ok(migrationStatusProblem([{...success,description:'1901 verified; source sha256 wrong'}])));
test('does not accept a different project or operation reference',()=>{
 assert.ok(migrationStatusProblem([{...success,target_url:'https://console.cloud.google.com/sql/instances/ptonboard-mysql/operations?project=other'}]));
 assert.ok(migrationStatusProblem([{...success,target_url:'https://example.test/'}]));
});
test('does not accept a different status writer or context',()=>{
 assert.ok(migrationStatusProblem([{...success,creator:{login:'other'}}]));assert.ok(migrationStatusProblem([{...success,context:'other'}]));
});
test('a later failure supersedes an older success',()=>assert.ok(migrationStatusProblem([success,{...success,id:8,state:'failure'}])));
test('fails closed on invalid metadata or absent credentials',async()=>{
 assert.ok(migrationStatusProblem({}));await assert.rejects(waitForMigration({}),/statuses-read/);
});
test('waits for migration without granting a promotion on pending metadata',async()=>{
 let calls=0,waits=0;
 await waitForMigration({token:'synthetic-only',fetcher:async()=>({ok:true,json:async()=>[{...success,state:++calls===1?'pending':'success'}]}),pause:async()=>{waits++;}});
 assert.equal(calls,2);assert.equal(waits,1);
});
test('frontend stages before checking backend and migration, then promotes',()=>{
 const source=fs.readFileSync(new URL('../.github/workflows/deploy-frontend.yml',import.meta.url),'utf8');
 const stage=source.indexOf('--no-traffic'),backend=source.indexOf('node scripts/check-scoped-termination-release.mjs frontend'),migration=source.indexOf('node scripts/check-bulk-scheduler-migration.mjs'),promote=source.indexOf('--to-revisions="${CANDIDATE_REVISION}=100"');
 assert.ok(stage>=0&&stage<backend&&backend<migration&&migration<promote);assert.match(source,/statuses: read/);
});
