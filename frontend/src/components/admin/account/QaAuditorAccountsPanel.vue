<template>
  <section class="qa-auditor-panel" aria-label="QA Auditor accounts" data-testid="qa-auditor-panel">
    <header class="qa-auditor-panel__header">
      <div>
        <h3>QA Auditor Access (Agency #450 Only)</h3>
        <p>
          Dedicated read-only external QA accounts restricted exclusively to
          <strong>AuricWell QA Demo (Agency ID 450)</strong>. Accounts cannot modify records,
          switch agencies, export data, or impersonate users.
        </p>
      </div>
      <div class="qa-auditor-panel__actions">
        <button type="button" class="btn-secondary" :disabled="checkingHygiene" @click="runHygieneCheck">
          {{ checkingHygiene ? 'Checking Agency 450…' : 'Verify Agency 450 Hygiene' }}
        </button>
        <button type="button" class="btn-primary" @click="showCreate = !showCreate">
          {{ showCreate ? 'Close form' : 'Provision QA Auditor' }}
        </button>
      </div>
    </header>

    <div v-if="hygiene" class="qa-hygiene-box" :class="hygiene.clean ? 'is-clean' : 'is-warn'">
      <strong>
        Agency 450 Synthetic Hygiene: {{ hygiene.clean ? 'Verified Clean' : 'Issues Found' }}
      </strong>
      <ul>
        <li v-for="c in hygiene.checks" :key="c.key">
          <span>{{ c.passed ? 'PASS' : 'FAIL' }}</span> — {{ c.label }}
          <small v-if="!c.passed && c.count"> ({{ c.count }})</small>
        </li>
      </ul>
    </div>

    <form v-if="showCreate" class="qa-create-form" @submit.prevent="provision">
      <h4>Provision Dedicated QA Auditor</h4>
      <div class="qa-form-grid">
        <label>First name<input v-model.trim="form.firstName" required /></label>
        <label>Last name<input v-model.trim="form.lastName" required /></label>
        <label>Individual email<input v-model.trim="form.email" type="email" required /></label>
        <label>Access expires in (days)<input v-model.number="form.expiresInDays" type="number" min="1" max="365" required /></label>
      </div>
      <fieldset class="qa-scopes">
        <legend>Permitted Read-Only Inspection Scopes (Agency #450)</legend>
        <label v-for="scope in scopeOptions" :key="scope.key">
          <input v-model="form.scopes[scope.key]" type="checkbox" />
          {{ scope.label }}
        </label>
      </fieldset>
      <label class="qa-notes">Notes / review context<input v-model.trim="form.notes" placeholder="e.g. Independent daily AuricWell QA evaluation" /></label>
      <div class="qa-form-actions">
        <button type="submit" class="btn-primary" :disabled="saving">{{ saving ? 'Provisioning…' : 'Create Read-Only QA Auditor' }}</button>
      </div>
    </form>

    <div v-if="setupNotice" class="qa-setup-notice" role="status" data-testid="qa-setup-notice">
      <div class="qa-setup-notice__head">
        <strong>QA Auditor provisioned.</strong>
        <span>One-time setup link expires {{ formatDate(setupNotice.setupTokenExpiresAt) }}.</span>
      </div>
      <p class="qa-setup-notice__warn">
        Deliver out-of-band via an approved secure channel. Do not paste into tickets, chat logs, or analytics.
      </p>
      <div class="qa-setup-notice__row">
        <code>{{ revealSetupToken ? fullSetupUrl : maskedSetupUrl }}</code>
        <button type="button" class="btn-secondary" @click="copySetupLink">{{ copied ? 'Copied' : 'Copy setup link' }}</button>
        <button type="button" class="btn-secondary" @click="revealSetupToken = !revealSetupToken">{{ revealSetupToken ? 'Hide' : 'Reveal' }}</button>
        <button type="button" class="btn-secondary" @click="dismissSetupNotice">Dismiss &amp; Clear</button>
      </div>
    </div>

    <p v-if="error" class="qa-error" role="alert">{{ error }}</p>
    <p v-if="notice" class="qa-notice" role="status">{{ notice }}</p>
    <p v-if="loading" role="status">Loading QA Auditor accounts…</p>

    <table v-else-if="accounts.length" class="qa-table">
      <thead>
        <tr>
          <th>Auditor</th>
          <th>Restricted Agency</th>
          <th>Read Scopes</th>
          <th>Granted / Activity</th>
          <th>Status &amp; Review</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        <template v-for="acct in accounts" :key="acct.id">
          <tr>
            <td>
              <strong>{{ acct.firstName }} {{ acct.lastName }}</strong>
              <div class="muted">{{ acct.email }}</div>
            </td>
            <td>{{ acct.agencyName }} (#{{ acct.agencyId }})</td>
            <td>
              <span v-for="(enabled, key) in acct.scopes" :key="key" v-show="enabled" class="scope-pill">
                {{ key }}
              </span>
            </td>
            <td>
              <div>Granted: {{ formatDate(acct.grantedAt) }}</div>
              <div class="muted">Last login: {{ acct.lastLoginAt ? formatDate(acct.lastLoginAt) : 'Never' }}</div>
              <div class="muted">Last used: {{ acct.lastUsedAt ? formatDate(acct.lastUsedAt) : 'Never' }}</div>
            </td>
            <td>
              <span class="status-pill" :class="`status-${acct.status}`">{{ acct.status }}</span>
              <div v-if="acct.expiresAt" class="muted">Expires: {{ formatDate(acct.expiresAt) }}</div>
            </td>
            <td class="qa-row-actions">
              <button
                type="button"
                class="btn-secondary"
                :disabled="busyId === acct.id"
                @click="startEdit(acct)"
              >
                {{ editingId === acct.id ? 'Close' : 'Edit / Renew' }}
              </button>
              <button
                v-if="acct.effectiveActive"
                type="button"
                class="btn-danger"
                :disabled="busyId === acct.id"
                @click="revoke(acct)"
              >
                Revoke Immediately
              </button>
              <button
                v-else
                type="button"
                class="btn-secondary"
                :disabled="busyId === acct.id"
                @click="reactivate(acct)"
              >
                Reactivate (90d)
              </button>
            </td>
          </tr>
          <tr v-if="editingId === acct.id" class="qa-edit-row">
            <td colspan="6">
              <form class="qa-edit-form" @submit.prevent="saveEdit(acct)">
                <fieldset class="qa-scopes">
                  <legend>Permitted Read Scopes</legend>
                  <label v-for="scope in scopeOptions" :key="scope.key">
                    <input v-model="editForm.scopes[scope.key]" type="checkbox" />
                    {{ scope.label }}
                  </label>
                </fieldset>
                <div class="qa-form-grid">
                  <label>Renew / extend access (days from today)
                    <input v-model.number="editForm.expiresInDays" type="number" min="1" max="365" />
                  </label>
                  <label>Review notes
                    <input v-model.trim="editForm.notes" />
                  </label>
                </div>
                <div class="qa-form-actions">
                  <button type="submit" class="btn-primary" :disabled="busyId === acct.id">
                    {{ busyId === acct.id ? 'Saving…' : 'Save Scopes & Renewal' }}
                  </button>
                  <button type="button" class="btn-secondary" @click="editingId = null">Cancel</button>
                </div>
              </form>
            </td>
          </tr>
        </template>
      </tbody>
    </table>
    <p v-else class="muted">No external QA Auditor accounts have been provisioned yet.</p>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import api from '../../../services/api';

const scopeOptions = [
  { key: 'clinical', label: 'Clinical charts & documentation' },
  { key: 'billing', label: 'Billing, claims & insurance' },
  { key: 'payroll', label: 'Payroll previews & exceptions' },
  { key: 'scheduling', label: 'Scheduling & appointments' },
  { key: 'communications', label: 'Communications & enrollment statuses' }
];

const accounts = ref([]);
const loading = ref(true);
const saving = ref(false);
const checkingHygiene = ref(false);
const busyId = ref(null);
const showCreate = ref(false);
const hygiene = ref(null);
const setupNotice = ref(null);
const revealSetupToken = ref(false);
const copied = ref(false);
const editingId = ref(null);
const editForm = ref({ scopes: {}, expiresInDays: 90, notes: '' });
const error = ref('');
const notice = ref('');

const form = ref({
  firstName: '',
  lastName: '',
  email: '',
  expiresInDays: 90,
  notes: '',
  scopes: { clinical: true, billing: true, payroll: true, scheduling: true, communications: true }
});

const fullSetupUrl = computed(() => {
  if (!setupNotice.value?.setupPath) return '';
  const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  return `${origin}${setupNotice.value.setupPath}`;
});

const maskedSetupUrl = computed(() => {
  if (!setupNotice.value?.setupPath) return '';
  return setupNotice.value.setupPath.replace(/\/initial-setup\/.+$/, '/initial-setup/••••••••••••••••');
});

function formatDate(v) {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString();
}

async function copySetupLink() {
  if (!fullSetupUrl.value) return;
  try {
    await navigator.clipboard?.writeText(fullSetupUrl.value);
    copied.value = true;
    setTimeout(() => { copied.value = false; }, 2500);
  } catch {
    revealSetupToken.value = true;
  }
}

function dismissSetupNotice() {
  setupNotice.value = null;
  revealSetupToken.value = false;
  copied.value = false;
}

function startEdit(acct) {
  if (editingId.value === acct.id) {
    editingId.value = null;
    return;
  }
  editingId.value = acct.id;
  editForm.value = {
    scopes: {
      clinical: !!acct.scopes?.clinical,
      billing: !!acct.scopes?.billing,
      payroll: !!acct.scopes?.payroll,
      scheduling: !!acct.scopes?.scheduling,
      communications: !!acct.scopes?.communications
    },
    expiresInDays: 90,
    notes: acct.notes || ''
  };
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const { data } = await api.get('/qa-auditor-accounts', { skipGlobalLoading: true });
    accounts.value = data.accounts || [];
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Could not load QA Auditor accounts.';
  } finally {
    loading.value = false;
  }
}

async function runHygieneCheck() {
  checkingHygiene.value = true;
  error.value = '';
  try {
    const { data } = await api.get('/qa-auditor-accounts/agency-450-hygiene', { skipGlobalLoading: true });
    hygiene.value = data;
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Could not run Agency 450 hygiene verification.';
  } finally {
    checkingHygiene.value = false;
  }
}

async function provision() {
  saving.value = true;
  error.value = '';
  notice.value = '';
  dismissSetupNotice();
  try {
    const { data } = await api.post('/qa-auditor-accounts', {
      ...form.value,
      agencyId: 450
    });
    setupNotice.value = data;
    showCreate.value = false;
    form.value = {
      firstName: '',
      lastName: '',
      email: '',
      expiresInDays: 90,
      notes: '',
      scopes: { clinical: true, billing: true, payroll: true, scheduling: true, communications: true }
    };
    await load();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Could not provision QA Auditor account.';
  } finally {
    saving.value = false;
  }
}

async function saveEdit(acct) {
  busyId.value = acct.id;
  error.value = '';
  notice.value = '';
  try {
    await api.patch(`/qa-auditor-accounts/${acct.id}`, {
      scopes: editForm.value.scopes,
      expiresInDays: editForm.value.expiresInDays,
      notes: editForm.value.notes
    });
    editingId.value = null;
    notice.value = `Updated read scopes and renewed access for ${acct.email}.`;
    await load();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Could not update QA Auditor account.';
  } finally {
    busyId.value = null;
  }
}

async function revoke(acct) {
  busyId.value = acct.id;
  error.value = '';
  notice.value = '';
  try {
    await api.post(`/qa-auditor-accounts/${acct.id}/revoke`, { reason: 'Revoked by administrator' });
    notice.value = `Revoked QA Auditor access for ${acct.email} immediately.`;
    await load();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Could not revoke QA Auditor account.';
  } finally {
    busyId.value = null;
  }
}

async function reactivate(acct) {
  busyId.value = acct.id;
  error.value = '';
  notice.value = '';
  try {
    await api.post(`/qa-auditor-accounts/${acct.id}/reactivate`, { expiresInDays: 90 });
    notice.value = `Reactivated QA Auditor access for ${acct.email} for 90 days.`;
    await load();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Could not reactivate QA Auditor account.';
  } finally {
    busyId.value = null;
  }
}

onMounted(load);
</script>

<style scoped>
.qa-auditor-panel { background: #fff; border: 1px solid #dde2e8; border-radius: 16px; padding: 20px; color: #142031; margin-bottom: 20px; }
.qa-auditor-panel__header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; margin-bottom: 16px; }
.qa-auditor-panel__header h3 { margin: 0 0 6px; font-size: 20px; }
.qa-auditor-panel__header p { margin: 0; color: #5b697c; font-size: 14px; max-width: 720px; }
.qa-auditor-panel__actions { display: flex; gap: 8px; flex-wrap: wrap; }
.qa-hygiene-box { padding: 12px 14px; border-radius: 10px; margin-bottom: 16px; font-size: 13px; }
.qa-hygiene-box.is-clean { background: #edf7f0; border: 1px solid #9fd0af; }
.qa-hygiene-box.is-warn { background: #fff5f5; border: 1px solid #e3a0a0; }
.qa-hygiene-box ul { margin: 8px 0 0; padding-left: 18px; }
.qa-create-form, .qa-edit-form { border: 1px solid #d5dde7; border-radius: 12px; padding: 16px; margin-bottom: 16px; background: #f8fafc; }
.qa-form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; margin-bottom: 12px; }
.qa-form-grid label, .qa-notes { display: flex; flex-direction: column; gap: 4px; font-size: 13px; font-weight: 600; }
.qa-form-grid input, .qa-notes input { padding: 8px; border: 1px solid #c9d2de; border-radius: 8px; font: inherit; font-weight: 400; }
.qa-scopes { border: 1px solid #d5dde7; border-radius: 8px; padding: 10px 12px; margin-bottom: 12px; display: flex; flex-wrap: wrap; gap: 10px 16px; }
.qa-scopes label { display: flex; align-items: center; gap: 6px; font-size: 13px; }
.qa-form-actions { display: flex; gap: 8px; margin-top: 10px; }
.qa-setup-notice { padding: 12px 14px; border-radius: 10px; background: #eef6ff; border: 1px solid #9ec5fe; margin-bottom: 16px; font-size: 13px; }
.qa-setup-notice__head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.qa-setup-notice__warn { margin: 6px 0; color: #364fc7; font-size: 12px; }
.qa-setup-notice__row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 8px; }
.qa-setup-notice code { padding: 6px 8px; background: #fff; border-radius: 6px; word-break: break-all; flex: 1; min-width: 220px; }
.qa-error { color: #b42318; font-weight: 600; }
.qa-notice { color: #166534; font-weight: 600; }
.qa-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.qa-table th, .qa-table td { text-align: left; padding: 10px 8px; border-bottom: 1px solid #edf0f3; vertical-align: top; }
.qa-row-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.qa-edit-row td { background: #f8fafc; }
.scope-pill { display: inline-block; padding: 2px 8px; margin: 2px 4px 2px 0; border-radius: 999px; background: #edf2f7; color: #243b53; font-size: 11px; font-weight: 600; }
.status-pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; text-transform: uppercase; }
.status-active { background: #dcfce7; color: #166534; }
.status-revoked { background: #fee2e2; color: #991b1b; }
.status-expired { background: #fef3c7; color: #92400e; }
.muted { color: #647184; font-size: 12px; }
.btn-primary { padding: 8px 14px; border-radius: 8px; border: 1px solid #1d4467; background: #1d4467; color: #fff; cursor: pointer; font-weight: 600; }
.btn-secondary { padding: 8px 14px; border-radius: 8px; border: 1px solid #c9d2de; background: #fff; color: #142031; cursor: pointer; }
.btn-danger { padding: 6px 12px; border-radius: 8px; border: 1px solid #b42318; background: #fee2e2; color: #991b1b; cursor: pointer; font-weight: 600; }
</style>
