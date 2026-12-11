<template>
  <section class="client-portal-overview" aria-label="Client portal overview">
    <header v-show="!assigningDocuments"><div><h2>Portal · {{client.full_name||client.initials}}</h2><p>Access, shared records, and activity for this client’s portal accounts.</p></div><button v-if="canViewAs" type="button" :disabled="loading" @click="load">Refresh overview</button></header>
    <nav v-if="showActions && !personalWorkspace && !assigningDocuments" class="portal-actions" aria-label="Client portal actions"><button v-if="canAssignDocuments" type="button" @click="openDocumentAssignments">Documents &amp; assessments</button><button type="button" @click="$emit('share-assessments')">Share assessments</button><button type="button" @click="$emit('manage-access')">Manage portal access</button></nav>
    <nav v-if="personalWorkspace && !assigningDocuments" class="personal-workspace-actions" aria-label="Client portal workspace">
      <button type="button" :aria-pressed="showPortal" :disabled="!selfPortalAccount" @click="workspaceTab='preview'">Portal preview</button>
      <button type="button" :aria-pressed="workspaceTab==='access' || (!showPortal && workspaceTab==='preview')" @click="workspaceTab='access'">Access &amp; account</button>
      <button v-if="canAssignDocuments" type="button" @click="openDocumentAssignments">Documents &amp; assessments</button>
      <button v-if="$slots.notifications" type="button" :aria-pressed="workspaceTab==='notifications'" @click="workspaceTab='notifications'">Texting &amp; notifications</button>
    </nav>
    <section v-if="assigningDocuments" class="inline-assignments" aria-label="Assign portal documents and forms">
      <button type="button" @click="closeAssignments">Done assigning documents</button>
      <ClientUpdateModal inline open ref="assignmentWorkspace" :key="client.id" :client-id="client.id"
        :client-name="client.full_name||client.initials" :agency-id="client.agency_id||agency.id" :agency-name="agency.name"
        :can-update="canViewAs" :clinical-mode="actor.role==='support'?'release':'full'" @close="closeAssignments" />
    </section>
    <section v-if="personalWorkspace && !assigningDocuments && workspaceTab==='notifications'" class="portal-notifications">
      <slot name="notifications" />
    </section>
    <PortalAccountPreview v-if="!assigningDocuments && showPortal" :key="`${agency.id}:${client.id}:${selfPortalAccount.id}`"
      :account="selfPortalAccount" :client="client" :agency="agency" :show-close="false" />
    <template v-if="!personalWorkspace || (!assigningDocuments && !showPortal && workspaceTab!=='notifications')">
    <div v-if="portalSetup" aria-label="Auricwell portal setup">
      <h3>Auricwell portal</h3>
      <p role="status">{{ setupStatuses[portalSetup.state] }}</p>
      <button v-if="canEditContact && ['add_email','shared_email','review_identity','review_birth_date'].includes(portalSetup.state)" type="button" @click="$emit('edit-contact')">Review demographics</button>
    </div>
    <div v-show="!assigningDocuments"  class="account-overview">
    <ClientPersonalPortalInvite v-if="showPersonalInvitation && personalLoginAvailable" :client-id="Number(client.id)" :agency-id="Number(agency.id)" @updated="refreshAccounts" />
    <ClientAdultPortalInvite v-if="showPersonalInvitation && !personalLoginAvailable" :client-id="Number(client.id)" :agency-id="Number(agency.id)" @updated="refreshAccounts" @edit-contact="$emit('edit-contact')" />
    <ClientPortalAccessEditor v-if="canViewAs" :self-only="!dependent" :client-id="client.id" :agency-id="agency.id" :show-self-preparation="false" :show-invite-hint="showPersonalInvitation" @saved="refreshAccounts" />
    <p v-if="error" role="alert">{{error}}</p><p v-if="loading" role="status">Loading portal overview…</p>
    <p v-if="canViewAs && !loading && !error && !visibleAccounts.length">No portal accounts are linked. Portal availability alone does not give anyone access.</p>
    <template v-if="canViewAs"><div class="portal-metrics"><article><strong>{{visibleAccounts.length}}</strong><span>Linked portal accounts</span></article><article><strong>{{available.length}}</strong><span>Relationships with access</span></article><article><strong>{{date(latestActivity)}}</strong><span>Last recorded activity in this practice</span></article></div>
      <p v-if="!loading&&!error&&!visibleAccounts.length">No client or parent portal accounts are linked. Use Manage portal access to review invitations and relationships.</p>
      <div class="portal-accounts"><article v-for="account in visibleAccounts" :key="account.id"><h3>{{ account.name || account.relationship }}</h3><RouterLink v-if="account.role === 'client_guardian' || isSelfAccount(account)" :to="guardianAccountPath(account.id)">{{ isSelfAccount(account) ? 'Open client account' : 'Open guardian account' }}</RouterLink><p>{{account.relationship}} · {{account.available?'Relationship access enabled':'Relationship access disabled'}}</p><p class="setup-status">{{ setupLabel(account.passwordSetupStatus) }}</p><p v-if="account.enrollmentStatus" class="enrollment-status">{{ enrollmentLabel(account.enrollmentStatus) }}</p><p v-if="account.invitationId">Invitation #{{ account.invitationId }} · {{ deliveryLabel(account.invitationDeliveryStatus) }}<template v-if="account.invitationSentAt"> · {{ date(account.invitationSentAt) }}</template></p><p v-if="['failed','bounced','undelivered','not_sent'].includes(account.invitationDeliveryStatus)">{{ invitationFailureLabel(account.invitationFailureKind) }}<template v-if="account.invitationAttemptId"> · Delivery attempt #{{account.invitationAttemptId}}</template></p><dl><dt>Last recorded sign-in in this practice</dt><dd>{{date(account.lastLogin)}}</dd><dt>Last sign-in network address</dt><dd>{{account.lastLoginIp||'None recorded'}}</dd><dt>Last activity</dt><dd>{{date(account.lastActivity)}}</dd></dl><div class="account-actions"><button type="button" :disabled="!account.available" @click="openAccountPreview(account)">View as {{account.name}}</button><button type="button" :disabled="!account.available" @click="loadActivity(account)">Activity</button></div></article></div>
      <button v-if="available.length>1" type="button" @click="previewIds=available.map(a=>a.id)">Show all linked portal views</button>
      <section v-if="activity" class="portal-activity"><h3>{{activity.account.name}} · Recent activity</h3><p>Latest 100 sign-ins and portal opens, with the network address recorded for each. Message text and document contents are not stored here. Staff previews are attributed to the staff member.</p><ol><li v-for="event in activity.events" :key="`${event.source}-${event.id}`"><time>{{date(event.occurredAt)}}</time> · {{describe(event)}}<span v-if="event.ipAddress"> · {{event.ipAddress}}</span></li></ol><p v-if="!activity.events.length">No activity recorded for this practice.</p></section>
      <PortalAccountPreview v-for="account in viewedAccounts" :key="`${agency.id}:${client.id}:${account.id}`" :account="account" :client="client" :agency="agency" @close="previewIds=previewIds.filter(id=>id!==account.id)" />
    </template><p v-else>Portal activity and View as are available to admin, support, and superadmin.</p>
    </div>
    </template>
  </section>
