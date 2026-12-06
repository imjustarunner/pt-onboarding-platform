// Reuse an opaque request identity for the exact recovered draft in this tab.
// Store only an opaque UUID and a digest, never message text or recipients.
// This is a submission fence, not an instruction to retry a transport.
const memory = new Map();
const definite = new Set(['RECIPIENT_AVAILABILITY_CHOICE_REQUIRED','SUPPORT_EMAIL_STALE_THREAD','SMS_NOT_SUBMITTED','SMS_PROVIDER_REJECTED','CONVERSA_SEND_NOT_SUBMITTED']);
const stable = value => Array.isArray(value) ? value.map(v=>v===undefined?null:stable(v)) : value && typeof value==='object' ? Object.fromEntries(Object.keys(value).sort().filter(k=>value[k]!==undefined).map(k=>[k,stable(value[k])])) : value;
export async function beginConversaSubmission({ actorId, scope, payload }, { crypto = globalThis.crypto, storage = null } = {}) {
  if (!Number.isSafeInteger(Number(actorId)) || Number(actorId)<=0) return null;
  if (!crypto?.subtle || !crypto?.randomUUID) throw new Error('Secure send protection is unavailable. Reopen this composer in a supported secure browser.');
  if (!storage) { try { storage=globalThis.sessionStorage; } catch { /* memory fallback */ } }
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(stable([Number(actorId),scope,payload]))));
  const key=`conversa:submission:v1:${Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')}`;
  const read=()=>{try{return storage?.getItem(key)||memory.get(key);}catch{return memory.get(key);}};
  let id=read();
  const recovered = Boolean(id);
  if (!id) { id=crypto.randomUUID(); memory.set(key,id); try{storage?.setItem(key,id);}catch{/* same-page fallback */} }
  const complete=()=>{if(memory.get(key)===id)memory.delete(key);try{if(storage?.getItem(key)===id)storage.removeItem(key);}catch{/* already cleared in memory */}};
  const failure=e=>{const code=e?.response?.data?.error?.code;
    if(['SMS_ACCEPTANCE_RECORDING_PENDING','SMS_DELIVERY_REVIEW_REQUIRED'].includes(code))return e.response.data.error.message;
    if(definite.has(code)) {complete();return null;}
    if(code==='CONVERSA_SEND_ALREADY_RECORDED')return 'This submission was already recorded. Check the conversation or scheduled messages before discarding this draft. It was not sent again.';
    if(code==='CONVERSA_INTENT_CONFLICT')return 'This submission no longer matches its sending context. Review its original history before sending again.';
    return 'Submission needs review. Check its conversation or scheduled history before sending again. Your draft has been retained.';
  };
  return {payload:{...payload,conversaIntentId:id},recovered,complete,failure};
}
