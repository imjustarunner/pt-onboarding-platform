<template>
  <div class="aip" data-testid="appointment-info-panel">
    <div class="aip-grid">
      <div class="aip-card">
        <span class="aip-ico aip-ico--blue" aria-hidden="true">◷</span>
        <div>
          <div class="aip-k">When</div>
          <div class="aip-v">{{ whenDateLabel || whenLabel || '—' }}</div>
          <div v-if="whenTimeLabel" class="aip-sub">{{ whenTimeLabel }}</div>

        </div>
      </div>
      <div v-if="!serviceLabel" class="aip-card">
        <span class="aip-ico aip-ico--indigo" aria-hidden="true">📁</span>
        <div>
          <div class="aip-k">{{ clientId ? 'Service' : 'Type' }}</div>
          <div class="aip-v">{{ typeLabel || '—' }}</div>
        </div>
      </div>
      <div v-if="statusLabel" class="aip-card">
        <span class="aip-ico" :class="statusPretty==='Unconfirmed'?'aip-ico--amber':'aip-ico--green'" aria-hidden="true">●</span>
        <div>
          <div class="aip-k">Status</div>
          <div class="aip-v aip-status-row">
            <span v-if="statusLabel" class="aip-badge" :class="{'aip-badge--pending':statusPretty==='Unconfirmed'}">{{ statusPretty }}</span>
          </div>
        </div>
      </div>
      <div class="aip-card">
        <span class="aip-ico aip-ico--violet" aria-hidden="true">▣</span>
        <div>
          <div class="aip-k">Modality</div>
          <div class="aip-v">{{ modalityLabel || '—' }}</div>
          <details v-if="$slots['virtual-room']"><summary>Session room</summary><slot name="virtual-room" /></details>
        </div>
      </div>
      <div v-if="$slots.recurrence" class="aip-card aip-card--recurrence"><span class="aip-ico aip-ico--blue" aria-hidden="true">↻</span><div class="aip-card-content"><slot name="recurrence" /></div></div>
      <div v-if="agencyNames.length > 1" class="aip-card">
        <span class="aip-ico aip-ico--purple" aria-hidden="true">⌂</span>
        <div>
          <div class="aip-k">Agency</div>
          <div class="aip-v aip-tenant">
            <ScheduleAgencyLogo class="aip-tenant-logo" :icon-url="tenantIconUrl" :label="tenantLabel" />
            <span>{{ agencyNames.join(' · ') }}</span>
          </div>
        </div>
      </div>
      <div class="aip-card">
        <span class="aip-ico aip-ico--amber" aria-hidden="true">👤</span>
        <div>
          <div class="aip-k">{{ providerLabel }}</div>
          <div class="aip-v">
            <button
              v-if="providerUserId && canOpenProvider"
              type="button"
              class="aip-link"
              @click="emit('open-provider', providerUserId)"
            >
              {{ providerName || `User #${providerUserId}` }}
            </button>
            <span v-else>{{ providerName || '—' }}</span>
          </div>
        </div>
      </div>
      <div v-if="clientId || clientName" class="aip-card">
        <span class="aip-ico aip-ico--sky" aria-hidden="true">◎</span>
        <div>
          <div class="aip-k">Client</div>
          <div class="aip-v">
            <button
              v-if="clientId && canOpenClient"
              type="button"
              class="aip-link"
              @click="emit('open-client', clientId)"
            >
              {{ clientName || `Client #${clientId}` }}
            </button>
            <span v-else>{{ clientName || '—' }}</span>
          </div>
        </div>
      </div>
      <div v-if="serviceLabel" class="aip-card">
        <span class="aip-ico aip-ico--teal" aria-hidden="true">✦</span>
        <div>
          <div class="aip-k">Service</div>
          <div class="aip-v">{{ serviceLabel }}</div>
        </div>
      </div>
      <div v-for="guardian in guardianAccounts" :key="`guardian-${guardian.guardian_user_id}`" class="aip-card">
        <span class="aip-ico aip-ico--amber" aria-hidden="true">👤</span>
        <div><div class="aip-k">{{ guardian.relationship_type === 'self' ? 'Client portal account' : 'Parent / guardian account' }}</div>
          <button v-if="canOpenClient" type="button" class="aip-link" @click="emit('open-guardian', Number(guardian.guardian_user_id))">{{ [guardian.first_name,guardian.last_name].filter(Boolean).join(' ') || 'Open account' }}</button>
          <span v-else class="aip-v">{{ [guardian.first_name,guardian.last_name].filter(Boolean).join(' ') || 'Portal account' }}</span>
        </div>
      </div>

      <div
        v-if="presenterNames.length"
        class="aip-card aip-card--presenters"
      >
        <span class="aip-ico aip-ico--rose" aria-hidden="true">◈</span>
        <div>
          <div class="aip-k">{{ presenterNames.length > 1 ? 'Presenters' : 'Presenter' }}</div>
          <div class="aip-v aip-presenter-names">
            <span
              v-for="(name, idx) in presenterNames"
              :key="`aip-pres-${idx}`"
              class="aip-presenter-chip"
            >
              <span class="aip-presenter-badge">PRESENTER</span>
              {{ name }}
            </span>
          </div>
        </div>
      </div>

      <div
        v-if="participantSummary || participantNames.length"
        class="aip-card aip-card--participants"
      >
        <span class="aip-ico aip-ico--amber" aria-hidden="true">👥</span>
        <div class="aip-participants">
          <div class="aip-k">{{ participantLabel }}</div>
          <div class="aip-v aip-participants-summary">{{ participantDisplaySummary }}</div>
          <button
            v-if="canExpandParticipants"
            type="button"
            class="aip-expand-btn"
            @click="participantsExpanded = !participantsExpanded"
          >
            {{ participantsExpanded ? 'Hide list' : `Show all ${participantNames.length}` }}
          </button>
          <ul v-if="participantsExpanded && participantNames.length" class="aip-participants-list">
            <li v-for="(name, idx) in participantNames" :key="`aip-p-${idx}`">
              <span>{{ name }}</span>
              <span v-if="isPresenterName(name)" class="aip-presenter-badge">PRESENTER</span>
            </li>
          </ul>
        </div>
      </div>

      <div
        v-if="virtualLink && showVirtualLink && !$slots['virtual-room']"
        class="aip-card"
        :class="{ 'aip-card--wide': !compactVirtualLink }"
      >
        <span class="aip-ico aip-ico--violet" aria-hidden="true">↗</span>
        <div>
          <div class="aip-k">{{ copyMeetingLink ? 'Video session' : 'Join link' }}</div>
          <div v-if="copyMeetingLink" class="aip-v aip-inline-link">
            <a :href="virtualLink" target="_blank" rel="noopener noreferrer" class="aip-inline-btn aip-inline-btn--join">Join video</a>
            <button type="button" class="aip-inline-btn" @click="copyVideoLink">{{ meetingLinkCopied ? 'Copied' : 'Copy link' }}</button>
            <button v-if="allowGuestAccess" type="button" class="aip-inline-btn" :disabled="joinBusy" @click="emit('allow-guests')">Allow guests with link</button>
            <span v-if="meetingLinkError" role="status">{{ meetingLinkError }}</span>
          </div>
          <div v-else-if="compactVirtualLink" class="aip-v aip-inline-link">
            <a
              :href="virtualLink"
              target="_blank"
              rel="noopener noreferrer"
              class="aip-inline-btn aip-inline-btn--join"
            >
              Join
            </a>
          </div>
          <div v-else class="aip-v">
            <a :href="virtualLink" target="_blank" rel="noopener noreferrer" class="aip-link">{{ virtualLink }}</a>
          </div>
        </div>
      </div>
      <div v-if="locationLabel || roomLabel" class="aip-card">
        <span class="aip-ico aip-ico--slate" aria-hidden="true">⌖</span>
        <div>
          <div class="aip-k">Location</div>
          <div class="aip-v">{{ locationLabel || roomLabel }}</div>
        </div>
      </div>
      <div v-if="notes && showNotes" class="aip-card aip-card--wide">
        <span class="aip-ico aip-ico--slate" aria-hidden="true">✎</span>
        <div>
          <div class="aip-k">Notes</div>
          <div class="aip-v aip-notes">{{ notes }}</div>
        </div>
      </div>

      <button v-if="showEditAction" type="button" class="aip-card aip-card--action" @click="emit('edit')">
        <span class="aip-ico aip-ico--violet" aria-hidden="true">✎</span>
        <div>
          <div class="aip-k">Edit appointment</div>
          <div class="aip-v">Change date, time or details</div>
        </div>
      </button>
      <button
        v-if="showBilling"
        type="button"
        class="aip-card aip-card--action"
        :disabled="!claimId && !clinicalSessionId"
        @click="emit('open-billing')"
      >
        <span class="aip-ico aip-ico--blue" aria-hidden="true">$</span>
        <div>
          <div class="aip-k">{{ claimId ? 'Open claim' : 'Insurance & payment setup' }}</div>
          <div class="aip-v">{{ claimId ? 'Review existing claim' : 'Complete the session note first' }}</div>
        </div>
      </button>
      <button
        v-if="showClinical"
        type="button"
        class="aip-card aip-card--action"
        :disabled="!clinicalNoteId && !clinicalSessionId"
        @click="emit('open-clinical')"
      >
        <span class="aip-ico aip-ico--green" aria-hidden="true">☰</span>
        <div>
          <div class="aip-k">Clinical notes</div>
          <div class="aip-v">View or add notes</div>
        </div>
      </button>
      <button
        v-if="showJoinQuick"
        type="button"
        class="aip-card aip-card--action"
        :disabled="joinBusy"
        @click="emit('join')"
      >
        <span class="aip-ico aip-ico--violet" aria-hidden="true">↗</span>
        <div>
          <div class="aip-k">{{ joinBusy ? 'Joining…' : 'Join session' }}</div>
          <div class="aip-v">Start or open the virtual room</div>
        </div>
      </button>
      <button
        v-if="showNoteQuick"
        type="button"
        class="aip-card aip-card--action"
        @click="emit('open-note')"
      >
        <span class="aip-ico aip-ico--green" aria-hidden="true">✎</span>
        <div>
          <div class="aip-k">{{ noteQuickLabel }}</div>
          <div class="aip-v">{{ noteQuickHint }}</div>
        </div>
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import api from '../../services/api';
import ScheduleAgencyLogo from './ScheduleAgencyLogo.vue';

