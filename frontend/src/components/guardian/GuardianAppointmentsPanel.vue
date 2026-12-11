<template>
  <section class="guardian-appointments" :aria-label="ft('Appointments')">
    <header><h2>{{ ft("Appointments") }}</h2><button type="button" @click="load" :disabled="loading">{{ ft("Refresh") }}</button></header>
    <GuardianClinicalBooking v-if="!preview && !readOnly" :client-id="clientId" @booked="load" />
    <p>{{ ft(readOnly ? "Your next appointments are shown first." : "Your next appointments are shown first. Open an appointment to make a change.") }}</p>
    <aside v-if="schoolAttendance" class="cancellation-suggestion" aria-label="School attendance"><strong>School attendance · {{ schoolAttendance.year }}</strong><p>{{ schoolAttendance.count }} of 3</p><p>{{ schoolAttendance.message }}</p></aside>
    <aside v-if="attendance && !schoolAttendance" class="cancellation-suggestion" aria-label="Medicaid attendance policy">
      <strong>{{ ft('Medicaid attendance') }} · {{ attendance.year }}</strong>
      <p>{{ ft('{count} active attendance strikes shown. The count resets on January 1.', {count:attendance.count}) }}</p>
      <p>{{ ft('Late cancellations with less than 24 hours’ notice and no-shows may count. The care team reviews a third active strike.') }}</p>
    </aside>
    <aside v-if="cancellationSuggestion" class="cancellation-suggestion" role="status">
      <p>You have canceled at least two appointments in this recurring series. If you intend to stop this service, cancel all future sessions—including dates beyond the six shown.</p>
      <button type="button" @click="openCancellation(cancellationSuggestion,'end_services')">{{ ['tutoring','learning'].includes(cancellationSuggestion?.businessType) ? 'Cancel all future tutoring sessions and end tutoring' : 'Cancel all future sessions and end services' }}</button>
    </aside>
    <button v-if="familyNotifications && !preview && !readOnly" type="button" @click="$emit('notifications')">{{ ft("Family notification settings") }}</button>
    <details v-if="!familyNotifications && !preview && !readOnly && preferences">
      <summary>{{ ft("My reminder preferences") }}</summary>
      <p>{{ ft("These choices apply to your notifications. Each other recipient has their own choices. Turning texts on requires recorded SMS consent and a working practice number; ask the team for a consent link if needed. Reply STOP to stop texts from the program.") }}</p>
      <label><input v-model="preferences.channels.email" type="checkbox" /> {{ ft("Email reminders") }}</label>
      <label><input v-model="preferences.channels.sms" type="checkbox" /> {{ ft("Text reminders to my consented number") }}</label>
      <label><input v-model="preferences.optionalRemindersEnabled" type="checkbox" /> {{ ft("Additional reminders") }}</label>
      <label><input v-model="preferences.providerPushedUpdatesEnabled" type="checkbox" /> {{ ft("Provider schedule updates") }}</label>
      <button type="button" :disabled="busy" @click="savePreferences">{{ ft("Save my preferences") }}</button>
      <p v-if="preferenceNotice" role="status">{{ preferenceNotice }}</p>
    </details>
    <GuardianReminderSchedule :client-id="Number(clientId)" :agency-id="Number(agencyId || 0)" :preview="preview || readOnly" @saved="preferences=$event" />
    <p v-if="notice" role="status">{{ notice }}</p>
    <GuardianServiceExitFeedback v-if="exitFeedbackId&&!preview && !readOnly" :key="`${clientId}:${exitFeedbackId}`" :client-id="clientId" :operation-id="exitFeedbackId" @close="exitFeedbackId='';exitFeedbackDismissed=true" />
    <p v-if="error" role="alert">{{ error }} <button type="button" @click="load">Try again</button></p><p v-if="loading" role="status">{{ ft("Loading appointments…") }}</p>
    <p v-else-if="!error&&!appointments.length">{{ ft("No appointments are scheduled yet. Contact your team to arrange the next visit.") }} <button type="button" @click="$emit('help')">{{ ft("Contact your team") }}</button></p>
    <section v-for="group in appointmentGroups" :key="group.label"><h3>{{ft(group.label)}}</h3>
    <article v-for="a in group.rows" :key="a.id" :id="`appointment-${a.id}`" tabindex="-1"><p v-for="linked in a.makeupLinks || []" :key="linked.appointmentId">{{linked.relation==='original' ? 'Makeup for' : 'Makeup booking'}} appointment #{{linked.appointmentId}} · {{linked.status}} · {{linked.feeStatus}}</p>
      <h3>{{ when(a.startAt, a.timeZone) }}<template v-if="a.endAt"> – {{ endTime(a.endAt,a.timeZone) }}</template></h3><p>{{ a.serviceSetting?.isSchool ? 'School session' : 'Appointment' }} #{{a.id}} · {{ a.providerName }} · {{ Number(a.audioOnly) === 1 ? ft('Phone call') : a.modality === 'IN_PERSON' ? ft('In person') : ['VIRTUAL','TELEHEALTH','VIDEO','ONLINE'].includes(a.modality) ? ft('Online') : a.modality }} · {{ ft(a.displayStatus||a.status.replaceAll('_',' ')) }}</p>
      <router-link v-if="canJoin(a) && !/^https?:/.test(a.joinUrl)" :to="a.joinUrl" class="join-appointment">{{ ft("Join online appointment →") }}</router-link>
      <a v-if="canJoin(a) && /^https?:/.test(a.joinUrl)" :href="a.joinUrl" target="_blank" rel="noopener noreferrer">{{ft("Join online appointment →")}}</a>
      <SecureSessionCommentButton v-if="!preview && !readOnly && a.secureCommentsAvailable" :appointment-id="a.id" :client-id="clientId" :learning="['tutoring','learning'].includes(a.businessType)" />
      <SecureSessionCommentTip v-if="!preview && !readOnly && a.secureCommentsAvailable" :appointment-id="a.id" :start-at="a.startAt" :user-id="authStore.user?.id" :self="authStore.user?.role === 'client'" />
      <p v-if="a.serviceSetting?.isSchool" class="school-session-label">{{ a.clientName }} · {{ a.serviceSetting.locationLabel }}</p>
      <p v-if="a.serviceLabel">{{a.serviceLabel}}</p><router-link v-if="!readOnly && a.hubUrl&&!canJoin(a)" :to="a.hubUrl">View session details</router-link>
      <details v-if="a.tutoringSummary">
        <summary>View shared session summary</summary>
        <h4>Worked on</h4><p>{{ a.tutoringSummary.summary.workedOn }}</p>
