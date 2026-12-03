import {it} from 'node:test';
import assert from 'node:assert/strict';
import {requiredNightReleaseCases,verifyNightReleaseMysqlCoverage} from './check-plan-approval-mysql-ci.mjs';
const fixture=()=>({success:true,numPendingTests:0,numTodoTests:0,numTotalTests:8,numPassedTests:8,testResults:Object.entries(requiredNightReleaseCases).map(([name,titles])=>({name:'/synthetic/'+name,assertionResults:titles.map(title=>({title,status:'passed'}))}))});
it('accepts all eight required billing and approval cases',()=>{
  assert.deepEqual(verifyNightReleaseMysqlCoverage(fixture()),{nightReleaseMysql8Passed:8,requiredNativeCasesPassed:8,skipped:0});
});
it('permits added passing coverage without changing the completeness contract',()=>{
  const report=fixture();report.numTotalTests++;report.numPassedTests++;report.testResults[1].assertionResults.push({title:'Additional regression',status:'passed'});
  assert.equal(verifyNightReleaseMysqlCoverage(report).nightReleaseMysql8Passed,9);
});
it('rejects a missing required case even when an extra passing case keeps the total at eight',()=>{
  const report=fixture();report.testResults[1].assertionResults.pop();report.testResults[1].assertionResults.push({title:'Unrelated replacement',status:'passed'});
  assert.throws(()=>verifyNightReleaseMysqlCoverage(report),/Required native case missing/);
});
it('rejects a skipped case even if summary counters incorrectly claim success',()=>{
  const report=fixture();report.testResults[0].assertionResults[0].status='pending';assert.throws(()=>verifyNightReleaseMysqlCoverage(report),/Every native case must pass/);
});
it('rejects skipped or deferred summary results',()=>{
  for(const key of ['numPendingTests','numTodoTests']){const report=fixture();report[key]=1;assert.throws(()=>verifyNightReleaseMysqlCoverage(report));}
});
it('rejects failed runs and missing native suites',()=>{
  const failed=fixture();failed.success=false;assert.throws(()=>verifyNightReleaseMysqlCoverage(failed));
  const missing=fixture();missing.testResults.pop();assert.throws(()=>verifyNightReleaseMysqlCoverage(missing),/Required native suite missing/);
});