const props = defineProps({
  recurrenceLabel: { type: String, default: '' },
  whenLabel: { type: String, default: '' },
  whenDateLabel: { type: String, default: '' },
  whenTimeLabel: { type: String, default: '' },
  typeLabel: { type: String, default: '' },
  schoolVisit: { type: Boolean, default: false },
  statusLabel: { type: String, default: '' },
  modalityLabel: { type: String, default: '' },
  tenantLabel: { type: String, default: '' },
  agencyId: { type: Number, default: 0 },
  tenantIconUrl: { type: String, default: '' },
  providerLabel: { type: String, default: 'Provider' },
  providerName: { type: String, default: '' },
  providerUserId: { type: Number, default: 0 },
  canOpenProvider: { type: Boolean, default: false },
  clientId: { type: Number, default: 0 },
  clientName: { type: String, default: '' },
  canOpenClient: { type: Boolean, default: false },
  participantLabel: { type: String, default: 'Participants' },
  participantSummary: { type: String, default: '' },
  /** Full name list for expandable participants (meetings / group supervision). */
  participantNames: { type: Array, default: () => [] },
  expandableParticipants: { type: Boolean, default: false },
  /** Presenter display names for supervision info. */
  presenterNames: { type: Array, default: () => [] },
  serviceLabel: { type: String, default: '' },
  locationLabel: { type: String, default: '' },
  roomLabel: { type: String, default: '' },
  virtualLink: { type: String, default: '' },
  notes: { type: String, default: '' },
  showNotes: { type: Boolean, default: true },
  showVirtualLink: { type: Boolean, default: true },
  copyMeetingLink: Boolean,
  allowGuestAccess: Boolean,
  compactVirtualLink: { type: Boolean, default: false },
  showJoinQuick: { type: Boolean, default: false },
  joinBusy: { type: Boolean, default: false },
  showEditAction: { type: Boolean, default: true },
  noteQuickLabel: { type: String, default: 'Supervision note' },
  noteQuickHint: { type: String, default: 'Short note, transcript & summary' },
  showNoteQuick: { type: Boolean, default: false },
  showBilling: { type: Boolean, default: false },
  showClinical: { type: Boolean, default: false },
  claimId: { type: [Number, String], default: 0 },
  clinicalSessionId: { type: [Number, String], default: 0 },
  clinicalNoteId: { type: [Number, String], default: 0 }
});

