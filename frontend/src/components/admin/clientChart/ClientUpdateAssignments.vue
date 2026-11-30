<template>
  <section ref="section" class="update-assignments" aria-label="Assignments">
    <header><h3>Assignments</h3><p>Review services, providers, agency memberships and scheduling defaults before finishing this client.</p></header>
    <p v-if="loading" role="status">Loading assignments…</p>
    <p v-if="workingDraftNotice" role="status">{{ workingDraftNotice }}</p><p v-if="assignmentDrafts.state.loadError || assignmentDrafts.state.sections.assignments?.error" role="alert">{{ assignmentDrafts.state.loadError || assignmentDrafts.state.sections.assignments?.error }} <button type="button" :disabled="busy" @click="retryWorkingDraft">Retry saving these choices</button></p>
    <p v-if="schoolSetupPending" role="status">School scheduling and billing defaults still need review.
      <button v-if="canSyncSchool" type="button" :disabled="busy" @click="retrySchoolSetup">Retry school setup</button>
    </p>
    <p v-if="error" role="alert">{{ error }} <button v-if="!loaded" type="button" @click="load">Retry</button></p>
    <fieldset class="assignment-services" :disabled="loading || saving || suggesting"><ClientServiceEnrollments ref="servicesPanel" auto-save-provider :key="`${agencyId}:${clientId}`" :client-id="clientId" :agency-id="agencyId" :organizations="scopedAffiliations" :initial-assignment="schoolSetupApplies ? {} : initialAssignment" :start-assigning="!!initialAssignment.providerId && !schoolSetupApplies" @loaded="onServicesLoaded" @updated="onServicesUpdated" @busy="servicesBusy=$event" @draft-change="scheduleWorkingDraft" /></fieldset>
    <template v-if="loaded">
      <h4>Agency memberships · {{ agencyName }}</h4>
      <form class="assignment-defaults" @submit.prevent="saveDefaults">
        <h5>Scheduling &amp; billing defaults</h5>
        <p>Place of service is the claim’s visit category. Billing location supplies the claim’s service address. The default office applies to visits scheduled at an office.</p>
        <div class="assignment-fields">
          <label>Default office<select v-model="draft.officeId" aria-label="Default office" :disabled="busy" @change="changeOffice"><option value="">Not set</option><option v-for="office in offices" :key="office.id" :value="String(office.id)">{{ office.name || office.label }}{{ office.street_address ? ` — ${office.street_address}` : '' }}</option></select></label>
          <label>Default place of service<select v-model="draft.pos" aria-label="Default place of service" :disabled="busy" @change="changePlaceOfService"><option value="">Not set</option><option value="11">11 — Office</option><option value="03">03 — School</option><option value="02">02 — Telehealth outside the home</option><option value="10">10 — Telehealth in the home</option><option value="12">12 — Patient’s residence</option><option value="49">49 — Independent clinic</option><option value="99">99 — Other place of service</option><option v-if="draft.pos && !['11','03','02','10','12','49','99'].includes(draft.pos)" :value="draft.pos">{{ draft.pos }}</option></select></label>
          <label>Default billing location<select v-model="draft.serviceLocationId" aria-label="Default billing location" :disabled="busy || !canReadBilling" @change="touched"><option value="">Not set</option><option v-if="draft.serviceLocationId && !locations.some(row=>String(row.id)===draft.serviceLocationId)" :value="draft.serviceLocationId">{{ schoolLocationLabel || `Saved billing location #${draft.serviceLocationId}` }}</option><option v-for="location in locationOptions" :key="location.id" :value="String(location.id)">{{ location.displayLabel }}</option></select></label>
        </div>
        <p v-if="hint" role="status">{{ hint }}</p>
        <div class="assignment-actions"><button v-if="!isSchool" type="button" :disabled="busy || !providerId" @click="suggestProvider(true)">Use provider office</button><button type="submit" :disabled="busy || !dirty">{{ saving ? 'Saving…' : 'Save defaults' }}</button><button v-if="dirty" type="button" :disabled="busy" @click="resetDefaults">Reset changes</button></div>
      </form>
      <section v-for="bucket in buckets" :key="bucket.type" class="assignment-affiliations" :aria-label="bucket.label">
        <h5>{{ bucket.label }} ({{ rowsFor(bucket.type).length }})</h5>
        <ul v-if="rowsFor(bucket.type).length" class="assignment-school-list">
          <li v-for="row in rowsFor(bucket.type)" :key="row.organization_id">
            <span>{{ row.organization_name || row.name }}{{ Number(row.is_primary)===1 ? ' · Primary' : '' }}</span>
            <button v-if="bucket.type==='program' && canEditSchools" type="button"
              :aria-label="'Remove '+(row.organization_name || row.name)" :disabled="busy" @click="programToRemove=row; error=''">Remove program</button>
            <button v-if="bucket.type==='school' && canEditSchools" type="button"
              :aria-label="'Remove '+(row.organization_name || row.name)" :disabled="busy" @click="selectSchoolRemoval(row)">Remove school</button>
          </li>
        </ul>
        <p v-else>No {{ bucket.label.toLowerCase() }} linked for this agency.</p>
        <div v-if="bucket.type==='program' && programToRemove" class="school-removal" role="group" aria-label="Confirm program removal">
          <p>Remove {{ programToRemove.organization_name || programToRemove.name }} from this client’s programs?</p>
          <p>Agency services and the assigned provider are retained.</p>
          <button type="button" :disabled="busy" @click="removeProgram(programToRemove)">Confirm removal</button>
          <button type="button" :disabled="busy" @click="programToRemove=null">Keep program</button>
        </div>
        <p v-if="bucket.type==='program' && programRemovalNotice" role="status">{{ programRemovalNotice }}</p>
        <form v-if="bucket.type==='school' && schoolToRemove" class="school-removal" @submit.prevent="removeSchool">
          <p>Remove {{ schoolToRemove.organization_name || schoolToRemove.name }} and its roster assignments from this chart?</p>
          <label v-if="removingPrimarySchool">Primary school after removal
            <select v-model="replacementSchoolId" :disabled="busy">
              <option value="">No primary school</option>
              <option v-for="school in replacementSchools" :key="school.organization_id" :value="String(school.organization_id)">{{ school.organization_name || school.name }}</option>
            </select>
          </label>
          <button type="submit" :disabled="busy">Confirm removal</button>
          <button type="button" :disabled="busy" @click="schoolToRemove=null">Cancel</button>
        </form>
        <form @submit.prevent="addAffiliation(bucket.type)"><label>Add {{ bucket.singular }}<select v-model="additions[bucket.type]" :disabled="busy"><option value="">Select…</option><option v-for="org in availableFor(bucket.type)" :key="org.id" :value="String(org.id)">{{ org.name }}</option></select></label><label class="assignment-check"><input v-model="makePrimary[bucket.type]" type="checkbox" :disabled="busy" /> Make primary</label><button type="submit" :disabled="busy || !additions[bucket.type]">Add {{ bucket.singular }}</button></form>
      </section>
    </template>
  </section>
