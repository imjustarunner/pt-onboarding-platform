import assert from 'node:assert/strict';

export const requiredNightReleaseCases={
  'billingWorkItems.mysql.test.js':[
    'MySQL work queue and immutable follow-up claims retain source records and exact tenant/encounter links'
  ],
  'treatmentPlanApproval.mysql.test.js':[
    'retains each provider’s approved plan when the pending cleanup migration is first applied',
    'activates the approved draft and supersedes only the same provider’s prior plans, leaving the second provider active',
    'advances defaults referencing a revised plan while preserving earlier assignment periods and the other provider’s default',
    'keeps existing plans active when current content has not received both required approvals',
    'rolls back already executed supersession if activating the new plan fails',
    'rejects a changed plan without superseding historical plans or replacing its pending draft',
    'preserves the plan diagnosis snapshot and lets a newer eligible assessment change the chart primary'
  ]
};

export function verifyNightReleaseMysqlCoverage(report){
  assert.equal(report.success,true,'Native release tests must succeed');
  assert.equal(report.numPendingTests,0,'Native cases cannot be skipped');
  assert.equal(report.numTodoTests||0,0,'Native cases cannot be deferred');
  assert.equal(report.numPassedTests,report.numTotalTests,'Every executed case must pass');
  let requiredCases=0;
  for(const [name,titles]of Object.entries(requiredNightReleaseCases)){
    const suite=report.testResults.find(s=>s.name.endsWith('/'+name));
    assert.ok(suite,'Required native suite missing: '+name);
    assert.ok(suite.assertionResults.every(t=>t.status==='passed'),'Every native case must pass: '+name);
    for(const title of titles){
      assert.ok(suite.assertionResults.some(t=>t.title===title&&t.status==='passed'),'Required native case missing: '+title);
      requiredCases++;
    }
  }
  return {nightReleaseMysql8Passed:report.numPassedTests,requiredNativeCasesPassed:requiredCases,skipped:0};
}
