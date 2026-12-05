// Validate the existing release workflow before collecting the UI gate. This
// also keeps the standard main validation workflows triggered for a CI repair.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import YAML from '../backend/node_modules/yaml/dist/index.js';
const workflow=YAML.parse(fs.readFileSync(new URL('../.github/workflows/people-followup.yml',import.meta.url),'utf8'));
const stepKeys=new Set(['id','if','name','uses','run','working-directory','shell','with','env','continue-on-error','timeout-minutes']);
for(const job of Object.values(workflow.jobs)){
  assert.ok(!/\$\{\{\s*job\.services\b/.test(JSON.stringify(job.env||{})),'Service outputs belong in step environment, not job environment');
  for(const step of job.steps||[]){
    if(Object.hasOwn(step,'env'))assert.ok(step.env&&typeof step.env==='object'&&!Array.isArray(step.env),'Step environment must be a nested map');
    for(const key of Object.keys(step))assert.ok(stepKeys.has(key),'Unsupported workflow step key: '+key);
  }
}
import base from './vitest.meeting-pdf-timezone-release.config.js';
export default {...base,test:{...base.test,testTimeout:30000,hookTimeout:60000,include:["src/components/schedule/__tests__/NluOvernightBooking.test.js", "src/components/schedule/__tests__/meetingTimeEntry.test.js", "src/components/schedule/__tests__/virtualSessionBooking.test.js","src/components/admin/__tests__/UserOverviewTab.platformSupport.test.js", "src/components/schedule/__tests__/scheduleLoading.test.js", "src/components/schedule/__tests__/scheduleOverlap.test.js", "src/components/schedule/__tests__/scheduleBlocks.test.js", "src/components/schedule/__tests__/scheduleNluScope.test.js", "src/components/schedule/__tests__/scheduleSettingsPrivacy.test.js", "src/components/schedule/__tests__/officeSessionBookingFlow.test.js", "src/components/schedule/__tests__/scheduleColorSettings.test.js"]}};
