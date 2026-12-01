<template>
<div class="studio" :class="{'focus-mode':focus,'canvas-controls-open':canvasControls}">
 <section class="lesson">
  <nav class="lesson-tabs" aria-label="Learning Hub tools">
   <button v-if="host" :class="{active:active?.payload.mode==='whiteboard'}" @click="whiteboard">Whiteboard</button>
   <button @click="selectPanel('materials')">Worksheets &amp; resources</button><button v-if="host" @click="selectPanel('activity')">Activities &amp; progress</button>
   <span>{{host?'Tutor view':'Learner view'}}</span><button :aria-pressed="focus" @click="focus=!focus">{{focus?'Show panels':'Focus lesson'}}</button>
  </nav>
  <p v-if="error" role="alert">{{error}} <button v-if="failed" @click="retry">Retry saved change</button><button v-else @click="refresh">Reconnect</button></p>
  <p v-if="notice" class="notice" role="status">{{notice}}</p>
  <div v-if="editorId||viewingSharedId" class="stage"><button class="return" @click="editorId=null;viewingSharedId=null">Return to shared lesson</button><TutoringWorksheet :key="'edit-'+(editorId||viewingSharedId)" :version-id="editorId||viewingSharedId" :host="host" :closed="closed" :request="request" :learning-context="learningContext" @changed="loadMaterials" @shared="editorId=null;refresh()"/></div>
  <div v-else-if="active?.payload.mode==='whiteboard'" class="stage board-stage" :inert="closed||undefined">
   <SharedTeachingBoard ref="board" @panel-change="canvasControls=$event" :teaching-tools="teachingTools" :agency-id="agencyId" :board-id="Number(active.payload.boardId||active.id)" :events="events" :host="host" :actor="actor" :save="save" :busy="saving||closed" :rate-activity="rateActivity" :generate="generateQuestion" :learning-context="learningContext" :refresh-learning-context="refreshLearningContext" :link-learning-plan="linkLearningPlan" :materials="materials" :read-material="readMaterial"/>
  </div>
  <div v-else-if="active?.payload.mode==='worksheet'" class="stage"><TutoringWorksheet :key="'shared-'+active.payload.versionId" :version-id="Number(active.payload.versionId)" :host="host" :closed="closed" :request="request" :learning-context="learningContext" @changed="loadMaterials" @shared="refresh"/></div>
  <div v-else class="ready-stage"><div class="ready-icon">▤</div><h2>{{host?'Ready for today’s learning':'You’re in the right place'}}</h2><p>{{host?'Open a whiteboard, prepare a worksheet, or choose a reviewed activity. Your lesson stays with this appointment.':'Your tutor will share a whiteboard or worksheet here. Your learning stays together in this session.'}}</p><button v-if="host&&!closed" class="primary" @click="whiteboard">Open shared whiteboard</button><span v-else>{{closed?'This session has ended.':'Waiting for your tutor to share'}}</span></div>
 </section>
 <aside class="studio-panel" v-show="!canvasControls">
  <nav class="panel-tabs" aria-label="Session panels"><button :class="{active:panel==='learning'}" @click="panel='learning'">Learning</button><button :class="{active:panel==='materials'}" @click="selectPanel('materials')">Materials</button><button v-if="host" :class="{active:panel==='notes'}" @click="showNotes">Notes</button><button :class="{active:panel==='chat'}" @click="panel='chat'">Chat</button></nav>
  <section v-if="panel==='learning'" class="panel-content"><h2>{{host?'Learning focus':'My learning'}}</h2><button v-if="host&&!closed" @click="selectPanel('materials')">Prepare materials</button><slot name="learning"/><h3>Session materials</h3><p v-if="!materials.length">Your tutor will prepare materials here.</p><article v-for="m in materials" :key="m.id" class="resource"><strong>{{m.title}}</strong><small>{{m.versions.length?'Worksheet prepared':'Source document'}}</small></article></section>
  <section v-if="panel==='materials'" class="panel-content"><h2>{{host?'Worksheets & resources':'Shared materials'}}</h2><p>{{host?'Prepare privately, review, then share only the selected version.':'Only materials your tutor has shared with you appear here.'}}</p>
   <label v-if="host&&!closed" class="upload">Upload PDF or image<input type="file" accept="application/pdf,image/png,image/jpeg" :disabled="uploading" @change="upload"/></label><p v-if="uploading" role="status">Saving your source document…</p>
   <section v-if="host" class="library-summary"><h3>Resource library</h3><router-link :to="(route.params.organizationSlug?'/'+route.params.organizationSlug:'')+'/tutoring-library'">Manage private drafts / staff publishing</router-link><article v-for="r in library" :key="r.id" class="resource"><strong>{{r.title}}</strong><small>{{r.status}} · {{r.grade}}</small><button :disabled="uploading" @click="useResource(r)">Prepare for this student</button></article></section>
   <p v-if="!materials.length">No {{host?'prepared':'shared'}} worksheets yet.</p>
   <article v-for="m in materials" :key="m.id" class="resource"><strong>{{m.title}}</strong><div v-for="v in m.versions" :key="v.id" class="version"><span>v{{v.version}} · {{v.status}}{{v.shared?' · Shared':''}}</span><button v-if="host" @click="editorId=v.id">Review / open</button><button v-if="host&&v.shared&&!closed" @click="unshare(v.id)">Stop sharing</button><button v-if="!host" @click="openShared(v.id)">Open worksheet</button></div><template v-if="host&&!closed"><button v-if="!m.versions.length" @click="blank(m)">Add answer areas</button><button :disabled="drafting===m.id" @click="draft(m)">{{drafting===m.id?'Preparing draft…':'Draft answer areas with AI'}}</button></template></article>
  </section>

  <section v-if="panel==='activity'" class="panel-content">
   <h2>Activities &amp; progress</h2>
   <p>Add an optional observation for a skill you assessed. Shared tools and timers are saved automatically; they do not need a rating.</p>
   <slot name="progress"/>
   <button @click="loadProgress">Refresh progress review</button>
   <article v-for="s in suggestions" :key="s.id" class="resource"><strong>{{s.title}}</strong><p>{{s.previousStatus}} → {{s.recommendedStatus}}</p><p>{{s.reason}}</p><small>{{s.measureCount}} observed measures · {{s.confidence}} confidence</small><button @click="decideProgress(s,'approve')">Approve goal progress</button><button @click="decideProgress(s,'dismiss')">Keep current goal level</button></article>
   <article v-for="item in activities" :key="item.id" class="resource">
    <strong>{{item.payload.prompt||item.payload.title||item.payload.mode}}</strong>
    <template v-if="item.payload.teachingTool">
     <small>{{item.payload.skill}}</small>
     <small>Instructional grade: {{activityGradeLabel(item.payload.grade)}} · Inserted as {{modes[item.payload.teachingTool.mode]}}</small>
    </template>
    <template v-else>
     <small v-if="item.payload.skill">{{item.payload.skill}} · {{item.payload.grade}}</small>
     <button v-if="!closed" @click="shareAgain(item)">Share again</button>
     <p v-if="reviewed(item.id)">{{reviewed(item.id)}}</p>
     <div v-else class="quick-observations"><button @click="review(item.id,'needs_review')">Needs practice</button><button @click="review(item.id,'developing')">With support</button><button @click="review(item.id,'secure')">Independent</button></div>
    </template>
   </article>
   <p v-if="!activities.length">Shared activities, questions and resources will appear here.</p>
  </section>
  <section v-if="panel==='chat'" class="panel-content"><h2>Session chat</h2><p class="muted">Shared with the people admitted to this appointment.</p><article v-for="m in chats" :key="m.id" class="chat"><small>{{m.role==='provider'?'Tutor':'Family'}}</small><p>{{m.payload.text}}</p></article><form @submit.prevent="sendChat"><label>Message<input v-model="chat" maxlength="4000" :disabled="closed"/></label><button :disabled="closed||!chat.trim()||saving">Send</button></form></section>
 </aside>
 <dialog v-if="host" ref="summaryDialog" class="summary-dialog" @click="closeBackdrop" @close="summaryOpen=false">
  <header><div><small>SESSION REVIEW</small><h2>Review session summary</h2><p>Review your notes, then sign and share when ready. Skill observations are optional.</p></div><button aria-label="Close session summary" @click="summaryDialog.close()">×</button></header>
  <section class="summary-body"><slot name="notes"/></section>
 </dialog>