</template>
<script setup>
import { inject, computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue';
import {useChartImportDrafts} from '../../../composables/useChartImportDrafts.js';
import sharedApi from '../../../services/api';
import {transitionRequestScope} from '../../../utils/transitionRequestScope';
const api={...sharedApi,...transitionRequestScope(sharedApi,()=>props.agencyId)};
import { useAuthStore } from '../../../store/auth';
import { canAccessMedicalBilling } from '../../../config/medicalBillingAccess';
import { meaningfulProgram } from '../../../utils/clientRosterContext.js';
import { serviceLocationForOffice,billingServiceLocationOptions } from '../../../utils/officeBillingDefaults.js';
import { assignmentOfficesForAgency, primaryAssignmentProvider, providerOfficeDefaults } from '../../../utils/clientAssignmentDefaults.js';
import { finishClientCreation } from '../../../utils/clientCreationOutcome.js';
import ClientServiceEnrollments from '../ClientServiceEnrollments.vue';
const props=defineProps({clientId:{type:[Number,String],required:true},agencyId:{type:[Number,String],required:true},initialAssignment:{type:Object,default:()=>({})}});
const emit=defineEmits(['updated','busy','ready','school-removed']);const auth=useAuthStore();
const delegatedImport=inject('transitionClientImportOperator',ref(false));
const client=ref(null),memberships=ref([]),affiliations=ref([]),catalog=ref([]),offices=ref([]),locations=ref([]),services=ref([]);
const loading=ref(false),loaded=ref(false),saving=ref(false),suggesting=ref(false),servicesBusy=ref(false),servicesError=ref(''),error=ref(''),hint=ref(''),section=ref(null),servicesPanel=ref(null);
const assignmentDrafts=useChartImportDrafts({sectionKeys:['assignments'],singleSection:true}),workingDraftNotice=ref('');
let hydratingWorkingDraft=true,pendingServiceDraft=null,servicesLoaded=false;
const blank=()=>({officeId:'',pos:'',serviceLocationId:''});const draft=reactive(blank());const saved=ref(blank());const additions=reactive({school:'',program:'',learning:''}),makePrimary=reactive({school:false,program:false,learning:false});
const buckets=computed(()=>[{type:'school',label:'Schools',singular:'school'},{type:'program',label:'Programs',singular:'program'},{type:'learning',label:'Learning',singular:'learning organization'}].filter(bucket=>catalog.value.some(row=>row.organization_type===bucket.type)||scopedAffiliations.value.some(row=>row.organization_type===bucket.type)));
const canReadBilling=computed(()=>canAccessMedicalBilling(auth.user,props.agencyId));
const isSchool=computed(()=>client.value?.organization_type==='school'
  || client.value?.client_type==='school'
  || rowsFor('school').some(row=>Number(row.is_primary)===1));
const schoolSetupApplies=computed(()=>isSchool.value || props.initialAssignment.school===true);
const schoolLocationLabel=ref(''),schoolSetupPending=ref(false);
const schoolToRemove=ref(null),replacementSchoolId=ref('');
const programToRemove=ref(null),programRemovalNotice=ref('');
const removingPrimarySchool=computed(()=>Number(schoolToRemove.value?.is_primary)===1
  || Number(schoolToRemove.value?.organization_id)===Number(client.value?.organization_id));
const replacementSchools=computed(()=>rowsFor('school').filter(row=>row.organization_id!==schoolToRemove.value?.organization_id));
const canSyncSchool=computed(()=>['super_admin','admin','support'].includes(auth.user?.role)||delegatedImport.value);
const canEditSchools=computed(()=>canSyncSchool.value||auth.user?.role==='staff');
const providerId=computed(()=>primaryAssignmentProvider(client.value,services.value)||Number(props.initialAssignment.providerId||0));
const agencyName=computed(()=>memberships.value.find(row=>Number(row.agency_id)===Number(props.agencyId))?.agency_name || client.value?.agency_name || `Agency #${props.agencyId}`);
const scopedAffiliations=computed(()=>affiliations.value.filter(row=>catalog.value.some(org=>Number(org.id)===Number(row.organization_id))));
const dirty=computed(()=>Object.keys(draft).some(key=>draft[key]!==saved.value[key]));
const locationOptions=computed(()=>billingServiceLocationOptions(locations.value,draft.serviceLocationId));
const busy=computed(()=>loading.value||saving.value||suggesting.value||servicesBusy.value);
watch(busy,value=>emit('busy',value),{flush:'sync'});
watch(()=>loaded.value&&!busy.value&&!dirty.value&&!error.value&&!servicesError.value&&!schoolSetupPending.value,value=>emit('ready',value),{immediate:true,flush:'sync'});
const rows=response=>Array.isArray(response?.data)?response.data:[];
const request=()=>({skipGlobalLoading:true,headers:{'X-Agency-Id':String(props.agencyId)}});
let generation=0,providerRequest=0,manualDefaults=false,autoSuggested=false,attemptedProviderId=0;
let providerSuggestion;
let savedSchoolDefaultsManually=false;
function rowsFor(type){return scopedAffiliations.value.filter(row=>row.organization_type===type&&(type!=='program'||meaningfulProgram(row.organization_name||row.name,type)));}
function availableFor(type){return catalog.value.filter(row=>row.organization_type===type&&!affiliations.value.some(current=>Number(current.organization_id)===Number(row.id))&&(type!=='program'||meaningfulProgram(row.name,type)));}
function touched(){manualDefaults=true;autoSuggested=false;providerRequest++;error.value='';hint.value='';}
function matchLocation(){draft.serviceLocationId=String(serviceLocationForOffice(locations.value,draft.officeId,draft.pos)?.id||'');}
function changeOffice(){touched();const office=offices.value.find(row=>String(row.id)===draft.officeId);draft.pos=String(office?.default_place_of_service||office?.defaultPlaceOfService||draft.pos||(isSchool.value?'03':'11'));if(canReadBilling.value)matchLocation();}
function changePlaceOfService(){touched();if(canReadBilling.value)matchLocation();}
function resetDefaults(){providerRequest++;Object.assign(draft,saved.value);manualDefaults=false;autoSuggested=false;error.value='';hint.value='Changes reset.';}
async function load(){
 providerSuggestion=undefined;schoolLocationLabel.value='';schoolSetupPending.value=false;savedSchoolDefaultsManually=false;
 const own=++generation;providerRequest++;client.value=null;loaded.value=false;loading.value=true;saving.value=false;suggesting.value=false;servicesError.value='';workingDraftNotice.value='';hydratingWorkingDraft=true;pendingServiceDraft=null;servicesLoaded=false;attemptedProviderId=0;error.value='';hint.value='';services.value=[];manualDefaults=false;autoSuggested=false;Object.assign(draft,blank());saved.value=blank();for(const key of Object.keys(additions)){additions[key]='';makePrimary[key]=false;}
 try{
  const [c,m,a,o,f,l,working]=await Promise.all([api.get(`/clients/${props.clientId}`,request()),api.get(`/clients/${props.clientId}/agency-affiliations`,request()),api.get(`/clients/${props.clientId}/affiliations`,request()),api.get(`/agencies/${props.agencyId}/affiliated-organizations`,request()),api.get('/offices',request()),canReadBilling.value?api.get('/medical-billing/service-locations',{...request(),params:{agencyId:Number(props.agencyId)}}):Promise.resolve({data:[]}),assignmentDrafts.load(props.clientId,props.agencyId)]);
  if(own!==generation)return;const record=c.data?.client||c.data;if(Number(record?.agency_id)!==Number(props.agencyId))throw Error('The client agency changed. Reopen this client to review assignments.');
  client.value=record;memberships.value=rows(m);affiliations.value=rows(a);catalog.value=rows(o);offices.value=assignmentOfficesForAgency(Array.isArray(f.data)?f.data:f.data?.locations||[],props.agencyId);locations.value=l.data?.items||l.data?.locations||l.data?.serviceLocations||(Array.isArray(l.data)?l.data:[]);
  locations.value=locations.value.filter(row=>!row.agency_id||Number(row.agency_id)===Number(props.agencyId));
  const member=memberships.value.find(row=>Number(row.agency_id)===Number(props.agencyId))||record;
  saved.value={officeId:String(member.default_office_location_id||record.default_office_location_id||''),pos:String(member.default_place_of_service||record.default_place_of_service||''),serviceLocationId:String(member.default_service_location_id||record.default_service_location_id||'')};Object.assign(draft,saved.value);loaded.value=true;
  const source=working?.assignments?.value?.text;
  if(source){const pending=JSON.parse(source);schoolSetupPending.value=pending.schoolSetupPending===true;if(pending.defaults){Object.assign(draft,pending.defaults);manualDefaults=true;}pendingServiceDraft=pending.services||null;if(servicesLoaded&&pendingServiceDraft){servicesPanel.value?.restoreWorkingDraft?.(pendingServiceDraft);pendingServiceDraft=null;}workingDraftNotice.value='Saved assignment draft restored. These choices remain pending until you save the assignments.';}

  if(isSchool.value && canSyncSchool.value && !manualDefaults) await syncSchoolDefaults(own);
  if(!isSchool.value&&!draft.officeId&&providerId.value)await suggestProvider(false);
 }catch(e){if(own===generation)error.value=e.response?.data?.error?.message||e.message||'Assignments could not be loaded.';}finally{if(own===generation){loading.value=false;hydratingWorkingDraft=false;if(loaded.value&&!isSchool.value&&!draft.officeId&&providerId.value&&providerId.value!==attemptedProviderId)void suggestProvider(false);}}
}
function suggestProvider(replace=false){providerSuggestion=loadProviderDefaults(replace);return providerSuggestion;}
async function loadProviderDefaults(replace=false){
 if(!providerId.value||isSchool.value)return;const own=generation,run=++providerRequest,provider=providerId.value;attemptedProviderId=provider;suggesting.value=true;
 try{const response=await api.get(`/users/${provider}/office-assignments`,request());if(own!==generation||run!==providerRequest||provider!==providerId.value)return;
  const next=providerOfficeDefaults({assigned:response.data?.assigned||[],offices:offices.value,locations:locations.value,agencyId:props.agencyId});
  if(!next){hint.value='This provider has no active office for this agency. Choose the client’s office below.';return;}
  if(replace)Object.assign(draft,{...next,serviceLocationId:canReadBilling.value?next.serviceLocationId:draft.serviceLocationId});else{if(!draft.officeId)draft.officeId=next.officeId;if(!draft.pos)draft.pos=next.pos;if(!draft.serviceLocationId&&canReadBilling.value)matchLocation();}
  autoSuggested=true;manualDefaults=false;error.value='';hint.value='Filled from the provider’s assigned office. Review and save defaults.';
 }catch(e){if(own===generation&&run===providerRequest)hint.value=e.response?.data?.error?.message||'Provider office defaults could not be loaded. Choose an office below.';}
 finally{if(own===generation&&run===providerRequest)suggesting.value=false;}
}
function onServicesLoaded(data){services.value=data.services||[];servicesError.value=data.error||'';servicesLoaded=true;if(pendingServiceDraft){servicesPanel.value?.restoreWorkingDraft?.(pendingServiceDraft);pendingServiceDraft=null;}}
function onServicesUpdated(data){services.value=data.services||[];emit('updated');}
watch(providerId,()=>{if(!loaded.value||loading.value||isSchool.value||manualDefaults)return;if(autoSuggested&&!saved.value.officeId)Object.assign(draft,saved.value);if(!draft.officeId)void suggestProvider(false);});
async function saveDefaults(){if(busy.value)return false;const own=generation,cid=props.clientId,aid=props.agencyId;saving.value=true;error.value='';try{
 await api.post(`/clients/${cid}/agency-affiliations`,{agency_id:Number(aid),default_office_location_id:Number(draft.officeId)||null,default_place_of_service:draft.pos||null,...(canReadBilling.value?{default_service_location_id:Number(draft.serviceLocationId)||null}:{})},request());
 if(own!==generation)return false;saved.value={...draft};savedSchoolDefaultsManually=isSchool.value;manualDefaults=false;autoSuggested=false;hint.value='Defaults saved.';emit('updated');return true;
 }catch(e){if(own===generation)error.value=e.response?.data?.error?.message||'Scheduling defaults could not be saved.';return false;}finally{if(own===generation)saving.value=false;}}
async function addAffiliation(type){if(busy.value||!additions[type])return;const own=generation,cid=props.clientId,aid=props.agencyId;saving.value=true;error.value='';try{
 await api.post(`/clients/${cid}/affiliations`,{agency_id:Number(aid),organization_id:Number(additions[type]),is_primary:makePrimary[type]},request());if(own!==generation)return;const response=await api.get(`/clients/${cid}/affiliations`,request());if(own!==generation)return;affiliations.value=rows(response);additions[type]='';makePrimary[type]=false;emit('updated');
 }catch(e){if(own===generation)error.value=e.response?.data?.error?.message||'Affiliation could not be saved.';}finally{if(own===generation)saving.value=false;}}
function selectSchoolRemoval(row) {
 if(dirty.value || servicesPanel.value?.hasWorkingDraft?.()){
  error.value='Save or reset your assignment changes before removing the school.';return;
 }
 error.value='';schoolToRemove.value=row;replacementSchoolId.value='';
}
async function removeProgram(row) {
 if(busy.value)return;
 if(dirty.value || servicesPanel.value?.hasWorkingDraft?.()){
  error.value='Save or reset your assignment changes before removing the program.';return;
 }

 const own=generation;saving.value=true;error.value='';
 try{
  const removedId=Number(row.organization_id);
  await api.delete(`/clients/${props.clientId}/affiliations/${removedId}`,{
   ...request(),params:{removeProgram:'true'}
  });
  if(own!==generation)return;
  programToRemove.value=null;
  await load();
  if(loaded.value)await servicesPanel.value?.refresh?.();
  if(affiliations.value.some(item=>Number(item.organization_id)===removedId && Number(item.is_active)!==0))throw Error('The program is still linked. Refresh and retry removal.');
  programRemovalNotice.value='Program removed.';
  emit('updated');
 }catch(e){if(own===generation)error.value=e.response?.data?.error?.message||'The program could not be removed.';}
 finally{if(own===generation)saving.value=false;}
}
async function removeSchool(){
 if(busy.value||!schoolToRemove.value)return;
 const own=generation;
 const organizationId=Number(schoolToRemove.value.organization_id);
 const wasPrimary=removingPrimarySchool.value;
 saving.value=true;error.value='';
 try{
  const {data}=await api.delete(`/clients/${props.clientId}/affiliations/${organizationId}`,{
   ...request(),params:{importAgencyId:Number(props.agencyId),replacementSchoolId:Number(replacementSchoolId.value)}
  });
  if(own!==generation)return;
  schoolToRemove.value=null;
  emit('school-removed',{...data,wasPrimary});
  await load();
  if(loaded.value)await servicesPanel.value?.refresh?.();
  emit('updated');
 }catch(e){if(own===generation)error.value=e.response?.data?.error?.message||'The school could not be removed.';}
 finally{if(own===generation)saving.value=false;}
}
function workingDraftText(){
 const services=pendingServiceDraft||(servicesPanel.value?.hasWorkingDraft?.()?servicesPanel.value.workingDraft():null);
 return dirty.value || services || schoolSetupPending.value
  ? JSON.stringify({defaults:dirty.value?{...draft}:null,services,...(schoolSetupPending.value?{schoolSetupPending:true}:{})})
  : '';
}
function scheduleWorkingDraft(){if(hydratingWorkingDraft)return;assignmentDrafts.schedule('assignments',{text:workingDraftText(),metadata:{}});}
watch(()=>JSON.stringify(draft),scheduleWorkingDraft,{flush:'post'});
async function retryWorkingDraft(){if(assignmentDrafts.state.loadError)await assignmentDrafts.load(props.clientId,props.agencyId);scheduleWorkingDraft();await assignmentDrafts.retry('assignments');if(!assignmentDrafts.state.sections.assignments?.error)error.value='';}
async function saveWorkingDraft(){
 if(busy.value){error.value='Wait for the assignment request to finish before saving this draft.';return false;}
 if(assignmentDrafts.state.loadError){if(!workingDraftText())return true;error.value='The saved assignment draft could not be loaded. Retry loading it before replacing pending choices.';return false;}
 if(!loaded.value&&!servicesPanel.value?.hasWorkingDraft?.())return true;
 scheduleWorkingDraft();await assignmentDrafts.flush();
 if(assignmentDrafts.state.sections.assignments?.error){error.value=assignmentDrafts.state.sections.assignments.error;section.value?.scrollIntoView?.({block:'center'});return false;}
 if(workingDraftText())workingDraftNotice.value='Assignment choices saved as a private draft. They remain pending in this client’s profile.';
 return true;
}
function prepareLeave(){if(busy.value||!loaded.value||error.value||servicesError.value)return false;if(servicesPanel.value?.prepareLeave?.()===false)return false;if(dirty.value){error.value='Save or reset scheduling defaults before moving to another client.';section.value?.scrollIntoView?.({block:'center'});return false;}return true;}
async function syncSchoolDefaults(own,{notify=true}={}){
 try {
  const {data}=await api.post(`/clients/${props.clientId}/chart-import/school-setup`,
   {preserveDefaults:savedSchoolDefaultsManually},request());
  if(own!==generation)return;
  schoolSetupPending.value=false;
  const setup=data?.schoolSetup;
  if(!setup){schoolLocationLabel.value='';return;}
  schoolLocationLabel.value=setup.serviceLocation?.name ? `${setup.serviceLocation.name} (POS 03)` : '';
  if(!savedSchoolDefaultsManually){
   saved.value={...saved.value,pos:setup.placeOfService,serviceLocationId:String(setup.serviceLocation.id)};
   if(!manualDefaults)Object.assign(draft,saved.value);
  }
  await servicesPanel.value?.refresh?.();
  if(own===generation && notify)emit('updated');
 } catch {
  if(own===generation)schoolSetupPending.value=true;
 }
}
async function retrySchoolSetup(){
 if(busy.value || !isSchool.value || !canSyncSchool.value)return;
 const own=generation;
 saving.value=true;
 try { await syncSchoolDefaults(own,{notify:false}); }
 finally { if(own===generation)saving.value=false; }
 if(own!==generation)return;
 const draftSaved=await saveWorkingDraft();
 if(!draftSaved || own!==generation)return;
 if(!schoolSetupPending.value && !workingDraftText())workingDraftNotice.value='School setup saved.';
 emit('updated');
}
async function savePendingAssignments(){
 const own=generation;
 if(busy.value)return false;
 if(await servicesPanel.value?.savePendingAssignments?.()===false){error.value='The provider assignment could not be saved. Review Services & providers above and retry.';section.value?.scrollIntoView?.({block:'center'});return false;}
 if(isSchool.value && canSyncSchool.value)await syncSchoolDefaults(own);
 // Legacy chart assignments also need a service enrollment. Staff should not
 // have to find Add service after choosing the client's clinical provider.
 if(!isSchool.value && client.value?.client_type==='clinical' && providerId.value
   && (['super_admin','admin','support','staff'].includes(auth.user?.role)||delegatedImport.value)
   && !services.value.some(service=>service.service_kind==='counseling' && Number(service.is_active)===1)) {
  try {
   await finishClientCreation({api,clientId:props.clientId,agencyId:props.agencyId,organizationId:props.agencyId,
    outcome:'assign',providerId:providerId.value,serviceKind:'counseling',isSchool:false});
   if(own!==generation)return false;
   await servicesPanel.value?.refresh?.();emit('updated');
  } catch(e) {error.value=e.response?.data?.error?.message||e.message||'The clinical service assignment could not be saved.';return false;}
 }
 // A saved provider may trigger a fresh office suggestion before draft saving.
 await nextTick();await providerSuggestion;
 if(own!==generation)return false;
 error.value='';return true;
}
async function refresh(){const own=generation;const {data}=await api.get(`/clients/${props.clientId}`,request());if(own!==generation)return;client.value=data.client||data;await servicesPanel.value?.refresh?.();}
defineExpose({prepareLeave,saveWorkingDraft,savePendingAssignments,reload:load,refresh,schoolSetupPending,hasPendingDraft:()=>!!workingDraftText()});
watch(()=>[props.clientId,props.agencyId],load,{immediate:true});
onBeforeUnmount(()=>{assignmentDrafts.detach();generation++;providerRequest++;emit('busy',false);});
</script>
<style scoped>
.update-assignments{margin:20px 0;padding:18px;border:1px solid #cbdbe7;border-radius:12px;background:#f5fbfa;color:#19374f}.assignment-services{border:0;padding:0;margin:0;min-width:0}.update-assignments h3{margin:0 0 8px}.update-assignments h4,.update-assignments h5{margin:18px 0 10px}.update-assignments p{font-size:13px;line-height:1.5}.assignment-fields{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.update-assignments label{display:grid;gap:6px;font-size:13px}.update-assignments select{width:100%;padding:10px;border:1px solid #b9ccd8;border-radius:8px;background:white;font:inherit}.update-assignments button{padding:9px 13px;border:1px solid #a9c2d4;border-radius:7px;background:white;color:#173c65;cursor:pointer}.update-assignments button:disabled{opacity:.5;cursor:default}.assignment-actions,.assignment-affiliations form{display:flex;gap:10px;align-items:end;flex-wrap:wrap;margin-top:12px}.assignment-school-list{list-style:none;padding:0}.assignment-school-list li{display:flex;gap:12px;align-items:center;justify-content:space-between;padding:6px 0}.school-removal{padding:12px;background:#fff8eb;border:1px solid #d8b780;border-radius:8px}.assignment-affiliations{border-top:1px solid #cee2dd;margin-top:18px}.assignment-check{display:flex!important;align-items:center;margin:10px}.update-assignments [role=alert]{color:#a12828}@media(max-width:750px){.assignment-fields{grid-template-columns:1fr}}
</style>