const emit = defineEmits(['edit', 'open-provider', 'open-client', 'open-guardian', 'open-billing', 'open-clinical', 'open-note', 'join', 'allow-guests']);
const meetingLinkCopied = ref(false);
const meetingLinkError = ref('');
async function copyVideoLink() {
  meetingLinkError.value = '';
  try {
    await navigator.clipboard.writeText(props.virtualLink);
    meetingLinkCopied.value = true;
  } catch {
    meetingLinkError.value = 'Could not copy. Use Copy Link from the join button’s menu.';
  }
}

const participantsExpanded = ref(false);
const guardianAccounts = ref([]), affiliatedAgencies = ref([]);
let accountRequest = 0;
const agencyNames = computed(() => [...new Map([
  ...(props.agencyId ? [{agency_id:props.agencyId,agency_name:props.tenantLabel}] : []),
  ...affiliatedAgencies.value
].filter(row=>row.agency_name).map(row=>[Number(row.agency_id),row.agency_name])).values()]);
watch(() => [props.clientId,props.canOpenProvider], async () => {
  const current=++accountRequest;guardianAccounts.value=[];affiliatedAgencies.value=[];
  if(!props.clientId)return;
  const results=await Promise.allSettled([
    api.get(`/clients/${props.clientId}/guardians`,{skipGlobalLoading:true}),
    ...(props.canOpenProvider?[api.get(`/clients/${props.clientId}/agency-affiliations`,{skipGlobalLoading:true})]:[])
  ]);
  if(current!==accountRequest)return;
  if(results[0]?.status==='fulfilled')guardianAccounts.value=(Array.isArray(results[0].value.data)?results[0].value.data:[]).filter(row=>Number(row.guardian_user_id)>0);
  if(results[1]?.status==='fulfilled')affiliatedAgencies.value=Array.isArray(results[1].value.data)?results[1].value.data:[];
},{immediate:true});

