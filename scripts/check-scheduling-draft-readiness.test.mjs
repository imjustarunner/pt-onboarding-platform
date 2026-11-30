import test from 'node:test';
import assert from 'node:assert/strict';
import {draftReadinessProblem} from './check-scheduling-draft-readiness.mjs';
const valid={buildId:'tested',revision:'candidate',ready:true,schedulingDraftStorage:{migration:'1903_scheduling_work_drafts',tableReady:true,encryptionReady:true,ready:true}};
test('accepts the exact candidate with verified table and existing encryption',()=>assert.equal(draftReadinessProblem(valid,'tested','candidate'),null));
for(const [name,change]of[
 ['a different commit',{buildId:'old'}],['a different revision',{revision:'old'}],['an unloaded application',{ready:false}],
 ['missing draft metadata',{schedulingDraftStorage:undefined}],['a different migration',{schedulingDraftStorage:{...valid.schedulingDraftStorage,migration:'old'}}],
 ['missing encryption',{schedulingDraftStorage:{...valid.schedulingDraftStorage,encryptionReady:false}}],['an incompatible table',{schedulingDraftStorage:{...valid.schedulingDraftStorage,tableReady:false}}],
 ['inconsistent readiness',{schedulingDraftStorage:{...valid.schedulingDraftStorage,ready:false}}]
])test('blocks promotion for '+name,()=>assert.ok(draftReadinessProblem({...valid,...change},'tested','candidate')));
