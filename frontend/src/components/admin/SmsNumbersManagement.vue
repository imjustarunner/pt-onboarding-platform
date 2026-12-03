<template>
  <div class="sms-numbers">
    <div class="section-header">
      <h2>Texting Numbers</h2>
      <p class="muted">Manage phone numbers, assignments, and SMS compliance rules.</p>
    </div>

    <div v-if="!agencyId" class="empty-state">
      Select an agency to manage texting numbers.
    </div>

    <div v-else class="content">
      <PhoneWorkflowSetup :key="agencyId" :agency-id="agencyId" />
      <SmsCampaignReadiness :agency-id="agencyId" :can-record-campaign-approval="canRecordCampaignApproval" />
      <CommunicationReviewQueue :agency-id="agencyId" />
      <div v-if="numbers.length === 0" class="card get-started-card">
        <h3>Get started with Vonage</h3>
        <p class="muted">You need Vonage numbers to use SMS. Here's how to set up:</p>
        <ol class="setup-steps">
          <li><strong>Create a Vonage account</strong> at <a href="https://www.vonage.com/communications-apis/" target="_blank" rel="noopener">vonage.com/communications-apis</a></li>
          <li><strong>Get credentials</strong> from the Vonage Dashboard (API Key, API Secret)</li>
          <li><strong>Set backend env vars</strong>: <code>VONAGE_API_KEY</code>, <code>VONAGE_API_SECRET</code>, <code>VONAGE_SMS_WEBHOOK_URL</code></li>
          <li><strong>Add a number</strong> below: search &amp; buy via Vonage, or add a number you already own</li>
        </ol>
      </div>

      <div class="card">
        <h3>Agency SMS Settings</h3>
        <div class="compliance-note">
          <strong>Vonage / carrier compliance reminder</strong>
          <p class="muted">
            Include this exact legal verbiage in all consent mechanisms (forms, flyers, scripts):
            <em>"Message and data rates may apply. Message frequency varies. Text HELP for help. Text STOP to opt-out."</em>
            For one-time/2FA flows, use <em>"One message per request"</em> for frequency.
            Add <em>"Carriers are not liable for delayed or undelivered messages"</em> when carrier disclaimer applies.
          </p>
        </div>
        <div v-if="settingsError" class="error">{{ settingsError }}</div>
        <div class="grid">
          <div class="form-group">
            <label>Enable SMS numbers</label>
            <select v-model="settings.smsNumbersEnabled" class="select">
              <option :value="true">Enabled</option>
              <option :value="false">Disabled</option>
            </select>
          </div>
          <div class="form-group">
            <label>Compliance mode</label>
            <select v-model="settings.smsComplianceMode" class="select">
              <option value="opt_in_required">Opt-in required</option>
            </select>
          </div>
          <div class="form-group">
            <label>Provider texting line</label>
            <select v-model="settings.smsSharedCareNumberId" class="select">
              <option :value="null">No shared care line selected</option>
              <option v-for="n in numbers.filter(n => n.number_purpose === 'clinical_care' && n.is_active && n.status === 'active')" :key="n.id" :value="n.id">{{ n.phone_number }} {{ n.friendly_name || '' }}</option>
            </select>
            <p class="muted">Providers use this line to text confirmed clients and guardians in this organization.</p>
          </div>
          <div class="form-group">
            <label>Appointment reminders and Support line</label>
            <select v-model="settings.smsReminderNumberId" class="select">
              <option :value="null">No reminder line selected</option>
              <option v-for="n in numbers.filter(n => n.number_purpose === 'clinical_care' && n.is_active && n.status === 'active' && Number(n.id) !== Number(settings.smsSharedCareNumberId))" :key="n.id" :value="n.id">
                {{ n.phone_number }} {{ n.friendly_name || '' }}
              </option>
            </select>
            <p class="muted">Use a second number on this organization’s approved client campaign. Replies to this line go to Support.</p>
          </div>
          <div class="form-group">
            <label>Default inbound user</label>
            <select v-model="settings.smsDefaultUserId" class="select">
              <option :value="null">None</option>
              <option v-for="u in agencyUsers" :key="u.id" :value="u.id">
                {{ u.first_name }} {{ u.last_name }} ({{ u.role }})
              </option>
            </select>
          </div>
          <div class="form-group">
            <label>Conversa team SMS</label>
            <select v-model="settings.companyEventsEnabled" class="select">
              <option :value="false">Disabled</option>
              <option :value="true">Enabled</option>
            </select>
          </div>
          <div class="form-group">
            <label>Conversa team sender number</label>
            <select v-model="settings.companyEventsSenderNumberId" class="select">
              <option :value="null">Select number…</option>
              <option v-for="n in activeAgencyNumbers" :key="n.id" :value="n.id">
                {{ n.phone_number }}{{ n.friendly_name ? ` (${n.friendly_name})` : '' }}
              </option>
            </select>
          </div>
          <div class="form-group">
            <label>SMS support fallback phone</label>
            <input v-model="settings.smsSupportFallbackPhone" class="input" placeholder="+15551234567" />
          </div>
          <div class="form-group">
            <label>Stale text timeout (elapsed hours)</label>
            <input v-model.number="settings.smsSupportEscalationHours" class="input" type="number" min="1" max="168" />
            <p class="muted">Default: 24 hours from the first unanswered client text, including nights and weekends. Follow-up texts do not restart the clock. Support receives an in-app Stale text item.</p>
          </div>
          <div class="form-group">
            <label>Auto-reply if unanswered (minutes)</label>
            <input v-model.number="settings.smsUnansweredAutoReplyMinutes" class="input" type="number" min="0" placeholder="0 = Disabled" />
          </div>
          <div class="form-group form-group-full">
            <label>Unanswered auto-reply message</label>
            <textarea v-model="settings.smsUnansweredAutoReplyMessage" class="textarea" rows="2" placeholder="Your provider hasn't responded yet. Reply YES to forward to support." />
            <p class="muted">Shown after X minutes of inactivity on a new client message. Use 'YES' to trigger support escalation.</p>
            
            <!-- Message Preview -->
            <div v-if="settings.smsUnansweredAutoReplyMinutes > 0" class="sms-preview">
              <div class="preview-header">Message Preview (approximate)</div>
              <div class="phone-mockup">
                <div class="bubble bubble--in">{{ autoReplyPreviewMessage }}</div>
              </div>
            </div>
          </div>
          <div class="form-group">
            <label>Voice support fallback phone</label>
            <input v-model="settings.voiceSupportFallbackPhone" class="input" placeholder="+15551234567" />
          </div>
          <div class="form-group">
            <label>Voice support fallback message</label>
            <input v-model="settings.voiceSupportFallbackMessage" class="input" placeholder="Please hold while we connect you to support." />
          </div>
          <div class="form-group">
            <label>Voice provider pre-connect message</label>
            <input v-model="settings.voiceProviderPreConnectMessage" class="input" placeholder="Please hold while we connect your call." />
          </div>
          <div class="form-group">
            <label>Voice support pre-connect message</label>
            <input v-model="settings.voiceSupportPreConnectMessage" class="input" placeholder="Please hold while we connect you to support." />
          </div>
          <div class="form-group">
            <label>Provider ring timeout (seconds)</label>
            <input v-model.number="settings.voiceProviderRingTimeoutSeconds" class="input" type="number" min="10" max="60" />
          </div>
        </div>
        <p v-if="settings.companyEventsEnabled && !settings.companyEventsSenderNumberId" class="muted" style="margin-top:8px;">
          Set a sender number before using Conversa team SMS.
        </p>
        <div class="webhook-status-card">
          <div class="webhook-status-header">
            <strong>Webhook readiness</strong>
            <div class="inline">
              <button class="btn btn-secondary" :disabled="loadingWebhookStatus" @click="loadWebhookStatus">
                {{ loadingWebhookStatus ? 'Checking…' : 'Check status' }}
              </button>
              <button class="btn btn-secondary" :disabled="syncingWebhooks" @click="syncWebhooks">
                {{ syncingWebhooks ? 'Syncing…' : 'Sync Vonage webhooks' }}
              </button>
            </div>
          </div>
          <div v-if="webhookError" class="error">{{ webhookError }}</div>
          <div class="muted">
            Expected SMS URL: {{ webhookExpected.smsUrl || 'Not configured' }}
          </div>
          <div class="muted">
            Expected Voice URL: {{ webhookExpected.voiceUrl || 'Not configured' }}
          </div>
        </div>
        <div class="actions">
          <button class="btn" :disabled="savingSettings" @click="saveSettings">
            {{ savingSettings ? 'Saving…' : 'Save settings' }}
          </button>
        </div>

        <div class="usage-card">
          <div class="usage-header">
            <strong>Usage (last 30 days)</strong>
            <button class="btn btn-secondary btn-sm" :disabled="loadingUsage" @click="loadUsage">
              {{ loadingUsage ? 'Loading…' : 'Refresh' }}
            </button>
          </div>
          <div v-if="usageError" class="error">{{ usageError }}</div>
          <div v-else-if="usage" class="usage-grid">
            <div class="usage-item">
              <span class="usage-value">{{ usage.outboundSms }}</span>
              <span class="usage-label">Outbound SMS</span>
            </div>
            <div class="usage-item">
              <span class="usage-value">{{ usage.inboundSms }}</span>
              <span class="usage-label">Inbound SMS</span>
            </div>
            <div class="usage-item">
              <span class="usage-value">{{ usage.notificationSms }}</span>
              <span class="usage-label">Notification SMS</span>
            </div>
            <div class="usage-item">
              <span class="usage-value">{{ usage.callMinutes }}</span>
              <span class="usage-label">Call minutes</span>
            </div>
            <div class="usage-item" v-if="usage.phoneNumbers !== null">
              <span class="usage-value">{{ usage.phoneNumbers }}</span>
              <span class="usage-label">Phone numbers</span>
            </div>
          </div>
          <div v-if="usage && thresholds?.overThreshold" class="usage-alerts">
            <span class="alert-badge">Alerts:</span>
            <span v-for="a in thresholds.alerts" :key="a" class="alert-item">{{ a }}</span>
          </div>
        </div>
      </div>

      <div class="card">
        <h3>Numbers</h3>
        <p class="provider-number-guidance muted">
          <strong>Shared care line:</strong> Providers can share an agency number. Linked clients reach their care team;
          unlinked or unfamiliar senders go to support review. Keep a separate public main number for inquiries.
          Staff pool membership does not assign an unlinked client to a provider. Care/texting numbers stay off provider cards.
        </p>
        <div class="toolbar">
          <div class="inline">
            <input v-model="newNumber" class="input" placeholder="+15551234567" />
            <input v-model="newFriendlyName" class="input" placeholder="Friendly name (optional)" />
            <select v-model="newNumberPurpose" class="select" title="Number purpose">
              <option v-for="p in tenantPurposeOptions" :key="p.value" :value="p.value">{{ p.label }}</option>
            </select>
            <button class="btn" :disabled="addingNumber || !newNumber" @click="addNumber">
              {{ addingNumber ? 'Adding…' : 'Add number' }}
            </button>
          </div>
        </div>
        <p class="muted purpose-help">
          Start with two separate numbers: Public main line for organization inquiries and Provider/client care line for assigned client conversations. Calls still require the live voice setup.
          Notification and contact numbers never enter the clinical SMS inbox.
        </p>

        <div class="toolbar">
          <div class="inline">
            <input v-model="searchAreaCode" class="input" placeholder="Area code" />
            <button class="btn btn-secondary" :disabled="searchingNumbers" @click="searchNumbers">
              {{ searchingNumbers ? 'Searching…' : 'Search Vonage' }}
            </button>
          </div>
        </div>

        <div v-if="searchResults.length" class="search-results">
          <div class="muted">Available numbers</div>
          <div class="list">
            <div v-for="n in searchResults" :key="n.phoneNumber" class="row">
              <div class="left">{{ n.phoneNumber }}</div>
              <button class="btn btn-secondary" @click="buyNumber(n.phoneNumber)">
                Buy
              </button>
            </div>
          </div>
        </div>

        <div v-if="numbers.length === 0" class="empty-state">No numbers yet.</div>
        <div v-else class="list">
          <div v-for="n in numbers" :key="n.id" class="row">
            <div class="left">
              <div class="title">{{ n.phone_number }}</div>
              <div class="muted">
                Status: {{ n.status }} · {{ n.is_active ? 'Active' : 'Inactive' }}
              </div>
              <div class="purpose-row">
                <label class="muted">Purpose</label>
                <select
                  class="select select-purpose"
                  :value="normalizePurpose(n.number_purpose)"
                  :disabled="updatingPurposeId === n.id"
                  @change="onPurposeChange(n, $event)"
                >
                  <option v-for="p in tenantPurposeOptions" :key="p.value" :value="p.value">{{ p.label }}</option>
                </select>
                <span class="muted purpose-hint">{{ purposeHint(n.number_purpose) }}</span>
              </div>
              <div class="muted">
                SMS webhook:
                <span :class="statusClass(numberWebhookStatus(n.id)?.smsMatches)">
                  {{ webhookLabel(numberWebhookStatus(n.id)?.smsMatches, numberWebhookStatus(n.id)) }}
                </span>
                · Voice webhook:
                <span :class="statusClass(numberWebhookStatus(n.id)?.voiceMatches)">
                  {{ webhookLabel(numberWebhookStatus(n.id)?.voiceMatches, numberWebhookStatus(n.id)) }}
                </span>
              </div>
              <div class="muted" v-if="n.assignments?.length">
                <span v-if="n.assignments.length === 1">Assigned to: {{ assignmentLabel(n.assignments[0]) }}</span>
                <span v-else>Pool: {{ n.assignments.length }} users ({{ smsAccessCount(n) }} with SMS access)</span>
              </div>
              <div v-if="n.assignments?.length" class="sms-access-list">
                <div v-for="a in n.assignments" :key="a.user_id" class="sms-access-row">
                  <span>{{ assignmentLabel(a) }}</span>
                  <label class="toggle-label">
                    <span class="toggle-text">SMS</span>
                    <input type="checkbox" :checked="a.sms_access_enabled !== 0 && a.sms_access_enabled !== false" @change="toggleSmsAccess(n, a)" />
                  </label>
                  <button v-if="n.assignments.length > 1" class="btn btn-small" @click="unassignUser(n, a)">Remove</button>
                </div>
              </div>
              <div class="muted" v-else-if="!n.assignments?.length">Assigned to: Agency pool</div>
            </div>
            <div class="right">
              <select v-model="assignmentDraft[n.id]" class="select">
                <option :value="''">Assign to…</option>
                <option v-for="u in agencyUsers" :key="u.id" :value="String(u.id)">
                  {{ u.first_name }} {{ u.last_name }} ({{ u.role }})
                </option>
              </select>
              <label v-if="n.assignments?.length" class="checkbox-inline">
                <input type="checkbox" v-model="addToPoolDraft[n.id]" />
                Add to pool
              </label>
              <button class="btn btn-secondary" @click="assignNumber(n)">
                {{ addToPoolDraft[n.id] ? 'Add' : 'Assign' }}
              </button>
              <button v-if="n.assignments?.length === 1" class="btn btn-secondary" @click="unassignNumber(n)">
                Unassign
              </button>
              <button class="btn btn-secondary" @click="selectRules(n)">
                Rules
              </button>
              <button class="btn btn-danger" @click="releaseNumber(n)">Release</button>
            </div>
          </div>
        </div>
      </div>

      <div v-if="isSuperAdmin" class="card">
        <h3>Platform contact numbers (Plot Twist HQ)</h3>
        <p class="muted">Agency-independent DIDs for contacting HQ. Purpose is always platform contact.</p>
        <div class="toolbar">
          <div class="inline">
            <input v-model="platformNewNumber" class="input" placeholder="+15551234567" />
            <input v-model="platformFriendlyName" class="input" placeholder="Friendly name (optional)" />
            <button class="btn" :disabled="addingPlatformNumber || !platformNewNumber" @click="addPlatformNumber">
              {{ addingPlatformNumber ? 'Adding…' : 'Add platform number' }}
            </button>
          </div>
        </div>
        <div v-if="!platformNumbers.length" class="empty-state">No platform numbers yet.</div>
        <div v-else class="list">
          <div v-for="n in platformNumbers" :key="`p-${n.id}`" class="row">
            <div class="left">
              <div class="title">{{ n.phone_number }}</div>
              <div class="muted">{{ purposeLabel(n.number_purpose) }} · {{ n.status }}</div>
            </div>
            <div class="right">
              <button class="btn btn-danger" @click="releaseNumber(n)">Release</button>
            </div>
          </div>
        </div>
      </div>

      <div v-if="selectedNumber" class="card">
        <h3>Rules: {{ selectedNumber.phone_number }}</h3>
        <div class="grid">
          <div class="form-group">
            <label>After-hours auto-reply</label>
            <textarea v-model="ruleDraft.after_hours.auto_reply_text" class="textarea" rows="3" />
            <div class="checkbox">
              <input type="checkbox" v-model="ruleDraft.after_hours.enabled" />
              <span>Enabled</span>
            </div>
          </div>
          <div class="form-group">
            <label>Opt-in confirmation</label>
            <textarea v-model="ruleDraft.opt_in.auto_reply_text" class="textarea" rows="2" />
            <div class="checkbox">
              <input type="checkbox" v-model="ruleDraft.opt_in.enabled" />
              <span>Enabled</span>
            </div>
          </div>
          <div class="form-group">
            <label>Opt-out confirmation</label>
            <textarea v-model="ruleDraft.opt_out.auto_reply_text" class="textarea" rows="2" />
            <div class="checkbox">
              <input type="checkbox" v-model="ruleDraft.opt_out.enabled" />
              <span>Enabled</span>
            </div>
          </div>
          <div class="form-group">
            <label>Help message</label>
            <textarea v-model="ruleDraft.help.auto_reply_text" class="textarea" rows="2" />
            <div class="checkbox">
              <input type="checkbox" v-model="ruleDraft.help.enabled" />
              <span>Enabled</span>
            </div>
          </div>
          <div class="form-group">
            <label>Emergency forward user</label>
            <select v-model="ruleDraft.emergency_forward.forward_to_user_id" class="select">
              <option :value="null">None</option>
              <option v-for="u in agencyUsers" :key="u.id" :value="u.id">
                {{ u.first_name }} {{ u.last_name }} ({{ u.role }})
              </option>
            </select>
          </div>
          <div class="form-group">
            <label>Emergency forward phone</label>
            <input v-model="ruleDraft.emergency_forward.forward_to_phone" class="input" placeholder="+15551234567" />
          </div>
          <div class="form-group">
            <label>Enable emergency forward</label>
            <select v-model="ruleDraft.emergency_forward.enabled" class="select">
              <option :value="true">Enabled</option>
              <option :value="false">Disabled</option>
            </select>
          </div>
          <div class="form-group">
            <label>Forward inbound to user</label>
            <select v-model="ruleDraft.forward_inbound.forward_to_user_id" class="select">
              <option :value="null">None</option>
              <option v-for="u in agencyUsers" :key="u.id" :value="u.id">
                {{ u.first_name }} {{ u.last_name }} ({{ u.role }})
              </option>
            </select>
          </div>
          <div class="form-group">
            <label>Forward inbound to phone</label>
            <input v-model="ruleDraft.forward_inbound.forward_to_phone" class="input" placeholder="+15551234567" />
          </div>
          <div class="form-group">
            <label>Forward message template</label>
            <textarea v-model="ruleDraft.forward_inbound.auto_reply_text" class="textarea" rows="3" placeholder="Inbound text from {{from}}: {{body}}" />
          </div>
          <div class="form-group">
            <label>Enable inbound forwarding</label>
            <select v-model="ruleDraft.forward_inbound.enabled" class="select">
              <option :value="true">Enabled</option>
              <option :value="false">Disabled</option>
            </select>
          </div>
          <div class="form-group form-group-full">
            <div class="section-divider"><h4>Voice IVR Menu</h4></div>
            <p class="muted">When callers dial this number, play a menu before connecting. Requires Voice support fallback phone in settings.</p>
            <div class="checkbox">
              <input type="checkbox" v-model="ruleDraft.ivr_menu.enabled" />
              <span>Enable IVR menu</span>
            </div>
            <label>Menu prompt</label>
            <input v-model="ruleDraft.ivr_menu.prompt" class="input" placeholder="Press 1 for scheduling, 2 for support, 3 for your provider." />
            <div class="ivr-options">
              <div v-for="(opt, i) in ruleDraft.ivr_menu.options" :key="i" class="ivr-option-row">
                <input v-model="opt.digit" class="input input-sm" placeholder="1" maxlength="1" style="width: 40px;" />
                <select v-model="opt.action" class="select">
                  <option value="main_line">Main line (provider)</option>
                  <option value="extension_menu">Extension directory</option>
                  <option value="dial_support">Support phone</option>
                  <option value="dial_phone">Specific phone</option>
                </select>
                <input v-if="opt.action === 'dial_phone'" v-model="opt.phone" class="input" placeholder="+15551234567" />
                <button type="button" class="btn btn-secondary btn-sm" @click="removeIvrOption(i)">Remove</button>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" @click="addIvrOption">Add option</button>
            </div>
          </div>
        </div>
        <div class="actions">
          <button class="btn" :disabled="savingRules" @click="saveRules">
            {{ savingRules ? 'Saving…' : 'Save rules' }}
          </button>
          <button class="btn btn-secondary" @click="clearSelectedRules">Close</button>
        </div>
      </div>

      <div class="card">
        <h3>Voice Extensions</h3>
        <p class="muted">Assign extensions (e.g., 101, 102) so callers can reach staff directly. Callers hear "Press the extension you wish to reach" when calling your numbers.</p>
        <div class="toolbar">
          <div class="inline">
            <select v-model="newExtUser" class="select">
              <option :value="null">Select user…</option>
              <option v-for="u in agencyUsers" :key="u.id" :value="u.id">
                {{ u.first_name }} {{ u.last_name }} ({{ u.role }})
              </option>
            </select>
            <input v-model="newExtNumber" class="input" placeholder="Extension (e.g. 101)" />
            <select v-model="newExtNumberId" class="select">
              <option :value="null">Any agency number</option>
              <option v-for="n in activeAgencyNumbers" :key="n.id" :value="n.id">
                {{ n.phone_number }}{{ n.friendly_name ? ` (${n.friendly_name})` : '' }}
              </option>
            </select>
            <button class="btn" :disabled="addingExt || !newExtUser || !newExtNumber" @click="addExtension">
              {{ addingExt ? 'Adding…' : 'Add extension' }}
            </button>
          </div>
        </div>
        <div v-if="extensions.length === 0" class="empty-state">No extensions yet.</div>
        <div v-else class="list">
          <div v-for="e in extensions" :key="e.id" class="row">
            <div class="left">
              <span class="ext-badge">{{ e.extension }}</span>
              {{ e.first_name }} {{ e.last_name }}
              <span class="muted">→ {{ e.phone_number || 'Any number' }}</span>
            </div>
            <button class="btn btn-secondary" @click="removeExtension(e)">Remove</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import PhoneWorkflowSetup from '../communications/PhoneWorkflowSetup.vue';