</template>
<script setup>
import {computed,ref,watch,onBeforeUnmount} from 'vue';
import api from '../../services/api';
import PortalAccountPreview from '../../auricwell/PortalAccountPreview.vue';
import ClientUpdateModal from '../admin/ClientUpdateModal.vue';
import ClientPersonalPortalInvite from './ClientPersonalPortalInvite.vue';
import ClientAdultPortalInvite from './ClientAdultPortalInvite.vue';
import ClientPortalAccessEditor from './ClientPortalAccessEditor.vue';
import { guardianAccountPath } from '../../utils/guardianDirectory.js';
import { toPlainEnglish } from '../../utils/auditActionRegistry';
const describe=event=>{const route=String(event.route||'');const writing=event.method&&event.method!=='GET'&&event.method!=='HEAD';
 if(route.includes('download')||route.includes('download-url'))return 'Opened a portal document';
 if(route.includes('intake-documents')||route.includes('enrollment-copies'))return route.includes('/:')&&!route.endsWith('intake-documents')&&!route.endsWith('enrollment-copies')?'Opened a portal document':'Opened enrollment documents';
 if(route.includes('shared-files'))return route.includes('/:')?'Opened a shared file':'Opened shared files';
 if(route.includes('/messages'))return writing?'Sent a portal message':route.includes('/messages/')?'Opened a message':'Opened messages';
 if(route.includes('/emails'))return writing?'Sent a portal email':route.includes('/emails/')?'Opened an email':'Opened portal email';
 if(route.includes('appointments'))return 'Opened appointments';
 if(route.includes('daily-notes')||route.includes('/details'))return 'Opened the portal record';
 if(route.includes('balances'))return 'Opened balances';
 if(route.endsWith('/overview'))return 'Opened the portal home';
 if(route.includes('/clients/'))return 'Opened the portal record';
 if(route.includes('skill-builders'))return 'Opened skill builder';
 if(event.action==='login')return 'Signed in';
 return toPlainEnglish(event.action)||String(event.action||'Portal activity').replaceAll('_',' ');};
