<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import api from '../../services/api';

const props = defineProps({ viewerId: { type: [String, Number], required: true } });
const emit = defineEmits(['close', 'open', 'updated']);
const dialog = ref(null);
const query = ref('');
const submittedQuery = ref('');
const items = ref([]);
const nextBeforeId = ref(null);
const loading = ref(false);
const error = ref('');
const partial = ref(false);
const restoring = ref(null);
let generation = 0;
let controller;
let previousFocus;

async function load(more = false) {
  if (more && (loading.value || !nextBeforeId.value)) return;
  const request = ++generation, viewer = props.viewerId;
  controller?.abort();
  controller = new AbortController();
  if (!more) { items.value = []; nextBeforeId.value = null; partial.value = false; submittedQuery.value = query.value.trim(); }
  loading.value = true;
  error.value = '';
  try {
    const params = { ...(more ? { beforeId: nextBeforeId.value } : {}) };
    const response = submittedQuery.value
      ? await api.post('/chat/archive/search', { ...params, query: submittedQuery.value }, { signal: controller.signal, skipGlobalLoading: true })
      : await api.get('/chat/archive', { params, signal: controller.signal, skipGlobalLoading: true });
    if (request !== generation || viewer !== props.viewerId) return;
    items.value = [...items.value, ...(response.data?.items || [])];
    nextBeforeId.value = response.data?.nextBeforeId || null;
    partial.value ||= !!response.data?.partial;
  } catch (e) {
    if (request !== generation || viewer !== props.viewerId || e?.code === 'ERR_CANCELED') return;
    if ([401, 403].includes(e?.response?.status)) items.value = [];
    error.value = 'The archive could not be loaded. Your messages have not changed.';
  } finally {
    if (request === generation && viewer === props.viewerId) loading.value = false;
  }
}
async function restore(item) {
  if (restoring.value) return;
  const request = generation, viewer = props.viewerId;
  restoring.value = item.threadId;
  try {
    await api.post(`/chat/threads/${item.threadId}/archive`, { archived: false }, { skipGlobalLoading: true });
    if (request !== generation || viewer !== props.viewerId) return;
    items.value = items.value.filter(row => row.threadId !== item.threadId);
    emit('updated');
  } catch (e) {
    if (request === generation && viewer === props.viewerId) error.value = e?.response?.data?.error?.message || 'Could not restore this conversation.';
  } finally { if (viewer === props.viewerId) restoring.value = null; }
}
watch(() => props.viewerId, () => { restoring.value = null; generation += 1; controller?.abort(); items.value = []; query.value = ''; void load(); });
onMounted(() => { previousFocus = document.activeElement; dialog.value?.showModal?.(); void load(); });
onBeforeUnmount(() => { generation += 1; controller?.abort(); dialog.value?.close?.(); if (previousFocus?.isConnected) previousFocus.focus?.(); });
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="personal-chat-archive" aria-labelledby="personal-chat-archive-title" @cancel.prevent="emit('close')">
      <header><h2 id="personal-chat-archive-title">Your archived conversations</h2><button type="button" aria-label="Close archive" @click="emit('close')">Close</button></header>
      <p>Archiving affects your inbox only. A new incoming message brings the conversation back. The conversation history remains available.</p>
      <form @submit.prevent="load()"><label for="personal-chat-archive-query">Search archived conversations and messages</label>
        <div><input id="personal-chat-archive-query" v-model="query" maxlength="200" type="search" autocomplete="off" /><button type="submit" :disabled="loading">Search</button></div>
      </form>
      <p v-if="error" role="alert">{{ error }} <button type="button" @click="load()">Try again</button></p>
      <p v-if="partial" role="status">Some message text could not be searched. These results may be incomplete.</p>
      <ul>
        <li v-for="item in items" :key="`${item.threadId}:${item.messageId || 0}`">
          <button type="button" class="archive-open" @click="emit('open', item)"><strong>{{ item.title }}</strong><span>{{ item.agencyName }}</span><p>{{ item.preview }}</p></button>
          <button type="button" :disabled="!!restoring" @click="restore(item)">{{ restoring === item.threadId ? 'Restoring…' : 'Restore to my inbox' }}</button>
        </li>
      </ul>
      <p v-if="loading" role="status">{{ submittedQuery ? 'Searching message history…' : 'Loading archive…' }}</p>
      <p v-else-if="!items.length && !error">{{ nextBeforeId ? 'No matches in this part of the history. Continue searching older messages.' : submittedQuery ? 'No matching archived conversations.' : 'You have no archived direct conversations.' }}</p>
      <button v-if="nextBeforeId" type="button" :disabled="loading" @click="load(true)">{{ submittedQuery ? 'Search older messages' : 'Load more conversations' }}</button>
    </dialog>
  </Teleport>
</template>

<style scoped>
.personal-chat-archive { max-width: min(760px, calc(100vw - 32px)); width: 100%; max-height: calc(100dvh - 40px); border: 1px solid #cbd5e1; border-radius: 12px; padding: 18px; color: var(--text-primary, #172b46); background: var(--bg-card, white); }
.personal-chat-archive::backdrop { background: rgb(15 23 42 / .45); }
header, form div { display: flex; align-items: center; gap: 12px; }
header { justify-content: space-between; }
h2 { margin: 0; font-size: 1.15rem; }
label { display: block; margin-bottom: 6px; }
input { flex: 1; min-width: 0; padding: 8px; }
button { font: inherit; cursor: pointer; padding: 6px 10px; border: 1px solid #cbd5e1; border-radius: 6px; color: inherit; background: var(--bg-card, white); }
button:focus-visible, input:focus-visible { outline: 2px solid #0649a9; outline-offset: 2px; }
ul { list-style: none; padding: 0; }
li { padding: 12px 0; border-bottom: 1px solid #dce4ec; }
.archive-open { display: block; text-align: left; width: 100%; border: 0; padding: 0 0 8px; }
.archive-open span { display: block; margin-top: 3px; font-size: .85rem; }
.archive-open p { white-space: pre-wrap; word-break: break-word; }
</style>
