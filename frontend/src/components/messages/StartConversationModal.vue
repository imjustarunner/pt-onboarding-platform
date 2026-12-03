<template>
  <Teleport to="body" :disabled="!portaled">
  <div class="scm-overlay" @click.self="emitClose" @keydown.esc.stop="emitClose">
    <div class="scm-card" role="dialog" aria-modal="true" :aria-labelledby="titleId">
      <header class="scm-header">
        <div>
          <h3 :id="titleId">{{ dialogTitle }}</h3>
          <p class="scm-sub">{{ channel === 'email' ? 'Choose someone below, or enter a new email address. Add more people in To, Cc, or Bcc when writing.' : 'Choose a person, # channel, or group to message.' }}</p>
        </div>
        <button type="button" class="scm-close" aria-label="Close" @click="emitClose">×</button>
      </header>

      <div v-if="step === 'browse'" class="scm-body">
        <button v-if="!contactOnly && ['all','internal','group'].includes(channel)" class="btn btn-secondary" type="button" @click="openGroupDirect">New group direct message</button>
        <div class="scm-search-wrap">
          <span class="scm-search-icon" aria-hidden="true">⌕</span>
          <input
            ref="searchEl"
            v-model="query"
            type="search"
            class="scm-search"
            @keydown.enter.prevent
            :placeholder="activeChip === 'my_clients' ? 'Search my clients…' : 'Search people, a client’s name to find guardians, or an email…'"
            @input="onSearchInput"
          />
        </div>

        <div class="scm-chips" role="tablist">
          <button
            v-for="chip in chips"
            :key="chip.id"
            type="button"
            class="scm-chip"
            :class="{ active: activeChip === chip.id }"
            @click="setChip(chip.id)"
          >
            {{ chip.label }}
          </button>
        </div>

        <div v-if="activeChip === 'my_clients'" class="scm-client-tools">
          <label>Sort <select v-model="clientSort">
            <option v-for="option in clientContactSortOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select></label>
          <button v-if="allowCaseloadEmail" type="button" class="btn btn-primary" @click="openCaseloadEmail">Email my clients</button>
        </div>

        <p v-if="directoryError" class="scm-error" role="alert">{{ directoryError }} <button type="button" @click="loadDirectory">Try again</button></p>
        <div v-if="loading" class="scm-muted">Loading…</div>
        <div v-else class="scm-sections">
          <template v-if="activeChip === 'all' && !searching">
            <section v-if="(sections.recent || []).length" class="scm-section">
              <div class="scm-section-head">
                <h4>Recent people</h4>
                <button type="button" class="scm-see-all" @click="setChip('recent')">See all</button>
              </div>
              <div class="scm-grid">
                <button
                  v-for="p in (sections.recent || []).slice(0, previewCount)"
                  :key="p.personKey"
                  type="button"
                  class="scm-person"
                  :class="{ selected: pendingPick?.personKey === p.personKey }"
                  :disabled="!canPick(p)" :title="!canPick(p) ? unavailableHint(p) : meta(p)" @click="pick(p)"
                >
                  <span class="scm-avatar">{{ initials(p.displayName) }}</span>
                  <span class="scm-person-text">
                    <strong>{{ p.displayName }}</strong>
                    <small>{{ meta(p) }}</small>
                  </span>
                  <span class="scm-chev" aria-hidden="true">›</span>
                </button>
              </div>
            </section>

            <section
              v-for="sec in categorySections"
              :key="sec.id"
              class="scm-section"
            >
              <div class="scm-section-head">
                <h4>{{ sec.label }}</h4>
                <button
                  v-if="sec.id === 'groups' || (sections[sec.id] || []).length"
                  type="button"
                  class="scm-see-all"
                  @click="setChip(sec.id)"
                >
                  See all
                </button>
              </div>

              <div v-if="sec.id === 'groups'">
                <button type="button" class="scm-person scm-new-group scm-new-group-wide" @click="openCreateGroup">
                  <span class="scm-avatar scm-avatar-plus" aria-hidden="true">+</span>
                  <span class="scm-person-text">
                    <strong>Create a channel</strong>
                    <small>Create a named # channel</small>
                  </span>
                  <span class="scm-chev" aria-hidden="true">›</span>
                </button>
                <div v-if="smartGroups.length" class="scm-grid scm-smart-groups">
                  <button
                    v-for="g in smartGroups"
                    :key="g.key"
                    type="button"
                    class="scm-person"
                    :disabled="smartGroupBusy === g.key || (g.canOpen === false)"
                    :title="g.canJoinHint || g.description"
                    @click="openSmartGroup(g)"
                  >
                    <span class="scm-avatar" aria-hidden="true">◎</span>
                    <span class="scm-person-text">
                      <strong>{{ g.label }}</strong>
                      <small>{{ g.canOpen === false ? (g.canJoinHint || 'Not a member') : (g.description || `${g.memberCount || 0} members`) }}</small>
                    </span>
                    <span class="scm-chev" aria-hidden="true">›</span>
                  </button>
                </div>
                <div v-if="(sections.groups || []).length" class="scm-grid">
                  <button
                    v-for="p in (sections.groups || []).slice(0, previewCount)"
                    :key="p.personKey"
                    type="button"
                    class="scm-person"
                    :class="{ selected: pendingPick?.personKey === p.personKey }"
                    :disabled="!canPick(p)" :title="!canPick(p) ? unavailableHint(p) : meta(p)" @click="pick(p)"
                  >
                    <span class="scm-avatar">{{ initials(p.displayName) }}</span>
                    <span class="scm-person-text">
                      <strong>{{ p.displayName }}</strong>
                      <small>{{ meta(p) }}</small>
                    </span>
                    <span class="scm-chev" aria-hidden="true">›</span>
                  </button>
                </div>
                <p v-else-if="!smartGroups.length" class="scm-muted scm-empty-sec">No groups yet — start one above.</p>
                <p v-if="smartGroupError" class="scm-error">{{ smartGroupError }}</p>
              </div>

              <div v-else-if="(sections[sec.id] || []).length" class="scm-grid">
                <button
                  v-for="p in (sections[sec.id] || []).slice(0, previewCount)"
                  :key="p.personKey"
                  type="button"
                  class="scm-person"
                  :class="{ selected: pendingPick?.personKey === p.personKey }"
                  :disabled="!canPick(p)" :title="!canPick(p) ? unavailableHint(p) : meta(p)" @click="pick(p)"
                >
                  <span class="scm-avatar">{{ initials(p.displayName) }}</span>
                  <span class="scm-person-text">
                    <strong>{{ p.displayName }}</strong>
                    <small>{{ meta(p) }}</small>
                  </span>
                  <span class="scm-chev" aria-hidden="true">›</span>
                </button>
              </div>
              <p v-else class="scm-muted scm-empty-sec">No {{ sec.label.toLowerCase() }} yet.</p>
            </section>
          </template>

          <template v-else>
            <section class="scm-section">
              <div class="scm-section-head">
                <h4>{{ chipTitle }}</h4>
              </div>

              <div v-if="activeChip === 'groups'" class="scm-groups-actions">
                <button type="button" class="scm-person scm-new-group scm-new-group-wide" @click="openCreateGroup">
                  <span class="scm-avatar scm-avatar-plus" aria-hidden="true">+</span>
                  <span class="scm-person-text">
                    <strong>Create a channel</strong>
                    <small>Create a named # channel for your team</small>
                  </span>
                  <span class="scm-chev" aria-hidden="true">›</span>
                </button>
              </div>

              <div v-if="chipPeople.length" class="scm-grid scm-grid-full">
                <button
                  v-for="p in chipPeople"
                  :key="p.personKey"
                  type="button"
                  class="scm-person"
                  :class="{ selected: pendingPick?.personKey === p.personKey }"
                  :disabled="!canPick(p)" :title="!canPick(p) ? unavailableHint(p) : meta(p)" @click="pick(p)"
                >
                  <span class="scm-avatar">{{ initials(p.displayName) }}</span>
                  <span class="scm-person-text">
                    <strong>{{ p.displayName }}</strong>
                    <small>{{ meta(p) }}</small>
                  </span>
                  <span class="scm-chev" aria-hidden="true">›</span>
                </button>
              </div>
              <p v-else-if="activeChip !== 'groups'" class="scm-muted">
                {{ activeChip === 'my_clients' ? (query.trim() ? 'No assigned clients match your search.' : 'No assigned clients.') : (searching ? 'No matches. Try a different search, or start with someone outside the system below.' : 'Nothing in this list yet.') }}
              </p>
              <p v-else-if="!chipPeople.length" class="scm-muted">No groups yet — start one above.</p>
            </section>
          </template>

          <section v-if="activeChip !== 'my_clients' && ['all', 'email', 'sms'].includes(channel)" class="scm-external">
            <h4>Can’t find the person?</h4>
            <p class="scm-muted">Start a new conversation with someone outside your system.</p>
            <div class="scm-external-grid">
              <button v-if="channel !== 'sms'" type="button" class="scm-external-card" @click="openExternal('email')">
                <span class="scm-ext-icon" aria-hidden="true">✉</span>
                <span>
                  <strong>Send an email to</strong>
                  <em>{{ externalHint?.channel === 'email' ? externalHint.value : 'new address…' }}</em>
                  <small>New external contact</small>
                </span>
              </button>
              <button v-if="channel !== 'email'" type="button" class="scm-external-card" disabled title="Provider texting is awaiting activation by your administrator">
                <span class="scm-ext-icon" aria-hidden="true">☎</span>
                <span>
                  <strong>SMS · Awaiting activation</strong>
                  <em>{{ externalHint?.channel === 'sms' ? externalHint.value : 'new number…' }}</em>
                  <small>New external contact</small>
                </span>
              </button>
            </div>
          </section>
        </div>
      </div>

      <div v-else-if="step === 'client-email' && emailClient" class="scm-body">
        <h4>{{ emailClient.displayName }}</h4>
        <ClientContactEmail :key="emailClient.personKey" :client-id="Number(emailClient.clientId)" :agency-id="Number(emailClient.agencyId)"
          :email="emailClient.email || ''" :editable="emailClient.canEditClientEmail" start-editing @cancel="emitClose" @saved="emailSaved" />
      </div>
      <div v-else-if="step === 'create-group'" class="scm-body">
        <button type="button" class="scm-back" @click="step = 'browse'">← Back</button>
        <h4 class="scm-ext-title">Create a channel</h4>
        <p class="scm-muted">Name the channel, then open it to send a message. You can add members after it’s created.</p>

        <label class="scm-field">
          <span>Group name</span>
          <input
            v-model="newGroupName"
            type="text"
            maxlength="120"
            placeholder="e.g. Caseload stand-up"
            @keydown.enter.prevent="createGroup"
          />
        </label>
        <label class="scm-check">
          <input v-model="newGroupPrivate" type="checkbox" />
          <span>Private (invite-only)</span>
        </label>
        <p v-if="createGroupError" class="scm-error">{{ createGroupError }}</p>
      </div>

      <div v-else-if="step === 'create-dm-group'" class="scm-body">
        <button type="button" class="scm-back" @click="step='browse'">← Back</button><h4>Create a group direct message</h4><p class="scm-muted">Choose at least two other people. This private conversation appears in Direct Messages and Groups.</p>
        <label class="scm-field"><span>Group name</span><input v-model.trim="newGroupName" maxlength="120" placeholder="e.g. Anniversary planning" /></label>
        <label class="scm-field"><span>Search people</span><input v-model="groupDirectQuery" type="search" @input="searchGroupDirect" placeholder="Name or email" /></label>
        <p class="scm-muted">{{ groupDirectIds.length }} people selected</p><label v-for="person in groupDirectPeople" :key="person.userId" class="scm-check"><input type="checkbox" :value="Number(person.userId)" v-model="groupDirectIds" /><span>{{ person.displayName }}<small class="scm-muted"> {{ meta(person) }}</small></span></label>
        <p v-if="createGroupError" class="scm-error" role="alert">{{ createGroupError }}</p>
      </div>
      <div v-else-if="step === 'external'" class="scm-body">
        <button type="button" class="scm-back" @click="step = 'browse'">← Back</button>
        <h4 class="scm-ext-title">
          {{ externalForm.channel === 'sms' ? 'Text someone new' : 'Email someone new' }}
        </h4>
        <p class="scm-muted">
          Create or link a Contact before sending so this address stays reusable.
        </p>

        <label class="scm-field">
          <span>{{ externalForm.channel === 'sms' ? 'Phone' : 'Email' }}</span>
          <input
            v-if="externalForm.channel === 'email'"
            v-model="externalForm.email"
            type="email"
            required
            placeholder="name@example.com"
            @change="runLookup"
          />
          <input
            v-else
            v-model="externalForm.phone"
            type="tel"
            required
            placeholder="(303) 555-0123"
            @change="runLookup"
          />
        </label>
        <label class="scm-field">
          <span>Full name</span>
          <input v-model="externalForm.fullName" type="text" placeholder="Optional" />
        </label>

        <div v-if="lookupLoading" class="scm-muted">Checking for existing people…</div>
        <div v-else-if="lookupUsers.length || lookupContacts.length" class="scm-lookup">
          <h5>Add to existing</h5>
          <button
            v-for="u in lookupUsers"
            :key="`u-${u.userId}`"
            type="button"
            class="scm-person"
            :disabled="savingExternal" @click="linkExistingUser(u)"
          >
            <span class="scm-avatar">{{ initials(u.displayName) }}</span>
            <span class="scm-person-text">
              <strong>{{ u.displayName }}</strong>
              <small>{{ u.email || u.phone || u.role }} · in system</small>
            </span>
          </button>
          <button
            v-for="c in lookupContacts"
            :key="`c-${c.contactId}`"
            type="button"
            class="scm-person"
            :disabled="savingExternal" @click="linkExistingContact(c)"
          >
            <span class="scm-avatar">{{ initials(c.displayName) }}</span>
            <span class="scm-person-text">
              <strong>{{ c.displayName }}</strong>
              <small>Saved contact</small>
            </span>
          </button>
        </div>

        <div class="scm-create-block">
          <h5>Or create new contact</h5>
          <label class="scm-field">
            <span>Link to client (optional)</span>
            <input v-model="clientQuery" type="search" placeholder="Search clients by name or school…" @input="searchClients" />
            <small>Providers: your clients. Supervisors: also your supervisees’ clients. Admin/support: agency clients. Search to find clients beyond the initial list.</small>
          </label>
          <p v-if="selectedClient" class="scm-selected-client">Linked to {{ selectedClient.displayName }} <button type="button" @click="clearClient">Remove</button></p>
          <p v-if="clientLoading" class="scm-muted">Searching clients…</p>
          <p v-if="clientError" class="scm-error" role="alert">{{ clientError }}</p>
          <div class="scm-client-results" aria-label="Clients available to link">
            <button v-for="c in clientOptions" :key="c.personKey" type="button" class="scm-person" :aria-pressed="String(c.clientId) === externalForm.clientId" @click="selectClient(c)">
              <span class="scm-person-text"><strong>{{ c.displayName }}</strong><small>{{ [c.schoolName, c.accessLabel].filter(Boolean).join(' · ') || c.relationshipMeta }}</small></span>
            </button>
            <p v-if="!clientLoading && !clientOptions.length && !clientError" class="scm-muted">No accessible clients match this search.</p>
          </div>

          <label v-if="externalForm.clientId" class="scm-field">
            <span>Relationship to client</span>
            <select v-model="externalForm.relationshipType">
              <option value="parent">Parent / guardian</option>
              <option value="school_staff">School staff</option>
              <option value="case_manager">Case manager</option>
              <option value="referral_source">Referral source</option>
              <option value="other">Other contact</option>
            </select>
          </label>
        </div>

        <p v-if="externalError" class="scm-error">{{ externalError }}</p>
      </div>

      <footer class="scm-footer">
        <button type="button" class="btn btn-secondary" @click="emitClose">Cancel</button>
        <button
          v-if="step === 'external'"
          type="button"
          class="btn btn-primary"
          :disabled="savingExternal"
          @click="createAndContinue"
        >
          {{ savingExternal ? 'Saving…' : (channel === 'email' ? 'Save contact & continue' : 'Continue') }}
        </button>
        <button v-else-if="step === 'create-dm-group'" type="button" class="btn btn-primary" :disabled="creatingGroup || !newGroupName || groupDirectIds.length < 2" @click="createGroupDirect">{{ creatingGroup ? 'Creating…' : 'Create group message' }}</button>
        <button
          v-else-if="step === 'create-group'"
          type="button"
          class="btn btn-primary"
          :disabled="creatingGroup || !newGroupName.trim()"
          @click="createGroup"
        >
          {{ creatingGroup ? 'Creating…' : 'Create channel' }}
        </button>
        <button
          v-else-if="step === 'browse'"
          type="button"
          class="btn btn-primary"
          :disabled="!pendingPick"
          @click="continuePick"
        >
          Continue
        </button>
      </footer>
    </div>
  </div>
  </Teleport>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, useId, watch } from 'vue';
