<template>
 <section class="meeting-notification-center" aria-label="Meeting notification center">
  <h3>{{meetingId?'Meeting notifications':'Search meeting communications'}}</h3>
  <form class="communication-search" @submit.prevent="load(false)">
   <label>Search<input v-model="search" type="search" placeholder="Meeting, person, email address, phone, or subject" /></label>
   <label>Channel<select v-model="channel"><option value="">All channels</option><option value="email">Email</option><option value="sms">Text</option><option value="in_app">In-app</option></select></label>
   <label>From<input v-model="from" type="date" /></label><label>Through<input v-model="to" type="date" /></label>
   <button type="submit" :disabled="loading">Search</button>
  </form>
  <p v-if="loading" role="status">Loading recorded communications…</p><p v-if="error" role="alert">{{error}}</p><p v-if="notice" role="status">{{notice}}</p>
  <template v-if="meetingId && details">
   <details class="meeting-notification-settings"><summary>Customize this meeting’s notifications</summary>
    <p>These settings apply to this meeting. Previously sent messages stay in the history below.</p>
    <label><input v-model="notify" type="checkbox" /> Send meeting notifications</label>
    <label><input v-model="draft.rsvpEnabled" type="checkbox" /> Allow RSVP · on by default for CPA and mentorship meetings</label>
    <fieldset><legend>Invitation channels</legend><label v-for="available in details.availableChannels" :key="available"><input type="checkbox" :value="available" v-model="invitationChannels" />{{channelName(available)}}</label><p v-if="details.availableChannels.includes('sms')">Texts are sent only to people with an available approved route and recorded text preferences.</p></fieldset>
    <label>Message with invitation (optional)<textarea v-model="draft.invitationMessage" maxlength="5000" rows="3" /></label>
    <fieldset v-if="invitationChannels.includes('email')"><legend>Additional personal email copies</legend><label v-for="person in details.attendees" :key="person.id"><input type="checkbox" :value="person.id" v-model="personalIds" :disabled="!person.hasPersonalEmail" />{{person.name}} — Also invite their personal email also<span v-if="!person.hasPersonalEmail"> · no separate personal email on file</span></label></fieldset>
    <label><input v-model="custom" type="checkbox" /> Customize each reminder attempt</label>
    <template v-if="custom"><fieldset v-for="(rule,index) in rules" :key="rule.id"><legend>Reminder {{index+1}}</legend>
      <label>Minutes before the meeting<input type="number" v-model.number="rule.offsetMinutes" min="1" max="10080" /></label>
      <label v-for="available in details.availableChannels" :key="available"><input type="checkbox" :value="available" v-model="rule.channels" />{{channelName(available)}}</label>
      <label><input type="checkbox" v-model="rule.askConfirmation" :disabled="!draft.rsvpEnabled" /> Request RSVP if still unanswered</label>
      <label>Message (optional)<textarea v-model="rule.message" maxlength="1000" rows="2" /></label>
      <button type="button" @click="rules.splice(index,1)">Remove reminder</button>
     </fieldset><button type="button" :disabled="rules.length>=12" @click="addRule">Add reminder</button></template>
    <p v-else>Uses the meeting’s saved reminder schedule. To change its preset times, use Meeting options in Edit, or customize individual attempts here.</p>
    <p>A decline stops future reminders. An acceptance keeps reminders coming without asking for RSVP again.</p>
    <button type="button" :disabled="saving" @click="save">{{saving?'Saving…':'Save meeting notifications'}}</button>
   </details>
   <ul class="rsvp-status"><li v-for="person in details.attendees" :key="person.id">{{person.name}} · {{responseName(person.rsvp)}}</li></ul>
  </template>
  <p class="evidence-note">Sent means the sending service accepted the message. Delivery is shown only when confirmed. An email open is detected only when tracking is available; no detected open does not prove that it was unread.</p>
  <ul v-if="items.length" class="communication-history">
   <li v-for="item in items" :key="item.id">
    <strong>{{item.label}}</strong><span>{{statusName(item.status)}}</span>
    <p v-if="!meetingId">{{item.meetingTitle}} · {{when(item.meetingStartAt)}}</p>
    <p>{{item.recipientName}} · {{channelName(item.channel)}} · {{item.recipientAddress || 'Destination not recorded in the original receipt'}}</p>
    <p>{{when(item.sentAt || item.occurredAt)}}<span v-if="item.channel==='email'"> · {{item.openedAt?`Open detected ${when(item.openedAt)}`:item.openTrackingAvailable?'No open detected':'Open tracking unavailable'}}</span></p>
    <details v-if="item.bodyPreview"><summary>View recorded {{item.channel==='sms'?'text':'message'}}</summary><p class="recorded-message">{{item.bodyPreview}}</p></details>
    <SavedAppointmentEmail v-if="item.emailRecordAvailable" :communication-id="Number(item.communicationId)" :meeting-type="item.meetingType" :meeting-id="Number(item.meetingId)" />
    <p v-else-if="item.channel==='email'">The original receipt has no saved email linked to it.</p>
   </li>
  </ul><p v-else-if="!loading">No matching recorded communications.</p>
  <button v-if="hasMore" type="button" :disabled="loading" @click="load(true)">Load more communications</button>
 </section>
