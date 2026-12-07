<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import api from '../../services/api';

const props = defineProps({
  conversation: { type: Object, required: true },
  activityId: { type: [String, Number], default: null },
  viewerId: { type: [String, Number], default: null }
});
const emit = defineEmits(['updated', 'refresh']);
const work = ref(null);
const assignees = ref([]);
const assignee = ref('');
const loading = ref(false);
const busy = ref(false);
const error = ref('');
let generation = 0;
let controller;
const scope = () => [props.viewerId, props.conversation?.agency_id, props.conversation?.id].join(':');
const sameActivity = computed(() => props.activityId != null && work.value?.activityId != null
  && String(props.activityId) === String(work.value.activityId));
const statusLabels = Object.freeze({
  needs_reply: 'Needs response', waiting_on_them: 'Waiting for a response',
  follow_up: 'Follow up', resolved: 'Resolved'
});
const availableStatuses = computed(() => (work.value?.allowedStatuses || []).filter(value => statusLabels[value]));
const statusLabel = computed(() => statusLabels[work.value?.status] || 'Status unavailable');
const ownerLabel = computed(() => {
  if (!work.value?.ownerUserId) return 'Unassigned';
  if (Number(work.value.ownerUserId) === Number(props.viewerId)) return 'Assigned to you';
  const person = assignees.value.find(item => Number(item.id) === Number(work.value.ownerUserId));
  return `Assigned to ${person?.name || work.value.ownerName || 'another team member'}`;
});

function accept(data) {
  work.value = data?.work || null;
  assignees.value = Array.isArray(data?.assignees) ? data.assignees : [];
  assignee.value = work.value?.ownerUserId == null ? '' : String(work.value.ownerUserId);
}
async function load() {
  const request = ++generation;
  const requestedScope = scope();
  controller?.abort();
  controller = new AbortController();
  work.value = null;
  assignees.value = [];
  error.value = '';
  busy.value = false;
  if (!props.viewerId || !props.conversation?.id || props.conversation?.channel !== 'email') {
    loading.value = false;
    return;
  }
  loading.value = true;
  try {
    const { data } = await api.get(`/communications/conversations/${props.conversation.id}/work`, {
      signal: controller.signal, skipGlobalLoading: true
    });
    if (request === generation && requestedScope === scope()) accept(data);
  } catch (e) {
    if (request === generation && requestedScope === scope() && e?.code !== 'ERR_CANCELED') {
      error.value = e?.response?.data?.error?.message || 'Work details are unavailable. Refresh to try again.';
    }
  } finally {
    if (request === generation && requestedScope === scope()) loading.value = false;
  }
}
async function command(action, fields = {}) {
  if (busy.value || !work.value?.revision) return;
  if ((action === 'review' || action === 'status') && !sameActivity.value) return;
  const request = generation;
  const requestedScope = scope();
  const id = props.conversation.id;
  const payload = { ...fields, expectedRevision: work.value.revision };
  if (action === 'review' || action === 'status') payload.expectedActivityId = String(props.activityId);
  if (action !== 'review') payload.action = action;
  busy.value = true;
  error.value = '';
  try {
    const { data } = await api.post(`/communications/conversations/${id}/work${action === 'review' ? '/review' : ''}`,
      payload, { skipGlobalLoading: true });
    if (request !== generation || requestedScope !== scope()) return;
    accept(data);
    emit('updated', { conversationId: id, action });
  } catch (e) {
    if (request !== generation || requestedScope !== scope()) return;
    error.value = e?.response?.status === 409
      ? 'This email changed. Refresh the conversation, review the latest activity, and try again.'
      : e?.response?.data?.error?.message || 'The change could not be confirmed. Refresh before trying again.';
  } finally {
    if (request === generation && requestedScope === scope()) busy.value = false;
  }
}
watch(() => [scope(), props.activityId], load, { immediate: true });
onBeforeUnmount(() => { generation += 1; controller?.abort(); });
</script>

<template>
  <section class="email-work" aria-label="Email work">
    <p v-if="loading" class="email-work-hint" role="status">Loading work details…</p>
    <template v-if="work">
      <div class="email-work-summary">
        <strong>{{ statusLabel }}</strong>
        <span>{{ ownerLabel }}</span>
        <button v-if="work.canClaim && !work.ownerUserId" type="button" :disabled="busy" @click="command('claim')">Assign to me</button>
      </div>
      <p v-if="work.routing?.needsReview" class="email-work-hint" role="status">This conversation needs an assignment review. Confirm the correct owner for this organization.</p>
      <div class="email-work-controls">
        <label v-if="work.canAssign">Assignment
          <select v-model="assignee" :disabled="busy" aria-label="Email assignment">
            <option value="">Unassigned</option>
            <option v-for="person in assignees" :key="person.id" :value="String(person.id)">{{ person.name }}</option>
          </select>
        </label>
        <button v-if="work.canAssign" type="button" :disabled="busy || assignee === String(work.ownerUserId ?? '')"
          @click="command('assign', { ownerUserId: assignee ? Number(assignee) : null })">Save assignment</button>
        <label v-if="work.canResolve">Response status
          <select :value="work.status" :disabled="busy || !sameActivity" aria-label="Email response status"
            @change="command('status', { status: $event.target.value })">
            <option v-for="value in availableStatuses" :key="value" :value="value">{{ statusLabels[value] }}</option>
          </select>
        </label>
      </div>
      <div v-if="work.canReview" class="email-work-review">
        <span>{{ work.review?.isCurrent ? 'Reviewed by you' : work.review?.reviewedAt ? 'New activity since your review' : 'Not reviewed by you' }}</span>
        <button type="button" :disabled="busy || !sameActivity || work.review?.isCurrent" @click="command('review')">Mark reviewed by me</button>
        <small>Personal review is separate from read state, assignment, and response status.</small>
      </div>
      <p v-if="!sameActivity && (work.canResolve || work.canReview)" class="email-work-hint" role="status">
        Refresh the conversation to review its latest activity before changing response status or marking it reviewed.
        <button type="button" :disabled="busy" @click="emit('refresh')">Refresh conversation</button>
      </p>
    </template>
    <p v-if="error" class="email-work-error" role="alert">{{ error }} <button type="button" :disabled="busy" @click="emit('refresh')">Refresh conversation</button></p>
  </section>
</template>

<style scoped>
.email-work { padding: 12px 16px; border-block: 1px solid var(--border, #dce4ec); background: var(--bg-card, #fff); }
.email-work-summary, .email-work-controls, .email-work-review { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.email-work-controls, .email-work-review { margin-top: 8px; }
.email-work-controls label { display: flex; gap: 8px; align-items: center; font-size: .875rem; }
.email-work select, .email-work button { font: inherit; padding: 5px 9px; border: 1px solid var(--border, #cbd5e1); border-radius: 6px; color: inherit; background: var(--bg-card, #fff); }
.email-work button { cursor: pointer; }
.email-work button:disabled { cursor: default; opacity: .55; }
.email-work button:focus-visible, .email-work select:focus-visible { outline: 2px solid var(--primary, #0649a9); outline-offset: 2px; }
.email-work-hint, .email-work-review small { font-size: .82rem; color: var(--text-secondary, #526274); }
.email-work-hint { margin: 6px 0; }
.email-work-review small { flex-basis: 100%; }
.email-work-error { color: var(--danger, #9f2424); font-size: .875rem; }
</style>
