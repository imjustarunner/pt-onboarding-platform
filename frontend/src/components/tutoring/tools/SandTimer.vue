<template>
  <div class="timer">
    <svg viewBox="0 0 110 142" aria-label="Sand remaining in hourglass">
      <path
        d="M15 10H95C95 37 80 56 60 69Q56 72 60 75C82 90 95 108 95 132H15C15 106 31 88 50 75Q55 71 50 68C28 53 15 36 15 10Z"
        fill="#f6fbfd"
        stroke="#507482"
        stroke-width="3"
      />
      <svg x="19" y="15" width="72" height="55" viewBox="0 0 72 55" preserveAspectRatio="none">
        <defs>
          <clipPath :id="clipId"><path d="M0 0H72Q69 30 36 55Q3 30 0 0Z" /></clipPath>
        </defs>
        <rect
          :y="(1 - Math.sqrt(ratio)) * 55"
          width="72"
          height="55"
          :fill="s.tint"
          :clip-path="'url(#' + clipId + ')'"
        />
      </svg>
      <path
        :d="
          'M18 129Q18 ' +
          (129 - 15 * (1 - ratio)) +
          ' 55 ' +
          (129 - 48 * (1 - ratio)) +
          'Q92 ' +
          (129 - 15 * (1 - ratio)) +
          ' 92 129Z'
        "
        :fill="s.tint"
      />
      <path v-if="running" class="stream" :stroke="s.tint" d="M55 72V123" stroke-dasharray="2 3" />
      <path stroke="#193e49" stroke-linecap="round" stroke-width="5" d="M12 8H98M12 134H98" />
    </svg>
    <div>
      <output v-if="s.digital !== false" role="timer" :aria-label="display + ' remaining'">{{ display }}</output>
      <p role="status">{{ remaining === 0 ? 'Time is up' : running ? 'Running' : 'Paused' }}</p>
      <ToolControls><div v-if="host" class="tool-controls">
        <button :disabled="!remaining" @click="send(running ? 'pause' : 'start', {})">
          {{ running ? 'Pause' : 'Start' }}
        </button>
        <details><summary>Timer settings</summary><form @submit.prevent="send('resetTimer', { seconds })">
          <label>Seconds <input type="number" min="1" max="7200" required v-model.number="seconds" /></label
          ><button>Reset timer</button>
        </form>
        <label
          >Sand color
          <input type="color" :value="s.tint" @change="send('sandColor', { color: $event.target.value })"
        /></label>
        <label><input type="checkbox" :checked="s.digital !== false" @change="send('digitalCountdown', {visible:$event.target.checked})">Show countdown</label></details>
      </div></ToolControls>
    </div>
  </div>
</template>
<script setup>
import ToolControls from './ToolControls.vue';
import { computed, ref, watch, onUnmounted } from 'vue';
import { timerRemaining } from '../../../config/teachingTools/instances.js';
const props = defineProps({ s: Object, host: Boolean, enabled: Boolean, send: Function });
const clipId = 'hourglass-' + crypto.randomUUID(),
  now = ref(Date.now()),
  seconds = ref(props.s.duration);
watch(
  () => props.s.duration,
  (n) => (seconds.value = n),
);
const remaining = computed(() => timerRemaining(props.s, now.value)),
  ratio = computed(() => remaining.value / (props.s.duration * 1000));
const running = computed(() => props.s.startedAt !== null && remaining.value > 0);
const display = computed(() => {
  const n = Math.ceil(remaining.value / 1000);
  return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');
});
let interval;
watch(
  () => props.s.startedAt,
  (start) => {
    clearInterval(interval);
    now.value = Date.now();
    if (start !== null)
      interval = setInterval(() => {
        now.value = Date.now();
        if (!remaining.value) clearInterval(interval);
      }, 250);
  },
  { immediate: true },
);
onUnmounted(() => clearInterval(interval));
</script>
<style scoped>
.timer {
  display: flex;
  align-items: center;
  gap: 1rem;
}
.timer > svg {
  width: 96px;
  flex: none;
}
.timer output {
  font:
    600 2rem ui-monospace,
    monospace;
  font-variant-numeric: tabular-nums;
}
.timer p {
  margin: 0.1rem 0;
}
.stream {
  animation: fall 0.4s linear infinite;
}
@keyframes fall {
  to {
    stroke-dashoffset: -5;
  }
}
@media (prefers-reduced-motion: reduce) {
  .stream {
    animation: none;
  }
}
</style>