import { clientContactSortOptions, sortClientContacts } from '../../utils/clientContactSorting';
import ClientContactEmail from '../clients/ClientContactEmail.vue';
import {isClientRecipient} from '../../utils/clientEmailComposer';
import api from '../../services/messagingApi';

const props = defineProps({
  agencyId: { type: [Number, String], default: null },
  channel: { type: String, default: 'all' },
  initialEmail: { type: String, default: '' },
  initialClient: Object,
  allClientAgencies: Boolean,
  allowCaseloadEmail: Boolean,
  portaled: Boolean,
  contactOnly: Boolean
});

const dialogTitle = computed(() => props.contactOnly ? 'Add contact' : ({email:'New email',internal:'New direct message',secure:'New secure message',group:'New group'})[props.channel] || 'Start a conversation');
const emit = defineEmits(['close', 'pick', 'open-group', 'email-caseload']);
const titleId = useId();
const clientSort = ref('name');

function openCaseloadEmail() {
  emit('email-caseload');
  emitClose();
}

const previewCount = 3;
const searchEl = ref(null);
const query = ref('');
const loading = ref(false);
const sections = ref({});
const externalHint = ref(null);
const searching = ref(false);
const activeChip = ref(props.channel === 'group' ? 'groups' : 'all');
const pendingPick = ref(null);
const emailClient = ref(props.initialClient || null);
const step = ref(emailClient.value ? 'client-email' : 'browse'); // browse | external | create-group
const clientOptions = ref([]), clientQuery = ref(''), selectedClient = ref(null), clientLoading = ref(false), clientError = ref('');
const directoryError = ref('');
let clientTimer = null, clientRequest = 0, directoryRequest = 0;
function searchClients() { clearTimeout(clientTimer); ++clientRequest; clientLoading.value = true; clientTimer = setTimeout(loadClientOptions, 220); }
function selectClient(client) { selectedClient.value = client; externalForm.value.clientId = String(client.clientId); }
function clearClient() { selectedClient.value = null; externalForm.value.clientId = ''; }

