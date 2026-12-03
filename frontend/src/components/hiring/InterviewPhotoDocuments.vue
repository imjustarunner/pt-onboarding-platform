<template>
  <section class="interview-photos" aria-label="Interview documents">
    <div class="photo-header">
      <h4>Interview documents</h4>
      <button v-if="capturePhoto" type="button" :disabled="saving" @click="savePhoto">
        {{ saving ? 'Saving photo…' : 'Take my photo' }}
      </button>
    </div>
    <p v-if="capturePhoto" class="photo-hint">Saves one frame from your camera to this interview record.</p>
    <p v-if="message" role="status">{{ message }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="loaded && !photos.length && !error">No interviewer photos yet.</p>
    <ul v-if="photos.length">
      <li v-for="photo in photos" :key="photo.id">
        <button type="button" :aria-expanded="selectedId === photo.id" @click="openPhoto(photo)">
          {{ photo.capturedBy || 'Interviewer' }} · {{ formatTime(photo.createdAt) }}
        </button>
      </li>
    </ul>
    <div v-if="selectedId">
      <p v-if="opening" role="status">Opening photo…</p>
      <img v-if="photoUrl" :src="photoUrl" :alt="selectedAlt" />
      <button type="button" @click="closePhoto">Close photo</button>
    </div>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import api from '../../services/api';

const props = defineProps({
  interviewId: { type: [Number, String], required: true },
  capturePhoto: { type: Function, default: null }
});
const endpoint = computed(() => `/hiring/interview-hub/interviews/${props.interviewId}/photos`);
const photos = ref([]);
const loaded = ref(false);
const saving = ref(false);
const opening = ref(false);
const error = ref('');
const message = ref('');
const selectedId = ref(null);
const selectedAlt = ref('');
const photoUrl = ref('');
let photoRequest = 0;
let listRequest = 0;

function formatTime(value) {
  return value ? new Date(String(value).replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/, '$1T$2Z'))
    .toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
}

async function loadPhotos() {
  const request = ++listRequest;
  try {
    const { data } = await api.get(endpoint.value, { skipGlobalLoading: true });
    if (request === listRequest) photos.value = Array.isArray(data?.data) ? data.data : [];
  } catch {
    if (request === listRequest) error.value = 'Interview photos could not be loaded.';
  } finally {
    if (request === listRequest) loaded.value = true;
  }
}

function closePhoto() {
  photoRequest++;
  selectedId.value = null;
  opening.value = false;
  if (photoUrl.value) URL.revokeObjectURL(photoUrl.value);
  photoUrl.value = '';
}

async function openPhoto(photo) {
  if (selectedId.value === photo.id) return closePhoto();
  closePhoto();
  const request = photoRequest;
  error.value = '';
  opening.value = true;
  selectedId.value = photo.id;
  selectedAlt.value = `Interview photo of ${photo.capturedBy || 'an interviewer'}`;
  try {
    const { data } = await api.get(`${endpoint.value}/${photo.id}`, { responseType: 'blob', skipGlobalLoading: true });
    if (request === photoRequest) photoUrl.value = URL.createObjectURL(data);
  } catch {
    if (request === photoRequest) error.value = 'This photo could not be opened.';
  } finally {
    if (request === photoRequest) opening.value = false;
  }
}

async function savePhoto() {
  if (saving.value) return;
  const target = endpoint.value;
  saving.value = true;
  error.value = '';
  message.value = '';
  try {
    const image = await props.capturePhoto();
    if (target !== endpoint.value) return;
    if (!image) {
      error.value = 'Turn on your camera and wait for the video to appear, then try again.';
      return;
    }
    const form = new FormData();
    form.append('photo', image, 'interviewer.jpg');
    await api.post(target, form, { skipGlobalLoading: true });
    if (target === endpoint.value) {
      message.value = 'Photo saved to the interview record.';
      await loadPhotos();
    }
  } catch (failure) {
    if (target === endpoint.value) error.value = failure.response?.data?.error?.message || 'The photo could not be saved. Try again.';
  } finally {
    saving.value = false;
  }
}

watch(endpoint, () => {
  closePhoto();
  photos.value = [];
  loaded.value = false;
  error.value = '';
  message.value = '';
  loadPhotos();
}, { immediate: true });
onBeforeUnmount(() => {
  listRequest++;
  closePhoto();
});
</script>

<style scoped>
.interview-photos { display: grid; gap: 8px; padding: 12px; margin-block: 12px; border: 1px solid currentColor; border-radius: 10px; }
.photo-header { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; }
h4, p, ul { margin: 0; }
p, li { font-size: .9rem; }
li + li { margin-top: 4px; }
button { color: inherit; background: transparent; padding: 5px 10px; border: 1px solid currentColor; border-radius: 6px; cursor: pointer; }
button:disabled { opacity: .65; cursor: wait; }
img { display: block; max-width: min(100%, 480px); max-height: 360px; border-radius: 6px; margin-bottom: 8px; }
</style>
