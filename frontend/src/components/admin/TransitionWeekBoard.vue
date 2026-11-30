<template>
  <section class="tw-board" aria-labelledby="transition-week-title">
    <div class="tw-heading"><div><p class="tw-eyebrow">{{ practiceName }} · November 16–20, 2026</p><h1 id="transition-week-title">{{ agencyId===2 ? 'Move together, five at a time.' : 'Get everyone ready for the move.' }}</h1><p>{{ agencyId===2 ? 'Start with the lightest caseloads. Bring clients up to date, train each group, then move their daily work.' : agencyId===377 ? 'Bring existing client charts up to date, schedule their sessions, and finish the records and billing handoff.' : 'Finish provider updates, prepare clients and families, and move daily work into the app.' }}</p></div><div class="tw-save"><button type="button" :disabled="busy||hasUnsaved" @click="load">Refresh</button><button v-if="dirty" class="tw-primary" type="button" :disabled="busy" @click="save">Save checklist & videos</button><small v-if="hasUnsaved">Unsaved changes</small><small v-else-if="board">Changes saved</small></div></div>
    <p v-if="error" role="alert">{{ error }}</p><p v-if="notice" role="status">{{ notice }}</p><p v-if="busy&&!board">Loading the transition workspace…</p>
    <template v-if="board">
      <datalist id="tw-staff-names"><option v-for="person in staff" :key="person.id" :value="person.name" /></datalist>
      <nav class="tw-tabs" aria-label="Transition work"><button v-for="tab in tabs" :key="tab.id" type="button" :aria-current="section===tab.id?'page':undefined" @click="switchSection(tab.id)">{{ tab.label }}<span v-if="tab.id==='videos'">{{ readyVideos }}/{{ board.videoCatalog?.length||0 }}</span><span v-if="tab.id==='tasks'">{{ passedCount }}/{{ board.catalog.length }}</span></button></nav>
      <div v-show="section==='people'">
        <section class="tw-priority"><span class="tw-priority-number">1</span><div><h2>Bring every provider’s clients up to date</h2><p>Assign an owner and check off the work under each provider below. Use View clients for their individual client checklists.</p></div></section>
        <p v-if="rosterError" role="alert">{{ rosterError }} <button @click="loadRoster" :disabled="busy">Try loading providers again</button></p>
        <details class="tw-ranking">
          <summary>Why providers are in this order · payroll from the last three pay periods</summary>
          <p>Lowest direct payroll credits/hours first. Ties use total credits/hours, imported service entries, payroll units, then provider ID. Active providers with payroll activity are included.</p>
          <p v-if="agencyId===2">Megan Geil-Crader and Rachel Finch are explicitly assigned to Group 8, including when they have no recent payroll activity.</p>
          <p>{{ payroll.description }}</p>
          <p v-if="payroll.periods?.length && payroll.periods.length&lt;3">Only {{ payroll.periods.length }} completed payroll periods are available.</p>
          <p v-if="payroll.explicitGroupMembers">{{ payroll.explicitGroupMembers }} active staff explicitly assigned to Group 8.</p>
          <p>{{ payroll.excludedWithoutActivity||0 }} providers with no activity excluded. Payroll credits/hours are payroll workload values, not verified clock hours. Imported service entries may contain multiple billing codes for one visit.</p>
          <div class="tw-table-wrap"><table><thead><tr><th>Rank / provider</th><th>Direct credits / hours</th><th>Total credits / hours</th><th>Current tier credits</th><th>Service entries</th><th>Payroll units</th></tr></thead><tbody><tr v-for="row in orderedPeople" :key="row.providerId"><th>#{{ row.rank }} {{ row.name }}</th><td>{{ row.directCreditHours }}</td><td>{{ row.totalCreditHours }}</td><td>{{ row.currentTierCredits }}</td><td>{{ row.serviceEntries }}</td><td>{{ row.payrollUnits }}</td></tr></tbody></table></div>
          <p v-if="board.state.rankingHistory?.length">The earlier group order and its group evidence are preserved in history. Individual provider and client checklists are retained.</p>
        </details>
        <div class="tw-group-layout">
          <aside class="tw-group-nav" aria-label="Provider groups"><button v-for="group in groups" :key="group.number" type="button" :aria-current="selectedGroup===group.number?'page':undefined" @click="chooseGroup(group.number)"><span>{{ agencyId===2?`Group ${group.number}`:'Providers' }}</span><small>{{ group.rows.length }} {{ group.rows.length===1?'person':'people' }}</small><small>{{ group.rows.map(r=>r.name.split(' ')[0]).join(', ') }}</small></button><p v-if="!people.length&&!rosterError">No active providers with payroll activity were found in the completed pay periods.</p></aside>
          <div v-if="currentGroup" class="tw-group-content">
            <div class="tw-heading"><div><p class="tw-eyebrow">{{ agencyId===2?`Group ${currentGroup.number}`:practiceName }}</p><h2>{{ agencyId===2?'Your next group':'Provider transitions' }}</h2><p class="tw-muted">{{ agencyId===2?'Payroll providers are ordered by activity; explicit closeout members join Group 8.':'Providers are ordered automatically from payroll activity.' }} The totals beside each name cover the selected pay periods.</p></div><div class="tw-actions"><button type="button" :disabled="busy||hasUnsaved" @click="emailPeople(currentGroup.rows)">Email {{ agencyId===2?'group':'team' }}</button><button class="tw-primary" :disabled="busy||hasUnsaved" type="button" @click="openMeeting(currentGroup.rows,agencyId===2&&board.state.ranking?.rows.some(r=>r.cohort===currentGroup.number)?'groups':null,currentGroup.number)">Schedule / invite this {{ agencyId===2?'group':'team' }}</button></div></div>
            <div class="tw-person-list">
              <article v-for="row in currentGroup.rows" :key="row.providerId" :aria-label="row.name" :class="['tw-person',{'is-selected':selectedPerson===row.providerId}]">
                <div class="tw-person-header">
                  <button type="button" class="tw-person-open" :aria-expanded="selectedPerson===row.providerId" :aria-controls="`tw-provider-clients-${row.providerId}`" @click="choosePerson(row.providerId)">
                    <span class="tw-avatar">{{ initials(row.name) }}</span>
                    <span><strong>{{ row.name }}</strong><small v-if="row.rankingReason">{{ row.rankingReason }}</small><small v-if="row.groupAssignment==='explicit'">Explicitly assigned to Group 8</small><small>#{{ row.rank }} · {{ row.directCreditHours }} direct credits / hours · {{ row.totalCreditHours }} total · {{ row.serviceEntries }} service entries</small><small>{{ ownerName(board.state.workspace.people[row.providerId]?.ownerUserId) }} · {{ doneCount(board.state.workspace.people[row.providerId],personSteps) }}/{{ personSteps.length }} steps done</small></span>
                  </button>
                  <div class="tw-person-actions">
                    <button type="button" :disabled="busy||hasUnsaved" :aria-expanded="selectedPerson===row.providerId" :aria-controls="`tw-provider-clients-${row.providerId}`" @click="choosePerson(row.providerId)">{{ selectedPerson===row.providerId?'Hide clients':'View clients' }}</button>
                    <button type="button" :disabled="busy||hasUnsaved" @click="openMeeting([row],'people',row.providerId)">Invite</button>
                    <button type="button" :disabled="busy||hasUnsaved" @click="emailPeople([row])">Email</button>
                  </div>
                </div>
                <p class="tw-person-instructions">Assign and check off work for {{ row.name }}.</p>
                <TransitionChecklist :key="`person-${row.providerId}`" kind="people" :item-key="row.providerId" :row="board.state.workspace.people[row.providerId]" :people="staff" :steps="personSteps" :save-item="mutate" :disabled="busy" compact :label="`Transition checklist for ${row.name}`" @dirty="setFormDirty(`person-${row.providerId}`,$event)" />
                <section v-if="selectedPerson===row.providerId" :id="`tw-provider-clients-${row.providerId}`" class="tw-person-detail">
                  <div class="tw-heading"><div><p class="tw-eyebrow">Individual client checklists</p><h3>Clients for {{ row.name }}</h3></div><button type="button" :disabled="hasUnsaved||busy" @click="openTools(selectedPerson,'agenda')">{{ agencyId===377?'Schedule Inner Strength sessions':'Schedule sessions' }}</button></div>
                  <TransitionMeetingStatus v-for="id in board.state.workspace.people[selectedPerson]?.meetingIds||[]" :key="id" :event-id="id" :agency-id="agencyId" />
                  <div class="tw-heading tw-client-heading"><div><p class="tw-eyebrow">Top priority</p><h3>Bring these clients up to date</h3><p v-if="!clientsLoading&&!clientsError">{{ clients.length }} existing charts, including past clients. A chart being here does not mean its records or schedule are finished.</p></div><button :disabled="hasUnsaved||busy" type="button" @click="openTools(selectedPerson,'clients')">Update / import records</button></div>
                  <p v-if="clientsLoading">Loading assigned clients…</p><p v-if="clientsError" role="alert">{{ clientsError }} <button @click="loadClients">Retry</button></p>
                  <p v-if="!clientsLoading&&!clientsError&&!clients.length">No clients are currently assigned to this provider in this practice. Review assignments if clients are missing.</p>
                  <div class="tw-client-list"><details v-for="client in clients" :key="client.id"><summary><span>{{ client.name }}<small>{{ client.status }} · {{ client.nextAppointmentAt?`Next session: ${formatDate(client.nextAppointmentAt)}`:'No future session found in the app' }}</small></span><strong>{{ doneCount(clientState(client.id),clientSteps) }}/{{ clientSteps.length }}</strong></summary><div class="tw-client-actions"><a :href="chartHref(client.id)" target="_blank" rel="noopener">Open existing chart</a><button type="button" :disabled="hasUnsaved||busy" @click="openTools(selectedPerson,'agenda')">Schedule sessions</button></div><TransitionChecklist kind="clients" :item-key="`${selectedPerson}:${client.id}`" :row="clientState(client.id)" :people="staff" :steps="clientSteps" :save-item="mutate" @dirty="setFormDirty(`client-${client.id}`,$event)" /></details></div>
                </section>
              </article>
            </div>
            <details v-if="agencyId===2&&board.state.ranking?.rows.some(r=>r.cohort===selectedGroup)" class="tw-group-checks"><summary>Shared group {{ selectedGroup }} checklist & meetings · {{ doneCount(board.state.workspace.groups[selectedGroup],groupSteps) }}/{{ groupSteps.length }} done</summary><p class="tw-muted">This owner and checklist cover shared group work. Assign each provider and record their progress in the individual checklists above.</p><TransitionChecklist kind="groups" :item-key="selectedGroup" :row="board.state.workspace.groups[selectedGroup]" :people="staff" :steps="groupSteps" :save-item="mutate" @dirty="setFormDirty('group',$event)" />
              <TransitionMeetingStatus v-for="id in board.state.workspace.groups[selectedGroup]?.meetingIds||[]" :key="id" :event-id="id" :agency-id="agencyId" />
              <details class="tw-handoff"><summary>Confirm the Google and TherapyNotes handoff</summary><ol><li v-for="(label,key) in stages" :key="key">{{ board.state.cohorts[selectedGroup]?.[key]?'✓ ':'' }}{{ label }}</li></ol><template v-if="nextStage"><label>What was checked? <textarea v-model="stageEvidence" maxlength="1500" rows="2" /></label><label v-if="nextStage==='observed'" class="tw-inline"><input v-model="observed" type="checkbox" /> This group completed one monitored workday; first-session support is arranged.</label><p v-if="selectedGroup>1&&!board.state.cohorts[selectedGroup-1]?.observed">Finish the previous group’s monitored workday before advancing this group.</p><button :disabled="busy||hasUnsaved||!stageEvidence.trim()||(selectedGroup>1&&!board.state.cohorts[selectedGroup-1]?.observed)" type="button" @click="advance">Confirm: {{ stages[nextStage] }}</button></template></details>
            </details>

          </div>
        </div>
      </div>
      <section v-show="section==='tasks'" class="tw-practice-tasks">
        <div class="tw-heading"><div><h2>Practice-wide checklist</h2><p>Assign a person, do the work, and record what was checked. These checks record readiness; account changes happen through their usual tools.</p></div><label>Show <select v-model="category"><option value="">All work</option><option v-for="value in categories" :key="value">{{ value }}</option></select></label></div>
        <div class="tw-task-list"><details v-for="task in visibleTasks" :key="task.id" class="transition-task"><summary><span class="tw-task-status" :class="{done:board.state.tasks[task.id].status==='passed'}">{{ board.state.tasks[task.id].status==='passed'?'✓':'○' }}</span><span><strong>{{ taskTitle(task) }}</strong><small>{{ board.state.tasks[task.id].owner||'Needs an owner' }} · Due Nov {{ task.day }} · {{ statusLabels[board.state.tasks[task.id].status] }}</small></span></summary><fieldset :disabled="busy" @input="dirty=true" @change="dirty=true"><div class="tw-fields"><label>Status <select v-model="board.state.tasks[task.id].status"><option v-for="(label,status) in statusLabels" :key="status" :value="status">{{ label }}</option></select></label><label>Responsible person <input v-model="board.state.tasks[task.id].owner" list="tw-staff-names" maxlength="120" /></label><label>Backup person <input v-model="board.state.tasks[task.id].backup" list="tw-staff-names" maxlength="120" /></label></div><label>What was checked / where is the work? <textarea v-model="board.state.tasks[task.id].evidence" maxlength="1500" rows="2" /></label><label>Next step and follow-up date <textarea v-model="board.state.tasks[task.id].nextAction" maxlength="800" rows="2" /></label><p v-if="task.requires.length" class="tw-muted">Finish first: {{ task.requires.map(id=>taskTitle(board.catalog.find(t=>t.id===id)||{id,title:id})).join('; ') }}.</p></fieldset></details></div>
        <details class="tw-totals"><summary>Progress totals · how many are done?</summary><p>Leave unknown totals blank. Complete means all required checks are finished.</p><div class="tw-fields"><fieldset v-for="(metric,key) in visibleMetrics" :key="key" :disabled="busy"><legend>{{ metricLabels[key] }}</legend><label>Total <input :value="metric.total" type="number" min="0" placeholder="Unknown" @input="setCount(metric,'total',$event)" /></label><label>Done <input :value="metric.completed" type="number" min="0" @input="setCount(metric,'completed',$event)" /></label><label>Needs help <input :value="metric.blocked" type="number" min="0" @input="setCount(metric,'blocked',$event)" /></label></fieldset></div></details>
      </section>
      <TransitionVideos v-show="section==='videos'" :board="board" :dirty="hasUnsaved" :busy="busy" :mutate="mutate" @dirty="dirty=true" />
      <div v-if="email" class="tw-modal" role="dialog" aria-modal="true" aria-label="Email selected providers"><section class="tw-modal-body"><EmailComposer :compose-context="email" @close="email=null" /></section></div>
      <TransitionMeeting v-if="meeting" :practice="practice" :people="staff" :invitees="meeting.people" :actor-id="actorId" :label="meeting.label" :link-meeting="linkMeeting" @close="meeting=null" @saved="notice='Meeting linked. RSVP responses are available under the provider or group checklist.'" />
    </template>
  </section>