const setupStatuses={
  active:'The client has an established personal account.',
  prepared:'The client has a linked account. Review the individual invitation when ready.',
  add_email:'Add the client’s own email in Demographics to continue setup.',
  confirm_ownership:'Confirm the client’s own email below to prepare their account.',
  review_minor:'Review the authorized recipient before activating a personal login for this minor.',
  review_birth_date:'Review the birth date before choosing a personal or guardian login.',
  shared_email:'Another client chart uses this email. Confirm the client’s own address in Demographics.',
  review_identity:'Review the existing login or portal relationship before preparing another account.',
  review_status:'Review the client’s current status before preparing a login.'
};
const props=defineProps({dependent:{type:Boolean,default:true},portalSetup:Object,canEditContact:Boolean,personalLoginAvailable:{type:Boolean,default:false},showActions:{type:Boolean,default:true},client:{type:Object,required:true},agency:{type:Object,required:true},actor:{type:Object,required:true}});
const emit=defineEmits(['account-updated','edit-contact','share-documents','share-assessments','manage-access']);
const assigningDocuments=ref(false),assignmentWorkspace=ref(null);
const canAssignDocuments=computed(()=>['admin','support','super_admin','provider','provider_plus','intern','intern_plus','supervisor','facilitator','qbha'].includes(props.actor.role));
function openDocumentAssignments(){if(canAssignDocuments.value){assigningDocuments.value=true;}}
function prepareToLeave(){return assignmentWorkspace.value?.prepareToLeave?.()!==false;}
defineExpose({openDocumentAssignments,prepareToLeave});
function closeAssignments(){if(prepareToLeave()){assigningDocuments.value=false;}}
const canViewAs=computed(()=>['admin','support','super_admin'].includes(props.actor.role));
const personalWorkspace = computed(() => !props.dependent && canViewAs.value);
const workspaceTab = ref('preview');
const showPortal = computed(() => personalWorkspace.value && workspaceTab.value === 'preview' && !!selfPortalAccount.value);
const invitationFailureLabel = kind => ({send_failed:'The invitation could not be sent. Support can review the failed delivery.',bounced:'The recipient’s server rejected the invitation.',undelivered:'The invitation was not delivered.'}[kind] || 'The recorded delivery failed; no detailed reason is available.');
const setupLabel = status => ({ password_set:'Password setup complete', temporary_password:'Temporary password issued — permanent password setup still required', temporary_password_expired:'Temporary password expired — password setup required', setup_link_pending:'Password setup pending — current link available', setup_link_expired:'Password setup link expired — request a fresh link', setup_required:'Password setup required', unknown:'Password setup not verified' }[status] || 'Password setup not verified');
const enrollmentLabel = status => ({pending:'Own enrollment and signatures pending',expired:'Enrollment invitation expired',accepted:'Own enrollment completed',cancelled:'Enrollment invitation cancelled'}[status] || `Enrollment: ${status}`);
const deliveryLabel = status => ({sent:'Invitation sent',delivered:'Invitation delivered',pending:'Delivery pending',sending:'Delivery in progress',failed:'Invitation delivery failed',bounced:'Invitation bounced',not_requested:'Invitation not sent',unknown:'Delivery not recorded — review communication history'}[status] || `Delivery: ${status}`);
const accounts=ref([]),previewIds=ref([]),activity=ref(null),loading=ref(false),error=ref('');let generation=0,activityGeneration=0;
const visibleAccounts = computed(() => props.dependent ? accounts.value : accounts.value.filter(isSelfAccount));
const selfPortalAccount = computed(() => visibleAccounts.value.find(account => isSelfAccount(account) && account.available
  && (account.passwordSetupStatus === 'password_set' || props.portalSetup?.state === 'active')));
