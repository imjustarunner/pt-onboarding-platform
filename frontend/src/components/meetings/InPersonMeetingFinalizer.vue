<template>
  <button type="button" class="btn btn-secondary" @click="open">Finalize meeting time</button>
  <Teleport to="body">
    <div v-if="opened" class="finalize-overlay" @click.self="close">
      <section class="finalize-dialog" role="dialog" aria-modal="true" aria-labelledby="finalize-meeting-title" tabindex="-1" ref="dialog" @keydown.esc="close">
        <header><h2 id="finalize-meeting-title">Confirm in-person meeting time</h2><button type="button" :disabled="saving" @click="close" aria-label="Close time confirmation">Close</button></header>
        <p v-if="loading" role="status">Loading meeting…</p>
        <p v-if="error" role="alert">{{ error }}</p>
        <form v-if="context" @submit.prevent="review ? save() : preview()">
          <h3>{{ context.title }}</h3><p>In person · {{ context.location || 'Meeting point not recorded' }} · {{ context.timeZone }}</p>
          <p>Confirm actual attendance. Eligible time goes to payroll review using each person’s assigned rate. Unpaid-intern, salary, and duplicate-time rules still apply. No recording or transcript is required.</p>
          <div class="time-fields"><label>Actual start<input v-model="start" type="datetime-local" required :disabled="saving || !!receipt" /></label><label>Actual end<input v-model="end" type="datetime-local" required :disabled="saving || !!receipt" /></label></div>
          <fieldset><legend>Who attended?</legend>
            <div v-for="person in context.people" :key="person.userId" class="person-row">
              <label><input type="checkbox" :checked="selected.includes(person.userId)" :disabled="saving || !!receipt || person.isHost" @change="toggle(person.userId,$event.target.checked)" /> {{ person.name }}{{ person.isHost ? ' · host' : '' }}</label>
              <label v-if="selected.includes(person.userId)">Actual minutes<input type="number" v-model.number="minutes[person.userId]" min="1" :max="duration" required :disabled="saving || !!receipt" /></label>
              <label v-if="selected.includes(person.userId)"><input type="checkbox" v-model="covered[person.userId]" :disabled="saving || !!receipt" /> Time already covered by another paid activity</label>
            </div>
          </fieldset>
          <label>Notes and follow-up (optional)<textarea v-model="notes" rows="4" maxlength="19000" :disabled="saving || !!receipt" placeholder="Add useful follow-up notes. Invited participants can see the shared meeting record." /></label>
          <label class="attestation"><input type="checkbox" v-model="attested" :disabled="saving || !!receipt" required /> I confirm who attended and their actual time. I have identified time already covered by another paid activity.</label>
          <section v-if="review" aria-label="Time review"><h3>Review attendance</h3><p v-for="person in review.attendees" :key="person.userId">{{ person.name }} · {{ person.minutes }} minutes · {{ policyLabel(person.policy) }}</p><p>Attendance does not approve payroll or guarantee additional pay. Missing or unauthorized pay terms remain for payroll review.</p></section>
          <p v-if="receipt" role="status">Attendance saved. {{ receipt.alreadySaved ? 'This confirmation was already received.' : `${receipt.created || 0} eligible time claims created.` }}<span v-if="receipt.syncPending"> Payroll synchronization is pending; do not submit a second log.</span><span v-if="receipt.calendarSyncPending"> The saved meeting’s Google Calendar copy still needs synchronization.</span><span v-for="person in receipt.attendees || []" :key="person.userId"> {{ person.result ? `${person.name}: ${resultLabel(person.result)}.` : '' }}</span></p>
          <footer><button type="button" :disabled="saving" @click="close">{{ receipt ? 'Done' : 'Cancel' }}</button><button v-if="!receipt" class="btn btn-primary" :disabled="loading || saving || !attested || selected.length<2 || duration<1">{{ saving ? 'Saving…' : review ? 'Confirm attendance and submit time' : 'Review time' }}</button></footer>
        </form>
      </section>
    </div>
  </Teleport>