</template>
<script setup>
import {ref,watch} from 'vue';
import api from '../../services/api';
import SavedAppointmentEmail from '../schedule/SavedAppointmentEmail.vue';
import {parseScheduleUtcInstant} from '../../utils/scheduleEventInstants';
const props=defineProps({meetingType:{type:String,default:'team'},meetingId:{type:Number,default:0},agencyId:{type:Number,default:0}}),emit=defineEmits(['saved']);
const details=ref(null),items=ref([]),loading=ref(false),saving=ref(false),error=ref(''),notice=ref(''),hasMore=ref(false),search=ref(''),channel=ref(''),from=ref(''),to=ref('');
const draft=ref({}),notify=ref(true),custom=ref(false),rules=ref([]),personalIds=ref([]),invitationChannels=ref(['email','in_app']);let generation=0,offset=0;
const path=()=>props.meetingId?`/team-meetings/notification-center/${props.meetingType}/${props.meetingId}`:'/team-meetings/notification-history';
async function load(append=false,resetDraft=false){const current=++generation;if(!props.meetingId&&!props.agencyId)return;loading.value=true;error.value='';if(!append)offset=0;
 try{const {data}=await api.get(path(),{params:{agencyId:props.agencyId || undefined,search:search.value,channel:channel.value,from:from.value,to:to.value,offset},skipGlobalLoading:true,skipTeamMeetingAccess:true});if(current!==generation)return;
  items.value=append?[...items.value,...data.items.filter(item=>!items.value.some(old=>old.id===item.id))]:data.items || [];hasMore.value=!!data.hasMore;offset+=100;
  if(props.meetingId){details.value=data;if(resetDraft || !Object.keys(draft.value).length){draft.value=JSON.parse(JSON.stringify(data.settings || {}));notify.value=data.notifyParticipants;personalIds.value=draft.value.personalEmailInviteeIds || [];invitationChannels.value=draft.value.invitationChannels || ['email','in_app'];custom.value=Array.isArray(draft.value.notificationRules);rules.value=JSON.parse(JSON.stringify(draft.value.notificationRules || []));draft.value.rsvpEnabled=data.rsvpEnabled;}}
 }catch(e){if(current===generation)error.value=e.response?.data?.error?.message || 'Could not load meeting communications.';}finally{if(current===generation)loading.value=false;}}
function addRule(){rules.value.push({id:crypto.randomUUID(),channels:['email'],offsetMinutes:60,askConfirmation:true,message:''});}
async function save(){saving.value=true;error.value='';notice.value='';try{const settings={rsvpEnabled:!!draft.value.rsvpEnabled,invitationMessage:draft.value.invitationMessage || '',personalEmailInviteeIds:invitationChannels.value.includes('email')?personalIds.value:[],invitationChannels:invitationChannels.value};if(custom.value)settings.notificationRules=rules.value;else if(Array.isArray(draft.value.notificationRules))settings.notificationRules=null;
  await api.put(path(),{settings,notifyParticipants:notify.value},{skipGlobalLoading:true,skipTeamMeetingAccess:true});notice.value='Meeting notification settings saved. Previously sent messages are unchanged.';await load(false,true);emit('saved',details.value);
 }catch(e){error.value=e.response?.data?.error?.message || 'Could not save meeting notification settings.';}finally{saving.value=false;}}
const channelName=value=>({email:'Email',sms:'Text',in_app:'In-app'}[value] || value);
const responseName=value=>({accepted:'Attending',SIGNED_UP:'Attending',declined:'Not attending',DECLINED:'Not attending',maybe:'Maybe',pending:'Awaiting RSVP',INVITED:'Awaiting RSVP'}[value] || value);
const statusName=value=>({sent:'Sent',delivered:'Delivery confirmed',read:'Read in app',pending:'Queued',approval:'Pending approval',pending_approval:'Pending approval',held:'Held',review:'Delivery needs review',skipped:'Skipped',cancelled:'Canceled',failed:'Failed',sending:'Sending'}[String(value).toLowerCase()] || value);
const when=value=>parseScheduleUtcInstant(value)?.toLocaleString() || '';
watch(()=>[props.meetingId,props.meetingType,props.agencyId],()=>{draft.value={};details.value=null;items.value=[];void load(false,true);},{immediate:true});
</script>
<style scoped>
.meeting-notification-center{padding:16px;color:var(--text-primary,#183348)}.communication-search{display:flex;flex-wrap:wrap;align-items:end;gap:12px}.communication-search label{display:grid;gap:4px;flex:1;min-width:120px}.communication-search label:first-child{flex:3}.meeting-notification-center input,.meeting-notification-center select,.meeting-notification-center textarea,.meeting-notification-center button{font:inherit;padding:8px;border:1px solid #b7c9d7;border-radius:6px;max-width:100%}.meeting-notification-settings{margin:18px 0;border:1px solid #c2d4e0;border-radius:10px;padding:16px}.meeting-notification-settings summary{cursor:pointer;font-weight:650}.meeting-notification-settings label{display:flex;gap:8px;align-items:center;margin:10px 0}.meeting-notification-settings textarea{width:100%}.meeting-notification-settings fieldset{margin:12px 0;border:1px solid #c2d4e0;border-radius:8px}.communication-history{list-style:none;padding:0}.communication-history>li{padding:16px 0;border-top:1px solid #cbd8e2}.communication-history>li>span{float:right}.communication-history p,.evidence-note{font-size:13px;overflow-wrap:anywhere}.recorded-message{white-space:pre-wrap}.rsvp-status{font-size:13px}.meeting-notification-center [role=alert]{color:#a32319}
</style>