import CommunicationReviewQueue from '../communications/CommunicationReviewQueue.vue';
import SmsCampaignReadiness from './SmsCampaignReadiness.vue';
import { computed, onMounted, ref, watch } from 'vue';
import api from '../../services/api';
import { useAgencyStore } from '../../store/agency';
import { useAuthStore } from '../../store/auth';

const props = defineProps({
  scopedAgencyId: { type: Number, default: null }
});

const agencyStore = useAgencyStore();
const authStore = useAuthStore();
const isSuperAdmin = computed(() => String(authStore.user?.role || '').toLowerCase() === 'super_admin');
const canRecordCampaignApproval = computed(() => isSuperAdmin.value && !authStore.user?.switchedFromUserId && !authStore.user?.demoMode);

const tenantPurposeOptions = [
  { value: 'clinical_care', label: 'Provider/client care line (inbox)' },
  { value: 'tenant_contact', label: 'Public main line (organization calls/texts)' },
  { value: 'notification', label: 'Notification / reminders' },
  { value: 'provider_contact', label: 'Contact staff (not client care)' }
];

const PURPOSE_HINTS = {
  clinical_care: 'Routes into the Messages SMS care inbox (CPA ownership).',
  tenant_contact: 'Public org call/text line — not clinical caseload.',
  notification: 'Reminders and appointment confirms — never clinical inbox.',
  provider_contact: 'Staff-facing provider contact — not client care inbox.',
  platform_contact: 'Plot Twist HQ contact — platform-owned.',
  appointment_verify: 'Legacy verify purpose (treated as notification).',
  general: 'Legacy general purpose.'
};