</div>
</template>
<script setup>
import {computed,ref,onMounted,onBeforeUnmount,nextTick,watch} from 'vue';
import {useRoute} from 'vue-router';
import SharedTeachingBoard from '../meetings/SharedTeachingBoard.vue';
import TutoringWorksheet from './TutoringWorksheet.vue';
import { modes } from '../../config/teachingTools/catalog.js';
import { activityGradeLabel } from '../../config/teachingTools/planActivityView.js';
const route=useRoute(),library=ref([]),suggestions=ref([]);
const props=defineProps({teachingTools:Boolean,agencyId:Number,host:Boolean,closed:Boolean,pollAllowed:{type:Function,default:()=>true},request:Function,workspaceRequest:Function,learningContext:Object,refreshLearningContext:Function,linkLearningPlan:Function,rateActivity:Function,generateQuestion:Function,readMaterial:Function});
const linkedPlanId = computed(() => props.learningContext?.tracks?.[0]?.bundle?.plan?.id);
watch(linkedPlanId, () => { suggestions.value = []; });
const events=ref([]),actor=ref(''),panel=ref('learning'),focus=ref(false),error=ref(''),notice=ref(''),saving=ref(false),failed=ref(null),materials=ref([]),editorId=ref(null),viewingSharedId=ref(null),uploading=ref(false),drafting=ref(null),chat=ref('');
const emit=defineEmits(['changed','session-focus']);
const board=ref(null);
const failedWrites=ref([]),canvasControls=ref(false),summaryDialog=ref(null),summaryOpen=ref(false);
async function showNotes(){if(!props.host)return;focus.value=false;summaryOpen.value=true;await nextTick();summaryDialog.value?.showModal();}
function selectPanel(p){if(p==='notes')showNotes();else{board.value?.closeControls();panel.value=p;canvasControls.value=false;}}
function closeBackdrop(e){if(e.target===summaryDialog.value){const b=e.target.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)e.target.close();}}

