<script>
let microphoneOwner = null;
</script>

<script setup>
import { Mic } from '@lucide/vue';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { meetingAudioWav } from '../../utils/meetingAudio';

const props = defineProps({
  agencyId: [Number, String],
  transport: Object,
  endpoint: { type: String, default: '/clinical-notes/dictation' },
  disabled: Boolean,
  compact: Boolean,
  limit: { type: Number, default: 12000 }
});
const text = defineModel({ type: String, default: '' });
const supported = typeof MediaRecorder !== 'undefined' && !!globalThis.navigator?.mediaDevices?.getUserMedia;
const state = ref('idle');
const error = ref('');
const review = ref('');
const owner = Symbol('dictation');
const processing = ref(false);
const finishing = ref(false);
const retryNeeded = ref(false);
const signal = ref(null);
const segmentDuration = 12000;
const bufferedClipLimit = 5;
let recorder, stream, timeout, request, meterTimer, audioContext;
let generation = 0, microphoneRequest = 0;
let clips = [];

function releaseMicrophone() {
  clearTimeout(timeout);
  clearInterval(meterTimer);
  signal.value = null;
  audioContext?.close().catch(() => {});
  audioContext = null;
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  if (microphoneOwner === owner) microphoneOwner = null;
}

function discard() {
  generation++;
  request?.abort();
  request = null;
  if (recorder?.state === 'recording') recorder.stop();
  recorder = null;
  releaseMicrophone();
  clips = [];
  review.value = '';
  error.value = '';
  processing.value = false;
  finishing.value = false;
  retryNeeded.value = false;
  state.value = 'idle';
}

function listenForSignal() {
  const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Audio) return;
  try {
    audioContext = new Audio();
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 512;
    audioContext.createMediaStreamSource(stream).connect(analyser);
    audioContext.resume().catch(() => {});
    const samples = new Float32Array(analyser.fftSize);
    meterTimer = setInterval(() => {
      if (audioContext?.state !== 'running') return;
      analyser.getFloatTimeDomainData(samples);
      const power = samples.reduce((sum, sample) => sum + sample * sample, 0);
      signal.value = Math.min(100, Math.round(Math.sqrt(power / samples.length) * 500));
    }, 120);
  } catch { /* Capture remains available when metering is unavailable. */ }
}

async function transcribe(audio, task) {
  if (audio.size > 10 * 1024 * 1024) throw new Error('This audio clip is too large to transcribe.');
  const wav = await meetingAudioWav(audio);
  if (task !== generation) return '';
  const form = new FormData();
  form.append('audio', wav, 'dictation.wav');
  form.append('agencyId', String(props.agencyId));
  const transport = props.transport || (await import('../../services/api')).default;
  if (task !== generation) return '';
  request = new AbortController();
  const { data } = await transport.post(props.endpoint, form, {
    signal: request.signal, skipGlobalLoading: true, timeout: 120000
  });
  return String(data.text || '').trim();
}

async function processClips() {
  if (processing.value || retryNeeded.value || !clips.length) return;
  const task = generation;
  processing.value = true;
  try {
    while (task === generation && clips.length) {
      const words = await transcribe(clips[0], task);
      if (task !== generation) return;
      clips.shift();
      if (words) review.value = [review.value, words].filter(Boolean).join(' ');
    }
  } catch (exception) {
    if (task !== generation) return;
    retryNeeded.value = true;
    pause();
    error.value = exception.response?.data?.error?.message || 'A dictation clip could not be transcribed. Retry it to continue.';
  } finally {
    if (task === generation) {
      request = null;
      processing.value = false;
    }
  }
}

function retry() {
  retryNeeded.value = false;
  error.value = '';
  processClips();
}

// Each clip starts a new container so Safari and Chromium can decode it independently.
function captureClip(task) {
  const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(
    mime => MediaRecorder.isTypeSupported(mime)
  );
  const capture = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
  const parts = [];
  recorder = capture;
  capture.ondataavailable = event => { if (event.data?.size) parts.push(event.data); };
  capture.onerror = () => {
    if (task !== generation || recorder !== capture) return;
    recorder = null;
    finishing.value = false;
    state.value = 'paused';
    releaseMicrophone();
    error.value = 'The microphone was interrupted. Resume to keep dictating.';
  };
  capture.onstop = () => {
    if (task !== generation || recorder !== capture) return;
    clearTimeout(timeout);
    recorder = null;
    finishing.value = false;
    const audio = new Blob(parts, { type: capture.mimeType || type });
    if (audio.size) clips.push(audio);
    if (state.value === 'recording' && clips.length < bufferedClipLimit) {
      try {
        captureClip(task);
      } catch {
        recorder = null;
        state.value = 'paused';
        error.value = 'The microphone was interrupted. Resume to keep dictating.';
      }
    } else if (state.value === 'recording') {
      state.value = 'paused';
      error.value = 'Dictation paused while the transcript catches up.';
    }
    if (state.value !== 'recording') releaseMicrophone();
    processClips();
  };
  capture.start();
  timeout = setTimeout(() => {
    if (capture.state === 'recording') capture.stop();
  }, segmentDuration);
}

