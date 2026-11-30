// Adapter for the application's EXISTING authorized server-side JSON generation wrapper.
// This module deliberately does not expose a route or initialize an API key.
// Wire only behind an authenticated tutor/agency permission check, a rate limit,
// and the existing AI/privacy policy. Send only word strings and dialect.
const error=(message,status=400)=>Object.assign(new Error(message),{status});
export function phonemeRequest(words,dialect='en-US'){
 if(!Array.isArray(words)||words.length<1||words.length>30||words.some(w=>typeof w!=='string'||!/^[A-Za-z]{1,60}$/.test(w)))throw error('Choose 1–30 English words using letters only.');
 if(!['en-US','en-GB'].includes(dialect))throw error('Choose a supported pronunciation variety.');
 return {words:[...new Set(words.map(w=>w.toLowerCase()))],dialect};
}
export const phonemeResponseSchema={type:'OBJECT',properties:{entries:{type:'ARRAY',items:{type:'OBJECT',properties:{word:{type:'STRING'},status:{type:'STRING',enum:['candidate','needs_review']},segments:{type:'ARRAY',items:{type:'STRING'}},phonemes:{type:'ARRAY',items:{type:'STRING'}},note:{type:'STRING'}},required:['word','status','segments','phonemes','note']}}},required:['entries']};
export function validatePhonemeResponse(request,raw){
 if(!raw||!Array.isArray(raw.entries)||raw.entries.length!==request.words.length)throw error('AI response was incomplete.',502);
 const found=new Map();
 for(const row of raw.entries){
  if(!row||!request.words.includes(row.word)||found.has(row.word)||!['candidate','needs_review'].includes(row.status)||!Array.isArray(row.segments)||!Array.isArray(row.phonemes)||row.segments.length>12||row.segments.length!==row.phonemes.length||row.segments.some(s=>typeof s!=='string'||!/^[a-z_]{1,12}$/i.test(s))||row.phonemes.some(p=>typeof p!=='string'||!p.trim()||p.length>24)||typeof row.note!=='string'||row.note.length>300)throw error('AI returned an invalid mapping.',502);
  if(row.status==='candidate'&&!row.segments.length)throw error('AI returned an empty mapping.',502);
  // Underscores denote a split spelling. Require the letters to account for the word.
  // For repeated or one-to-many spellings, return needs_review instead of inventing a tile.
  if(row.status==='candidate'&&[...row.segments.join('').replaceAll('_','').toLowerCase()].sort().join('')!==[...row.word].sort().join(''))throw error('AI returned a spelling inconsistent with the word.',502);
  found.set(row.word,{word:row.word,status:row.status,segments:row.status==='candidate'?row.segments:[],phonemes:row.status==='candidate'?row.phonemes:[],note:row.note,reviewed:false});
 }
 return request.words.map(w=>found.get(w));
}
export async function suggestPhonemeMappings({words,dialect,generateJson}){
 const request=phonemeRequest(words,dialect);
 if(typeof generateJson!=='function')throw error('An approved server-side AI provider is not configured.',503);
 const prompt=`You are drafting English phoneme-to-grapheme teaching candidates, not verified answer keys. Pronunciation variety: ${request.dialect}. For each word provide one written grapheme per phoneme, phonemes in IPA, and a short caveat if needed. Preserve digraphs and trigraphs, e.g. ship -> sh | i | p, light -> l | igh | t. Use a_e for a split spelling. Do not split based on letter count. If a pronunciation is ambiguous or a spelling represents multiple phonemes that cannot be shown correctly as one tile per sound, set status needs_review and return empty arrays. Never claim mastery or verified correctness. Return only structured JSON for these isolated words: ${JSON.stringify(request.words)}`;
 const raw=await generateJson({prompt,responseSchema:phonemeResponseSchema});
 return validatePhonemeResponse(request,raw);
}