function normalizePurpose(raw) {
  const p = String(raw || 'clinical_care').toLowerCase();
  if (p === 'appointment_verify') return 'notification';
  return p || 'clinical_care';
}
function purposeLabel(raw) {
  const p = normalizePurpose(raw);
  return tenantPurposeOptions.find((o) => o.value === p)?.label
    || (p === 'platform_contact' ? 'Platform contact' : p);
}
function purposeHint(raw) {
  return PURPOSE_HINTS[normalizePurpose(raw)] || '';
}

const settings = ref({
  smsNumbersEnabled: false,
  smsComplianceMode: 'opt_in_required',
  smsReminderSenderMode: 'agency_default',
  smsDefaultUserId: null,
  smsSharedCareNumberId: null,
  smsReminderNumberId: null,
  companyEventsEnabled: false,
  companyEventsSenderNumberId: null,
  smsSupportFallbackPhone: '',
  smsSupportEscalationHours: 24,
  voiceSupportFallbackPhone: '',
  voiceSupportFallbackMessage: '',
  voiceProviderRingTimeoutSeconds: 20,
  voiceProviderPreConnectMessage: '',
  voiceSupportPreConnectMessage: '',
  smsUnansweredAutoReplyMinutes: 0,
  smsUnansweredAutoReplyMessage: ''
});
const settingsError = ref('');
const savingSettings = ref(false);
const webhookExpected = ref({ smsUrl: null, voiceUrl: null });
const webhookStatuses = ref([]);
const webhookError = ref('');
const loadingWebhookStatus = ref(false);
const usage = ref(null);
const usageError = ref('');
const loadingUsage = ref(false);
const thresholds = ref(null);
const syncingWebhooks = ref(false);

