import {isSecureReferralPath} from './secureReferrals.js';
export const PUBLIC_CARE_SLUGS=Object.freeze(['itsco','nlu','tisi','rise','mh4kidz','kimi']);
export const careEntryPath=(slug,mode='enroll')=>`/p/${encodeURIComponent(slug)}/${mode==='referral'?'make-a-referral':'enroll'}`;
export const NLU_BRIDGE_ENROLLMENT_PATH = '/join/nlu/learning?program=bridge';
export const isNluBridgeProgram = slug => /^(tplust|therapy-plus-tutoring|therapy-tutoring)$/i.test(String(slug || ''));
export function safeCareEnrollmentPath(path) {
  if (path === NLU_BRIDGE_ENROLLMENT_PATH) return path;
  return typeof path === 'string' && /^\/join\/[a-z0-9-]+\/(counseling|tutoring|learning|coaching|consulting|evaluation)$/.test(path) ? path : '';
}
export function referralPrivacyPath(path){return isSecureReferralPath(path)||/^\/(?:p\/[^/]+\/)?(?:make-a-referral|referral)(?:\/|$)/.test(path)||/\/admin\/website-referrals(?:\/|$)/.test(path);}