const newGroupName = ref('');

const groupDirectIds = ref([]), groupDirectPeople = ref([]), groupDirectQuery = ref('');
let groupDirectRequest = 0;
async function searchGroupDirect() {
  const request = ++groupDirectRequest;
  try {
    const {data} = await api.get('/messages/hub/people',{params:{agencyId:props.agencyId,q:groupDirectQuery.value,browse:'staff',limit:80},skipGlobalLoading:true});
    if(request!==groupDirectRequest)return;
    groupDirectPeople.value = (data.results || []).filter(person => person.userId && isStaff(person) && !isClient(person) && !isGuardian(person) && person.isDemo !== true && person.is_demo !== true && !(person.kinds || []).includes('demo'));
  }catch{if(request===groupDirectRequest)createGroupError.value='Could not load people. Try searching again.';}
}
function openGroupDirect(){step.value='create-dm-group';newGroupName.value='';groupDirectIds.value=[];groupDirectQuery.value='';createGroupError.value='';searchGroupDirect();}
async function createGroupDirect(){
  creatingGroup.value=true;createGroupError.value='';
  try{
    const {data}=await api.post('/chat/threads/group',{agencyId:Number(props.agencyId),userIds:groupDirectIds.value,name:newGroupName.value},{skipGlobalLoading:true});
    emit('open-group',{kinds:['group'],displayName:newGroupName.value,groupId:Number(data.threadId),agencyId:Number(props.agencyId),personKey:`group:${data.threadId}@${props.agencyId}`});emit('close');
  }catch(e){createGroupError.value=e?.response?.data?.error?.message || 'Could not create the group message.';}
  finally{creatingGroup.value=false;}
}

