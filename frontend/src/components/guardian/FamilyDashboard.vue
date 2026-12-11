<template>
<section class="family-dashboard">
  <div class="family-quick">
    <button v-if="hasPage('family_billing')" type="button" @click="$emit('navigate','family_billing')">{{ ft(learningOnly ? 'Balances & payments' : 'Billing & insurance') }}</button>
    <button v-if="hasPage('documents')" type="button" @click="$emit('navigate','documents')">{{ ft('Tasks & documents') }}</button>
  </div>
  <p v-if="errors.length" role="alert">{{ errors.join(' ') }} <button @click="load">{{ ft("Retry") }}</button></p>
  <p v-if="restrictedProfiles.length" role="status">{{ ft(learningOnly ? 'Some linked profiles have restricted record access. Open Tasks & documents for pending enrollment, or contact your tutoring office. Appointments and records for those profiles are not loaded here.' : 'Some linked profiles have restricted record access. Open Tasks & documents for pending enrollment, or contact your office. Appointments and records for those profiles are not loaded here.') }}</p>
  <div v-if="readableProfiles.length || preview" class="family-summary-grid">
    <article v-if="appointmentsVisible"><h2>{{ ft("Upcoming appointments") }}</h2><ul><li v-for="a in upcoming" :key="`${a.clientId}:${a.id}`"><button @click="$emit('profile',a.clientId,'appointments',a.agencyId,a.serviceId)"><strong>{{ a.name }}</strong><span>{{ when(a.startAt,a.timeZone) }}</span><small>{{ a.providerName }} · {{ a.agencyName }}</small><span class="visit-link">{{ ft(readOnly ? 'Appointments' : 'RSVP or view visit') }}</span></button><a v-if="!readOnly && a.joinUrl" :href="a.joinUrl" target="_blank" rel="noopener">{{ ft("Join online appointment →") }}</a></li></ul><p v-if="pendingVisits && !upcoming.length" role="status" class="section-loading">{{ ft("Loading visits…") }}</p><p v-if="!pendingVisits&&!visitsFailed&&!upcoming.length">{{ ft("No upcoming appointments are shared with your account.") }}</p></article>
    <article><h2>{{ ft("Your assigned balance") }}</h2><strong class="total">{{ balanceLoading ? ft('Loading…') : balanceFailed ? ft('Unavailable') : money(totalDue) }}</strong><p>{{ ft("For the organizations linked to your family. Shared statements assigned to another payer are not included.") }}</p><button @click="$emit('navigate','family_billing')">{{ ft("View balances & receipts →") }}</button></article>
    <article v-if="appointmentsVisible"><h2>{{ ft("Recent appointments") }}</h2><ul><li v-for="a in recent" :key="`${a.clientId}:${a.id}`"><button @click="$emit('profile',a.clientId,'appointments',a.agencyId,a.serviceId)"><strong>{{ a.name }}</strong><span>{{ when(a.startAt,a.timeZone) }}</span><small>{{ String(a.status).replaceAll('_',' ') }} · {{ a.providerName }}</small></button></li></ul><p v-if="!pendingVisits&&!visitsFailed&&!recent.length">{{ ft("No recent appointments to show.") }}</p></article>
    <article v-if="!readOnly"><h2>{{ ft(teamHeading) }}</h2><ul><li v-for="t in threads" :key="t.thread_id || `${t.client_id}:${t.agency_id}:${t.service_id}`"><button @click="$emit('profile',t.client_id,'messages',t.agency_id,t.service_id)"><strong>{{ teamName(t) }}</strong><span>{{ personName(t.client_id) }}</span><small>{{ ft("Open secure messages →") }}</small></button></li></ul><ul v-if="schoolProviders.length" class="school-care-team"><li v-for="person in schoolProviders" :key="person.key"><img v-if="person.photo_url" :src="person.photo_url" :alt="person.name" /><strong>{{ person.name }}<template v-if="person.credential">, {{ person.credential }}</template></strong><span>{{ person.childName }} · {{ person.schoolName }}</span><p v-if="person.bio">{{ person.bio.length>240?person.bio.slice(0,240)+'…':person.bio }}</p><a v-if="person.profile_url" :href="person.profile_url" target="_blank" rel="noopener noreferrer">{{ ft('Public profile') }}</a></li></ul><p v-if="!pendingMessages&&!messagesFailed&&!threads.length&&!schoolProviders.length">{{ ft("Your teams will appear when they are assigned.") }}</p></article>
    <article v-if="!readOnly"><h2>{{ ft("Recent messages") }}</h2><ul><li v-for="t in recentThreads" :key="t.thread_id || `${t.client_id}:${t.agency_id}:${t.service_id}`"><button @click="$emit('profile',t.client_id,'messages',t.agency_id,t.service_id)"><strong>{{ personName(t.client_id) }}</strong><span>{{ t.last_message_at ? when(t.last_message_at) : ft('Open conversation') }}</span><small>{{ t.unread_count ? `${t.unread_count} unread` : ft('View conversation →') }}</small></button></li></ul><p v-if="pendingMessages" role="status" class="section-loading">{{ ft("Loading messages…") }}</p><p v-if="!pendingMessages&&!messagesFailed&&!recentThreads.length">{{ ft("No recent secure messages.") }}</p><button @click="$emit('navigate','family_messages')">{{ ft("All conversations →") }}</button></article>
  </div>
  <div class="family-quick">
    <button v-if="!preview && hasPage('enroll')" type="button" @click="$emit('navigate','enroll')">{{ ft('Enroll in services') }}</button>
    <button v-if="hasPage('help')" type="button" @click="$emit('navigate','help')">{{ ft('Contact your team') }}</button>
  </div>