const numbers = ref([]);
const agencyUsers = ref([]);
const newNumber = ref('');
const newFriendlyName = ref('');
const newNumberPurpose = ref('clinical_care');
const addingNumber = ref(false);
const updatingPurposeId = ref(null);
const platformNumbers = ref([]);
const platformNewNumber = ref('');
const platformFriendlyName = ref('');
const addingPlatformNumber = ref(false);

const searchAreaCode = ref('');
const searchResults = ref([]);
const searchingNumbers = ref(false);

const assignmentDraft = ref({});
const addToPoolDraft = ref({});

const extensions = ref([]);
const newExtUser = ref(null);
const newExtNumber = ref('');
const newExtNumberId = ref(null);
const addingExt = ref(false);

const selectedNumber = ref(null);
const DEFAULT_OPT_IN_MESSAGE = 'You are opted in. Message and data rates may apply. Message frequency varies. Text HELP for help. Text STOP to opt-out. Carriers are not liable for delayed or undelivered messages.';
const DEFAULT_OPT_OUT_MESSAGE = 'You have been opted out. No further messages will be sent. Text START to opt in again. Message and data rates may apply.';
const DEFAULT_HELP_MESSAGE = 'Text HELP for help. Text STOP to opt-out. Message and data rates may apply. Message frequency varies.';

