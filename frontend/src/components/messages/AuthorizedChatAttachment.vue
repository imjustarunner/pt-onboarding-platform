<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import api from '../../services/api';
import { downloadAttachment } from '../../utils/communicationAttachments';

const props = defineProps({
  attachment: { type: Object, required: true },
  // Include viewer and conversation identity. A retained component cannot keep
  // an object URL after the actor or selected conversation changes.
  scopeKey: { type: [String, Number], required: true },
  enabled: { type: Boolean, default: true }
});
const mediaTypes = new Set(['image/gif', 'image/png', 'image/jpeg', 'image/jpg', 'image/webp',
  'video/mp4', 'video/webm', 'video/quicktime']);
const url = ref(null);
const error = ref('');
const loading = ref(false);
const element = ref(null);
const visible = ref(typeof IntersectionObserver !== 'function');
let generation = 0;
let controller;
let observer;
const name = computed(() => props.attachment.original_filename || 'Attachment');
const mime = computed(() => String(props.attachment.mime_type || '').toLowerCase());
const image = computed(() => mime.value.startsWith('image/'));
const context = () => JSON.stringify([props.scopeKey, props.attachment.id, props.attachment.downloadPath,
  props.attachment.privatePreview, mime.value, props.enabled]);

function clearPreview() {
  generation++;
  controller?.abort();
  controller = null;
  if (url.value) URL.revokeObjectURL(url.value);
  url.value = null;
  loading.value = false;
  error.value = '';
}

async function loadPreview() {
  clearPreview();
  const path = props.attachment.downloadPath;
  if (!props.enabled || !visible.value || !props.attachment.privatePreview || !mediaTypes.has(mime.value)
      || !/^\/chat\/attachments\/[1-9]\d*$/.test(path || '')) return;
  const request = generation;
  const requestedContext = context();
  const current = () => request === generation && requestedContext === context();
  const requestedType = mime.value;
  controller = new AbortController();
  loading.value = true;
  try {
    // The authenticated API must authorize every retrieval. No public object
    // URL or local cross-conversation cache is used for the preview.
    const { data } = await api.get(path, { responseType: 'blob', signal: controller.signal, skipGlobalLoading: true });
    if (!current()) return;
    url.value = URL.createObjectURL(new Blob([data], { type: requestedType }));
  } catch (e) {
    if (current() && e?.name !== 'AbortError' && e?.code !== 'ERR_CANCELED') {
      error.value = 'Preview unavailable. You can retry the download.';
    }
  } finally {
    if (current()) loading.value = false;
  }
}

async function download() {
  if (!props.enabled || !/^\/chat\/attachments\/[1-9]\d*$/.test(props.attachment.downloadPath || '')) return;
  const request = generation;
  try { await downloadAttachment(props.attachment.downloadPath, name.value); }
  catch { if (request === generation) error.value = 'Attachment could not be downloaded.'; }
}

watch(() => [context(), visible.value], loadPreview, { immediate: true });
onMounted(() => {
  if (visible.value) return;
  observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) {
      visible.value = true;
      observer?.disconnect();
    }
  }, { rootMargin: '120px' });
  observer.observe(element.value);
});
onBeforeUnmount(() => { observer?.disconnect(); clearPreview(); });
</script>

<template>
  <div ref="element" class="authorized-chat-attachment">
    <a v-if="url && image" :href="url" :download="name" :aria-label="`Download ${name}`">
      <img :src="url" :alt="name" />
    </a>
    <video v-else-if="url" :src="url" controls preload="metadata" :aria-label="name" />
    <span v-if="loading" role="status">Loading attachment…</span>
    <button type="button" class="btn btn-link" :disabled="!enabled" @click="download">{{ name }}</button>
    <span v-if="error" role="status" class="attachment-error">{{ error }}</span>
  </div>
</template>

<style scoped>
.authorized-chat-attachment { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; max-width: 100%; }
img, video { display: block; max-width: min(100%, 320px); max-height: 240px; border-radius: 6px; }
.attachment-error { font-size: .85em; color: var(--text-secondary, #596573); }
</style>