</section>
</template>
<script setup>
import { useFamilyLocale } from '../../composables/useFamilyLocale';
import { familyProfileHasRecordAccess, familyProfilesLearningOnly } from '../../utils/familyPortalContext.js';
const { ft, locale: familyLocale } = useFamilyLocale();
import {computed,inject,ref,watch,onBeforeUnmount} from 'vue';import baseApi from '../../services/api';
const api = inject('portalReadApi', baseApi);
const props=defineProps({profiles:{type:Array,default:()=>[]},preview:Boolean,readOnly:Boolean,appointmentsVisible:{type:Boolean,default:true},navigation:{type:Array,default:()=>[]} });
defineEmits(['navigate','profile']);
const hasPage = key => props.navigation.some(item => item.key === key);
const learningOnly=computed(()=>familyProfilesLearningOnly(props.profiles));
const teamHeading=computed(()=>learningOnly.value?'Your learning team':props.profiles.some(p=>familyProfilesLearningOnly([p]))?'Your care & learning teams':'Your care team');
const readableProfiles=computed(()=>props.profiles.filter(familyProfileHasRecordAccess));
const schoolProviders=computed(()=>{
 const people=new Map();
 for(const profile of readableProfiles.value) for(const context of profile.care_contexts?.length?profile.care_contexts:[profile]) {
  for(const school of context.school_affiliations||profile.school_affiliations||[]) for(const provider of school.providers||[]) {
   if(school.status==='former'||provider.status==='former')continue;
   const key=`${profile.client_id}:${context.agency_id}:${provider.id||provider.name}`;
   people.set(key,{...provider,key,childName:profile.full_name||profile.initials||ft('Profile'),schoolName:school.name});
  }
 }
 return [...people.values()];
});
const restrictedProfiles=computed(()=>props.profiles.filter(profile=>!familyProfileHasRecordAccess(profile)));
const errors=ref([]),appointments=ref([]),balances=ref([]),threads=ref([]),balanceFailed=ref(false),pendingBalanceReads=ref(0);let seq=0;
const pendingVisits = ref(0), pendingMessages = ref(false), visitsFailed = ref(false), messagesFailed = ref(false);
const balanceLoading=computed(()=>pendingBalanceReads.value>0);
const teamName=thread=>{
 const assigned=(thread.participants||[]).filter(person=>person.role==='provider');
 if(assigned.length)return [...new Set(assigned.map(person=>person.name).filter(Boolean))].join(', ');
 if(thread.provider)return [thread.provider.first_name,thread.provider.last_name].filter(Boolean).join(' ');
 const profile=props.profiles.find(p=>Number(p.client_id)===Number(thread.client_id));
 const contexts=profile?.care_contexts?.length?profile.care_contexts:[profile];
 const services=contexts.filter(Boolean).filter(c=>Number(c.agency_id)===Number(thread.agency_id)).flatMap(c=>c.services||[]);
 const service=services.find(s=>Number(s.id)===Number(thread.service_id));
 const names=[...new Set(services.map(s=>s.provider_name).filter(Boolean))];
 return service?.provider_name||(names.length===1?names[0]:ft('Your service team'));
};
const personName=id=>{const p=props.profiles.find(p=>Number(p.client_id)===Number(id));return p?.full_name||p?.initials||ft("Profile");};
const money=n=>new Intl.NumberFormat(familyLocale.value,{style:'currency',currency:'USD'}).format(n/100);
const when=(v,tz='America/Denver')=>new Date(v).toLocaleString(familyLocale.value,{timeZone:tz||'America/Denver',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
const totalDue=computed(()=>balances.value.filter(r=>r.isOwnShare&&!r.paymentStatus).reduce((n,r)=>n+Math.max(0,Number(r.dueCents)||0),0));
const upcoming=computed(()=>appointments.value.filter(a=>new Date(a.startAt)>=new Date()&&['scheduled','confirmed','client_confirmed'].includes(a.status)).sort((a,b)=>new Date(a.startAt)-new Date(b.startAt)).slice(0,6));
const recent=computed(()=>appointments.value.filter(a=>new Date(a.startAt)<new Date()).sort((a,b)=>new Date(b.startAt)-new Date(a.startAt)).slice(0,5));
const recentThreads=computed(()=>threads.value.filter(t=>t.thread_id&&(t.last_message_at||t.lastMessageAt||t.unread_count)).sort((a,b)=>new Date(b.last_message_at||b.lastMessageAt||0)-new Date(a.last_message_at||a.lastMessageAt||0)).slice(0,4));
async function load(){const run=++seq;appointments.value=[];balances.value=[];threads.value=[];errors.value=[];balanceFailed.value=false;pendingBalanceReads.value=0;pendingVisits.value=0;pendingMessages.value=false;visitsFailed.value=false;messagesFailed.value=false;if(props.preview||!readableProfiles.value.length)return;
 const contexts=readableProfiles.value.flatMap(p=>(p.care_contexts?.length?p.care_contexts:[p]).flatMap(c=>(c.services?.length?c.services:[null]).map(service=>({...p,...c,serviceId:service?.id}))));
 const agencies=[...new Set(contexts.map(p=>Number(p.agency_id)))];
 const visitContexts = props.appointmentsVisible ? contexts : [];
 const jobs=[...visitContexts.map(p=>({kind:'appointments',p,run:()=>api.get(`/guardian-portal/clients/${p.client_id}/appointments`,{params:{agencyId:p.agency_id,serviceId:p.serviceId},skipGlobalLoading:true})})),...agencies.map(agencyId=>({kind:'balances',run:()=>api.get('/family-billing/balances',{params:{agencyId},skipGlobalLoading:true})}))];
 if (!props.readOnly) jobs.push({kind:'messages',run:()=>api.get('/guardian-portal/messages',{skipGlobalLoading:true})});
 pendingBalanceReads.value=agencies.length;pendingVisits.value=visitContexts.length;pendingMessages.value=!props.readOnly;
 const settle=(j,r)=>{if(run!==seq)return;if(j.kind==='balances')pendingBalanceReads.value--;
 if(j.kind==='appointments'){pendingVisits.value--; if(r.status==='rejected')visitsFailed.value=true;}
 if(j.kind==='messages'){pendingMessages.value=false; if(r.status==='rejected')messagesFailed.value=true;} if(r.status==='rejected'){if(j.kind==='balances')balanceFailed.value=true;if(r.reason?.response?.status!==403)errors.value.push(`${j.kind==='balances'?'Some balances':j.kind==='messages'?'Messages':'Some appointments'} could not be loaded.`);return;}const d=r.value.data;if(j.kind==='appointments')appointments.value.push(...(d.appointments||[]).map(a=>({...a,clientId:j.p.client_id,name:personName(j.p.client_id),agencyId:j.p.agency_id,agencyName:j.p.agency_name,serviceId:j.p.serviceId||j.p.services?.find(s=>(!s.provider_user_id||Number(s.provider_user_id)===Number(a.providerUserId))&&(s.service_kind==='tutoring'?['learning','tutoring'].includes(a.businessType):s.service_kind==='counseling'?['mental_health','healthcare'].includes(a.businessType):s.service_kind===a.businessType))?.id})));else if(j.kind==='balances')balances.value.push(...(d.balances||[]));else threads.value=d.threads||[];};
 await Promise.allSettled(jobs.map(j=>j.run().then(value=>settle(j,{status:'fulfilled',value}),reason=>settle(j,{status:'rejected',reason}))));if(run!==seq)return;appointments.value=[...new Map(appointments.value.map(a=>[`${a.agencyId}:${a.clientId}:${a.id}`,a])).values()];errors.value=[...new Set(errors.value)];
}
watch(()=>[JSON.stringify(props.profiles.map(p=>[p.client_id,p.agency_id,p.care_contexts,p.no_view,p.guardian_portal_locked,p.permissions_json])),props.preview,props.appointmentsVisible],load,{immediate:true});
onBeforeUnmount(()=>{seq++;});
</script>
<style scoped>
.school-care-team img { width:56px; height:56px; border-radius:50%; object-fit:cover; }
.family-dashboard{display:grid;gap:20px;margin-bottom:28px}.family-quick{display:flex;gap:10px;flex-wrap:wrap}.family-summary-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.family-summary-grid article{padding:22px;background:white;border:1px solid #d7e3ef;border-radius:14px}.family-summary-grid h2{font-size:18px;margin:0 0 14px;color:#173451}.total{font-size:32px}.family-summary-grid p{font-size:14px;line-height:1.6;color:#526784}.family-dashboard button,.family-dashboard a{font:inherit;color:#16457c;cursor:pointer}.family-quick button{border:1px solid #c9d8e7;border-radius:9px;padding:12px;background:white}.family-summary-grid button{border:0;background:transparent;text-align:left;padding:8px 0}.family-summary-grid ul{list-style:none;padding:0;margin:0}.family-summary-grid li+li{border-top:1px solid #e1e9f1}.family-summary-grid li button{display:grid;gap:4px;width:100%}.family-summary-grid small{color:#526784}[role=alert]{color:#a12727}@media(max-width:650px){.family-summary-grid{grid-template-columns:1fr}.family-summary-grid article{padding:18px}}
</style>

<style scoped>
.section-loading{padding:8px;border-radius:4px;background:#edf2f5}.family-summary-grid article{padding:14px}.family-summary-grid{gap:10px}.visit-link{color:var(--portal-accent);font-weight:650}.family-quick button{min-height:44px}
</style>