const newGroupPrivate = ref(false);
const creatingGroup = ref(false);
const createGroupError = ref('');
const smartGroups = ref([]);
const smartGroupBusy = ref('');
const smartGroupError = ref('');

const externalForm = ref({
  channel: 'email',
  email: '',
  phone: '',
  fullName: '',
  clientId: '',
  relationshipType: 'other'
});
const lookupUsers = ref([]);
const lookupContacts = ref([]);
const lookupLoading = ref(false);
const savingExternal = ref(false);
const externalError = ref('');

let searchTimer = null;

const chips = computed(() => [
  { id: 'all', label: 'Recent' },
  { id: 'contacts', label: 'Contacts & email groups' },
  ...(props.channel === 'email' || (props.channel === 'all' && props.allowCaseloadEmail) ? [{ id: 'my_clients', label: 'My clients' }] : []),
  { id: 'clients', label: props.channel === 'email' || (props.channel === 'all' && props.allowCaseloadEmail) ? 'Agency clients' : 'Clients' },
  { id: 'guardians', label: 'Guardians' },
  { id: 'staff', label: 'Staff' },
  { id: 'school_staff', label: 'School Staff' },
  { id: 'groups', label: 'Channels & groups' }
].filter(chip => props.channel !== 'email' || chip.id !== 'groups'));

const categorySections = computed(() => [
  { id: 'contacts', label: 'Contacts & email groups' },
  { id: 'clients', label: props.channel === 'email' || (props.channel === 'all' && props.allowCaseloadEmail) ? 'Agency clients' : 'Clients' },
  { id: 'guardians', label: 'Guardians' },
  { id: 'staff', label: 'Staff' },
  { id: 'school_staff', label: 'School staff' },
  { id: 'groups', label: 'Channels & groups' }
].filter(section => props.channel !== 'email' || section.id !== 'groups'));

const chipTitle = computed(() => {
  if (activeChip.value === 'my_clients') return 'My clients';
  if (searching.value) return 'Search results';
  if (activeChip.value === 'recent') return 'Recent people';
  return chips.value.find((c) => c.id === activeChip.value)?.label || 'People';
});

