import { isNluTutoringQaAgency } from './nluTutoringQaPolicy.js';

export const onboardingProfileKeys = ['tutoring', 'clinical', 'testing'];

export function supportsHireServiceProfiles(agency) {
  return ['nlu', 'nextlevelup', 'nextleveluplcc', 'next-level-up'].includes(String(agency?.slug || '').toLowerCase())
    || isNluTutoringQaAgency(agency);
}

export function normalizeHireServiceProfiles(value) {
  if (!Array.isArray(value) || value.some(key => !onboardingProfileKeys.includes(key))) {
    throw Object.assign(new Error('Choose tutoring, clinical or testing profile sections.'), { status: 400 });
  }
  return onboardingProfileKeys.filter(key => value.includes(key));
}
