import {recordHireAgreementEvidence,signedAgreementChoices,readAgreementEvidence} from '../services/hireAgreementEvidence.service.js';
const context=req=>({actorUserId:req.user.id,agencyId:Number(req.query.agencyId||req.body?.agencyId),userId:Number(req.params.userId),companyId:req.plotlineCompanyId});
export async function agreementEvidenceOptions(req,res,next){try{res.set('Cache-Control','no-store').json(await signedAgreementChoices(context(req)));}catch(e){next(e);}}
export async function agreementEvidence(req,res,next){try{res.json(await recordHireAgreementEvidence({...context(req),file:req.file,reviewed:req.body?.reviewed===true||req.body?.reviewed==='true',signedDate:req.body?.signedDate,note:req.body?.note,signedDocumentId:req.body?.signedDocumentId}));}catch(e){next(e);}}

export async function viewAgreementEvidence(req,res,next){try{const bytes=await readAgreementEvidence({...context(req),documentId:Number(req.params.documentId)});res.set({'Content-Type':'application/pdf','Content-Disposition':'inline','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'"}).send(bytes);}catch(e){next(e);}}
