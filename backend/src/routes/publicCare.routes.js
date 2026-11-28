import express from 'express';
import {authenticateRequired as authenticate} from '../middleware/auth.middleware.js';
import {publicAgencySupportTicketLimiter} from '../middleware/rateLimiter.middleware.js';
import {getPublicCareConfig,submitPublicCareReferral,readPublicCareReferral} from '../services/publicCareReferral.service.js';
const router=express.Router();
// Mounted before the app-wide parser so malformed/oversized referral bodies do
// not reach generic error logging (which can include body-parser's raw body).
export const publicCareBodyParser=[(req,res,next)=>{
 if(req.method==='POST'&&!req.is('application/json'))return res.status(415).set('Cache-Control','private, no-store').json({error:{message:'Send the referral using the website form.'}});
 next();
},express.json({limit:'24kb'}),(error,_req,res,next)=>{
 if(!error)return next();
 res.set('Cache-Control','private, no-store').set('Referrer-Policy','no-referrer');
 res.status(error.type==='entity.too.large'?413:400).json({error:{message:'The referral request could not be read. Check the form and try again.'}});
}];
router.use((_req,res,next)=>{res.set('Cache-Control','private, no-store');res.set('Referrer-Policy','no-referrer');next();});
function respond(handler){return async(req,res)=>{try{await handler(req,res);}catch(error){const safe=error.safe===true;res.status(safe?error.status||400:503).json({error:{message:safe?error.message:'We could not complete this referral request. Please try again or use the agency contact options.'}});}};}
router.get('/:agencySlug',respond(async(req,res)=>res.json(await getPublicCareConfig(req.params.agencySlug,req))));
router.post('/:agencySlug/referrals',publicAgencySupportTicketLimiter,respond(async(req,res)=>res.status(201).json(await submitPublicCareReferral(req.params.agencySlug,req.body||{},req))));
router.get('/:agencySlug/referrals/:id',authenticate,respond(async(req,res)=>res.json(await readPublicCareReferral(req.params.agencySlug,req.params.id,req.user.id))));
export default router;