let cursor=0,disposed=false,poll,reading=false,writes=Promise.resolve();
const isLessonShare = event => event.type === 'share' && (!props.teachingTools || !event.payload.screenOverlay);
const active=computed(()=>events.value.findLast(isLessonShare));
const chats=computed(()=>events.value.filter(e=>e.type==='chat'));
const activities=computed(()=>events.value.filter(e=>e.type==='board_prompt'&&(!e.payload.teachingTool||e.payload.goalId)||e.type==='share'&&!e.payload.boardId&&!['video','whiteboard'].includes(e.payload.mode)));
const reviewed=id=>events.value.filter(e=>e.type==='board_review'&&Number(e.payload.targetId)===id).at(-1)?.payload.rating;
function merge(items){const focusItem=items.filter(e=>e.type==='session_focus').at(-1);if(focusItem)emit('session-focus',focusItem.payload.text);const map=new Map(events.value.map(e=>[e.id,e]));for(const e of items)map.set(e.id,e);events.value=[...map.values()].sort((a,b)=>a.id-b.id);}
let refreshQueued = false;
async function refresh() {
 if (disposed || !props.pollAllowed()) return;
 if (reading) { refreshQueued = true; return; }
 reading = true;
 try {
  let more = true;
  while (more && !disposed) {
   const data = await props.workspaceRequest('?afterId=' + cursor);
   if (disposed) return;
   actor.value = data.actor;
   merge(data.artifacts || []);
   cursor = data.nextCursor || cursor;
   more = data.hasMore === true;
  }
  if (!failed.value) error.value = '';
 } catch (failure) {
  if (!disposed && failure.response?.status !== 423) error.value = failure.response?.data?.error?.message
   || 'The lesson connection was interrupted. Your local changes are retained.';
 } finally {
  reading = false;
  if (refreshQueued) { refreshQueued = false; void refresh(); }
 }
}
function save(type, payload, requestId = crypto.randomUUID()) {
 const body = { type, payload, requestId };
 const operation = writes.catch(() => {}).then(async () => {
  saving.value = true;
  try {
   if (!props.pollAllowed()) throw new Error('Unlock your session before saving this change.');
   const result = await props.workspaceRequest('', { method: 'POST', body });
   merge([result.artifact]);
   if (!failedWrites.value.length) error.value = '';
   emit('changed');
   return result;
  } catch (e) {
   const boardWrite = type.startsWith('board_') && type !== 'board_review' || type === 'drawing';
   const rejected = [400, 403, 404, 409, 410].includes(e.response?.status);
   if (boardWrite && rejected) {
    await refresh();
    if (active.value?.payload.mode === 'whiteboard' &&
        Number(active.value.payload.boardId || active.value.id) !== payload.shareId) {
     notice.value = 'The whiteboard page changed before your edit was saved. The current page is now open.';
    }
    throw e;
   }
   if (!failedWrites.value.some(f => f.requestId === requestId)) failedWrites.value.push(body);
   failed.value = failedWrites.value[0];
   error.value = e.response?.data?.error?.message || 'Your change was not saved. Retry before leaving this lesson.';
   throw e;
  } finally {
   saving.value = false;
  }
 });
 writes = operation;
 return operation;
}
async function retry(){const f=failedWrites.value.shift();if(!f)return;failed.value=failedWrites.value[0]||null;try{await save(f.type,f.payload,f.requestId);failed.value=failedWrites.value[0]||null;if(!failed.value)error.value='';}catch{}}
async function whiteboard(){editorId.value=null;if(active.value?.payload.mode==='whiteboard')return;const last=events.value.findLast(e=>isLessonShare(e)&&e.payload.mode==='whiteboard');try{await save('share',{mode:'whiteboard',title:'Shared whiteboard',...(last?{boardId:last.payload.boardId||last.id}:{})});}catch{}}
async function loadMaterials(){try{const d=await props.request('/studio/materials');if(!disposed)materials.value=d.materials;}catch(e){error.value=e.response?.data?.error?.message||'Materials could not be loaded.';}}
async function blank(m){try{const v=await props.request('/studio/materials/'+m.id+'/versions','post',{instructions:'',questions:[]});editorId.value=v.id;await loadMaterials();}catch(e){error.value=e.response?.data?.error?.message||e.message;}}
async function upload(e){const file=e.target.files[0];if(!file)return;uploading.value=true;error.value='';try{const form=new FormData();form.append('file',file);form.append('title',file.name);const d=await props.request('/studio/materials','post',form);await loadMaterials();await blank(d.material);notice.value='Source saved privately. Add and review answer areas before sharing.';}catch(err){error.value=err.response?.data?.error?.message||'The upload was not saved. Choose the file and retry.';}finally{uploading.value=false;e.target.value='';}}
async function draft(m){drafting.value=m.id;error.value='';try{const v=await props.request('/studio/materials/'+m.id+'/draft','post',{}, {timeout:120000});editorId.value=v.id;await loadMaterials();notice.value='AI draft ready for tutor review. It has not been shared.';}catch(e){error.value=e.response?.data?.error?.message||'AI drafting failed. Your source is retained; you can add answer areas manually.';}finally{drafting.value=null;}}
async function unshare(id){try{await props.request('/studio/versions/'+id+'/share','post',{share:false});if(active.value?.payload.versionId===id)await whiteboard();await loadMaterials();}catch(e){error.value=e.response?.data?.error?.message||e.message;}}
async function openShared(id){viewingSharedId.value=id;}
async function review(id,rating){if(!rating)return;try{await props.rateActivity(id,rating);await refresh();notice.value='Observation saved with this session.';}catch(e){error.value=e.response?.data?.error?.message||e.message;}}
async function shareAgain(item){try{if(item.type==='board_prompt'){
 const board=events.value.find(e=>e.id===item.payload.shareId);if(!board)return;
 await save('share',{mode:'whiteboard',title:board.payload.title||'Shared whiteboard',boardId:board.payload.boardId||board.id,...(board.payload.screenOverlay?{screenOverlay:true}:{})});
 await save('board_prompt',{...item.payload});
 }else await save('share',{...item.payload});notice.value='Activity shared again as a new presentation. The earlier work and observation are retained; rate the new presentation separately.';}catch{/* Saved retry remains available. */}}