const ruleDraft = ref({
  after_hours: { rule_type: 'after_hours', auto_reply_text: '', enabled: true },
  opt_in: { rule_type: 'opt_in', auto_reply_text: DEFAULT_OPT_IN_MESSAGE, enabled: true },
  opt_out: { rule_type: 'opt_out', auto_reply_text: DEFAULT_OPT_OUT_MESSAGE, enabled: true },
  help: { rule_type: 'help', auto_reply_text: DEFAULT_HELP_MESSAGE, enabled: true },
  emergency_forward: { rule_type: 'emergency_forward', forward_to_user_id: null, forward_to_phone: '', enabled: false },
  forward_inbound: { rule_type: 'forward_inbound', auto_reply_text: '', forward_to_user_id: null, forward_to_phone: '', enabled: false },
  ivr_menu: {
    rule_type: 'ivr_menu',
    enabled: false,
    prompt: '',
    options: []
  }
});
const savingRules = ref(false);

const agencyId = computed(() => {
  const sid = Number(props.scopedAgencyId || 0);
  if (Number.isFinite(sid) && sid > 0) return sid;
  return agencyStore.currentAgency?.id || null;
});
const activeAgencyNumbers = computed(() => (numbers.value || []).filter((n) => n?.is_active && n?.status === 'active'));

const autoReplyPreviewMessage = computed(() => {
  const fallback = "Your provider has not responded in {{minutes}} minutes, respond YES if you'd like it to be forwarded to our support team.";
  const raw = settings.value.smsUnansweredAutoReplyMessage || fallback;
  return raw.replace(/\{\{\s*minutes\s*\}\}/g, String(settings.value.smsUnansweredAutoReplyMinutes || 0));
});

