import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const out=path.dirname(fileURLToPath(import.meta.url));
const repo=process.env.GITHUB_WORKSPACE;
const require=createRequire(path.join(repo,'backend/package.json'));
const mysql=require('mysql2/promise');
const {normalizeRenewalPolicy}=await import(path.join(repo,'backend/src/services/treatmentPlanRenewal.service.js'));
const {default: importedPolicyPool}=await import(path.join(repo,'backend/src/config/database.js'));
const {NON_CLIENT_INTAKE_FORM_TYPES}=await import(path.join(repo,'backend/src/utils/officeIntakeLink.js'));
const receipt=JSON.parse(fs.readFileSync(path.join(out,'release-receipt.json')));
let db;
try {
  db=await mysql.createConnection({host:'127.0.0.1',port:15306,user:process.env.DB_USER,password:process.env.DB_PASSWORD,database:'onboarding_stage',multipleStatements:false,connectTimeout:15000});
  const query=(sql,values=[])=>db.query({sql,values,timeout:12000});
  await query('SET SESSION TRANSACTION READ ONLY');
  await query('START TRANSACTION READ ONLY');
  const [[identity]]=await query('SELECT CURRENT_USER() AS identity');
  const slugs=['itsco','nlu','nextlevelup','nextleveluplcc','next-level-up','tisi','inner-strength','innerstrength','theinnerstrengthinstitute'];
  const [agencies]=await query(`SELECT id,name,slug,organization_type,treatment_plan_max_age_days,JSON_EXTRACT(feature_flags,'$.treatmentPlanRenewal.requireApprovedPlanForNotes') AS explicit_policy FROM agencies WHERE LOWER(slug) IN (${slugs.map(()=>'?')})`,slugs);
  const policies=agencies.map(a=>{
    let saved=a.explicit_policy;
    if(typeof saved==='string')try{saved=JSON.parse(saved);}catch{}
    const flag=typeof saved==='boolean'?{requireApprovedPlanForNotes:saved}:{};
    const actual=normalizeRenewalPolicy({...a,feature_flags:{treatmentPlanRenewal:flag}});
    return {agencyId:a.id,name:a.name,slug:a.slug,explicitSavedPolicy:typeof saved==='boolean'?saved:null,requireApprovedPlanForNotes:actual.requireApprovedPlanForNotes,acknowledgmentEnabled:actual.requireApprovedPlanForNotes===false};
  });
  assert.ok(policies.some(a=>a.slug==='itsco'),'ITSCO policy missing');
  assert.ok(policies.some(a=>['nlu','nextlevelup','nextleveluplcc','next-level-up'].includes(a.slug)),'NLU policy missing');
  assert.ok(policies.some(a=>['tisi','inner-strength','innerstrength','theinnerstrengthinstitute'].includes(a.slug)),'Inner Strength policy missing');
  const [schools]=await query("SELECT id,name FROM agencies WHERE LOWER(organization_type)='school' AND LOWER(name) LIKE ? ORDER BY id LIMIT 10",['%mcauliffe%']);
  const report=[];
  for(const school of schools){
    const [affiliations]=await query(`SELECT DISTINCT agency_id FROM agency_schools WHERE school_organization_id=? AND is_active=1 UNION SELECT DISTINCT agency_id FROM organization_affiliations WHERE organization_id=? AND is_active=1`,[school.id,school.id]);
    for(const affiliation of affiliations){
      if(!policies.some(a=>Number(a.agencyId)===Number(affiliation.agency_id)))continue;
      const excluded=[...NON_CLIENT_INTAKE_FORM_TYPES];
      const [[counts]]=await query(`SELECT COUNT(*) AS unfinishedDrafts,
        COALESCE(SUM((NULLIF(s.session_token,'') IS NOT NULL) AND (s.draft_expires_at IS NULL OR s.draft_expires_at>NOW())),0) AS resumableDrafts,
        COALESCE(SUM(s.draft_expires_at IS NOT NULL AND s.draft_expires_at<=NOW()),0) AS expiredAccessDrafts
        FROM intake_submissions s INNER JOIN intake_links il ON il.id=s.intake_link_id
        WHERE LOWER(COALESCE(s.status,'')) IN ('started','consented') AND s.submitted_at IS NULL
        AND LOWER(COALESCE(il.form_type,'intake')) NOT IN (${excluded.map(()=>'?')})
        AND (LOWER(COALESCE(il.scope_type,'')) IN ('school','program') OR COALESCE(il.inherits_school_master,0)=1 OR COALESCE(il.is_school_master,0)=1 OR s.school_organization_id IS NOT NULL)
        AND (CASE WHEN il.scope_type='agency' THEN il.organization_id ELSE COALESCE(
          CASE WHEN il.scope_type='school' THEN (SELECT af.agency_id FROM agency_schools af WHERE af.school_organization_id=il.organization_id AND af.is_active=1 ORDER BY af.updated_at DESC,af.id DESC LIMIT 1) END,
          (SELECT oa.agency_id FROM organization_affiliations oa WHERE oa.organization_id=il.organization_id AND oa.is_active=1 ORDER BY oa.updated_at DESC,oa.id DESC LIMIT 1)) END)=?
        AND COALESCE(s.school_organization_id,CASE WHEN il.scope_type IN ('school','program') THEN il.organization_id ELSE NULL END)=?`,[...excluded,affiliation.agency_id,school.id]);
      report.push({schoolName:school.name,schoolOrganizationId:school.id,agencyId:affiliation.agency_id,...Object.fromEntries(Object.entries(counts).map(([k,v])=>[k,Number(v)]))});
    }
  }
  await query('ROLLBACK');
  const proof={at:new Date().toISOString(),applicationCommit:receipt.candidateCommit,executionIdentity:'github-deployer@ptonboard-dev.iam.gserviceaccount.com',automationActor:'release-coordinator-readonly-school-intake-20261203',approvedBy:'Owner standing release authorization and supplied McAuliffe verification request',databaseIdentitySha256:crypto.createHash('sha256').update(identity.identity).digest('hex'),readOnlyTransaction:true,recordsWritten:0,policies,schoolAggregateReport:report,schoolMatches:schools.length,scope:'Agency setting fields and named school aggregate counts only; no decrypted answers, family identities, tokens or document contents read',specificFamilyDraftVerified:false,authenticatedBrowserVerified:false,emailsSent:0,applicationIdentityAssumed:false};
  fs.writeFileSync(path.join(out,'scoped-configuration-verification.json'),JSON.stringify(proof,null,2)+'\n');
  console.log(JSON.stringify({scopedReadOnlyVerificationComplete:true,policies:policies.map(a=>({name:a.name,acknowledgmentEnabled:a.acknowledgmentEnabled,explicitSavedPolicy:a.explicitSavedPolicy})),schoolAggregateReport:report,specificFamilyDraftVerified:false,recordsWritten:0}));
} finally {await Promise.all([db?.end(),importedPolicyPool.end()]);}