<section v-if="a.tutoringSummary.summary.skillObservations?.length"><h4>Skills practiced</h4><ul><li v-for="(item,index) in a.tutoringSummary.summary.skillObservations" :key="index">{{item.skill}}{{item.grade ? ' · Grade ' + item.grade : ''}} · {{item.observation}}</li></ul></section>
        <h4>How it went</h4><p>{{ a.tutoringSummary.summary.howItWent }}</p>
        <h4>Practice at home</h4><p>{{ a.tutoringSummary.summary.homePractice }}</p>
        <small>Shared by {{ a.tutoringSummary.authorName }} · {{ when(a.tutoringSummary.signedAt,a.timeZone) }}</small>
      </details>
      <p v-if="a.attendanceDetails">{{ a.attendanceDetails }}</p>
      <p v-else-if="a.serviceSetting">Service location: {{ learning(a)&&a.modality!=='IN_PERSON' ? ft('Online') : a.serviceSetting.locationLabel }}</p>
      <p v-if="!readOnly && a.serviceSetting?.isSchool">{{ ft("No confirmation is needed. If your child will be absent, let the team know below and report the absence to school as usual.") }}</p>
      <p v-if="a.canceledBy">Canceled by {{ ['tutoring','learning'].includes(a.businessType) && a.canceledBy === 'client' ? 'you or your family' : a.canceledBy }}<span v-if="a.cancellationReason">: {{ a.cancellationReason }}</span></p>
      <section v-if="!readOnly && a.replacementOffer" class="replacement-offer" :aria-label="ft('Private replacement offer')">
        <h4>{{ ft("Private replacement offer") }}</h4>
        <p v-if="a.replacementOffer.nextAppointment">Your next {{ a.replacementOffer.nextAppointment.recurring ? 'recurring ' : '' }}appointment is {{ a.replacementOffer.nextAppointment.displayWhen }} ({{ a.replacementOffer.nextAppointment.timeZone }}). It remains scheduled.</p>
        <p v-else>No next appointment is currently scheduled. Sign in to check for updates or message your team with questions.</p>
        <template v-if="a.replacementOffer.status === 'open'">
          <p>Choose one time by {{ when(a.replacementOffer.expiresAt, a.timeZone) }}, or decline. These times are reserved for invited clients and may be offered to more than one person. Availability is checked when you select; the first completed selection reserves a time. Reserving a time schedules your replacement appointment immediately. Your provider will reach out if there are any changes to their schedule. Other recurring appointments stay scheduled.</p>
          <div v-for="slot in a.replacementOffer.slots" :key="slot.key" class="offer-time">
            <label><span><input v-model="selectedSlots[a.id]" type="radio" :name="`replacement-${a.id}`" :value="slot.key" @change="selectedFormats[a.id]=formats(slot).length === 1 ? formats(slot)[0] : ''"> {{ slot.label }}</span></label>
            <fieldset v-if="selectedSlots[a.id] === slot.key && formats(slot).length > 1" class="offer-formats">
              <legend>{{ ft("How would you like to attend?") }}</legend>
              <label v-for="format in formats(slot)" :key="format"><span><input v-model="selectedFormats[a.id]" type="radio" :name="`replacement-format-${a.id}`" :value="format"> {{ format === 'VIRTUAL' ? ft('Virtual') : `In office — ${slot.buildingName || 'Office'} ${slot.roomLabel || ''}` }}</span></label>
            </fieldset>
          </div>
          <p v-if="!a.replacementOffer.slots.length">No offered times are currently available. Your next appointment stays scheduled, if listed above. You can contact support for other options.</p>
          <div class="offer-actions"><button v-if="a.replacementOffer.slots.length" type="button" :disabled="busy || !selectedChoice(a)" @click="respondToOffer(a, 'select')">{{ ft("Reserve this time") }}</button>
            <button type="button" :disabled="busy" @click="respondToOffer(a, 'decline')">{{ a.replacementOffer.nextAppointment ? `See you next session — ${a.replacementOffer.nextAppointment.displayWhen}` : ft('Decline replacement offer') }}</button></div>
        </template>
        <div v-else-if="['requested','booking'].includes(a.replacementOffer.status)"><p>{{ ft("We’re finishing your reservation automatically. No provider approval is needed. Your selection is held while booking finishes.") }}</p><button type="button" :disabled="busy" @click="respondToOffer(a, 'select')">{{ ft("Refresh reservation") }}</button></div>
        <p v-else-if="a.replacementOffer.status === 'confirmed'">{{ ft("Your time has been reserved. Your provider will reach out if there are any changes to their schedule. See your upcoming appointments for the details.") }}</p>
        <p v-else-if="a.replacementOffer.status === 'declined_by_team'">The team could not confirm this replacement. Contact support for other options. Your other appointments remain scheduled.</p>
        <p v-else-if="a.replacementOffer.status === 'declined'">{{ ft("You declined this offer. Other appointments remain unchanged.") }}</p>
        <p v-else>{{ ft("This offer has expired. It did not change or cancel your other appointments. Please contact support if you need another time.") }}</p>
      </section>
      <p v-if="attendance?.visits.some(visit => Number(visit.appointmentId) === Number(a.id))">
        {{ attendance.visits.find(visit => Number(visit.appointmentId) === Number(a.id))?.waived ? ft('Attendance strike waived') : ft('Counts toward this year’s Medicaid attendance policy') }}
      </p>
      <div v-for="request in a.requests" :key="request.id" class="request">
        <strong>{{ request.requestedBy }} requested {{ request.type === 'cancel' ? 'cancellation' : 'rescheduling' }}</strong>
        <p>{{ request.reason }}</p><p>{{ request.status === 'pending' ? ft('Waiting for provider approval') : request.status }}<span v-if="request.decidedBy"> · {{ request.decidedBy }}</span></p>
        <p v-if="request.decisionReason">{{ request.decisionReason }}</p>
      </div>
      <div v-if="canRequest(a)" class="appointment-actions"><button v-if="a.rsvp === 'unanswered' && a.canConfirm" type="button" :disabled="busy" @click="confirmAttendance(a)">{{ ft('Confirm appointment') }}</button><button type="button" @click="openAction(a,'reschedule')">{{ ft("Request a new time") }}</button><button type="button" @click="openAction(a,'cancel')">{{ a.serviceSetting?.isSchool ? ft('Report an absence') : ft('Cancel appointment') }}</button></div>
      <form v-if="canRequest(a) && editingId === a.id && draft(a).type==='reschedule'" :ref="el => { if(el && editingId === a.id) actionForm = el; }" @submit.prevent="submit(a)">
        <h4>{{ draft(a).type === 'reschedule' ? ft('Request a new time') : a.serviceSetting?.isSchool ? ft('Report an absence') : ft('Cancel appointment') }}</h4><button type="button" @click="editingId=null">{{ ft("Close without changes") }}</button>
        <label>{{ ft("Action") }} <select v-model="draft(a).type" @change="actionTypeChanged(a)"><option value="cancel">{{ ft("Cancel appointment") }}</option><option value="reschedule">{{ ft("Request rescheduling") }}</option></select></label>
        <label v-if="draft(a).type === 'cancel'">{{ ft("Cancel") }} <select v-model="draft(a).scope" @change="clearReview(a)"><option value="single">{{ ft("Only this appointment") }}</option><option value="future">{{ ft("All future sessions in this recurring series") }}</option></select></label>
        <label>{{ ft("Reason (required)") }}<textarea v-model="draft(a).reason" required maxlength="2000" rows="2" /></label>
        <p>{{ ft("Your reason will be visible to the authorized guardians and team.") }}</p>
        <section v-if="draft(a).type === 'cancel' && draft(a).review" aria-label="Cancellation fee review">
          <p><strong>{{ draft(a).review.totalFeeCents ? ft('Cancellation fee: {amount}', {amount:money(draft(a).review.totalFeeCents)}) : ft('No cancellation fee applies.') }}</strong></p>
          <p v-for="fee in draft(a).review.fees" :key="fee.appointmentId">{{ ft('Appointment #{id}: {amount}', {id: fee.appointmentId, amount:money(fee.feeCents)}) }}</p>
          <label><input v-model="draft(a).confirmed" type="checkbox" required /> {{ ft('I confirm cancellation of these sessions and acknowledge the {amount} total fee.', {amount: money(draft(a).review.totalFeeCents)}) }}</label>
        </section>
        <button :disabled="busy || !draft(a).reason.trim() || (draft(a).type === 'cancel' && draft(a).review && !draft(a).confirmed)">{{ draft(a).type === 'cancel' ? (!draft(a).review ? ft('Review cancellation') : draft(a).scope === 'future' ? ft('Cancel all future sessions') : ft('Confirm cancellation')) : ft('Request provider approval') }}</button>
      </form>
    </article></section>
    <GuardianCancellationDialog v-if="cancellationAppointment && !preview && !readOnly" :client-id="clientId" :appointment="cancellationAppointment" :initial-scope="cancellationScope" @close="cancellationAppointment=null" @completed="cancellationCompleted" />
  </section>