const loadSettings = async () => {
  if (!agencyId.value) return;
  settingsError.value = '';
  try {
    const res = await api.get(`/sms-numbers/agency/${agencyId.value}/settings`);
    settings.value = {
      smsNumbersEnabled: res.data?.smsNumbersEnabled === true,
      smsComplianceMode: res.data?.smsComplianceMode || 'opt_in_required',
      smsReminderSenderMode: res.data?.smsReminderSenderMode || 'agency_default',
      smsDefaultUserId: res.data?.smsDefaultUserId || null,
      smsSharedCareNumberId: res.data?.smsSharedCareNumberId || null,
      smsReminderNumberId: res.data?.smsReminderNumberId || null,
      companyEventsEnabled: res.data?.companyEventsEnabled === true,
      companyEventsSenderNumberId: res.data?.companyEventsSenderNumberId || null,
      smsSupportFallbackPhone: res.data?.smsSupportFallbackPhone || '',
      smsSupportEscalationHours: Number(res.data?.smsSupportEscalationHours || 24) || 24,
      voiceSupportFallbackPhone: res.data?.voiceSupportFallbackPhone || '',
      voiceSupportFallbackMessage: res.data?.voiceSupportFallbackMessage || '',
      voiceProviderRingTimeoutSeconds: Number(res.data?.voiceProviderRingTimeoutSeconds || 20) || 20,
      voiceProviderPreConnectMessage: res.data?.voiceProviderPreConnectMessage || '',
      voiceSupportPreConnectMessage: res.data?.voiceSupportPreConnectMessage || '',
      smsUnansweredAutoReplyMinutes: Number(res.data?.smsUnansweredAutoReplyMinutes || 0) || 0,
      smsUnansweredAutoReplyMessage: res.data?.smsUnansweredAutoReplyMessage || ''
    };
  } catch (e) {
    settingsError.value = e?.response?.data?.error?.message || 'Failed to load SMS settings';
  }
};

const saveSettings = async () => {
  if (!agencyId.value) return;
  savingSettings.value = true;
  settingsError.value = '';
  try {
    await api.put(`/sms-numbers/agency/${agencyId.value}/settings`, settings.value);
  } catch (e) {
    settingsError.value = e?.response?.data?.error?.message || 'Failed to save SMS settings';
  } finally {
    savingSettings.value = false;
  }
};

const loadWebhookStatus = async () => {
  if (!agencyId.value) return;
  loadingWebhookStatus.value = true;
  webhookError.value = '';
  try {
    const res = await api.get(`/sms-numbers/agency/${agencyId.value}/webhooks/status`);
    webhookExpected.value = res.data?.expected || { smsUrl: null, voiceUrl: null };
    webhookStatuses.value = Array.isArray(res.data?.statuses) ? res.data.statuses : [];
  } catch (e) {
    webhookError.value = e?.response?.data?.error?.message || 'Failed to load webhook status';
    webhookStatuses.value = [];
  } finally {
    loadingWebhookStatus.value = false;
  }
};

const loadUsage = async () => {
  if (!agencyId.value) return;
  loadingUsage.value = true;
  usageError.value = '';
  try {
    const end = new Date();
    const start = new Date();
    start.setDate(start.getDate() - 30);
    const res = await api.get(`/sms-numbers/agency/${agencyId.value}/usage`, {
      params: {
        periodStart: start.toISOString().slice(0, 10),
        periodEnd: end.toISOString().slice(0, 10)
      }
    });
    usage.value = res.data?.usage || null;
    thresholds.value = res.data?.thresholds || null;
  } catch (e) {
    usageError.value = e?.response?.data?.error?.message || 'Failed to load usage';
    usage.value = null;
    thresholds.value = null;
  } finally {
    loadingUsage.value = false;
  }
};

const syncWebhooks = async () => {
  if (!agencyId.value) return;
  syncingWebhooks.value = true;
  webhookError.value = '';
  try {
    await api.post(`/sms-numbers/agency/${agencyId.value}/webhooks/sync`);
    await loadWebhookStatus();
  } catch (e) {
    webhookError.value = e?.response?.data?.error?.message || 'Failed to sync webhooks';
  } finally {
    syncingWebhooks.value = false;
  }
};

const loadNumbers = async () => {
  if (!agencyId.value) return;
  try {
    const res = await api.get(`/sms-numbers/agency/${agencyId.value}`);
    numbers.value = Array.isArray(res.data) ? res.data : [];
  } catch {
    numbers.value = [];
  }
};

const loadUsers = async () => {
  try {
    const res = await api.get('/users', { params: { includeArchived: false } });
    const rows = Array.isArray(res.data) ? res.data : [];
    const aId = Number(agencyId.value);
    agencyUsers.value = rows.filter((u) => {
      const ids = String(u.agency_ids || '').split(',').map((v) => parseInt(v, 10));
      return ids.includes(aId);
    });
  } catch {
    agencyUsers.value = [];
  }
};

const addNumber = async () => {
  if (!agencyId.value || !newNumber.value) return;
  addingNumber.value = true;
  try {
    await api.post(`/sms-numbers/agency/${agencyId.value}/add`, {
      phoneNumber: newNumber.value,
      friendlyName: newFriendlyName.value,
      numberPurpose: newNumberPurpose.value || 'clinical_care'
    });
    newNumber.value = '';
    newFriendlyName.value = '';
    newNumberPurpose.value = 'clinical_care';
    await loadNumbers();
  } finally {
    addingNumber.value = false;
  }
};

const onPurposeChange = async (number, evt) => {
  const numberPurpose = evt?.target?.value;
  if (!number?.id || !numberPurpose) return;
  updatingPurposeId.value = number.id;
  try {
    const res = await api.patch(`/sms-numbers/${number.id}/purpose`, { numberPurpose });
    const idx = numbers.value.findIndex((n) => n.id === number.id);
    if (idx >= 0) numbers.value[idx] = { ...numbers.value[idx], ...res.data };
  } catch {
    await loadNumbers();
  } finally {
    updatingPurposeId.value = null;
  }
};

const loadPlatformNumbers = async () => {
  if (!isSuperAdmin.value) {
    platformNumbers.value = [];
    return;
  }
  try {
    const res = await api.get('/sms-numbers/platform');
    platformNumbers.value = Array.isArray(res.data) ? res.data : [];
  } catch {
    platformNumbers.value = [];
  }
};

const addPlatformNumber = async () => {
  if (!platformNewNumber.value) return;
  addingPlatformNumber.value = true;
  try {
    await api.post('/sms-numbers/platform/add', {
      phoneNumber: platformNewNumber.value,
      friendlyName: platformFriendlyName.value || null
    });
    platformNewNumber.value = '';
    platformFriendlyName.value = '';
    await loadPlatformNumbers();
  } finally {
    addingPlatformNumber.value = false;
  }
};