const statusPretty = computed(() => {
  const s = String(props.statusLabel || '').trim();
  if (!s) return '—';
  if (props.schoolVisit && ['scheduled', 'confirmed', 'client_confirmed'].includes(s.toLowerCase())) return 'Scheduled';
  if (props.schoolVisit && /^(canceled|cancelled|late_canceled|late_cancelled)/i.test(s)) return 'Canceled';
  if (props.clientId && s.toLowerCase() === 'scheduled') return 'Unconfirmed';
  if (props.clientId && ['confirmed','client_confirmed'].includes(s.toLowerCase())) return 'Confirmed';
  return s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
});

/** Show up to 5 names inline; beyond that collapse to "N people" with expand. */
const PARTICIPANT_SUMMARY_MAX = 5;

const canExpandParticipants = computed(() => (
  !!props.expandableParticipants && (props.participantNames || []).length > PARTICIPANT_SUMMARY_MAX
));

const presenterNameSet = computed(() => new Set(
  (props.presenterNames || []).map((n) => String(n || '').trim().toLowerCase()).filter(Boolean)
));

function isPresenterName(name) {
  return presenterNameSet.value.has(String(name || '').trim().toLowerCase());
}

const participantDisplaySummary = computed(() => {
  const names = (props.participantNames || []).map((n) => String(n || '').trim()).filter(Boolean);
  if (!names.length) return props.participantSummary || 'None selected';
  if (!props.expandableParticipants || names.length <= PARTICIPANT_SUMMARY_MAX) {
    return names.join(', ');
  }
  if (participantsExpanded.value) return `${names.length} people`;
  return `${names.length} people`;
});

</script>