const chipPeople = computed(() => {
  if (activeChip.value === 'my_clients') {
    const words = query.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const clients = (sections.value.my_clients || []).filter(person => words.every(word =>
      [person.displayName, person.agencyName, person.schoolName, person.email].some(value => String(value || '').toLowerCase().includes(word))
    ));
    return sortClientContacts(clients, clientSort.value);
  }
  if (searching.value && activeChip.value === 'all') {
    return sections.value.matches || [];
  }
  if (activeChip.value === 'recent') return sections.value.recent || [];
  if (activeChip.value === 'all') return sections.value.matches || [];
  return sections.value[activeChip.value] || [];
});

function isClient(p) {
  return (p.kinds || []).includes('client');
}
function isGuardian(p) {
  return (p.kinds || []).includes('guardian');
}
function isStaff(p) {
  return (
    (p.kinds || []).some((k) => ['employee', 'staff', 'team'].includes(k)) &&
    !(p.kinds || []).includes('school_staff')
  );
}
function isSchoolStaff(p) {
  return (p.kinds || []).includes('school_staff');
}

function kindPred(id) {
  if (id === 'contacts') return p => (p.kinds || []).some(k => ['contact','external'].includes(k));
  if (id === 'clients') return isClient;
  if (id === 'guardians') return isGuardian;
  if (id === 'staff') return isStaff;
  if (id === 'school_staff') return isSchoolStaff;
  return null;
}

function mergeRecentFirst(recentPool, fillPool, pred) {
  const seen = new Set();
  const out = [];
  const push = (p) => {
    if (!p || (pred && !pred(p))) return;
    const key = p.personKey || (p.userId != null ? `u:${p.userId}` : p.displayName);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(p);
  };
  for (const p of recentPool || []) push(p);
  for (const p of fillPool || []) push(p);
  return out;
}

function initials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

function meta(p) {
  const emailMethod = p.methods?.find(method => method.id === 'email');
  if (props.channel === 'email' && emailMethod?.available === false && p.email) return emailMethod.reason || 'Email is unavailable for this recipient';
  const emailHint = isClientRecipient(p) && !p.email ? (canAddEmail(p) && props.channel === 'email' ? 'Add client email' : 'No client email on file') : '';
  return [emailHint, p.relationshipMeta, p.title, p.agencyName].filter(Boolean).join(' · ') || '';
}

function emitClose() {
  emit('close');
}

function setChip(id) {
  activeChip.value = id;
  pendingPick.value = null;
}

function canAddEmail(p) {
  return props.channel === 'email' && isClientRecipient(p) && p.canEditClientEmail && !p.email;
}
function emailSaved({clientId,agencyId,email}) {
  if (!email || Number(emailClient.value?.clientId) !== clientId || Number(emailClient.value?.agencyId) !== agencyId) return;
  emit('pick', {...emailClient.value,email,composeChannel:'email'}); emitClose();
}
function canPick(p) {
  if (canAddEmail(p)) return true;
  if (props.channel === 'email') return !!p.email && p.methods?.find(method => method.id === 'email')?.available !== false;
  if (['internal','secure','sms'].includes(props.channel)) return (p.methods || []).some(m => m.id === props.channel && m.available);
  return true;
}
function unavailableHint(p) {
  if (props.channel === 'email') return p.methods?.find(method => method.id === 'email')?.reason || 'No email on file';
  return 'This channel is not available for this person';
}
function pick(p) {
  if (!canPick(p)) return;
  if (canAddEmail(p) && props.channel === 'email') {emailClient.value=p; step.value='client-email'; return;}
  pendingPick.value = p;
  if ((p.kinds || []).includes('group')) {
    emit('open-group', p);
    emit('close');
    return;
  }
  emit('pick', p);
  emit('close');
}

function continuePick() {
  if (pendingPick.value) pick(pendingPick.value);
}

function openCreateGroup() {
  step.value = 'create-group';
  createGroupError.value = '';
  newGroupName.value = '';
  newGroupPrivate.value = false;
}

async function createGroup() {
  const name = newGroupName.value.trim();
  if (!name || !props.agencyId) return;
  creatingGroup.value = true;
  createGroupError.value = '';
  try {
    const { data } = await api.post(
      '/chat/channels',
      {
        agencyId: Number(props.agencyId),
        name,
        visibility: newGroupPrivate.value ? 'private' : 'public'
      },
      { skipGlobalLoading: true }
    );
    const threadId = data?.threadId || data?.channel?.thread_id || data?.channel?.id;
    emit('open-group', {
      kinds: ['group', 'channel'],
      displayName: name,
      groupId: threadId ? Number(threadId) : null,
      agencyId: Number(props.agencyId),
      personKey: threadId ? `group:${threadId}@${props.agencyId}` : `group:new`
    });
    emit('close');
  } catch (e) {
    createGroupError.value =
      e?.response?.data?.error?.message || 'Could not create group. You may need channel create access.';
  } finally {
    creatingGroup.value = false;
  }
}

async function loadSmartGroups() {
  smartGroups.value = [];
  smartGroupError.value = '';
  if (!props.agencyId) return;
  try {
    const { data } = await api.get('/chat/smart-groups', {
      params: { agencyId: Number(props.agencyId) },
      skipGlobalLoading: true
    });
    smartGroups.value = Array.isArray(data?.groups) ? data.groups : [];
  } catch {
    smartGroups.value = [];
  }
}