const searchNumbers = async () => {
  if (!agencyId.value) return;
  searchingNumbers.value = true;
  try {
    const res = await api.post(`/sms-numbers/agency/${agencyId.value}/search`, {
      areaCode: searchAreaCode.value || null
    });
    searchResults.value = Array.isArray(res.data) ? res.data : [];
  } catch {
    searchResults.value = [];
  } finally {
    searchingNumbers.value = false;
  }
};

const buyNumber = async (phoneNumber) => {
  if (!agencyId.value || !phoneNumber) return;
  try {
    await api.post(`/sms-numbers/agency/${agencyId.value}/buy`, {
      phoneNumber,
      numberPurpose: newNumberPurpose.value || 'clinical_care'
    });
    await loadNumbers();
  } catch {
    // ignore
  }
};

const assignNumber = async (number) => {
  const userId = assignmentDraft.value[number.id];
  if (!userId) return;
  const addToPool = addToPoolDraft.value[number.id] === true;
  await api.post('/sms-numbers/assign', {
    numberId: number.id,
    userId: parseInt(userId, 10),
    isPrimary: !addToPool,
    addToPool
  });
  assignmentDraft.value[number.id] = '';
  addToPoolDraft.value[number.id] = false;
  await loadNumbers();
};

const smsAccessCount = (number) => {
  const assignments = number.assignments || [];
  return assignments.filter((a) => a.sms_access_enabled !== 0 && a.sms_access_enabled !== false).length;
};

const toggleSmsAccess = async (number, assignment) => {
  const enabled = !(assignment.sms_access_enabled !== 0 && assignment.sms_access_enabled !== false);
  await api.post('/sms-numbers/set-sms-access', {
    numberId: number.id,
    userId: assignment.user_id,
    enabled
  });
  await loadNumbers();
};

const unassignUser = async (number, assignment) => {
  await api.post('/sms-numbers/unassign', {
    numberId: number.id,
    userId: assignment.user_id
  });
  await loadNumbers();
};

const unassignNumber = async (number) => {
  const assigned = number.assignments?.[0];
  if (!assigned?.user_id) return;
  await api.post('/sms-numbers/unassign', {
    numberId: number.id,
    userId: assigned.user_id
  });
  await loadNumbers();
};

const releaseNumber = async (number) => {
  if (!number?.id) return;
  await api.delete(`/sms-numbers/${number.id}`);
  await loadNumbers();
};

const selectRules = async (number) => {
  selectedNumber.value = number;
  await loadRules(number.id);
};

const clearSelectedRules = () => {
  selectedNumber.value = null;
};

const loadRules = async (numberId) => {
  if (!numberId) return;
  const res = await api.get(`/sms-numbers/${numberId}/rules`);
  const rules = Array.isArray(res.data) ? res.data : [];
  const pick = (type) => rules.find((r) => r.rule_type === type) || null;
  const setRule = (key, base) => {
    const found = pick(key);
    ruleDraft.value[key] = {
      ...base,
      ...found,
      enabled: found ? found.enabled !== 0 : base.enabled
    };
  };
  setRule('after_hours', ruleDraft.value.after_hours);
  setRule('opt_in', ruleDraft.value.opt_in);
  setRule('opt_out', ruleDraft.value.opt_out);
  setRule('help', ruleDraft.value.help);
  setRule('emergency_forward', ruleDraft.value.emergency_forward);
  setRule('forward_inbound', ruleDraft.value.forward_inbound);
  const ivrFound = pick('ivr_menu');
  if (ivrFound?.schedule_json) {
    try {
      const cfg = typeof ivrFound.schedule_json === 'string' ? JSON.parse(ivrFound.schedule_json) : ivrFound.schedule_json;
      ruleDraft.value.ivr_menu = {
        ...ruleDraft.value.ivr_menu,
        ...ivrFound,
        enabled: ivrFound.enabled !== 0,
        prompt: cfg?.prompt || '',
        options: Object.entries(cfg?.options || {}).map(([digit, opt]) => ({
          digit,
          action: opt?.action || 'main_line',
          phone: opt?.phone || ''
        }))
      };
    } catch {
      ruleDraft.value.ivr_menu = { ...ruleDraft.value.ivr_menu, ...ivrFound, enabled: ivrFound.enabled !== 0 };
    }
  } else if (ivrFound) {
    ruleDraft.value.ivr_menu = { ...ruleDraft.value.ivr_menu, ...ivrFound, enabled: ivrFound.enabled !== 0 };
  }
};

const addIvrOption = () => {
  ruleDraft.value.ivr_menu.options = [...(ruleDraft.value.ivr_menu.options || []), { digit: '', action: 'main_line', phone: '' }];
};
const removeIvrOption = (i) => {
  ruleDraft.value.ivr_menu.options = ruleDraft.value.ivr_menu.options.filter((_, j) => j !== i);
};

const saveRules = async () => {
  if (!selectedNumber.value?.id) return;
  savingRules.value = true;
  try {
    const rules = Object.values(ruleDraft.value).map((r) => {
        const base = {
          rule_type: r.rule_type,
          auto_reply_text: r.auto_reply_text || null,
          forward_to_user_id: r.forward_to_user_id || null,
          forward_to_phone: r.forward_to_phone || null,
          enabled: r.enabled !== false
        };
        if (r.rule_type === 'ivr_menu') {
          const opts = (r.options || []).filter((o) => o.digit);
          const options = {};
          for (const o of opts) {
            const opt = { action: o.action || 'main_line' };
            if (o.action === 'dial_phone' && o.phone) opt.phone = o.phone;
            options[String(o.digit)] = opt;
          }
          base.schedule_json = r.enabled && (r.prompt || opts.length) ? { prompt: r.prompt || 'Please choose an option.', options } : null;
        }
        return base;
      });
    await api.put(`/sms-numbers/${selectedNumber.value.id}/rules`, { rules });
  } finally {
    savingRules.value = false;
  }
};

const assignmentLabel = (assignment) => {
  const user = agencyUsers.value.find((u) => Number(u.id) === Number(assignment.user_id));
  if (!user) return `User #${assignment.user_id}`;
  return `${user.first_name || ''} ${user.last_name || ''}`.trim();
};