async function sendChat(){const value=chat.value.trim();if(!value)return;try{await save('chat',{text:value});chat.value='';}catch{}}
async function tick(){await refresh();if(!disposed&&!props.closed)poll=setTimeout(tick,1000);}
async function loadLibrary(){if(!props.host)return;try{const d=await props.request('/studio/library');library.value=d.resources;}catch(e){error.value=e.response?.data?.error?.message||e.message;}}
async function useResource(r){uploading.value=true;try{const d=await props.request('/studio/library/'+r.id+'/use','post');editorId.value=d.version.id;await loadMaterials();notice.value='Private session copy prepared. Review before sharing.';}catch(e){error.value=e.response?.data?.error?.message||e.message;}finally{uploading.value=false;}}
async function loadProgress() {
 if (!props.host) return;
 const planId = linkedPlanId.value;
 try {
  const data = await props.request('/studio/progress');
  if (planId === linkedPlanId.value) suggestions.value = data.suggestions;
 } catch (failure) {
  if (planId === linkedPlanId.value) error.value = failure.response?.data?.error?.message || failure.message;
 }
}
async function decideProgress(s,decision){try{await props.request('/studio/progress/'+s.id,'post',{decision});await loadProgress();notice.value=decision==='approve'?'Goal progress approved and recorded.':'Current goal level retained.';}catch(e){error.value=e.response?.data?.error?.message||e.message;}}
onMounted(()=>{tick();loadMaterials();loadLibrary();});onBeforeUnmount(()=>{disposed=true;clearTimeout(poll);});
defineExpose({whiteboard,showMaterials:()=>selectPanel('materials'),showChat:()=>selectPanel('chat'),showNotes,refresh,events,actor,save});
</script>
<style scoped>
.studio{display:grid;grid-template-columns:minmax(0,1fr) 290px;gap:12px;min-height:0}.lesson{background:white;border:1px solid #c8d8e2;border-radius:14px;overflow:hidden;min-width:0;display:flex;flex-direction:column;min-height:calc(100dvh - 200px)}.lesson-tabs{display:flex;align-items:center;gap:3px;border-bottom:1px solid #d6e2e9;padding:7px;background:#f6f9fb;flex-wrap:wrap}.lesson-tabs span{margin-left:auto;font-size:11px;color:#567081}.studio button{font:inherit;font-size:12px;border:1px solid #c9d9e2;border-radius:8px;background:white;color:#163b55;padding:8px 10px;cursor:pointer}.studio button:hover{background:#e9f5f1}.studio button:focus-visible{outline:3px solid #2c8794;outline-offset:2px}.studio button:disabled{opacity:.5;cursor:default}.studio .active{background:#c5efe2;border-color:#72b6a6}.stage{min-height:0;flex:1}.board-stage{padding:8px}.board-stage :deep(.teaching-board){border:0}.board-stage :deep(.sheet){height:clamp(350px,calc(100dvh - 340px),850px);aspect-ratio:auto}.board-stage :deep(.board-bar){font-size:12px;gap:7px;padding:7px 0}.board-stage :deep(.board-bar input[type=color]){width:32px;height:30px;padding:2px;border:1px solid #b9ccd6;border-radius:6px;background:white}.board-stage :deep(.question .rating){display:grid;grid-template-columns:1fr;gap:5px;font-size:11px;color:#4d697a}.board-stage :deep(.question .rating select){font:inherit;font-size:12px;min-height:30px;padding:5px 8px;border:1px solid #bed1dc;background:#f5fafb;border-radius:6px;color:#163f57}.board-stage :deep(.question){padding:12px;gap:8px}.board-stage :deep(.question p){margin:4px 0;white-space:pre-wrap}.ready-stage{display:flex;flex:1;min-height:440px;align-items:center;justify-content:center;flex-direction:column;padding:32px;text-align:center;background:radial-gradient(#dae6e9 1px,transparent 1px) white;background-size:18px 18px}.ready-icon{font-size:65px;color:#488b85}.ready-stage h2{font-size:clamp(23px,2.5vw,36px);letter-spacing:-.035em;margin:16px 0}.ready-stage p{max-width:45ch;line-height:1.7;color:#4a6575}.ready-stage span{color:#426675;background:#e4f5ee;padding:12px 20px;border-radius:30px}.studio .primary{background:#153c5d;color:white;padding:12px 18px}.studio-panel{min-width:0;max-height:calc(100dvh - 185px);overflow:auto;background:white;border:1px solid #c8d8e2;border-radius:14px}.panel-tabs{display:grid;grid-template-columns:repeat(4,1fr);gap:2px;padding:7px;position:sticky;top:0;background:white;z-index:2}.panel-tabs button{padding:8px 3px;font-size:11px}.panel-content{padding:6px 14px 18px}.panel-content h2{font-size:17px;margin:14px 0}.panel-content h3{font-size:14px;color:#31586b}.panel-content>p{font-size:13px;line-height:1.6;color:#526d7c}.resource{border:1px solid #d3e2e9;border-radius:9px;padding:12px;margin:10px 0;background:#f9fbfc;font-size:13px}.resource strong,.resource small{display:block;overflow-wrap:anywhere}.resource small{margin:5px 0;color:#537480}.resource button{margin:5px 3px 0 0;font-size:11px}.version{border-top:1px solid #deeaee;margin-top:8px;padding-top:5px}.version span{display:block;font-size:11px}.studio label{display:grid;gap:6px;font-size:12px;margin:12px 0}.studio input,.studio select{box-sizing:border-box;width:100%;border:1px solid #bdcfdc;border-radius:7px;padding:9px;background:white;color:#173b52;font:inherit}.upload{border:1px dashed #67a798;padding:12px;color:#1f6d60;border-radius:8px}.upload input{padding:0;border:0;font-size:11px}.chat{background:#edf5f7;padding:10px;border-radius:9px;margin:8px 0;overflow-wrap:anywhere}.chat p{white-space:pre-wrap}.chat small{color:#4c7080}.studio [role=alert]{color:#a42942;padding:8px 12px}.notice{font-size:12px;padding:8px 12px;color:#226e5d;background:#e9f7ef}.return{margin:8px}.focus-mode{grid-template-columns:minmax(0,1fr)}.focus-mode .studio-panel{display:none}@media(max-width:1200px){.studio{grid-template-columns:minmax(0,1fr) 250px}}@media(max-width:950px){.studio{display:flex;flex-direction:column}.studio-panel{max-height:none}.lesson{min-height:60dvh}.ready-stage{min-height:320px}.panel-tabs{grid-template-columns:repeat(4,1fr)}}
.studio.canvas-controls-open{grid-template-columns:minmax(0,1fr)}.board-stage :deep(.canvas-object){padding:0;gap:0}.summary-dialog{width:min(900px,calc(100vw - 32px));max-height:90dvh;border:0;border-radius:18px;padding:0;color:#19334c;box-shadow:0 20px 70px #0c24384d}.summary-dialog::backdrop{background:#102c48a8}.summary-dialog>header{display:flex;align-items:flex-start;justify-content:space-between;gap:24px;padding:24px;border-bottom:1px solid #d8e4eb;background:#edf8f5}.summary-dialog h2{margin:5px 0}.summary-dialog header p{margin:8px 0 0}.summary-body{padding:24px}.summary-body :deep(textarea){min-height:110px;width:100%;box-sizing:border-box}.quick-observations{display:flex;flex-wrap:wrap;gap:6px}
</style>
