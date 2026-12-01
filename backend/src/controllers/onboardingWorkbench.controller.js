import {onboardingWorkbench,onboardingCollection,createOnboardingCollection,saveStandardPacket,onboardingTrainingPreview,candidateOnboardingReadiness} from '../services/onboardingWorkbench.service.js';
import {saveOnboardingTrainingReview} from '../services/onboardingTrainingReview.service.js';
import {authorize} from '../services/hiringSetupLibrary.service.js';
const input=req=>({...req.body,actorUserId:req.user.id,agencyId:Number(req.query.agencyId||req.body?.agencyId),companyId:req.plotlineCompanyId||req.plotlineHiringAgencyId||null,packageId:req.params.packageId==null?null:Number(req.params.packageId)});
export async function getWorkbench(req,res,next){try{res.set('Cache-Control','no-store').json(await onboardingWorkbench(input(req)));}catch(e){next(e);}}
export async function getCollection(req,res,next){try{res.set('Cache-Control','no-store').json(await onboardingCollection(input(req)));}catch(e){next(e);}}
export async function createCollection(req,res,next){try{res.status(201).json(await createOnboardingCollection(input(req)));}catch(e){next(e);}}
export async function putStandards(req,res,next){try{res.json(await saveStandardPacket(input(req)));}catch(e){next(e);}}
export async function postTrainingReview(req,res,next){try{const value=input(req);await authorize(value,{});res.json(await saveOnboardingTrainingReview({...value,approved:req.body?.approved===true,reviewed:req.body?.reviewed===true}));}catch(e){next(e);}}

export async function getTrainingPreview(req,res,next){try{res.set('Cache-Control','no-store').json(await onboardingTrainingPreview({...input(req),key:String(req.query.key||'')}));}catch(e){next(e);}}

export async function getCandidateReadiness(req,res,next){try{res.set('Cache-Control','no-store').json(await candidateOnboardingReadiness({...input(req),userId:Number(req.params.userId)}));}catch(e){next(e);}}