const numberWebhookStatus = (numberId) => webhookStatuses.value.find((s) => Number(s.numberId) === Number(numberId)) || null;
const webhookLabel = (matches, status) => {
  if (!status) return 'Unknown';
  if (status.provider === 'manual') return 'Manual';
  if (status.error) return 'Error';
  if (matches === true) return 'OK';
  if (matches === false) return 'Mismatch';
  return 'Unknown';
};
const statusClass = (matches) => {
  if (matches === true) return 'status-ok';
  if (matches === false) return 'status-bad';
  return '';
};

const loadExtensions = async () => {
  if (!agencyId.value) return;
  try {
    const res = await api.get(`/extensions/agency/${agencyId.value}`);
    extensions.value = Array.isArray(res.data) ? res.data : [];
  } catch {
    extensions.value = [];
  }
};

const addExtension = async () => {
  if (!agencyId.value || !newExtUser.value || !newExtNumber.value) return;
  addingExt.value = true;
  try {
    await api.post('/extensions', {
      agencyId: agencyId.value,
      userId: newExtUser.value,
      extension: newExtNumber.value.trim(),
      numberId: newExtNumberId.value
    });
    newExtUser.value = null;
    newExtNumber.value = '';
    newExtNumberId.value = null;
    await loadExtensions();
  } finally {
    addingExt.value = false;
  }
};

const removeExtension = async (ext) => {
  if (!ext?.id) return;
  try {
    await api.delete(`/extensions/${ext.id}`);
    await loadExtensions();
  } catch {
    // ignore
  }
};

const init = async () => {
  await Promise.all([
    loadSettings(),
    loadNumbers(),
    loadUsers(),
    loadWebhookStatus(),
    loadExtensions(),
    loadUsage(),
    loadPlatformNumbers()
  ]);
};

watch(agencyId, async (val) => {
  if (val) await init();
  else await loadPlatformNumbers();
});

onMounted(async () => {
  if (agencyId.value) await init();
  else await loadPlatformNumbers();
});
</script>

<style scoped>
.sms-numbers {
  padding: 12px;
}
.section-header {
  margin-bottom: 12px;
}
.muted {
  color: var(--text-secondary);
}
.card {
  background: white;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 14px;
  margin-bottom: 14px;
}
.compliance-note {
  margin: 0 0 12px 0;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg-secondary, #f8fafc);
}
.compliance-note strong {
  display: block;
  margin-bottom: 4px;
}
.compliance-note p {
  margin: 0;
  line-height: 1.45;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 12px;
}
.form-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.form-group-full { grid-column: 1 / -1; }
.section-divider { margin: 16px 0 10px; padding-top: 12px; border-top: 1px solid var(--border); }
.section-divider h4 { margin: 0 0 8px 0; font-size: 15px; }
.ivr-options { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
.ivr-option-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.input-sm { font-size: 14px; padding: 6px 8px; }
.toolbar {
  margin-bottom: 10px;
}
.inline {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
.purpose-help {
  margin: 0 0 12px;
  font-size: 13px;
}
.purpose-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
}
.select-purpose {
  max-width: 240px;
}
.purpose-hint {
  font-size: 12px;
}
.list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 10px;
}
.title {
  font-weight: 600;
}
.right {
  display: flex;
  gap: 8px;
  align-items: center;
}
.actions {
  margin-top: 12px;
}
.error {
  color: #b91c1c;
  margin-bottom: 8px;
}
.webhook-status-card {
  border: 1px dashed var(--border);
  border-radius: 10px;
  padding: 10px;
  margin-top: 10px;
}
.webhook-status-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}
.status-ok {
  color: #166534;
  font-weight: 600;
}
.status-bad {
  color: #b91c1c;
  font-weight: 600;
}
.empty-state {
  color: var(--text-secondary);
  padding: 12px;
}
.checkbox {
  display: flex;
  align-items: center;
  gap: 6px;
}
.checkbox-inline {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.9em;
}
.get-started-card {
  border-color: var(--primary, #2563eb);
  background: linear-gradient(to bottom, rgba(37, 99, 235, 0.04), transparent);
}
.setup-steps {
  margin: 12px 0;
  padding-left: 20px;
}
.setup-steps li {
  margin-bottom: 8px;
}
.setup-steps code {
  background: var(--bg-secondary);
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 0.9em;
}
.sms-access-list {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.sms-access-row {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 0.9em;
}
.toggle-label {
  display: flex;
  align-items: center;
  gap: 6px;
}
.toggle-text {
  font-size: 0.85em;
  color: var(--text-secondary);
}
.btn-small {
  padding: 4px 8px;
  font-size: 0.85em;
}
.ext-badge {
  display: inline-block;
  background: var(--primary, #2563eb);
  color: white;
  padding: 2px 8px;
  border-radius: 6px;
  font-weight: 600;
  margin-right: 8px;
}
.textarea {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px;
}
.usage-card {
  margin-top: 16px;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg-secondary, #f8fafc);
}
.usage-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}
.usage-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
}
.usage-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.usage-value {
  font-weight: 600;
  font-size: 1.1em;
}
.usage-label {
  font-size: 0.85em;
  color: var(--text-secondary);
}
.usage-alerts {
  margin-top: 12px;
  padding: 8px;
  background: #fef3c7;
  border-radius: 6px;
  font-size: 0.9em;
}
.alert-badge {
  font-weight: 600;
  margin-right: 8px;
}
.alert-item {
  display: block;
  margin-top: 4px;
}

/* SMS Preview Styles */
.sms-preview {
  margin-top: 12px;
  padding: 12px;
  background: var(--bg-secondary, #f8fafc);
  border-radius: 10px;
  border: 1px solid var(--border);
}
.preview-header {
  font-size: 0.75rem;
  font-weight: 700;
  color: var(--text-secondary);
  text-transform: uppercase;
  margin-bottom: 8px;
}
.phone-mockup {
  max-width: 260px;
  padding: 10px;
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 8px;
}
.bubble {
  padding: 8px 12px;
  border-radius: 16px;
  font-size: 0.85rem;
  line-height: 1.4;
  max-width: 90%;
}
.bubble--in {
  background: #e2e8f0;
  color: #1e293b;
  border-bottom-left-radius: 4px;
}
</style>
