import express from 'express';
import {publicIntakeLimiter} from '../middleware/rateLimiter.middleware.js';
import {transitionTextContext,confirmTransitionTexts} from '../services/portalTransitionTexts.service.js';
import {escapePortalHtml as e} from '../services/portalEmailBranding.service.js';

export function transitionTextsPage(context,path,{saved=false,review=false}={}) {
  const content=saved || context.link.consent_at
    ? `<h1>Your text consent is saved</h1><p>Your agreement covers appointment reminders and provider texting for your authorized family profiles in this campaign.</p>${review?'<p>A confirmation needs care-team review. Contact support if it does not arrive.</p>':''}<p>You can change each text service in your portal or by replying with the commands below. Reopening this link will not change those choices.</p>`
    : `<h1>Choose appointment and provider texts</h1><p>Enroll before setting your portal password. Your choice covers both text services and your current and future authorized dependents in this campaign.</p>
      <p>Appointment reminders: <strong>${e(context.programs.reminders.phone_number)}</strong><br>Provider texting: <strong>${e(context.programs.care.phone_number)}</strong></p>
      ${context.phone?`<form method="post" action="${e(path)}"><input type="hidden" name="version" value="${e(context.version)}"><input type="hidden" name="revision" value="${e(context.revision)}">
        <p>Confirm the phone ending <strong>${e(context.phone.slice(-4))}</strong>.</p><p>${e(context.disclosure)}</p>
        <button name="confirm" value="yes" type="submit">I agree — activate both text services</button></form>`
        :`<p>We do not have a usable phone number saved for your account. You can enroll from your own phone by sending <strong>START</strong> to ${e(context.programs.reminders.phone_number)}. Contact your care team to link that phone to your family account.</p>`}
      <p class="fine">Opening this page does not enroll you. Email preferences remain unchanged. If the saved phone is not yours, contact your care team before continuing.</p>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Choose your texts · AuricWell</title>
    <style>body{margin:0;background:#f3f6fb;color:#243c57;font:16px/1.65 system-ui,sans-serif}main{max-width:640px;margin:36px auto;padding:30px;background:#fff;border:1px solid #dce4ef;border-radius:16px;box-sizing:border-box}h1{font-size:28px;line-height:1.25;color:#163e70}header{font-weight:700;font-size:22px;color:#163e70}header img{vertical-align:middle;margin-right:10px}button{font:700 16px/1.5 system-ui;background:#163e70;color:white;border:0;border-radius:9px;padding:14px 20px;cursor:pointer}button:focus-visible,a:focus-visible{outline:3px solid #d7a52c;outline-offset:4px}a{color:#163e70;overflow-wrap:anywhere}.fine,footer{font-size:13px;color:#52677d}footer{border-top:1px solid #dce4ef;margin-top:26px;padding-top:18px}@media(max-width:680px){main{margin:12px;padding:22px}}</style></head>
    <body><main><header><img src="https://auricwell.com/auricwell/mark.png" width="32" height="32" alt="">AuricWell</header><p>${e(context.link.agency_name)}</p>${content}
    <footer><p>NOREMIND stops appointment reminders. NOPROVIDER stops provider texts. STOP stops all texts; HELP requests help. Replies to appointment reminders go to the support team.</p>
      <p>Ordinary SMS is not a secure clinical messaging channel. Use the portal for sensitive information.</p><p><a href="${e(context.programs.reminders.registration.termsUrl)}">SMS terms</a> · <a href="${e(context.programs.reminders.registration.privacyUrl)}">Privacy</a> · <a href="https://auricwell.com">Visit AuricWell</a></p></footer></main></body></html>`;
}
const router=express.Router();
router.use(publicIntakeLimiter);
// Hide the capability path while preserving Origin on the browser's same-origin POST.
router.use((req,res,next)=>{res.set({'Cache-Control':'private, no-store','Referrer-Policy':'strict-origin','X-Robots-Tag':'noindex, nofollow','X-Frame-Options':'DENY',
  'Content-Security-Policy':"default-src 'none'; img-src https://auricwell.com; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"});next();});
const errorPage=(res,error)=>res.status(error.status||503).type('html').send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Text enrollment · AuricWell</title><body><main><h1>Text enrollment</h1><p>${e(error.status?error.message:'Enrollment is temporarily unavailable. Please try again or contact your care team.')}</p><a href="https://auricwell.com">Visit AuricWell</a></main></body></html>`);
router.get('/:token',async(req,res)=>{try {res.type('html').send(transitionTextsPage(await transitionTextContext(req.params.token),`${req.baseUrl}/${req.params.token}`));}catch(error){errorPage(res,error);}});
router.post('/:token',express.urlencoded({extended:false,limit:'8kb'}),async(req,res)=>{
  try {
    if (req.get('origin') && req.get('origin')!=='https://auricwell.com') throw Object.assign(new Error('Open the private link in your email again before continuing.'),{status:403});
    const result=await confirmTransitionTexts({token:req.params.token,input:req.body});
    const context=await transitionTextContext(req.params.token);
    res.type('html').send(transitionTextsPage(context,`${req.baseUrl}/${req.params.token}`,{saved:true,
      review:Object.values(result?.outcomes||{}).some(outcome=>outcome.confirmation==='review')}));
  } catch(error) {errorPage(res,error);}
});
export default router;