const showPersonalInvitation = computed(() => canViewAs.value && !loading.value && !error.value
  && props.portalSetup?.state !== 'active'
  && !accounts.value.some(account => isSelfAccount(account) && account.passwordSetupStatus === 'password_set'));
const available=computed(()=>visibleAccounts.value.filter(a=>a.available)),viewedAccounts=computed(()=>available.value.filter(a=>previewIds.value.includes(a.id)));
function isSelfAccount(account) {
  return account.relationshipType === 'self' || (!account.relationshipType && account.role === 'client');
}
function openAccountPreview(account) {
  if (personalWorkspace.value && selfPortalAccount.value?.id === account.id) workspaceTab.value = 'preview';
  else previewIds.value = [account.id];
}
const latestActivity=computed(()=>visibleAccounts.value.map(a=>a.lastActivity).filter(Boolean).sort().at(-1));
const date=value=>value?new Date(value).toLocaleString('en-US',{timeZone:props.actor.timezone||'America/Denver'}):'None recorded';
const endpoint=()=>`/portal-admin/clients/${props.client.id}/accounts`;
function refreshAccounts(){emit('account-updated');return load();}
async function load(){const run=++generation;++activityGeneration;accounts.value=[];previewIds.value=[];activity.value=null;error.value='';loading.value=false;if(!canViewAs.value)return;loading.value=true;try{const{data}=await api.get(endpoint(),{params:{agencyId:props.agency.id}});if(run===generation)accounts.value=data.accounts;}catch(e){if(run===generation)error.value=e.response?.data?.error?.message||'Portal overview could not be loaded.';}finally{if(run===generation)loading.value=false;}}
async function loadActivity(account){const run=++activityGeneration;activity.value=null;error.value='';try{const{data}=await api.get(`${endpoint()}/${account.id}/activity`,{params:{agencyId:props.agency.id}});if(run===activityGeneration)activity.value=data;}catch(e){if(run===activityGeneration)error.value=e.response?.data?.error?.message||'Activity could not be loaded.';}}
watch([()=>props.client.id,()=>props.agency.id,()=>props.actor.id,()=>props.actor.role],()=>{assigningDocuments.value=false;workspaceTab.value='preview';load();},{immediate:true});onBeforeUnmount(()=>{++generation;++activityGeneration;});
</script>
<style scoped>
.client-portal-overview{padding:20px;background:white;border:1px solid #d6e2ef;border-radius:14px;color:#173c62;min-width:0}.client-portal-overview header,.portal-actions,.personal-workspace-actions,.account-actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.client-portal-overview header{justify-content:space-between}.client-portal-overview header h2{margin:0}.client-portal-overview header p{color:#526d89}.portal-actions{margin:16px 0 24px}.client-portal-overview button{font:inherit;padding:10px 14px;border-radius:8px;border:1px solid #b5cbe0;background:#eef5fd;color:#174e7f;cursor:pointer}.client-portal-overview button:disabled{opacity:.5;cursor:default}.portal-metrics,.portal-accounts{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px;margin-bottom:22px}.portal-metrics article,.portal-accounts article{padding:18px;border:1px solid #d6e2ef;border-radius:10px;min-width:0}.portal-metrics strong,.portal-metrics span{display:block}.portal-metrics strong{font-size:22px;margin-bottom:7px}.portal-metrics span,dt{font-size:13px;color:#526d89}.portal-accounts h3{margin:0 0 8px}dd{margin:5px 0 14px}.portal-activity{margin-top:22px}.portal-activity li{padding:7px 0}

.personal-workspace-actions{margin:16px 0;padding:8px;background:#f1f6fb;border:1px solid #d6e2ef;border-radius:10px}
.personal-workspace-actions button{background:white}
.personal-workspace-actions button[aria-pressed=true]{color:white;background:#174e7f;border-color:#174e7f}
.portal-notifications :deep(.reminder-consent){margin:0}
</style>