async function openSmartGroup(g) {
  if (!g || g.canOpen === false || !props.agencyId) return;
  smartGroupBusy.value = g.key;
  smartGroupError.value = '';
  try {
    let threadId = Number(g.threadId || 0) || null;
    if (g.key === 'office_available') {
      const { data } = await api.post(
        '/chat/smart-groups/office-available',
        { agencyId: Number(props.agencyId) },
        { skipGlobalLoading: true }
      );
      threadId = Number(data?.threadId || threadId) || null;
    } else if (g.key === 'my_supervisees') {
      const { data } = await api.post(
        '/chat/smart-groups/my-supervisees',
        { agencyId: Number(props.agencyId) },
        { skipGlobalLoading: true }
      );
      threadId = Number(data?.threadId || threadId) || null;
    }
    if (!threadId) throw new Error('No thread');
    emit('open-group', {
      kinds: ['group'],
      displayName: g.label,
      groupId: threadId,
      threadId,
      agencyId: Number(props.agencyId),
      personKey: `group:${threadId}@${props.agencyId}`
    });
    emit('close');
  } catch (e) {
    smartGroupError.value =
      e?.response?.data?.error?.message || e?.message || 'Could not open smart group';
  } finally {
    smartGroupBusy.value = '';
  }
}

async function loadDirectory() {
  if (!props.agencyId) return;
  const request = ++directoryRequest;
  loading.value = true; directoryError.value = '';
  try {
    if (activeChip.value === 'my_clients') {
      const { data } = await api.get('/messages/hub/people', {
        params: { agencyId: props.agencyId, allAgencies: props.allClientAgencies, browse: 'my_clients' },
        skipGlobalLoading: true
      });
      if (request !== directoryRequest) return;
      sections.value = { ...sections.value, my_clients: (data.results || []).filter(isClient) };
      return;
    }
    if (activeChip.value === 'clients') {
      const {data} = await api.get('/messages/hub/people',{params:{agencyId:props.agencyId,allAgencies:props.allClientAgencies,browse:'caseload',q:query.value.trim() || undefined,limit:60},skipGlobalLoading:true});
      if (request !== directoryRequest) return;
      sections.value = {...sections.value,clients:(data.results || []).filter(isClient)};
      searching.value = !!query.value.trim();
      return;
    }
    const { data } = await api.get('/messages/hub/start-directory', {
      params: {
        agencyId: props.agencyId,
        q: query.value.trim() || undefined,
        allAgencies: false,
        perSection: activeChip.value === 'groups' ? 40 : previewCount
      },
      skipGlobalLoading: true
    });
    if (request !== directoryRequest) return;
    sections.value = data?.sections || {};
    externalHint.value = data?.externalHint || null;
    searching.value = !!data?.searching;
    if (searching.value && activeChip.value !== 'clients') activeChip.value = 'all';
  } catch {
    if (request !== directoryRequest) return;
    directoryError.value = 'Could not load people. Try again, or add a new contact.';
    sections.value = {};
    externalHint.value = null;
  } finally {
    if (request === directoryRequest) loading.value = false;
  }
}

function onSearchInput() {
  if (activeChip.value === 'my_clients') return;
  ++directoryRequest;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    loadDirectory();
  }, 220);
}

async function loadClientOptions() {
  if (!props.agencyId) return;
  const request = ++clientRequest; clientLoading.value = true; clientError.value = '';
  try {
    const { data } = await api.get('/messages/hub/people', {
      params: { agencyId: props.agencyId, browse: 'caseload', q: clientQuery.value.trim() || undefined, limit: 40, allAgencies: false },
      skipGlobalLoading: true
    });
    if (request !== clientRequest) return;
    clientOptions.value = (data?.results || []).filter((p) => (p.kinds || []).includes('client') && p.clientId);
  } catch {
    if (request !== clientRequest) return;
    clientOptions.value = []; clientError.value = 'Could not search clients. Please try again.';
  } finally { if (request === clientRequest) clientLoading.value = false; }
}

function openExternal(channel) {
  step.value = 'external';
  externalError.value = '';
  clearClient(); clientQuery.value = ''; void loadClientOptions();
  externalForm.value = {
    channel,
    email: channel === 'email' ? (props.initialEmail || (externalHint.value?.channel === 'email' ? externalHint.value.value : query.value.includes('@') ? query.value.trim() : '')) : '',
    phone: channel === 'sms' && externalHint.value?.channel === 'sms' ? externalHint.value.value : '',
    fullName: '',
    clientId: '',
    relationshipType: 'other'
  };
  lookupUsers.value = [];
  lookupContacts.value = [];
  runLookup();
}

async function runLookup() {
  if (!props.agencyId) return;
  const email = externalForm.value.channel === 'email' ? externalForm.value.email.trim() : '';
  const phone = externalForm.value.channel === 'sms' ? externalForm.value.phone.trim() : '';
  if (!email && !phone) {
    lookupUsers.value = [];
    lookupContacts.value = [];
    return;
  }
  lookupLoading.value = true;
  try {
    const { data } = await api.get('/messages/hub/external-lookup', {
      params: {
        agencyId: props.agencyId,
        email: email || undefined,
        phone: phone || undefined,
        allAgencies: false
      },
      skipGlobalLoading: true
    });
    lookupUsers.value = data?.users || [];
    lookupContacts.value = data?.contacts || [];
  } catch {
    lookupUsers.value = [];
    lookupContacts.value = [];
  } finally {
    lookupLoading.value = false;
  }
}

async function linkExistingUser(u) {
  savingExternal.value = true;
  externalError.value = '';
  try {
    const { data } = await api.post(
      '/messages/hub/external-contact',
      {
        agencyId: props.agencyId,
        channel: externalForm.value.channel,
        email: externalForm.value.email || undefined,
        phone: externalForm.value.phone || undefined,
        fullName: externalForm.value.fullName || undefined,
        linkUserId: u.userId,
        clientId: externalForm.value.clientId || undefined,
        relationshipType: externalForm.value.clientId ? externalForm.value.relationshipType : undefined
      },
      { skipGlobalLoading: true }
    );
    if (data?.person) {
      emit('pick', { ...data.person, composeChannel: externalForm.value.channel });
      emit('close');
    }
  } catch (e) {
    externalError.value = e?.response?.data?.error?.message || 'Could not link that person';
  } finally {
    savingExternal.value = false;
  }
}

