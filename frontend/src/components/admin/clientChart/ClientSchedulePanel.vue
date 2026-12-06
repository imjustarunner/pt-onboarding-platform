<template>
 <section aria-label="Client scheduling">
  <div class="schedule-head">
    <h3>Appointments</h3>
    <button type="button" class="btn btn-secondary" @click="calendarOpen = !calendarOpen">{{ calendarOpen ? 'Appointment list' : 'Book on provider calendar' }}</button>
  </div>
  <div v-if="!calendarOpen">
    <p v-if="appointmentsError" role="alert">{{ appointmentsError }}</p>
    <p v-else-if="appointmentsLoading" role="status">Loading appointments…</p>
    <template v-else>
      <section v-if="appointments.attendance" class="attendance-summary">
        <h4>Attendance overview</h4>
        <dl>
          <div v-for="metric in attendanceMetrics" :key="metric.key">
            <dt>{{ metric.label }}</dt><dd>{{ appointments.attendance[metric.key] }}<span v-if="metric.ratio"> / {{ appointments.attendance.total }}</span></dd>
          </div>
        </dl>
      </section>
      <section v-if="appointments.strikes?.records?.length" class="appointment-list">
        <h4>Medicaid attendance · {{ appointments.strikes.year }}</h4>
        <p>{{ appointments.strikes.records.filter(strike => !strike.terminationRecommendationWaived).length }} active of 3 · {{ appointments.strikes.records.filter(strike => strike.terminationRecommendationWaived).length }} waived</p>
        <p v-if="appointments.strikes.records.filter(strike => !strike.terminationRecommendationWaived).length >= 3">Review the attendance history before changing services.</p>
        <ul><li v-for="strike in appointments.strikes.records" :key="strike.id">
          <strong>{{ appointmentDate({start_at:strike.struckAt}) }}</strong>
          <span>{{ strike.eventKind === 'no_show' ? 'No-show' : 'Late cancel' }}</span>
          <span v-if="strike.terminationRecommendationWaived">Waived by {{ strike.waivedByName || 'staff' }}{{ strike.terminationWaivedAt ? ' · ' + appointmentDate({start_at:strike.terminationWaivedAt}) : '' }} · {{ strike.terminationWaiverReason?.replaceAll('_', ' ') }}</span>
          <button v-else-if="Number(strike.providerUserId) === Number(auth.user?.id)" class="btn btn-secondary" type="button" @click="waiverId = strike.id; waiverReason = ''">Waive strike</button>
          <form v-if="waiverId === strike.id" @submit.prevent="waiveStrike(strike.appointmentId)">
            <label>Waiver reason <input v-model.trim="waiverReason" required maxlength="255" /></label>
            <button class="btn btn-primary" :disabled="savingWaiver || !waiverReason">Save waiver</button>
            <button class="btn btn-secondary" type="button" :disabled="savingWaiver" @click="waiverId = null">Cancel</button>
          </form>
        </li></ul>
        <p v-if="waiverError" role="alert">{{ waiverError }}</p>
      </section>
      <section v-for="group in appointmentGroups" :key="group.label" class="appointment-list">
        <h4>{{ group.label }}</h4>
        <p v-if="!group.rows.length">No appointments to show.</p>
        <ul v-else><li v-for="row in group.rows" :key="row.id">
          <RouterLink class="appointment-open" :to="clientAppointmentRoute(row,{agencyId:client.agency_id,organizationSlug:route.params.organizationSlug})">{{ appointmentDate(row) }}</RouterLink>
          <span>{{ row.provider_name }} · {{ row.displayStatus || String(row.status||'').replaceAll('_', ' ') }}<template v-if="row.cancellation_origin"> · {{ origins[row.cancellation_origin] }}</template></span>
        </li></ul>
      </section>
      <button v-if="historyPage" type="button" class="btn btn-secondary" @click="historyPage--">Newer appointments</button>
      <button v-if="appointments.moreHistory" type="button" class="btn btn-secondary" @click="historyPage++">Older appointments</button>
    </template>
  </div>
  <template v-else>
  <p v-if="loading" role="status">Loading assigned providers…</p><p v-if="error" role="alert">{{error}}</p>
  <p v-if="!loading && !providers.length">Assign a provider under Account → Assignments to schedule this client.</p>
  <label v-if="providers.length">Provider<select v-model="selected"><option v-for="provider in providers" :key="provider.id" :value="provider.id">{{provider.name}}</option></select></label>
  <p v-if="selected">Choose a time to book this client.</p>
  <ScheduleAvailabilityGrid v-if="selected" :key="`${client.id}:${selected}`" :user-id="Number(selected)" :agency-id="Number(client.agency_id)" :mode="Number(selected)===Number(auth.user?.id)?'self':'admin'" :booking-client-id="Number(client.id)" :compact-page-chrome="true" :show-company-events-calendar-button="false" />
  </template>
 </section>