<style scoped>
@font-face{font-family:AppointmentMontserrat;src:url('../../assets/fonts/brand/Montserrat-Variable.ttf') format('truetype');font-weight:100 900;font-display:swap}
.aip{font-family:AppointmentMontserrat,Montserrat,sans-serif;font-size:14px;line-height:1.5}
.aip-grid{align-items:stretch}.aip-card{align-self:stretch;min-height:68px;box-sizing:border-box;overflow-wrap:anywhere}.aip-card>div,.aip-card-content{min-width:0;flex:1}
.aip :deep(button),.aip :deep(input),.aip :deep(select){font:inherit;max-width:100%;box-sizing:border-box}
.aip :deep(.series-dates){margin:0!important}.aip :deep(.series-dates h3){font-size:11px;text-transform:uppercase;color:#62748b;letter-spacing:.035em;margin:0 0 4px}.aip :deep(.series-dates p){margin:0 0 4px;font-size:14px}
.aip :deep(.virtual-room){font-size:14px}.aip :deep(.virtual-room .room-link small){display:none}.aip :deep(.virtual-room p){margin:5px 0}

.aip .aip-badge--pending{background:#fff4cc;color:#775208;border-color:#e6cb79}
.aip { display: flex; flex-direction: column; gap: 10px; }
.aip-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.aip-card {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  min-width: 0;
  padding: 8px 10px;
  border-radius: 12px;
  background: #f8fafc;
  border: 1px solid #eef2f7;
}
.aip-card--wide { grid-column: 1 / -1; }
.aip-card--participants {
  min-height: 72px;
}
.aip-participants {
  min-width: 0;
  flex: 1;
}
.aip-participants-summary {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.aip-expand-btn {
  appearance: none;
  border: none;
  background: none;
  padding: 4px 0 0;
  color: #4338ca;
  font: inherit;
  font-size: 0.75rem;
  font-weight: 700;
  cursor: pointer;
}
.aip-expand-btn:hover { text-decoration: underline; }
.aip-participants-list {
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
  max-height: 140px;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.aip-participants-list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 0.82rem;
  font-weight: 600;
  color: #334155;
  padding: 4px 8px;
  border-radius: 6px;
  background: #fff;
  border: 1px solid #e2e8f0;
}
.aip-ico--rose { background: #ffe4e6; color: #be123c; }
.aip-presenter-names {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.aip-presenter-chip {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.aip-presenter-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 6px;
  border-radius: 4px;
  background: #9f1239;
  color: #fff;
  font-size: 0.62rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  line-height: 1.2;
  flex: 0 0 auto;
}
.aip-tenant {
  display: flex;
  align-items: center;
  gap: 8px;
}
.aip-tenant-logo {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  object-fit: contain;
  background: #fff;
  border: 1px solid #e2e8f0;
  flex: 0 0 auto;
}
.aip-ico {
  flex: 0 0 auto;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 0.85rem;
  font-weight: 800;
  background: #e2e8f0;
  color: #334155;
}
.aip-ico--blue { background: #dbeafe; color: #1d4ed8; }
.aip-ico--indigo { background: #e0e7ff; color: #4338ca; }
.aip-ico--green { background: #dcfce7; color: #15803d; }
.aip-ico--violet { background: #ede9fe; color: #6d28d9; }
.aip-ico--purple { background: #f3e8ff; color: #7e22ce; }
.aip-ico--amber { background: #ffedd5; color: #c2410c; }
.aip-ico--sky { background: #e0f2fe; color: #0369a1; }
.aip-ico--teal { background: #ccfbf1; color: #0f766e; }
.aip-ico--slate { background: #e2e8f0; color: #475569; }
.aip-k {
  font-size: 0.66rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #64748b;
  margin-bottom: 2px;
}
.aip-v {
  font-size: 0.92rem;
  font-weight: 700;
  color: #0f172a;
  word-break: break-word;
}
.aip-sub {
  margin-top: 2px;
  font-size: 0.8rem;
  font-weight: 600;
  color: #475569;
}
.aip-status-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.aip-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  background: #dcfce7;
  color: #166534;
  font-size: 0.72rem;
  font-weight: 800;
}
.aip-inline-link {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.aip-inline-btn {
  appearance: none;
  border: 1px solid #c7d2fe;
  background: #eef2ff;
  color: #4338ca;
  border-radius: 999px;
  padding: 3px 10px;
  font-size: 0.72rem;
  font-weight: 800;
  line-height: 1.2;
  cursor: pointer;
  text-decoration: none;
  white-space: nowrap;
}
.aip-inline-btn:hover {
  background: #e0e7ff;
  border-color: #a5b4fc;
}
.aip-inline-btn--join {
  background: #ede9fe;
  color: #6d28d9;
  border-color: #c4b5fd;
}
.aip-inline-btn--join:hover {
  background: #ddd6fe;
}
.aip-notes {
  font-weight: 500;
  white-space: pre-wrap;
  color: #334155;
}
.aip-card--action {
  appearance: none;
  font: inherit;
  color: inherit;
  width: 100%;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}
.aip-card--action:hover:not(:disabled) {
  border-color: #c7d2fe;
  background: #fff;
}
.aip-card--action:focus-visible {
  outline: 2px solid #6366f1;
  outline-offset: 2px;
}
.aip-card--action:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.aip-card--action .aip-v {
  font-size: 0.8rem;
  font-weight: 600;
  color: #475569;
}
.aip-link {
  appearance: none;
  border: none;
  background: none;
  padding: 0;
  color: #1d4ed8;
  font: inherit;
  font-weight: 700;
  text-align: left;
  cursor: pointer;
  text-decoration: underline;
  word-break: break-all;
}
.aip-v,.aip-sub,.aip-card--action .aip-v{font-size:14px}.aip-k{font-size:11px}.aip details{font-size:14px;line-height:1.5}.aip summary{cursor:pointer}
@media (max-width: 720px) {
  .aip-grid { grid-template-columns: 1fr; }
}
</style>
