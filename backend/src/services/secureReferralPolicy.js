import crypto from 'node:crypto';
export const SECURE_REFERRAL_SITES=Object.freeze({itsco:{name:'ITSCO',fax:'719-431-8895',path:'itscoreferrals'},nlu:{name:'Next Level Up',fax:'919-750-0350',path:'nlureferrals'},tisi:{name:'Inner Strength',fax:'719-302-2551',path:'innerstrengthreferrals'}});
export const REFERRAL_CONSENT_VERSION='2026-12-02';
export const referralFail=(message,status=400)=>Object.assign(new Error(message),{status,safe:true});
export const referralDigest=value=>crypto.createHash('sha256').update(value).digest();
export const referralUuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);
export const referralAad=row=>JSON.stringify({purpose:'secure_referral',id:row.id,agencyId:Number(row.agency_id),slug:row.website_slug});
export function referralText(input,key,max,required=false){const value=input[key];if(value!=null&&typeof value!=='string')throw referralFail('Check the referral fields.');const text=String(value||'').trim();if(text.length>max||required&&!text||/[\u0000-\u0008\u000b\u000c]/.test(text))throw referralFail('Complete required fields within the shown limits.');return text;}
export function validateSecureReferral(input){
 const answers={};for(const [key,max,required]of [['referrerName',150,true],['referrerOrganization',160,true],['referrerEmail',200,true],['referrerPhone',40,false],['personName',150,true],['contactEmail',254,true],['contactName',150,true],['service',40,true]])answers[key]=referralText(input,key,max,required);
 for(const key of ['referrerEmail','contactEmail'])if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(answers[key]))throw referralFail('Check both email addresses.');
 if(!['counseling','tutoring','learning','coaching','consulting','evaluation','not_sure'].includes(answers.service))throw referralFail('Choose a listed service.');
 if(!['request_signature','existing_roi'].includes(input.consentPath))throw referralFail('Choose whether a valid ROI is already available.');
 if(input.authorityAttested!==true||input.websiteTrap)throw referralFail('Confirm your authority and permission to make this referral request.');
 answers.consentPath=input.consentPath;answers.authorityAttested=true;
 if(input.consentPath==='request_signature'){
  if(input.roiPdf||input.briefRequest||input.dateOfBirth)throw referralFail('Before permission, provide only the contact and service fields shown. Do not include clinical details or records.');
 }else{
  answers.briefRequest=referralText(input,'briefRequest',1000);
  const encoded=referralText(input,'roiPdf',7*1024*1024,true);
  if(!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))throw referralFail('Upload a PDF copy of the existing ROI.');
  const bytes=Buffer.from(encoded,'base64');
  if(bytes.length>5*1024*1024||bytes.length<8||bytes.subarray(0,5).toString()!=='%PDF-'||bytes.toString('base64')!==encoded)throw referralFail('Upload a PDF no larger than 5 MB.');
  answers.roiPdf=encoded;answers.roiScan='pending';
 }
 return answers;
}
export function referralConsentText({agencyName,referrerName,referrerOrganization,expiresOn}){
 return `I authorize ${referrerName} at ${referrerOrganization} to send the referred client’s name, contact information, requested service and the brief referral request shown here to ${agencyName} through AuricWell for referral review and contact about services. This permission expires on ${expiresOn}, or when this referral is processed, whichever occurs first. I may revoke it before processing by contacting the receiving practice using its published contact information; revocation does not undo actions already taken in reliance on it. Information received may be redisclosed and may no longer be protected by HIPAA. Signing is voluntary and does not establish consent to treatment or grant the referrer access to the client’s medical record. Refusing does not affect the right to seek care through another intake method. Separate authorization is required for psychotherapy notes, substance-use-disorder records or other specially protected records.`;
}