async function linkExistingContact(c) {
  savingExternal.value = true;
  externalError.value = '';
  try {
    const { data } = await api.post(
      '/messages/hub/external-contact',
      {
        agencyId: props.agencyId,
        channel: externalForm.value.channel,
        existingContactId: c.contactId,
        clientId: externalForm.value.clientId || undefined,
        relationshipType: externalForm.value.clientId ? externalForm.value.relationshipType : undefined
      },
      { skipGlobalLoading: true }
    );
    if (data?.person) {
      emit('pick', { ...data.person, composeChannel: externalForm.value.channel });
      emit('close');
    }
  } catch (e) {
    externalError.value = e?.response?.data?.error?.message || 'Could not open that contact';
  } finally {
    savingExternal.value = false;
  }
}

async function createAndContinue() {
  externalError.value = '';
  const ch = externalForm.value.channel;
  if (ch === 'email' && !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(externalForm.value.email.trim())) {
    externalError.value = 'Enter a valid email address';
    return;
  }
  if (ch === 'sms' && !externalForm.value.phone.trim()) {
    externalError.value = 'Enter a phone number';
    return;
  }
  savingExternal.value = true;
  try {
    const { data } = await api.post(
      '/messages/hub/external-contact',
      {
        agencyId: props.agencyId,
        channel: ch,
        email: externalForm.value.email || undefined,
        phone: externalForm.value.phone || undefined,
        fullName: externalForm.value.fullName || undefined,
        clientId: externalForm.value.clientId || undefined,
        relationshipType: externalForm.value.clientId
          ? externalForm.value.relationshipType
          : undefined
      },
      { skipGlobalLoading: true }
    );
    if (data?.person) {
      emit('pick', { ...data.person, composeChannel: externalForm.value.channel });
      emit('close');
    } else {
      externalError.value = 'Contact saved but could not open conversation';
    }
  } catch (e) {
    externalError.value = e?.response?.data?.error?.message || 'Could not create contact';
  } finally {
    savingExternal.value = false;
  }
}

watch(activeChip, async (id, previous) => {
  clearTimeout(searchTimer);
  if (id === 'my_clients' || (previous === 'my_clients' && (query.value.trim() || id === 'all'))) { await loadDirectory(); return; }
  if (id === 'clients' && query.value.trim()) { await loadDirectory(); return; }
  if (id === 'all' || searching.value) { ++directoryRequest; loading.value = false; return; }
  if (!props.agencyId) return;
  const request = ++directoryRequest;
  loading.value = true; directoryError.value = '';
  try {
    if (id === 'groups') {
      const { data } = await api.get('/messages/hub/start-directory', {
        params: { agencyId: props.agencyId, allAgencies: false, perSection: 40 },
        skipGlobalLoading: true
      });
      if (request !== directoryRequest) return;
      sections.value = { ...sections.value, groups: data?.sections?.groups || [] };
    } else if (id === 'recent') {
      const { data } = await api.get('/messages/hub/people', {
        params: { agencyId: props.agencyId, browse: 'recent', limit: 60, allAgencies: false },
        skipGlobalLoading: true
      });
      if (request !== directoryRequest) return;
      sections.value = { ...sections.value, recent: data?.results || [] };
    } else {
      const browse = id === 'clients' ? 'caseload' : id;
      const pred = kindPred(id);
      const [{ data: browseData }, { data: recentData }] = await Promise.all([
        api.get('/messages/hub/people', {
          params: { agencyId: props.agencyId, browse, limit: 60, allAgencies: id === 'clients' && props.allClientAgencies },
          skipGlobalLoading: true
        }),
        api.get('/messages/hub/people', {
          params: { agencyId: props.agencyId, browse: 'recent', limit: 60, allAgencies: false },
          skipGlobalLoading: true
        })
      ]);
      let fill = browseData?.results || [];
      if (id === 'clients') fill = fill.filter(isClient);
      const recentPool = recentData?.results || sections.value.recent || [];
      if (request !== directoryRequest) return;
      sections.value = {
        ...sections.value,
        [id]: mergeRecentFirst(recentPool, fill, pred)
      };
    }
  } catch {
    if (request === directoryRequest) directoryError.value = 'Could not load this list. Please try again.';
  } finally {
    if (request === directoryRequest) loading.value = false;
  }
});

onUnmounted(() => { ++groupDirectRequest; clearTimeout(searchTimer); clearTimeout(clientTimer); ++directoryRequest; ++clientRequest; });
onMounted(async () => {
  if (props.initialClient) return;
  if (props.contactOnly) { openExternal('email'); return; }
  await Promise.all([loadDirectory(), ...(props.channel === 'email' ? [] : [loadSmartGroups()])]);
  await nextTick();
  searchEl.value?.focus?.();
});

watch(
  () => props.agencyId,
  () => {
    loadDirectory();
    loadClientOptions();
    loadSmartGroups();
  }
);
</script>

