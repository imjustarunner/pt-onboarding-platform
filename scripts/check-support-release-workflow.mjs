import fs from 'node:fs';
import assert from 'node:assert/strict';
import YAML from '../backend/node_modules/yaml/dist/index.js';

const workflow=YAML.parse(fs.readFileSync(new URL('../.github/workflows/people-followup.yml',import.meta.url),'utf8'));
const stepKeys=new Set(['id','if','name','uses','run','working-directory','shell','with','env','continue-on-error','timeout-minutes']);
let steps=0;
for(const job of Object.values(workflow.jobs)){
  assert.ok(!/\$\{\{\s*job\.services\b/.test(JSON.stringify(job.env||{})),'Service outputs belong in step environment, not job environment');
  for(const step of job.steps||[]){
    if(Object.hasOwn(step,'env'))assert.ok(step.env&&typeof step.env==='object'&&!Array.isArray(step.env),'Step environment must be a nested map');
    for(const key of Object.keys(step))assert.ok(stepKeys.has(key),'Unsupported workflow step key: '+key);
    steps++;
  }
}
console.log(JSON.stringify({supportReleaseWorkflowStructureValidated:true,steps,parser:'existing locked backend yaml; standalone Node'}));
