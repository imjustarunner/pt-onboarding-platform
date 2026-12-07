<template>
 <PlotlineCompanyFrame :brand="company?.brand" context="Your company workspace">
  <template #product-action><router-link to="/plotline/app">Switch workspace</router-link></template>
  <main class="pl-company-home">
   <p v-if="loading" role="status">Opening your company…</p><p v-if="error" class="pl-alert error" role="alert">{{error}}</p>
   <template v-if="company"><p class="pl-eyebrow">Start small. Keep growing.</p><h1 class="pl-company-title">Welcome to {{company.name}}.</h1><p>This is your people operations workspace. Choose one next step; everything else can wait.</p>
    <p class="pl-alert">{{company.trial.canWrite?`${company.trial.daysRemaining} days left in your trial`:'Your trial has ended · Read-only'}} · Ends {{trialEnd}}. No card required. No automatic charge.</p>
    <div class="pl-home-grid"><article v-for="step in steps" :key="step.title" class="pl-company-card"><p class="pl-eyebrow">{{step.label}}</p><h2>{{step.title}}</h2><p>{{step.description}}</p><router-link class="pl-company-action" :to="step.to">{{step.action}}</router-link></article></div>
    <section v-if="company.isOwner" class="pl-company-card pl-publication"><h2>Your public front door</h2><p>{{company.careersPublished?'Your careers page is published.':'Your careers page is private. Review your company copy and jobs before publishing.'}}</p><a v-if="company.careersPublished" :href="`https://plotlinepo.com/${company.slug}`" target="_blank" rel="noopener noreferrer">Open your careers page ↗</a><label class="pl-check"><input v-model="publicationReviewed" type="checkbox"><span>I reviewed the company copy and job postings.</span></label><button :disabled="busy||!publicationReviewed||!company.trial.canWrite" @click="setPublication">{{company.careersPublished?'Unpublish careers page':'Publish careers page'}}</button></section>
    <details v-if="company.isOwner" class="pl-company-card"><summary>Company activity</summary><button :disabled="busy" @click="loadAudit">Load recent activity</button><ul><li v-for="event in events" :key="event.id">{{event.action}} · Actor {{event.actorUserId}} · {{event.createdAt}} <span v-if="event.metadata?.automationActor">· QA automation</span> <router-link v-if="event.metadata?.jobId" :to="`/${company.slug}/admin/careers/jobs#job-${Number(event.metadata.jobId)}`">Open job #{{ event.metadata.jobId }}</router-link><span v-if="event.metadata?.formId"> · Form #{{ event.metadata.formId }}</span></li></ul></details>
    <div class="pl-actions"><button v-if="company.isOwner" :disabled="busy||company.trial.continuationRequested" @click="requestContinuation">{{company.trial.continuationRequested?'Continuation requested':'Ask about continuing after the trial'}}</button><router-link to="/plotline/start">Get setup help</router-link><router-link to="/plotline/app">Your companies</router-link></div><p v-if="message" class="pl-alert" role="status">{{message}}</p>
   </template>
  </main>
 </PlotlineCompanyFrame>
</template>
<script setup>
import {computed,onMounted,onUnmounted,ref,watch} from 'vue';
import {useRoute} from 'vue-router';
import {useAuthStore} from '../store/auth';
import {captureOrganizationNavigation} from '../utils/organizationNavigation.js';
import {useAgencyStore} from '../store/agency';
import api from '../services/api';
import PlotlineCompanyFrame from '../components/plotline/PlotlineCompanyFrame.vue';
const props = defineProps({ agencyId: {type:Number, default:null} });
const route=useRoute(),agencies=useAgencyStore(),company=ref(null),loading=ref(false),busy=ref(false),error=ref(''),message=ref(''),publicationReviewed=ref(false),events=ref([]);
const config={headers:{'X-Plotline-Request':'1'},skipGlobalLoading:true,skipAuthRedirect:true};
const companyId = computed(() => Number(props.agencyId || route.params.agencyId));
const base = computed(() => `/plotline/companies/${companyId.value}`);
const trialEnd=computed(()=>new Intl.DateTimeFormat('en',{timeZone:company.value.timezone,dateStyle:'medium',timeStyle:'short'}).format(new Date(company.value.trial.trialEndsAt))+` (${company.value.timezone})`);
const steps=computed(()=>{const c=company.value,p=`/${c.slug}`;return [
 {label:'Make it yours',title:'Bring your brand along',description:'Choose colors and a style. Add your logo and mission whenever you’re ready.',action:'Edit branding',to:`/plotline/brand/${c.agencyId}`},
 {label:'Find your people',title:'Create your first job',description:'Start with one role. Review its description and application before publishing.',action:'Create a job',to:`${p}/admin/careers/jobs`},
 {label:'See the journey',title:'Your hiring workspace',description:'Welcome applicants, plan interviews and keep the next step clear.',action:'Open hiring',to:`${p}/admin/hiring`},
 {label:'Prepare a welcome',title:'Set up onboarding',description:'Build a small, useful first set of documents and training for your new hires.',action:'Open onboarding',to:`${p}/admin/onboarding`},
 ...(c.isOwner ? [
  {label:'Training', title:'Build a lesson', description:'Start with a first-day welcome, a procedure, or a blank lesson.', action:'Open Training Studio', to:`${p}/admin/modules/studio`},
  {label:'Agreements', title:'Create company contracts', description:'Enter your terms, review the agreement, and assign it for signature.', action:'Open contracts', to:`${p}/admin/contracts`},
  {label:'Policies', title:'Create your workplace handbook', description:'Fill in guided sections or write your own, then publish it for your team.', action:'Open handbook editor', to:`${p}/admin/workplace-handbook`}
 ] : [])
 ];});
