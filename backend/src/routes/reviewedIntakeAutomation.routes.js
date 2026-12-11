import express from 'express';
import rateLimit from 'express-rate-limit';
import { OAuth2Client } from 'google-auth-library';
import { reviewedIntakeRoot, reviewedIntakeLeaf, isReviewedIntake } from '../services/reviewedIntakeScope.service.js';
import { executeReviewedIntake, verifyReviewedIntake } from '../services/reviewedIntakeRepairExecution.service.js';

const verifier = new OAuth2Client();
const verifyIdentity = async (idToken, audience) => (await verifier.verifyIdToken({idToken,audience})).getPayload();
const modes = ['preview','validate','apply','verify'];
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const positive = value => Number.isSafeInteger(value) && value > 0;

// Owner-approved, temporary per-agency grants. Each grant is bound to the specific
// service-account subject, email and reviewed worklist. Payroll and mail tokens
// have distinct audiences and cannot authorize clinical imports.
function authorize(env, identity, agencyId, mode, leaf=null) {
  let grants;
  try { grants=JSON.parse(env.REVIEWED_INTAKE_AUTOMATION_GRANTS || '[]'); } catch { return false; }
  return identity?.email_verified === true && Number.isFinite(identity.exp) && identity.exp * 1000 > Date.now() && typeof identity.sub === 'string'
    && /^[0-9]+$/.test(identity.sub) && /^[^@\s]+@[^@\s]+\.gserviceaccount\.com$/.test(identity.email || '')
    && Array.isArray(grants) && grants.some(g => g?.agencyId === agencyId && g.subject === identity.sub
      && g.email === identity.email && g.root === reviewedIntakeRoot && Date.parse(g.expiresAt) > Date.now()
      && Array.isArray(g.leafHashes) && g.leafHashes.length>0 && g.leafHashes.every(digest)
      && (!leaf || g.leafHashes.includes(leaf)) && Array.isArray(g.operations) && g.operations.includes(mode));
}

export function reviewedIntakeAutomationRouter({env=process.env, identityVerifier=verifyIdentity,
  checkProof=isReviewedIntake, execute=executeReviewedIntake, verify=verifyReviewedIntake}={}) {
  const router=express.Router();
  router.use(rateLimit({windowMs:60000,max:60,standardHeaders:true,legacyHeaders:false}));
  router.post('/:mode',async(req,res)=>{
    res.set('Cache-Control','no-store');
    const audience=env.REVIEWED_INTAKE_AUTOMATION_AUDIENCE;
    if (env.REVIEWED_INTAKE_AUTOMATION_ENABLED !== 'true' || !modes.includes(req.params.mode)) return res.sendStatus(404);
    if (!req.is('application/json')) return res.sendStatus(415);
    if (!/^https:\/\/[^/?#]+\/api\/codex-assistant\/reviewed-intakes$/.test(audience || '')) return res.sendStatus(403);
    const token=req.get('Authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
    if (!token) return res.sendStatus(403);
    let identity;
    try { identity=await identityVerifier(token,audience); } catch { return res.sendStatus(403); }
    const {agencyId,records}=req.body || {};
    const mode=req.params.mode;
    if (!positive(agencyId) || !authorize(env,identity,agencyId,mode)) return res.sendStatus(403);
    if (!Array.isArray(records) || !records.length || records.length>25) return res.sendStatus(400);
    const seen=new Set();
    for (const record of records) {
      if (!positive(record?.clientId) || !positive(record?.draftId) ||
          (mode !== 'preview' && !digest(record.sourceHash))) return res.sendStatus(400);
      if (record.source != null && record.source !== 'confirmed') return res.sendStatus(403);
      if (seen.has(record.draftId)) return res.sendStatus(400);
      seen.add(record.draftId);
      const member={agencyId,clientId:record.clientId,draftId:record.draftId,source:'confirmed'};
      if (!authorize(env,identity,agencyId,mode,reviewedIntakeLeaf(member)) || !checkProof({...member,proof:record.reviewProof})) return res.sendStatus(403);
    }
    const actor={kind:'google_service_account',subject:identity.sub,email:identity.email,userId:null};
    const results=[];
    for (const record of records) {
      const {clientId,draftId,sourceHash}=record;
      const ref={clientId,draftId};
      if (!authorize(env,identity,agencyId,mode,reviewedIntakeLeaf({...ref,agencyId,source:'confirmed'}))) {
        results.push({...ref,disposition:'grant_expired'}); break;
      }
      const request={...ref,source:'confirmed',agencyId,actor,sourceHash,requestId:req.evidenceContext?.requestId,apply:mode==='apply'};
      try {
        const result=mode==='verify' ? await verify(request) : await execute(request);
        if (mode==='validate' && result.sourceHash!==sourceHash) {
          results.push({...ref,disposition:'source_changed'});continue;
        }
        // Protected references/counts only. The server computes replacements from its own snapshot.
        const {disposition,sourceHash:checkedHash,reason,auditId,evidenceId,requiresClinicalReview,removedPositions,downstream}=result;
        results.push({...ref,disposition,sourceHash:checkedHash,reason,auditId,evidenceId,requiresClinicalReview,removedCount:removedPositions?.length,downstream});
      } catch (error) {
        const disposition=error.status===409?'recheck_record':error.status===404?'record_unavailable':'verify_before_retry';
        results.push({...ref,disposition});
        if (disposition==='verify_before_retry') break;
      }
    }
    return res.json({mode,results});
  });
  return router;
}
export default reviewedIntakeAutomationRouter();
