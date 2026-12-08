import { createHash } from 'node:crypto';
const hash=value=>createHash('sha256').update(value).digest('hex');
export const reviewedIntakeRoot='58aea6c2f6ed7f777d7fd91f880037dabe425479275405a8d1c844870770953c';
export const reviewedIntakeRequest={requester:'Michael Mendez',request:'December 7 reviewed Bring Up to Date diagnosis corrections',worklistRoot:reviewedIntakeRoot};

export function isReviewedIntake({agencyId,clientId,draftId,source,proof},root=reviewedIntakeRoot) {
  if (![agencyId,clientId,draftId].every(n=>Number.isSafeInteger(n) && n>0) || !['confirmed','suggested'].includes(source) ||
      !Array.isArray(proof) || proof.length>16 || proof.some(v=>typeof v!=='string' || !/^[a-f0-9]{64}$/.test(v))) return false;
  const leaf=hash(`record:${agencyId}:${clientId}:intake_${source}:${draftId}`);
  return proof.reduce((current,sibling)=>hash('pair:'+ [current,sibling].sort().join(':')),leaf) === root;
}