async function start() {
  if (!supported || props.disabled || !Number(props.agencyId) || recorder || retryNeeded.value
    || !['idle', 'paused'].includes(state.value)) return;
  error.value = '';
  if (microphoneOwner) {
    error.value = 'Finish the other dictation first.';
    return;
  }
  microphoneOwner = owner;
  const task = generation, attempt = ++microphoneRequest;
  state.value = 'starting';
  try {
    const microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (task !== generation || attempt !== microphoneRequest || state.value !== 'starting') {
      microphone.getTracks().forEach(track => track.stop());
      return;
    }
    stream = microphone;
    captureClip(task);
    state.value = 'recording';
    listenForSignal();
  } catch {
    if (task !== generation || attempt !== microphoneRequest) return;
    recorder = null;
    releaseMicrophone();
    state.value = 'paused';
    error.value = 'Could not open the microphone. Check this app’s microphone permission.';
  }
}

function pause() {
  if (state.value !== 'recording') return;
  state.value = 'paused';
  clearTimeout(timeout);
  finishing.value = Boolean(recorder);
  if (recorder?.state === 'recording') recorder.stop();
}

function apply() {
  const updated = [text.value, review.value.trim()].filter(Boolean).join('\n\n');
  if (updated.length > props.limit) {
    error.value = 'Trim the dictation to fit this field.';
    return;
  }
  text.value = updated;
  discard();
}

function onVisibility() {
  if (!document.hidden) return;
  if (state.value === 'starting') {
    // Keep already transcribed text and invalidate only the outstanding mic request.
    state.value = 'paused';
    microphoneRequest++;
    releaseMicrophone();
  } else {
    pause();
  }
}

watch(() => [props.agencyId, props.disabled], discard);
onMounted(() => document.addEventListener('visibilitychange', onVisibility));
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibility);
  discard();
});
</script>

<template>
  <div v-if="Number(agencyId)" class="dictation">
    <button v-if="state === 'idle'" type="button" class="dictation-launch" :class="{ compact }"
      :disabled="disabled || !supported" @click="start">
      <Mic :size="compact ? 16 : 23" aria-hidden="true" />
      <span><strong>Talk My Note</strong><small v-if="!compact">Dictate your own note</small></span>
    </button>
    <template v-else>
      <div class="dictation-actions">
        <button v-if="state === 'recording'" type="button" class="dictation-launch" @click="pause">Pause dictation</button>
        <button v-if="state === 'paused'" type="button" class="dictation-launch" :disabled="finishing || processing || retryNeeded" @click="start">Resume dictation</button>
        <button v-if="retryNeeded" type="button" class="btn btn-secondary" @click="retry">Retry transcription</button>
        <button type="button" class="btn btn-secondary" @click="discard">Discard dictation</button>
      </div>
      <p v-if="state === 'recording'" role="status">Microphone on. Speak your own note when you’re alone.</p>
      <progress v-if="state === 'recording' && signal !== null" :value="signal" max="100" aria-label="Microphone input level" />
      <p v-if="state === 'starting'" role="status">Opening microphone…</p>
      <p v-if="processing" role="status">Transcribing the latest audio…</p>
      <label v-if="state !== 'starting' || review">Dictation transcript
        <textarea v-model="review" rows="4" placeholder="Words appear here as audio is transcribed. You can edit the text." />
      </label>
      <button v-if="state === 'paused'" type="button" class="btn btn-primary"
        :disabled="finishing || processing || !review.trim()" @click="apply">{{ retryNeeded ? 'Add transcribed text' : 'Add to note' }}</button>
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="!supported" class="dictation-hint">Use a microphone-enabled app or browser for dictation.</p>
  </div>
</template>

<style scoped>
.dictation { margin: .4rem 0 .7rem; }
.dictation .dictation-launch {
  display: inline-flex; gap: .65rem; align-items: center; padding: .55rem .9rem;
  background: linear-gradient(130deg, #154d92, #0b254e); color: #fff;
  border: 1px solid #2d5b9a; border-left: 3px solid #efbe55; border-radius: 10px; text-align: start;
}
.dictation-launch.compact { padding: .4rem .6rem; font-size: .84rem; }
.dictation-launch small { display: block; color: #e0e9f8; }
.dictation-actions { display: flex; flex-wrap: wrap; gap: .4rem; }
.dictation progress { display: block; max-width: 100%; margin: .35rem 0; accent-color: #2463a8; }
.dictation textarea { display: block; width: 100%; }
.dictation-hint, .dictation p { margin: .3rem 0; font-size: .85rem; }
</style>
