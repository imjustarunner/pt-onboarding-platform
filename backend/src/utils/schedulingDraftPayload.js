const authorityFields=new Set(['previewToken','continuationToken','confirm','confirmed','acknowledgeSameDay','acknowledgeSameDayServices']);

// A saved review is data, never a reusable scheduling approval or capability.
export function schedulingDraftPayload(value){
 if(Array.isArray(value))return value.map(schedulingDraftPayload);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value)
  .filter(([key])=>!authorityFields.has(key)).map(([key,child])=>[key,schedulingDraftPayload(child)]));
 return value;
}