const auth = useAuthStore();
let generation = 0;
onUnmounted(() => { generation++; });
async function load() {
  const run = ++generation;
  const id = companyId.value;
  const sameNavigation = captureOrganizationNavigation(auth);
  const current = () => run === generation && companyId.value === id && sameNavigation();
  loading.value = true;
  error.value = '';
  company.value = null;
  events.value = [];
  busy.value = false;
  publicationReviewed.value = false;
  message.value = '';
  try {
    const options = { ...config, headers: { ...config.headers, 'X-Agency-Id': String(id) } };
    const { data: target } = await api.get(base.value, options);
    if (!current()) return;
    if (Number(target?.agencyId) !== id) throw new Error('Unexpected company response');
    const { data: memberships } = await api.get('/users/me/agencies', options);
    if (!current()) return;
    const selected = memberships.find(row => Number(row.id) === id);
    if (selected) agencies.setNavigationSlug(selected.portal_url || selected.slug);
    agencies.applyLoginAgencies(memberships);
    if (selected) agencies.setCurrentAgency({
      ...selected, theme_settings: { ...selected.theme_settings, plotlineBrand: target.brand }
    });
    company.value = target;
  } catch (e) {
    if (current()) error.value = e.response?.data?.error?.message || 'We couldn’t open that company. Please refresh to retry.';
  } finally {
    if (run === generation) loading.value = false;
  }
}
async function run(action) {
  if (busy.value || !company.value) return;
  const run = generation, id = companyId.value;
  const sameNavigation = captureOrganizationNavigation(auth);
  const current = () => run === generation && id === companyId.value && sameNavigation();
  busy.value = true;
  error.value = '';
  try { await action(current); }
  catch (e) { if (current()) error.value = e.response?.data?.error?.message || 'We couldn’t save that change. Please retry.'; }
  finally { if (run === generation) busy.value = false; }
}
const setPublication = () => run(async current => {
  const {data} = await api.post(`${base.value}/publication`, {
    published: !company.value.careersPublished, reviewed: publicationReviewed.value
  }, config);
  if (!current()) return;
  company.value.careersPublished = data.published;
  publicationReviewed.value = false;
});
const requestContinuation = () => run(async current => {
  const {data} = await api.post(`${base.value}/continuation`, {}, config);
  if (!current() || Number(data?.agencyId) !== companyId.value) return;
  company.value = data;
  message.value = 'Your request is saved. Contact Plotline through setup help to discuss the next step. No charge was made.';
});
const loadAudit = () => run(async current => {
  const {data} = await api.get(`${base.value}/audit`, config);
  if (current()) events.value = data.events;
});
watch(companyId, load);
onMounted(load);
</script>
<style scoped>
.pl-company-home{max-width:1120px;margin:auto;padding:36px 24px;min-height:80vh}.pl-home-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px;margin:28px 0}.pl-home-grid h2{font-size:24px}.pl-publication,details{margin:22px 0}summary{cursor:pointer;font-weight:600}li{overflow-wrap:anywhere;font-size:13px;margin-top:12px}@media(max-width:650px){.pl-home-grid{grid-template-columns:1fr}.pl-company-home{padding:24px 16px}}
</style>
