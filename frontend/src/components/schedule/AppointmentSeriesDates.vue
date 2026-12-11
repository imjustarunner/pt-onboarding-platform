<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import AppointmentBookingHistory from './AppointmentBookingHistory.vue';
import api from '../../services/api';
import { recurrenceLabel } from '../../utils/scheduleRecurrence';
const props=defineProps({appointmentId:{type:Number,required:true},embedded:Boolean, editable:Boolean});
const emit=defineEmits(['changed']);
const historyOpen=ref(false);
const current=ref(null),untilDate=ref(''),review=ref(null),error=ref(''),busy=ref(false),confirmed=ref(false),acknowledgeSameDay=ref(false),message=ref('');
let generation=0,pollTimer=null;
const frequency=computed(()=>recurrenceLabel(current.value?.frequency));
const pending=computed(()=>current.value?.operation&&current.value.operation.status!=='completed');
const endpoint=()=>`/appointments/${props.appointmentId}/recurrence-dates`;
function problem(e){return e.response?.data?.error?.message||e.message||'Could not update the recurring schedule.';}
function clearReview(){review.value=null;confirmed.value=false;acknowledgeSameDay.value=false;}
async function load({poll=false}={}) {
  const version=generation;
  if(!poll){current.value=null;error.value='';clearReview();}
  try {
    const {data}=await api.get(endpoint(),{skipGlobalLoading:true});
    if(version!==generation)return;
    const wasPending=!!pending.value;
    current.value=data;
    if(!poll)untilDate.value=data.untilDate||'';
    if(data.operation&&['queued','processing'].includes(data.operation.status))pollTimer=setTimeout(()=>load({poll:true}),3000);
    if(wasPending&&data.operation?.status==='completed'){message.value='The end date is updated. Removed dates are available for rebooking.';emit('changed', { pending: false });}
  }catch(e){if(version===generation)error.value=problem(e);}
}
async function preview() {
  busy.value=true;error.value='';clearReview();const version=generation;
  try{const {data}=await api.post(`${endpoint()}/preview`,{untilDate:untilDate.value},{timeout:180000});if(version===generation)review.value=data;}
  catch(e){if(version===generation)error.value=problem(e);}finally{if(version===generation)busy.value=false;}
}
async function save() {
  if(!review.value||!confirmed.value||busy.value)return;
  const version=generation;busy.value=true;error.value='';
  let reviewToken=review.value.reviewToken;
  try {
    let result;
    do {
      ({data:result}=await api.post(`${endpoint()}/complete`,{reviewToken,confirm:true,signatureConfirmed:true,acknowledgeSameDayServices:acknowledgeSameDay.value},{timeout:300000}));
      if(version!==generation)return;
      if(result.hasMore){message.value=`${result.completedCount} of ${result.totalCount} new dates prepared. Keep this appointment open.`;reviewToken=result.continuationToken;}
    }while(result.hasMore);
    message.value=result.queued?'The end-date change is queued. Future dates are being released; progress appears below.':'The recurring end date is updated.';
    clearReview();
    await load();
    if (version === generation) emit('changed', { pending: result.queued === true && current.value?.operation?.status !== 'completed' });
  }catch(e){if(version===generation){error.value=`${problem(e)} Saved changes are retained; reload and review before retrying.`;clearReview();}}
  finally{if(version===generation)busy.value=false;}
}
async function retry() {
  busy.value=true;error.value='';
  try{const operation=current.value.operation;await api.post(`/appointments/${operation.appointmentId}/change/cancellations/${operation.id}/retry`,{});await load({poll:true});}
  catch(e){error.value=problem(e);}finally{busy.value=false;}
}
watch(()=>props.appointmentId,()=>{generation++;clearTimeout(pollTimer);busy.value=false;message.value='';void load();},{immediate:true});
onBeforeUnmount(()=>{generation++;clearTimeout(pollTimer);});
</script>
<template>
  <section v-if="current||error" class="series-dates" :class="{'series-dates--embedded':embedded}" aria-label="Recurring appointment dates">
    <button type="button" class="series-frequency" :aria-expanded="historyOpen" @click="historyOpen=!historyOpen"><h3>{{current?.available ? "Recurring schedule" : "Booking frequency"}}</h3><span>View booking history</span></button><AppointmentBookingHistory v-if="historyOpen" :appointment-id="appointmentId" />
    <template v-if="current?.available">
      <p><strong>{{frequency}}</strong><span v-if="current.untilDate"> · Through {{current.untilDate}}</span></p><details><summary>{{current.futureCount}} upcoming visits · Details</summary><ul v-if="current.upcomingStarts?.length" class="series-upcoming"><li v-for="(start,index) in current.upcomingStarts" :key="index">{{ new Date(start).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: current.timeZone }) }}</li></ul><p v-else>{{current.lastBookedDate ? 'Last booked visit · ' + current.lastBookedDate : 'No upcoming visits.'}}</p></details>
      <p v-if="pending" role="status">{{current.operation.status==='failed'?'This change needs attention.': 'Releasing future visits…'}} {{current.operation.completed}} visits processed. {{current.operation.error}} <button v-if="current.operation.status==='failed'" type="button" :disabled="busy" @click="retry">Retry remaining visits</button></p>
      <template v-if="editable"><label>Last appointment date<input v-model="untilDate" type="date" :disabled="busy||!!pending" @input="clearReview" /></label>
      <button type="button" :disabled="busy||!untilDate||!!pending" @click="preview">{{busy?'Working…':'Review end-date change'}}</button>
      <div v-if="review" class="series-review">
        <p>{{review.removedCount}} future visits will be canceled; {{review.addedCount}} visits will be added. Earlier visits and signed notes stay on file.</p>
        <p v-if="review.roomNotice">{{review.roomNotice}}</p>
        <p v-if="review.removedCount">The provider’s standing office reservation is kept so that another client can use its freed session time.</p>
        <details v-if="review.datesToRemove.length"><summary>Dates being removed</summary><p>{{review.datesToRemove.join(', ')}}</p></details>
        <details v-if="review.datesToAdd.length"><summary>Dates being added</summary><p>{{review.datesToAdd.join(', ')}}</p></details>
        <details v-if="review.cancellationSummaryNote"><summary>One series cancellation note · saved on the first canceled visit</summary><p>{{review.cancellationSummaryNote}}</p></details>
        <label v-if="review.sameDayWarning" class="series-confirm"><input v-model="acknowledgeSameDay" type="checkbox" :disabled="busy" />I reviewed the other services already scheduled on these dates.</label>
        <label class="series-confirm"><input v-model="confirmed" type="checkbox" :disabled="busy" />I reviewed these dates and the series cancellation note. Confirm my changes and signature. Normal scheduling notices will be sent for affected future visits.</label>
        <button type="button" :disabled="busy||!confirmed||(review.sameDayWarning&&!acknowledgeSameDay)" @click="save">Save recurring end date</button>
      </div>
      </template>
    </template>
    <p v-else-if="current">One-time appointment · Does not recur</p>
    <p v-if="message" role="status">{{message}}</p>
    <p v-if="error" role="alert">{{error}} <button type="button" :disabled="busy" @click="load()">Reload series</button></p>
  </section>
</template>
<style scoped>
.series-frequency{border:0!important;padding:0!important;background:none!important;text-align:left;width:100%;display:flex;gap:10px;justify-content:space-between;flex-wrap:wrap}.series-frequency span{font-size:11px;color:#17699a}
.series-dates--embedded{padding:0!important;border:0!important;margin:10px 0 0!important;background:transparent!important}.series-dates h3{font-size:14px}.series-dates{padding:16px;border:1px solid #c8d8e8;border-radius:12px;margin:12px 0;background:var(--bg-card,#fff)}h3{margin:0 0 8px}label{display:flex;gap:10px;align-items:center;margin:12px 0}input[type=date],button{font:inherit;padding:9px 12px;border:1px solid #b8cadd;border-radius:7px;background:var(--bg-card,#fff);color:inherit}button{cursor:pointer}button:disabled{opacity:.55;cursor:default}details{margin:10px 0}details p{white-space:pre-wrap;overflow-wrap:anywhere}.series-confirm{align-items:flex-start;line-height:1.5}.series-review{border-top:1px solid #dbe3ec;margin-top:12px;padding-top:8px}p[role=alert]{color:#a32626}
.series-upcoming { max-height: 14rem; overflow-y: auto; }
</style>