</template>
<script setup>
import {computed,defineAsyncComponent,onBeforeUnmount,ref,watch} from 'vue';
import api from '../../services/api';
import TransitionChecklist from '../transition/TransitionChecklist.vue';
import TransitionMeeting from '../transition/TransitionMeeting.vue';
import TransitionMeetingStatus from '../transition/TransitionMeetingStatus.vue';
import TransitionVideos from '../transition/TransitionVideos.vue';
import {PERSON_STEPS,CLIENT_STEPS,GROUP_STEPS,STAGES,TASK_TITLES,STATUS_LABELS} from '../transition/transitionPresentation';
const EmailComposer=defineAsyncComponent(()=>import('../../views/EmailComposerView.vue'));
const email=ref(null);
const props=defineProps({agencyId:{type:Number,required:true},actorId:{type:Number,default:0}});
const emit=defineEmits(['open-tools']);
const board=ref(null),busy=ref(false),dirty=ref(false),error=ref(''),notice=ref(''),people=ref([]),staff=ref([]),payroll=ref({periods:[]}),rosterError=ref(''),section=ref('people'),category=ref(''),selectedGroup=ref(1),selectedPerson=ref(null),clients=ref([]),clientsLoading=ref(false),clientsError=ref(''),formDirty=ref(new Set()),meeting=ref(null);
const stageEvidence=ref(''),observed=ref(false);
const statusLabels=STATUS_LABELS,stages=STAGES,clientSteps=CLIENT_STEPS;
const personSteps=computed(()=>props.agencyId===377?PERSON_STEPS.filter(s=>!['google','login'].includes(s.id)):PERSON_STEPS);
const groupSteps=GROUP_STEPS;
const practiceName=computed(()=>({2:'ITSCO',6:'Next Level Up',377:'Inner Strength'}[props.agencyId]||'Practice'));
const practice=computed(()=>({id:props.agencyId,name:practiceName.value,slug:{2:'itsco',6:'nlu',377:'tisi'}[props.agencyId]}));
const tabs=computed(()=>[{id:'people',label:props.agencyId===2?'Groups & clients':'Providers & clients'},{id:'tasks',label:'Practice checklist'},{id:'videos',label:'Training videos'}]);
const hasUnsaved=computed(()=>dirty.value||formDirty.value.size>0);
const passedCount=computed(()=>board.value?.catalog.filter(t=>board.value.state.tasks[t.id]?.status==='passed').length||0);
const readyVideos=computed(()=>board.value?.videoCatalog?.filter(v=>board.value.state.videos[v.id]?.status==='published').length||0);
const categories=computed(()=>[...new Set(board.value?.catalog.map(t=>t.category)||[])]);
const visibleTasks=computed(()=>board.value?.catalog.filter(t=>!category.value||t.category===category.value)||[]);
const visibleMetrics=computed(()=>Object.fromEntries(Object.entries(board.value?.state.metrics||{}).filter(([id])=>props.agencyId===6||id!=='provider_updates')));
const metricLabels={provider_updates:'NLU provider updates',providers:'Providers',source_charts:'All source charts',families:'Affected families',payer_routes:'Payer payment-report routes'};
const orderedPeople=computed(()=>props.agencyId===2 ? board.value?.state.ranking?.rows||people.value : people.value.map(p=>({...p,cohort:1})));
const groups=computed(()=>[...new Set(orderedPeople.value.map(p=>p.cohort))].map(number=>({number,rows:orderedPeople.value.filter(p=>p.cohort===number)})));
const currentGroup=computed(()=>groups.value.find(g=>g.number===selectedGroup.value));
const nextStage=computed(()=>Object.keys(stages).find(key=>!board.value?.state.cohorts[selectedGroup.value]?.[key]));
const personName=id=>people.value.find(p=>p.id===Number(id))?.name||board.value?.state.ranking?.rows.find(p=>p.providerId===Number(id))?.name||`Provider #${id}`;
const ownerName=id=>staff.value.find(p=>p.id===id)?.name||'Assign a transition owner';
const initials=name=>name.split(' ').filter(Boolean).map(p=>p[0]).slice(0,2).join('');
const doneCount=(row,steps)=>steps.filter(s=>row?.checks?.[s.id]?.done).length;
const taskTitle=task=>TASK_TITLES[task.id]||task.title;
const formatDate=value=>new Date(String(value).includes('T')?value:String(value).replace(' ','T')+'Z').toLocaleString('en-US',{timeZone:'America/Denver',dateStyle:'medium',timeStyle:'short'});
const clientState=id=>board.value.state.workspace.clients[`${selectedPerson.value}:${id}`];
const chartHref=id=>`/${practice.value.slug}/admin/clients?agencyId=${props.agencyId}&clientId=${id}`;
let generation=0,clientGeneration=0;
function beforeNavigate(){if(!hasUnsaved.value&&!busy.value&&!meeting.value&&!email.value)return true;error.value='Save your changes and close the meeting editor before switching.';return false;}
function switchSection(value){if(formDirty.value.size){error.value='Save the open provider or client checklist before switching tabs.';return;}section.value=value;}
function chooseGroup(number){if(!beforeNavigate())return;selectedGroup.value=number;selectedPerson.value=null;clients.value=[];stageEvidence.value='';observed.value=false;clientGeneration++;}
function choosePerson(id){if(!beforeNavigate())return;selectedPerson.value=selectedPerson.value===id?null:id;void loadClients();}
function openTools(id,tab){if(beforeNavigate())emit('open-tools',{providerId:id,tab,practice:practice.value});}
function setFormDirty(key,value){const next=new Set(formDirty.value);if(value)next.add(key);else next.delete(key);formDirty.value=next;}
function normalize(data){data.state.workspace={people:{},groups:{},clients:{},rankingDraft:null,...data.state.workspace};data.videoCatalog||=[];data.state.videos||={};data.removedVideos||=[];return data;}
async function loadRoster(){const ticket=generation,agencyId=props.agencyId;rosterError.value='';try{const {data}=await api.get('/provider-scheduling/transition-workspace/roster',{params:{agencyId}});if(ticket!==generation)return;people.value=data.people||[];staff.value=data.staff||[];payroll.value=data.payroll||{periods:[]};}catch(e){if(ticket===generation)rosterError.value=e.response?.data?.error?.message||'Could not load provider payroll activity.';}}
async function load(){if(hasUnsaved.value||busy.value)return;const ticket=++generation,agencyId=props.agencyId;busy.value=true;error.value='';try{const {data}=await api.get('/provider-scheduling/transition-week',{params:{agencyId}});if(ticket!==generation)return;board.value=normalize(data);await loadRoster();if(ticket===generation&&selectedPerson.value)await loadClients();}catch(e){if(ticket===generation)error.value=e.response?.data?.error?.message||'Could not load the transition workspace.';}finally{if(ticket===generation)busy.value=false;}}
async function loadClients(){const ticket=++clientGeneration,agencyId=props.agencyId,providerId=selectedPerson.value;clients.value=[];clientsError.value='';clientsLoading.value=!!providerId;if(!providerId)return;try{const {data}=await api.get('/provider-scheduling/transition-workspace/clients',{params:{agencyId,providerId}});if(ticket===clientGeneration)clients.value=data.clients||[];}catch(e){if(ticket===clientGeneration)clientsError.value=e.response?.data?.error?.message||'Could not load this provider’s clients.';}finally{if(ticket===clientGeneration)clientsLoading.value=false;}}
async function mutate(input){if(busy.value)throw Error('Wait for the current save to finish.');if(dirty.value&&input.action!=='save')throw Error('Save the practice checklist and video edits first.');const ticket=generation,agencyId=props.agencyId;busy.value=true;error.value='';notice.value='';try{const {data}=await api.put('/provider-scheduling/transition-week',{agencyId,revision:board.value.revision,rankingKey:board.value.state.ranking?.key,...input});if(ticket!==generation)throw Error('The selected practice changed. Reload this workspace.');board.value=normalize(data);if(input.action==='save')dirty.value=false;return data;}finally{if(ticket===generation)busy.value=false;}}
async function act(input){try{return await mutate(input);}catch(e){error.value=e.response?.data?.error?.message||e.message||'Could not save. Your changes remain here.';return null;}}
async function save(){if(await act({action:'save',state:board.value.state}))notice.value='Checklist and video changes saved.';}
function setCount(metric,key,event){metric[key]=event.target.value===''?null:Number(event.target.value);dirty.value=true;}
async function advance(){if(await act({action:'cohort',cohort:selectedGroup.value,stage:nextStage.value,evidence:stageEvidence.value,monitoredWorkdayConfirmed:observed.value})){stageEvidence.value='';observed.value=false;notice.value='Group handoff recorded.';}}
function openMeeting(rows,kind,key){if(!beforeNavigate())return;meeting.value={people:rows.map(r=>({id:r.providerId,name:r.name})),kind,key,label:kind==='people'?personName(key):`Group ${key}`};}
async function emailPeople(rows){if(!beforeNavigate())return;busy.value=true;error.value='';try{const {data}=await api.get('/provider-scheduling/transition-workspace/email-recipients',{params:{agencyId:props.agencyId,userIds:rows.map(r=>r.providerId).join(',')}});email.value={agencyId:props.agencyId,mode:'new',to:data.recipients.map(r=>r.email).join(', ')};}catch(e){error.value=e.response?.data?.error?.message||'Could not prepare the provider email.';}finally{busy.value=false;}}
async function linkMeeting(eventId){if(meeting.value.kind){await mutate({action:'link_meeting',kind:meeting.value.kind,key:String(meeting.value.key),eventId});}else{for(const person of meeting.value.people)await mutate({action:'link_meeting',kind:'people',key:String(person.id),eventId});}}
watch(()=>props.agencyId,()=>{generation++;clientGeneration++;board.value=null;people.value=[];staff.value=[];payroll.value={periods:[]};dirty.value=false;busy.value=false;formDirty.value=new Set();selectedPerson.value=null;selectedGroup.value=1;clients.value=[];clientsLoading.value=false;clientsError.value='';section.value='people';category.value='';meeting.value=null;email.value=null;error.value='';notice.value='';void load();},{immediate:true});
onBeforeUnmount(()=>{generation++;clientGeneration++;});
function refreshClients(){if(!hasUnsaved.value&&!busy.value)return loadClients();}
defineExpose({beforeNavigate,refreshClients});
</script>