</template>
<script setup>
import { useFamilyLocale } from '../../composables/useFamilyLocale';
const { ft, locale: familyLocale } = useFamilyLocale();
import { ref, reactive, computed, watch, nextTick } from 'vue';
import { useRoute } from 'vue-router';
import GuardianReminderSchedule from './GuardianReminderSchedule.vue';
import GuardianCancellationDialog from './GuardianCancellationDialog.vue';
import GuardianServiceExitFeedback from './GuardianServiceExitFeedback.vue';
import GuardianClinicalBooking from './GuardianClinicalBooking.vue';
import SecureSessionCommentButton from '../session-comments/SecureSessionCommentButton.vue';
import SecureSessionCommentTip from '../session-comments/SecureSessionCommentTip.vue';
import { useAuthStore } from '../../store/auth';
import { getActivePinia } from 'pinia';
const authStore = getActivePinia() ? useAuthStore() : { user: null };
import {usePortalCareApi} from '../../composables/usePortalCareApi';
const api=usePortalCareApi();
const props=defineProps({agencyId:[Number,String],clientId:{type:Number,default:null},preview:{type:Boolean,default:false},familyNotifications:Boolean,readOnly:Boolean});
const emit=defineEmits(['notifications','service-ended','help']);
const editingId=ref(null),actionForm=ref(null);
const cancellationAppointment=ref(null),cancellationScope=ref('single');
const exitFeedbackId=ref(''),exitFeedbackDismissed=ref(false);
function openCancellation(a,scope='single'){cancellationScope.value=scope;cancellationAppointment.value=a;editingId.value=null;}
async function openAction(a,type){if(type==='cancel'){openCancellation(a);return;}draft(a).type=type;clearReview(a);editingId.value=a.id;await nextTick();actionForm.value?.scrollIntoView?.({block:'center'});actionForm.value?.querySelector('textarea')?.focus();}
async function cancellationCompleted(result){cancellationAppointment.value=null;notice.value=result.endsService?`Your services have ended. Our team has been notified. Future email and text notifications for this service are off. ${result.count} future appointments canceled. Your other services are unchanged.`:`${result.count} appointment(s) canceled.`;if(result.endsService){exitFeedbackId.value=result.id;exitFeedbackDismissed.value=false;}await load();if(result.endsService)emit('service-ended',result);}
const preferences=ref(null),preferenceNotice=ref('');
const attendance=ref(null),schoolAttendance=ref(null);
const appointments=ref([]),loading=ref(false),busy=ref(false),error=ref(''),notice=ref(''),drafts=reactive({});let sequence=0;
const selectedSlots = reactive({}), selectedFormats = reactive({});
const formats = slot => slot.availableFormats || (slot.modality === 'BOTH' ? ['IN_PERSON','VIRTUAL'] : [slot.modality]);
const selectedChoice = a => {
  const slot = a.replacementOffer?.slots?.find(s => s.key === selectedSlots[a.id]);
  if (!slot) return null;
  const allowed = formats(slot), modality = allowed.length === 1 ? allowed[0] : selectedFormats[a.id];
  return allowed.includes(modality) && modality ? { selectedKey: slot.key, selectedModality: modality } : null;
};
async function respondToOffer(a, action) {
  if (busy.value || props.preview) return;
  const choice = action === 'select' ? selectedChoice(a) : null;
  if (action === 'select' && a.replacementOffer.status === 'open' && !choice) return;
  const own = sequence; busy.value = true; error.value = ''; notice.value = '';
  try {
    const { data } = await api.post(`/guardian-portal/clients/${props.clientId}/appointments/${a.id}/replacement-offer`, { action, ...choice }, { skipGlobalLoading: true });
    if (own === sequence) {
      notice.value = data.status === 'confirmed'
        ? 'Your time has been reserved. Your provider will reach out if there are any changes to their schedule. Your other appointments stay scheduled.'
        : ['booking','requested'].includes(data.status) ? ft("We’re finishing your reservation automatically. No provider approval is needed. Your selection is held while booking finishes.")
          : 'Replacement offer declined. Your other appointments stay scheduled.';
      await load();
    }
  } catch (e) { if (own === sequence) error.value = e.response?.data?.error?.message || 'Could not save your choice. Refresh before trying again.'; }
  finally { busy.value = false; }
}
const draft=a=>drafts[a.id] ||= {type:'cancel',reason:'',scope:'single',confirmed:false};
const appointmentDate=value=>new Date(typeof value==='string'&&!/(Z|[+-]\d\d:\d\d)$/.test(value)?value.replace(' ','T')+'Z':value);
const learning=a=>['learning','tutoring'].includes(a.businessType);
const canJoin=a=>{
 if(props.readOnly || !a.joinUrl)return false;
 if(!learning(a))return true;
 const now=Date.now(),start=+appointmentDate(a.startAt),end=+appointmentDate(a.endAt);
 return !!start&&!!end&&now>=start-1800000&&now<=end+1800000&&['scheduled','confirmed','client_confirmed','in_progress'].includes(a.status);
};
const appointmentGroups = computed(() => {
 const pending = [], upcoming = [], history = [];
 for (const a of appointments.value) {
  if (a.status === 'reschedule_requested') pending.push(a);
  else if (!['completed','ended','no_show','no_show_pending','rescheduled','voided','late_canceled'].includes(a.status) && !/^cancel(?:ed|led)/.test(a.status) && +appointmentDate(a.endAt || a.startAt) >= Date.now()) upcoming.push(a);
  else history.push(a);
 }
 const byTime = (a,b) => appointmentDate(a.startAt) - appointmentDate(b.startAt);
 return [{label:'Upcoming appointments',rows:upcoming.sort(byTime)},
  {label:'Awaiting rescheduling',rows:pending.sort(byTime)},
  {label:'Past appointments',rows:history.sort((a,b)=>byTime(b,a))}].filter(group=>group.rows.length);
});
const canRequest=a=>!props.preview&&!props.readOnly&&!a.serviceEnded&&['scheduled','confirmed','client_confirmed'].includes(a.status)&&+appointmentDate(a.startAt)>Date.now();
const cancellationSuggestion=computed(()=>props.preview||props.readOnly?null:appointments.value.find(a=>!a.serviceEnded&&a.canEndServices!==false&&a.cancellationHint?.showEndServices)||null);
const when=(value,timeZone)=>appointmentDate(value).toLocaleString(familyLocale.value,{timeZone:timeZone||'America/Denver',dateStyle:'medium',timeStyle:'short'});
const endTime=(value,timeZone)=>appointmentDate(value).toLocaleTimeString(familyLocale.value,{timeZone:timeZone||'America/Denver',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
async function confirmAttendance(appointment) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    await api.post(`/guardian-portal/clients/${props.clientId}/appointments/${appointment.id}/confirm`, { agencyId:props.agencyId });
    notice.value = ft('Appointment confirmed.');
    await load();
  } catch (e) {
    error.value = e.response?.data?.error?.message || ft('Your response could not be saved. Try again or contact your care team.');
  } finally { busy.value = false; }
}
const route = useRoute();
let handledAction = '';
async function openLinkedAppointment() {
  if (props.readOnly) return;
  const urlQuery = new URLSearchParams(window.location.search);
  const requestedId = Number(route?.query.appointmentId ?? urlQuery.get('appointmentId'));
  const action = route?.query.appointmentAction ?? urlQuery.get('appointmentAction');
  const requested = appointments.value.find(a => Number(a.id) === requestedId);
  if (!requested) return;
  document.getElementById(`appointment-${requestedId}`)?.scrollIntoView?.({ block:'center' });
  const actionKey = `${requestedId}:${action}`;
  if (['cancel','reschedule'].includes(action) && handledAction !== actionKey && canRequest(requested)) {
    handledAction = actionKey;
    await openAction(requested, action);
  }
}
watch(() => [route?.query.appointmentId, route?.query.appointmentAction], openLinkedAppointment, {flush:'post'});
async function load(){const own=++sequence;appointments.value=[];attendance.value=null;schoolAttendance.value=null;preferences.value=null;preferenceNotice.value='';error.value='';if(!props.clientId||props.preview)return;loading.value=true;try{const {data}=await api.get(`/guardian-portal/clients/${props.clientId}/appointments`,{params:{agencyId:props.agencyId},skipGlobalLoading:true,timeout:15000});if(own===sequence) {
    schoolAttendance.value=data.schoolAttendance||null;attendance.value=data.attendance||null;
  loading.value=false;
  appointments.value=data.appointments||[];
  if (props.readOnly) return;
  const query=new URLSearchParams(window.location.search),requestedExit=query.get('serviceExit');
  if(!exitFeedbackDismissed.value&&!exitFeedbackId.value&&Number(query.get('clientId'))===props.clientId&&/^[0-9a-f-]{36}$/i.test(requestedExit||''))exitFeedbackId.value=requestedExit;
  await nextTick();
  await openLinkedAppointment();
  if (props.familyNotifications) return;
  const response=await api.get(`/guardian-portal/clients/${props.clientId}/reminder-preferences`,{skipGlobalLoading:true});
  if(own===sequence)preferences.value=response.data;
}}catch(e){if(own===sequence)error.value=e.response?.data?.error?.message||ft("Appointments could not be loaded.");}finally{if(own===sequence)loading.value=false;}}
async function savePreferences(){const own=sequence;busy.value=true;error.value='';preferenceNotice.value='';try{const{data}=await api.put(`/guardian-portal/clients/${props.clientId}/reminder-preferences`,preferences.value);if(own===sequence){preferences.value=data;preferenceNotice.value=ft("Your preferences were saved. Text delivery still requires recorded consent.");}}catch(e){error.value=e.response?.data?.error?.message||ft("Preferences could not be saved.");}finally{busy.value=false;}}
const money = cents => new Intl.NumberFormat(familyLocale.value, {style:'currency',currency:'USD'}).format(cents / 100);
function clearReview(a) { draft(a).review=null; draft(a).confirmed=false; }
function actionTypeChanged(a){clearReview(a);if(draft(a).type==='cancel')openCancellation(a);}
async function submit(a) {
  if (busy.value) return;
  const own=sequence, cancel=draft(a).type==='cancel';
  busy.value=true; error.value=''; notice.value='';
  try {
    const base=`/guardian-portal/clients/${props.clientId}/appointments/${a.id}`;
    if (cancel && !draft(a).review) {
      const {data}=await api.post(`${base}/cancel-preview`,draft(a));
      if (own===sequence) { draft(a).review=data; draft(a).confirmed=false; }
      return;
    }
    await api.post(`${base}/${cancel ? 'cancel' : 'requests'}`, {
      ...draft(a), acknowledgedFees: cancel ? draft(a).review?.fees : undefined
    });
    delete drafts[a.id]; editingId.value=null;
    if (own===sequence) { notice.value=cancel ? ft("Cancellation confirmed.") : ft("Rescheduling request sent for provider approval."); await load(); }
  } catch(e) {
    if (own===sequence) {
      if (cancel) clearReview(a);
      error.value=e.response?.data?.error?.message||'Your request could not be saved. Refresh to see current appointment status before retrying.';
    }
  } finally { busy.value=false; }
}
watch(()=>props.clientId,()=>{notice.value='';editingId.value=null;cancellationAppointment.value=null;exitFeedbackId.value='';exitFeedbackDismissed.value=false;Object.keys(drafts).forEach(k=>delete drafts[k]);Object.keys(selectedSlots).forEach(k=>delete selectedSlots[k]);Object.keys(selectedFormats).forEach(k=>delete selectedFormats[k]);load();},{immediate:true});
</script>
<style scoped>
.guardian-appointments article{margin:16px 0;padding:20px!important;border:1px solid #dce4ee;border-left:4px solid #2467a7;border-radius:12px;background:#fff}.guardian-appointments h3{font-size:20px;margin:0 0 8px}.appointment-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:16px}.appointment-actions button{background:#eff5fc;color:#174473;border:1px solid #c7d7e8;border-radius:8px}.guardian-appointments form{background:#f4f7fb;padding:18px;border-radius:10px;margin-top:16px}.guardian-appointments input[type=checkbox]{width:20px;height:20px}.guardian-appointments button{min-height:42px}

.replacement-offer{padding:14px;background:#f0f7ff;border:1px solid #cfdeed;border-radius:10px}.offer-actions{display:flex;gap:8px;flex-wrap:wrap}
.offer-time{padding:8px 0;border-bottom:1px solid #cfdeed}.offer-formats{margin:0 0 10px 24px;padding:8px 12px;border:1px solid #b4c3d2;border-radius:8px}.offer-formats legend{font-weight:600}
.guardian-appointments{padding:20px;background:white;border:1px solid #dce4ee;border-radius:12px;margin-top:20px}.guardian-appointments header{display:flex;align-items:center;justify-content:space-between}.guardian-appointments article{border-top:1px solid #dce4ee;padding:16px 0}.guardian-appointments p{color:#4b5f75}.guardian-appointments label{display:grid;gap:6px;margin:10px 0}.guardian-appointments textarea,.guardian-appointments select{padding:8px;border:1px solid #b4c3d2;border-radius:5px;max-width:100%}.guardian-appointments .request{padding:12px;background:#f1f6fc;margin:10px 0}.guardian-appointments button{padding:8px 12px;cursor:pointer}
</style>
