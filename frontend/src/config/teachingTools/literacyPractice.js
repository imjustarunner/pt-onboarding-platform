import { ids } from './catalog.js';
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const hostOnly=host=>{if(!host)fail('Only the tutor can prepare this lesson.',403);};
const text=(v,max,allowEmpty=false)=>{if(typeof v!=='string'||v.length>max||(!allowEmpty&&!v.trim()))fail('Enter text within the displayed limit.');return v.trim();};
const index=(v,max)=>{if(!Number.isInteger(v)||v<0||v>=max)fail('Choose an available position.');return v;};
function list(v,min,max,limit){if(!Array.isArray(v)||v.length<min||v.length>max)fail(`Enter ${min}–${max} items.`);return v.map(x=>text(x,limit));}
export const literacyTileIds=[ids.wordChain,ids.syllables,ids.morphology,ids.sentence];
export const literacyPanelIds=[ids.heart,ids.blending,ids.dictation,ids.decodable];
export const literacyIds=[...literacyTileIds,...literacyPanelIds];
const chainExample=[['sh','i','p'],['sh','o','p'],['ch','o','p'],['ch','i','p'],['ch','i','n']];
function makeChain(s,steps,i){const current=steps[i];const prev=steps[Math.max(0,i-1)];const source=i===0?[]:prev;let bank=[...current];for(const token of source){const needed=source.filter(t=>t===token).length;if(bank.filter(t=>t===token).length<needed)bank.push(token);}bank.reverse();const used=new Set();s.tiles=bank;s.slots=Array(current.length).fill(null).map((_,k)=>{if(i===0)return null;const idx=bank.findIndex((t,j)=>t===prev[k]&&!used.has(j));used.add(idx);return idx;});s.chainIndex=i;s.prompt=`Build “${s.chainWords?.[i]||current.join('')}”${i?' · Change one sound spelling':''}`;s.showPrompt=true;}
export function createLiteracyTool(base){
 const s={...base};switch(s.toolId){
 case ids.wordChain:s.chain=structuredClone(chainExample);s.chainWords=s.chain.map(row=>row.join(''));makeChain(s,s.chain,0);return s;
 case ids.syllables:return {...s,tiles:['set','sun','pic','nic','bas','ket'],slots:[null,null],prompt:'Build the word “sunset” from syllables',showPrompt:true};
 case ids.morphology:return {...s,tiles:['ness','un','help','ful','re','play','less'],slots:[null,null,null],prompt:'Build a word: un + help + ful',showPrompt:true};
 case ids.sentence:return {...s,tiles:['the','rain','We','in','play','.'],slots:Array(6).fill(null),prompt:'Put the words and punctuation in order',showPrompt:true};
 case ids.heart:return {...s,tokens:['s','ai','d'],marked:[],guide:[1],showGuide:false,prompt:'Mark the spelling you need to remember',word:'said'};
 case ids.blending:return {...s,tokens:['sh','i','p'],revealed:1,prompt:'Say each sound, then blend',showWord:false};
 case ids.dictation:return {...s,words:['rain','play','train','stay'],wordIndex:0,response:'',reveal:false,prompt:'Listen to your tutor and type the word'};
 case ids.decodable:return {...s,passage:'Jay and May play in the rain. They wait for the train. The rain stops. They play all day.',focus:-1,marked:[],prompt:'Read the passage. Highlight the long A spelling patterns.'};
 default:fail('Unknown literacy tool.');}
}
export function passageTokens(passage){return passage.match(/\S+\s*/g)||[];}
export function literacyAction(s,a,c,host){
 if(literacyTileIds.includes(s.toolId)){
  if(a==='chainSettings'&&s.toolId===ids.wordChain){hostOnly(host);if(!Array.isArray(c.steps)||c.steps.length<2||c.steps.length>30)fail('Enter 2–30 word steps.');const steps=c.steps.map(row=>list(row,1,12,12));if(steps.some((r,i)=>i&&(r.length!==steps[i-1].length||r.filter((v,k)=>v!==steps[i-1][k]).length!==1)))fail('Each step must change exactly one spelling tile, with the same number of sound positions. Review pronunciation separately.');const words=c.words===undefined?steps.map(r=>r.join('')):list(c.words,steps.length,steps.length,60);if(words.some(w=>!/^\p{L}+$/u.test(w)))fail('Use word labels containing letters only. For split spellings, provide the complete word.');s.chain=steps;s.chainWords=words;makeChain(s,steps,0);}
  else if(a==='chainStep'&&s.toolId===ids.wordChain){hostOnly(host);makeChain(s,s.chain,index(c.index,s.chain.length));}
  else if(a==='wordTiles'&&s.toolId!==ids.wordChain){hostOnly(host);s.tiles=list(c.tiles,1,20,32);if(!Number.isInteger(c.slotCount)||c.slotCount<1||c.slotCount>12)fail('Use 1–12 positions.');s.slots=Array(c.slotCount).fill(null);s.prompt=text(c.prompt,120,true);s.showPrompt=c.showPrompt===true;}
  else if(a==='placeWordTile'){const pos=index(c.slot,s.slots.length),tile=c.tile===null?null:index(c.tile,s.tiles.length);if(tile!==null){const from=s.slots.indexOf(tile);if(from===pos)return;if(from>=0)s.slots[from]=s.slots[pos];}s.slots[pos]=tile;}
  else fail('Unknown word activity action.');return;
 }
 if(s.toolId===ids.heart){
  if(a==='heartSettings'){hostOnly(host);const tokens=list(c.tokens,1,12,12);if(!Array.isArray(c.guide)||new Set(c.guide).size!==c.guide.length)fail('Choose irregular spelling positions.');s.tokens=tokens;s.word=text(c.word,60);s.guide=c.guide.map(i=>index(i,tokens.length));s.showGuide=c.showGuide===true;s.marked=[];}
  else if(a==='heartToggle'){const i=index(c.index,s.tokens.length);s.marked=s.marked.includes(i)?s.marked.filter(x=>x!==i):[...s.marked,i];}
  else if(a==='heartReveal'){hostOnly(host);s.showGuide=c.visible===true;}
  else fail('Unknown heart-word action.');
 }else if(s.toolId===ids.blending){
  if(a==='blendSettings'){hostOnly(host);s.tokens=list(c.tokens,1,12,12);s.revealed=1;s.showWord=c.showWord===true;}
  else if(a==='blendReveal'){if(!Number.isInteger(c.count)||c.count<0||c.count>s.tokens.length)fail('Choose a sound position.');s.revealed=c.count;}
  else fail('Unknown blending action.');
 }else if(s.toolId===ids.dictation){
  if(a==='dictationSettings'){hostOnly(host);s.words=list(c.words,1,100,60);s.wordIndex=0;s.response='';s.reveal=false;}
  else if(a==='dictationStep'){hostOnly(host);s.wordIndex=index(c.index,s.words.length);s.response='';s.reveal=false;}
  else if(a==='dictationWrite'){s.response=text(c.response,240,true);}
  else if(a==='dictationReveal'){hostOnly(host);s.reveal=c.visible===true;}
  else fail('Unknown dictation action.');
 }else if(s.toolId===ids.decodable){
  if(a==='passageSettings'){hostOnly(host);const passage=text(c.passage,1800);if(passageTokens(passage).length>250)fail('Use up to 250 words.');s.passage=passage;s.prompt=text(c.prompt,160,true);s.marked=[];s.focus=-1;}
  else if(a==='passageMark'){const i=index(c.index,passageTokens(s.passage).length);s.marked=s.marked.includes(i)?s.marked.filter(k=>k!==i):[...s.marked,i];}
  else if(a==='passageFocus'){hostOnly(host);s.focus=c.index===-1?-1:index(c.index,passageTokens(s.passage).length);}
  else fail('Unknown passage action.');
 }else fail('Unknown literacy activity.');
}