</template>
<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import api from '../../services/api';
import { zonedDatetimeLocalToIso } from '../../utils/timezones';
const props=defineProps({eventId:{type:Number,required:true}}),emit=defineEmits(['saved']);
const opened=ref(false),loading=ref(false),saving=ref(false),error=ref(''),context=ref(null),dialog=ref(null),start=ref(''),end=ref(''),selected=ref([]),minutes=ref({}),covered=ref({}),notes=ref(''),attested=ref(false),review=ref(null),receipt=ref(null);
let requestId='';
const duration=computed(()=>Math.round((new Date(zonedDatetimeLocalToIso(end.value,context.value?.timeZone))-new Date(zonedDatetimeLocalToIso(start.value,context.value?.timeZone)))/60000));
watch([start,end],(_,previous)=>{
 const zone=context.value?.timeZone;
 const previousDuration=Math.round((new Date(zonedDatetimeLocalToIso(previous[1],zone))-new Date(zonedDatetimeLocalToIso(previous[0],zone)))/60000);
 if(duration.value>0)for(const id of selected.value)minutes.value[id]=minutes.value[id]===previousDuration ? duration.value : Math.min(minutes.value[id] || duration.value,duration.value);
});
watch([start,end,selected,minutes,covered,notes,attested],()=>{review.value=null;},{deep:true});
const options={skipTeamMeetingAccess:true};
const path=()=>`/team-meetings/${props.eventId}/in-person-finalization`;
const payload=()=>({requestId,start:start.value,end:end.value,notes:notes.value,attested:attested.value,people:selected.value.map(userId=>({userId,minutes:minutes.value[userId],covered:covered.value[userId]===true}))});
const policyLabel=policy=>({existing:'Existing claim retained',covered:'Already covered · no new claim',review:'Possible overlap · payroll review needed',submit:'Evaluate assigned rate for payroll review'}[policy] || policy);
const resultLabel=value=>({student_intern_unpaid:'Unpaid intern attendance recorded',salaried:'Salary coverage retained'}[value] || String(value).replaceAll('_',' '));
async function open(){opened.value=true;loading.value=true;error.value='';context.value=null;review.value=null;receipt.value=null;notes.value='';attested.value=false;covered.value={};requestId=crypto.randomUUID();await nextTick();dialog.value?.focus();try{const {data}=await api.get(path(),options);context.value=data;start.value=data.start;end.value=data.end;selected.value=data.people.filter(p=>p.isHost).map(p=>p.userId);minutes.value=Object.fromEntries(data.people.map(p=>[p.userId,duration.value]));}catch(e){error.value=e.response?.data?.error?.message || 'Could not load attendance confirmation.';}finally{loading.value=false;}}
function close(){if(!saving.value){opened.value=false;if(receipt.value)emit('saved',receipt.value);}}
function toggle(id,on){selected.value=on?[...selected.value,id]:selected.value.filter(value=>value!==id);if(on)minutes.value[id]=duration.value;}
async function preview(){if(saving.value || receipt.value)return;saving.value=true;error.value='';try{const {data}=await api.post(`${path()}/preview`,payload(),options);review.value=data;}catch(e){error.value=e.response?.data?.error?.message || 'Could not review this meeting.';}finally{saving.value=false;}}
async function save(){if(saving.value || receipt.value)return;saving.value=true;error.value='';try{const {data}=await api.post(path(),payload(),options);receipt.value=data;}catch(e){error.value=e.response?.data?.error?.message || 'Could not save attendance. Your meeting remains pending.';}finally{saving.value=false;}}
</script>
<style scoped>
.finalize-overlay{position:fixed;inset:0;z-index:16000;background:#10202c88;display:grid;place-items:center;padding:20px}.finalize-dialog{background:var(--bg-primary,#fff);color:var(--text-primary,#162b39);border-radius:14px;padding:24px;width:min(780px,100%);max-height:90dvh;overflow:auto}.finalize-dialog header,.finalize-dialog footer,.time-fields{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}.finalize-dialog label{display:flex;gap:8px;margin:12px 0;align-items:center}.time-fields label,.finalize-dialog form>label:not(.attestation){display:grid;flex:1}.finalize-dialog input,.finalize-dialog textarea{font:inherit;padding:8px;max-width:100%;border:1px solid #a9bac5;border-radius:6px}.person-row{border-bottom:1px solid #d4dfe5;padding:6px}.person-row input[type=number]{width:90px}.finalize-dialog footer{margin-top:20px}.finalize-dialog [role=alert]{color:#b42318}.finalize-dialog [role=status]{background:#e8f4ee;padding:12px}
</style>