<style scoped>
.scm-client-results { max-height: 190px; overflow: auto; display: grid; gap: 6px; }
.scm-person:disabled { opacity: .55; cursor: not-allowed; }
.scm-overlay {
  position: fixed;
  inset: 0;
  z-index: 22000;
  background: rgba(15, 23, 42, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  padding: 16px;
}
.scm-card {
  width: min(820px, 100%);
  background: #fff;
  border-radius: 14px;
  box-shadow: 0 18px 50px rgba(15, 23, 42, 0.22);
  display: flex;
  flex-direction: column;
  max-height: min(calc(100dvh - 32px), 980px);
}
.scm-client-tools { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; padding: 8px 0; }
.scm-client-tools select { color: inherit; background: #fff; border: 1px solid #cbd5e1; border-radius: 7px; padding: 6px; }
.scm-header {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 22px 6px;
  flex-shrink: 0;
}
.scm-header h3 {
  margin: 0;
  font-size: 1.35rem;
  color: #0b1f3a;
}
.scm-sub {
  margin: 4px 0 0;
  color: #5b6b82;
  font-size: 0.92rem;
}
.scm-close {
  border: none;
  background: transparent;
  font-size: 1.5rem;
  line-height: 1;
  cursor: pointer;
  color: #64748b;
}
.scm-body {
  padding: 8px 22px 16px;
  overflow: auto;
  flex: 1;
  min-height: 0;
}
.scm-search-wrap {
  position: relative;
}
.scm-search-icon {
  position: absolute;
  left: 12px;
  top: 50%;
  transform: translateY(-50%);
  color: #94a3b8;
  font-size: 1rem;
}
.scm-search {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid #d7dee8;
  border-radius: 10px;
  padding: 11px 12px 11px 34px;
  font-size: 0.95rem;
}
.scm-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 12px 0 8px;
}
.scm-chip {
  border: 1px solid #d7dee8;
  background: #fff;
  border-radius: 999px;
  padding: 6px 12px;
  font-size: 0.85rem;
  cursor: pointer;
  color: #334155;
}
.scm-chip.active {
  background: #e8f7ec;
  border-color: #2e9a43;
  color: #1e4d2b;
  font-weight: 600;
}
.scm-section {
  margin-top: 14px;
}
.scm-section-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin-bottom: 8px;
}
.scm-section-head h4,
.scm-external h4,
.scm-ext-title,
.scm-lookup h5,
.scm-create-block h5 {
  margin: 0;
  color: #0b1f3a;
  font-size: 0.98rem;
}
.scm-see-all {
  border: none;
  background: none;
  color: #2e9a43;
  font-size: 0.85rem;
  cursor: pointer;
  font-weight: 600;
}
.scm-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}
.scm-grid-full {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
@media (max-width: 720px) {
  .scm-grid,
  .scm-grid-full {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 520px) {
  .scm-grid,
  .scm-grid-full {
    grid-template-columns: 1fr;
  }
}
.scm-person {
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 7px 8px;
  background: #fff;
  cursor: pointer;
  min-width: 0;
}
.scm-person:hover {
  border-color: #9fd0a8;
  background: #f7fbf8;
}
.scm-person.selected {
  border-color: #2e9a43;
  background: #f0faf3;
  box-shadow: 0 0 0 1px #2e9a43;
}
.scm-new-group {
  border-style: dashed;
  border-color: #9fd0a8;
  background: #f7fbf8;
}
.scm-new-group-wide {
  width: 100%;
  margin-bottom: 10px;
}
.scm-groups-actions {
  margin-bottom: 4px;
}
.scm-avatar {
  width: 28px;
  height: 28px;
  border-radius: 999px;
  background: #e8f0f7;
  color: #0b1f3a;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 0.68rem;
  font-weight: 700;
  flex-shrink: 0;
}
.scm-avatar-plus {
  background: #e8f7ec;
  color: #1e7a32;
  font-size: 1rem;
  font-weight: 600;
}
.scm-person-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}
.scm-person-text strong {
  color: #0b1f3a;
  font-size: 0.8rem;
  line-height: 1.2;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.scm-person-text small,
.scm-muted {
  color: #64748b;
  font-size: 0.7rem;
  line-height: 1.25;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.scm-muted {
  display: block;
  -webkit-line-clamp: unset;
}
.scm-chev {
  color: #94a3b8;
  font-size: 1rem;
  flex-shrink: 0;
}
.scm-empty-sec {
  margin: 0;
}
.scm-external {
  margin-top: 22px;
  padding-top: 16px;
  padding-bottom: 8px;
  border-top: 1px solid #e8eef5;
}
.scm-external-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 10px;
}
@media (max-width: 640px) {
  .scm-external-grid {
    grid-template-columns: 1fr;
  }
}
.scm-external-card {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  text-align: left;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  padding: 12px;
  background: #fafbfc;
  cursor: pointer;
}
.scm-external-card:hover {
  border-color: #2e9a43;
}
.scm-ext-icon {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: #e8f7ec;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.scm-external-card strong {
  display: block;
  color: #0b1f3a;
  font-size: 0.88rem;
}
.scm-external-card em {
  display: block;
  font-style: normal;
  color: #475569;
  font-size: 0.84rem;
}
.scm-external-card small {
  display: block;
  color: #94a3b8;
  margin-top: 2px;
}
.scm-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 22px 18px;
  border-top: 1px solid #eef2f7;
  flex-shrink: 0;
  background: #fff;
}
.scm-back {
  border: none;
  background: none;
  color: #2e9a43;
  font-weight: 600;
  cursor: pointer;
  margin-bottom: 8px;
  padding: 0;
}
.scm-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 10px 0;
  font-size: 0.85rem;
  color: #334155;
}
.scm-field input,
.scm-field select {
  border: 1px solid #d7dee8;
  border-radius: 8px;
  padding: 9px 10px;
  font-size: 0.92rem;
}
.scm-check {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.9rem;
  color: #334155;
  margin: 8px 0 12px;
  cursor: pointer;
}
.scm-lookup,
.scm-create-block {
  margin-top: 14px;
}
.scm-lookup .scm-person {
  margin-top: 8px;
  width: 100%;
}
.scm-error {
  color: #b91c1c;
  font-size: 0.88rem;
  margin-top: 10px;
}
</style>
