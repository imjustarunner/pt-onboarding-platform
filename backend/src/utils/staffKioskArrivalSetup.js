import {validateSmsRegistration} from './smsCompliancePolicy.js';
export function staffKioskArrivalSetup({programs=[],choices={},activation=[],phone,paused=false,needsReview=false,emailChoice=null}){
 const approved=programs.some(p=>p.registration?.provider!=='notifyre'&&p.registration?.purposes?.includes('workforce')&&validateSmsRegistration(p.registration).length===0);
 const selected=choices?.kioskArrivals===true&&!paused;
 const enrolled=activation.some(a=>a.purpose==='workforce'&&a.status==='active');
 const blockers=[...(!phone?['Add your personal mobile number.']:[]),...(!selected?['Choose Yes for client arrival texts and save your choices.']:[]),...(!approved?['This agency’s staff texting program needs approval or sender setup.']:[]),...(!enrolled||needsReview?['Complete or review your signed staff texting enrollment.']:[])];
 return {inApp:'Automatic for your authorized office appointments.',email:emailChoice===true?'Email fallback selected.':emailChoice===false?'App only; arrival email is off.':'Choose whether to receive arrival email.',textEnrollmentReady:blockers.length===0,blockers,notice:'An active client texting number alone does not enable employee arrival texts. Your notification settings and carrier opt-outs also apply.'};
}