</template>
<script setup>
import {computed,defineAsyncComponent,onBeforeUnmount,ref,watch} from 'vue';
import api from '../../../services/api';
import { useRoute, RouterLink } from 'vue-router';
import { clientAppointmentRoute } from '../../../utils/clientChartNavigation.js';
import {useAuthStore} from '../../../store/auth';
const ScheduleAvailabilityGrid=defineAsyncComponent(()=>import('../../schedule/ScheduleAvailabilityGrid.vue'));
const props=defineProps({client:{type:Object,required:true}}),auth=useAuthStore();
const route = useRoute();
const providers=ref([]),selected=ref(0),loading=ref(false),error=ref('');let generation=0;
const calendarOpen=ref(false),appointments=ref({upcoming:[],history:[]}),historyPage=ref(0);
const appointmentsError=ref(''),appointmentsLoading=ref(false);
const origins = { family:'Client or guardian', provider:'Provider', neutral:'School, agency or external reason', unknown:'Reason not classified' };
const attendanceMetrics = [
  {key:'completed',label:'Attended',ratio:true}, {key:'canceled',label:'Canceled',ratio:true},
  {key:'family',label:'Canceled by family',ratio:true}, {key:'provider',label:'Canceled by provider',ratio:true},
  {key:'neutral',label:'External or organization',ratio:true}, {key:'unknown',label:'Unclassified cancellation',ratio:true},
  {key:'noShow',label:'No-shows',ratio:true}, {key:'rescheduled',label:'Rescheduled'},
  {key:'awaitingOutcome',label:'Awaiting outcome'}
];
const waiverId = ref(null), waiverReason = ref(''), waiverError = ref(''), savingWaiver = ref(false), refresh = ref(0);
async function waiveStrike(appointmentId) {
  savingWaiver.value = true;
  waiverError.value = '';
  try {
    await api.post(`/clients/${props.client.id}/chart-appointments/${appointmentId}/waive-strike`,
      {reason:waiverReason.value}, {params:{agencyId:props.client.agency_id},skipGlobalLoading:true});
    waiverId.value = null;
    refresh.value++;
  } catch (error) {
    waiverError.value = error.response?.data?.error?.message || 'The waiver could not be saved.';
  } finally {
    savingWaiver.value = false;
  }
}
const appointmentGroups=computed(()=>[{label:'Upcoming',rows:appointments.value.upcoming},{label:'Appointment history',rows:appointments.value.history}]);
let appointmentRun=0;
function appointmentDate(row) {
  const raw=row.start_at;
  const date=new Date(String(raw||'').replace(' ','T').replace(/(\d{2}:\d{2}:\d{2})$/, '$1Z'));
  if(!Number.isFinite(+date))return 'Date unavailable';
  try{return new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short',timeZone:row.source_timezone||'America/Denver'}).format(date);}
  catch{return date.toLocaleString();}
}
watch(()=>[props.client.id,props.client.agency_id,historyPage.value,calendarOpen.value,refresh.value],async()=>{
  const run=++appointmentRun;
  if(calendarOpen.value)return;
  appointmentsLoading.value=true;
  appointmentsError.value='';
  try{
    const {data}=await api.get(`/clients/${props.client.id}/chart-appointments`,{params:{agencyId:props.client.agency_id,historyPage:historyPage.value},headers:{'X-Agency-Id':String(props.client.agency_id)},skipGlobalLoading:true});
    if(run===appointmentRun)appointments.value={upcoming:data?.upcoming||[],history:data?.history||[],moreHistory:data?.moreHistory===true,attendance:data?.attendance,strikes:data?.strikes};
  }catch(error){
    if(run===appointmentRun)appointmentsError.value=error.response?.data?.error?.message||'Appointments could not be loaded.';
  }finally{
    if(run===appointmentRun)appointmentsLoading.value=false;
  }
},{immediate:true});
watch(()=>[props.client.id,props.client.agency_id],async()=>{
 const own=++generation;providers.value=[];selected.value=0;loading.value=true;error.value='';
 try{
  const {data}=await api.get(`/clients/${props.client.id}/service-enrollments`,{params:{agencyId:Number(props.client.agency_id)},headers:{'X-Agency-Id':String(props.client.agency_id)},skipGlobalLoading:true});
  if(own!==generation)return;
  const rows=(data.services||[]).filter(row=>Number(row.is_active)===1 && (!row.agency_id || Number(row.agency_id)===Number(props.client.agency_id))).flatMap(row=>row.providers?.length?row.providers:[row]);
  const values=rows.map(row=>({id:Number(row.provider_user_id),name:row.provider_name||`Provider #${row.provider_user_id}`})).filter(row=>row.id>0);
  if(!data.services?.length&&Number(props.client.provider_id)>0)values.push({id:Number(props.client.provider_id),name:props.client.provider_name||`Provider #${props.client.provider_id}`});
  const manager=['super_admin','admin','support','staff','clinical_practice_assistant','schedule_manager'].includes(auth.user?.role);
  providers.value=[...new Map(values.filter(row=>manager||row.id===Number(auth.user?.id)).map(row=>[row.id,row])).values()];selected.value=providers.value[0]?.id||0;
 }catch(e){if(own===generation)error.value=e.response?.data?.error?.message||'Assigned providers could not be loaded.';}finally{if(own===generation)loading.value=false;}
},{immediate:true});
defineExpose({openCalendar:()=>{calendarOpen.value=true;}});
onBeforeUnmount(()=>{generation++;appointmentRun++;});
</script>
<style scoped>
.attendance-summary { padding: 16px; margin: 12px 0; border: 1px solid #dbe4ef; border-radius: 12px; }
.attendance-summary h4 { margin-top: 0; }
.attendance-summary dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 12px; margin: 0; }
.attendance-summary dd { font-weight: 700; margin: 3px 0 0; }
.schedule-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px}.appointment-list ul{list-style:none;padding:0}.appointment-list li{display:flex;flex-wrap:wrap;gap:8px 18px;padding:9px 0;border-bottom:1px solid #dbe4ef}.appointment-list{margin:14px 0}label{display:grid;gap:6px;max-width:340px;margin:12px 0}select{padding:9px;border:1px solid #b9ccd8;border-radius:8px;background:white;font:inherit}[role=alert]{color:#a12828}</style>
