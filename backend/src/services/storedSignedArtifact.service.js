import {createHash,timingSafeEqual} from 'node:crypto';

export class SignedArtifactStateError extends Error {
  constructor(status,code,message){super(message);this.status=status;this.code=code;}
}
export const isSignedArtifactStateError=error=>error instanceof SignedArtifactStateError;
const review=()=>new SignedArtifactStateError(409,'SIGNED_ARTIFACT_REVIEW_REQUIRED','The saved signed-file reference needs review. Contact the team that issued this document; the signature record has been preserved.');

// The caller must first authorize the saved signing task and signature record.
// This reads only that record's exact bucket key and verifies its recorded hash.
// It never rewrites a reference, generates a PDF, or supplies a signature.
export async function readStoredSignedArtifact(signedDoc,{readObjectBuffer,expectedSignerUserId}={}){
 const key=signedDoc?.signed_pdf_path,hash=signedDoc?.pdf_hash;
 if(Number(expectedSignerUserId)>0&&Number(signedDoc?.user_id)!==Number(expectedSignerUserId))throw review();
 if(typeof key!=='string'||key!==key.trim()||key.length>2048||!key.toLowerCase().endsWith('.pdf')
  ||/[\\:%\x00-\x1f\x7f]/.test(key)||key.startsWith('/')||key.split('/').length<2
  ||key.split('/').some(part=>!part||part==='.'||part==='..')
  ||typeof hash!=='string'||!/^[a-f0-9]{64}$/i.test(hash)
  ||!signedDoc.signed_at||!Number.isFinite(new Date(signedDoc.signed_at).getTime()))throw review();
 let buffer;
 try{buffer=await readObjectBuffer(key);}
 catch(error){
  if(Number(error?.code)===404||error?.code==='ENOENT')throw new SignedArtifactStateError(404,'SIGNED_ARTIFACT_UNAVAILABLE','The original signed file is unavailable. Contact the team that issued it to restore the original copy; the signature record has been preserved.');
  throw error;
 }
 if(!Buffer.isBuffer(buffer))throw Error('Signed artifact storage returned an invalid response.');
 if(buffer.subarray(0,5).toString()!=='%PDF-'||!timingSafeEqual(createHash('sha256').update(buffer).digest(),Buffer.from(hash,'hex')))
  throw new SignedArtifactStateError(409,'SIGNED_ARTIFACT_INTEGRITY_REVIEW_REQUIRED','The saved file could not be verified against its signed record. Contact the team that issued it; no signature or file has been changed.');
 return buffer;
}
