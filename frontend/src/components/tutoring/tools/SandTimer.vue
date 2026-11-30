<template>
  <div class="timer" :class="{ 'timer--finished': remaining === 0, 'timer--running': running }" :style="{ '--sand-color': s.tint }">
    <div class="timer-face">
      <svg class="timer-hourglass" viewBox="0 0 124 170" role="img" aria-label="Sand remaining in hourglass">
        <defs>
          <linearGradient :id="glassId" x1="0" x2="1"><stop stop-color="#e6f3f2" stop-opacity=".8"/><stop offset=".38" stop-color="#ffffff" stop-opacity=".95"/><stop offset="1" stop-color="#dcefee" stop-opacity=".8"/></linearGradient>
          <linearGradient :id="frameId" x1="0" x2="1"><stop stop-color="#224a56"/><stop offset=".55" stop-color="#38626b"/><stop offset="1" stop-color="#153c48"/></linearGradient>
          <clipPath :id="clipId"><path d="M23 19H101C101 45 83 61 67 76Q62 81 67 85C86 101 101 120 101 151H23C23 121 38 103 57 85Q62 81 57 76C39 60 23 44 23 19Z"/></clipPath>
        </defs>
        <ellipse cx="62" cy="164" rx="48" ry="3" fill="#183d48" opacity=".07"/>
        <path d="M20 15H104C104 44 85 63 68 77Q64 81 68 85C88 103 104 123 104 155H20C20 124 37 103 56 85Q61 81 56 77C37 63 20 44 20 15Z" :fill="`url(#${glassId})`" stroke="#92b3b8" stroke-width="1.7"/>
        <g :clip-path="`url(#${clipId})`">
          <rect class="timer-top-sand" x="19" :y="19 + (1 - Math.sqrt(ratio)) * 60" width="86" :height="Math.sqrt(ratio) * 60" :fill="s.tint"/>
          <ellipse v-if="ratio > .01" cx="62" :cy="19 + (1 - Math.sqrt(ratio)) * 60" rx="40" ry="3" fill="white" opacity=".2"/>
          <path :d="bottomSand" :fill="s.tint"/>
          <path v-if="running" class="stream" :stroke="s.tint" :d="`M62 80V${151 - 49 * (1 - ratio)}`" stroke-width="1.8" stroke-dasharray="2 3" stroke-linecap="round"/>
          <path d="M29 28C31 47 43 60 51 66M29 138C31 122 39 109 47 102" stroke="white" opacity=".75" stroke-width="3" fill="none" stroke-linecap="round"/>
        </g>
        <rect x="11" y="8" width="102" height="10" rx="4" :fill="`url(#${frameId})`"/>
        <rect x="11" y="153" width="102" height="10" rx="4" :fill="`url(#${frameId})`"/>
        <path d="M20 11H103M20 156H103" stroke="white" stroke-opacity=".13" stroke-linecap="round"/>
      </svg>
      <div class="timer-readout">
        <span class="timer-eyebrow">{{ remaining === 0 ? 'Complete' : 'Focus time' }}</span>
        <output v-if="s.digital !== false" role="timer" aria-live="off" :aria-label="display + ' remaining'">{{ display }}</output>
        <span v-else class="timer-visual-label">Take your time</span>
        <p class="timer-status" role="status" aria-live="polite"><span :class="{ 'is-running': running }" aria-hidden="true"></span>{{ status }}</p>
        <div class="timer-progress" aria-hidden="true"><span :style="{ width: ratio * 100 + '%' }" /></div>
        <small class="timer-duration">{{ durationLabel }}</small>
      </div>
    </div>
    <ToolControls tray>
      <div v-if="host" class="timer-transport" role="group" aria-label="Timer controls">
        <span class="timer-tray-label">Focus timer</span>
        <button class="timer-play" type="button" :disabled="pending || !remaining" :aria-label="running ? 'Pause timer' : remaining < s.duration * 1000 ? 'Resume timer' : 'Start timer'" @click="act(running ? 'pause' : 'start')"><span :class="running ? 'timer-pause-icon' : 'timer-play-icon'" aria-hidden="true"></span>{{ pending === 'start' ? 'Starting…' : pending === 'pause' ? 'Pausing…' : running ? 'Pause' : remaining < s.duration * 1000 && remaining ? 'Resume' : 'Start' }}</button>
        <button type="button" class="timer-restart" :disabled="!!pending" @click="act('restartTimer')" title="Restart the full duration and begin counting" aria-label="Restart timer"><span aria-hidden="true">↻</span>Restart</button>
        <button type="button" class="timer-reset" :disabled="!!pending" @click="act('resetTimer', { seconds: s.duration })" title="Reset to the full duration and pause" aria-label="Reset timer">Reset</button>
      </div>
    </ToolControls>
    <ToolControls>
      <section v-if="host" class="timer-settings" aria-label="Timer settings">
        <span class="timer-setting-label">Duration</span>
        <div class="timer-presets" role="group" aria-label="Timer presets"><button v-for="preset in [30,60,120,300]" :key="preset" type="button" :disabled="!!pending" :aria-pressed="s.duration === preset" @click="act('resetTimer', { seconds: preset })">{{ preset < 60 ? preset + ' sec' : preset / 60 + ' min' }}</button></div>
        <form class="timer-custom" @submit.prevent="customDuration"><label>Custom seconds<input type="number" min="1" max="7200" step="1" required v-model.number="seconds" /></label><button type="submit" :disabled="!!pending">Set</button></form>
        <p v-if="error" class="timer-error" role="alert">{{ error }}</p>
        <label class="timer-color">Sand color<input type="color" :value="s.tint" :disabled="!!pending" @change="act('sandColor', { color: $event.target.value })" /></label>
        <label class="timer-digital"><input type="checkbox" :checked="s.digital !== false" :disabled="!!pending" @change="act('digitalCountdown', { visible: $event.target.checked })" />Show digital countdown</label>
        <p class="timer-setting-help">Start, pause and reset from the tool tray. Both participants see the same saved timer.</p>
      </section>
    </ToolControls>
  </div>
</template>
<script setup>
import ToolControls from './ToolControls.vue';
import { computed, ref, watch, onUnmounted, useId } from 'vue';
import { timerRemaining } from '../../../config/teachingTools/instances.js';
const props = defineProps({ s: Object, host: Boolean, enabled: Boolean, send: Function });
const id = 'hourglass-' + useId();
const clipId = `${id}-clip`, glassId = `${id}-glass`, frameId = `${id}-frame`;
const now = ref(Date.now()), seconds = ref(props.s.duration), pending = ref(''), error = ref('');
watch(() => props.s.duration, duration => { seconds.value = duration; });
const remaining = computed(() => timerRemaining(props.s, now.value));
const ratio = computed(() => Math.max(0, Math.min(1, remaining.value / (props.s.duration * 1000))));
const running = computed(() => props.s.startedAt !== null && remaining.value > 0);
const status = computed(() => remaining.value === 0 ? 'Time is up' : running.value ? 'Running' : remaining.value === props.s.duration * 1000 ? 'Ready when you are' : 'Paused');
const durationLabel = computed(() => props.s.duration < 60 ? `${props.s.duration} seconds` : props.s.duration % 60 === 0 ? `${props.s.duration / 60} minute${props.s.duration === 60 ? '' : 's'}` : `${Math.floor(props.s.duration / 60)} min ${props.s.duration % 60} sec`);
const display = computed(() => {
  const n = Math.ceil(remaining.value / 1000), hours = Math.floor(n / 3600), minutes = Math.floor(n / 60) % 60, sec = String(n % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${sec}` : `${minutes}:${sec}`;
});
const bottomSand = computed(() => `M21 152Q21 ${151 - 18 * (1 - ratio.value)} 62 ${151 - 49 * (1 - ratio.value)}Q103 ${151 - 18 * (1 - ratio.value)} 103 152Z`);
let interval;
watch([() => props.s.startedAt, () => props.s.remainingMs], ([start]) => {
  clearInterval(interval);
  now.value = Date.now();
  if (start !== null && remaining.value > 0) interval = setInterval(() => { now.value = Date.now(); if (!remaining.value) clearInterval(interval); }, 100);
}, { immediate: true });
async function act(action, payload = {}) {
  if (!props.host || pending.value) return;
  pending.value = action;
  error.value = '';
  try { await props.send(action, payload); }
  catch (failure) { error.value = failure?.message || 'The timer could not be updated. Try again.'; }
  finally { pending.value = ''; now.value = Date.now(); }
}
function customDuration() {
  if (!Number.isInteger(seconds.value) || seconds.value < 1 || seconds.value > 7200) { error.value = 'Choose a whole number of seconds from 1 to 7,200.'; return; }
  return act('resetTimer', { seconds: seconds.value });
}
onUnmounted(() => clearInterval(interval));
</script>
<style scoped>
.timer{height:100%;min-width:0;container-type:inline-size;font-family:inherit;color:#21454f;display:flex;flex-direction:column;justify-content:center;gap:12px}
.timer-face{display:flex;align-items:center;justify-content:center;gap:13px;width:100%;min-height:0}
.timer .timer-hourglass{display:block;width:43%;height:auto;max-width:130px;max-height:180px;flex:0 1 43%;overflow:visible}
.timer-readout{min-width:0;flex:1;max-width:132px;padding-right:5px;display:flex;flex-direction:column;align-items:flex-start;gap:7px}
.timer-eyebrow{font-size:9px;font-weight:700;letter-spacing:.15em;text-transform:uppercase;color:#81969a}
.timer output{font-family:inherit;font-weight:600;font-size:clamp(20px,12cqw,36px);line-height:1;letter-spacing:-.045em;font-variant-numeric:tabular-nums;white-space:nowrap;color:#1d4550}
.timer-visual-label{font-size:16px;font-weight:600;line-height:1.35}
.timer-status{display:flex;align-items:center;gap:5px;white-space:nowrap;font-size:10px;line-height:1.2;margin:0;color:#7a9296}
.timer-status>span{width:5px;height:5px;border-radius:50%;background:#afc1c2;flex:none}
.timer-status>span.is-running{background:var(--sand-color)}
.timer-progress{height:3px;border-radius:6px;overflow:hidden;background:#dfeae9;width:100%;max-width:112px;margin-top:2px}
.timer-progress>span{display:block;height:100%;border-radius:inherit;background:var(--sand-color);transition:width .1s linear}
.timer-duration{font-size:9px;color:#9aadae;line-height:1}
.timer--finished .timer-status{color:#267c6d}.timer--finished .timer-status>span{background:#288b78}
.timer-transport{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:2px}
.timer-tray-label{font-size:10px;font-weight:650;color:#758f91;letter-spacing:.03em;margin-right:6px}
.timer-transport button{display:flex;gap:6px;align-items:center;min-height:34px;padding:7px 11px;border:1px solid #cbded9;border-radius:8px;background:#fff;color:#3a625f;font-family:inherit;font-size:12px;font-weight:600;line-height:1.2;cursor:pointer}
.timer-transport .timer-play{background:#1e796b;color:#fff;border-color:#1e796b;min-width:78px;justify-content:center}
.timer-play-icon{width:0;height:0;border-top:5px solid transparent;border-bottom:5px solid transparent;border-left:7px solid currentColor}
.timer-pause-icon{height:10px;width:8px;border-left:3px solid currentColor;border-right:3px solid currentColor;box-sizing:border-box}
.timer-transport .timer-reset{border-color:transparent;background:transparent;color:#78918d;padding-inline:7px}
.timer-restart span{font-size:18px;font-weight:400;line-height:10px}.timer-transport button:disabled{opacity:.45;cursor:default}
.timer-settings{display:flex;flex-direction:column;gap:11px;padding:6px 0;color:#2c555e;width:100%}.timer-setting-label{font-size:11px;font-weight:650}
.timer-presets{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px}
.timer-settings .timer-presets button{font-size:11px;white-space:nowrap;padding:7px 3px;border:1px solid #d4e3df;border-radius:7px;background:#fff;min-height:32px;color:#597a77}
.timer-settings .timer-presets [aria-pressed=true]{background:#e7f5ef;border-color:#85bcae;color:#246e5f}
.timer-custom{display:flex;align-items:flex-end;gap:7px}.timer-custom label{display:flex;flex-direction:column;gap:5px;flex:1;min-width:0;font-size:11px;font-weight:600}
.timer-custom input{width:100%!important;box-sizing:border-box;border:1px solid #c6d9d4;border-radius:7px;padding:8px;font:inherit;color:#2c555e}
.timer-custom button{border:1px solid #1e796b;background:#1e796b;color:#fff;border-radius:7px;padding:8px 12px;min-height:34px;font-size:12px}
.timer-color,.timer-digital{display:flex;align-items:center;gap:8px;font-size:12px}.timer-color{justify-content:space-between}
.timer-color input{width:33px;height:28px;padding:2px;border:1px solid #c9dcd5;border-radius:6px;background:#fff}.timer-digital input{accent-color:#1e796b}
.timer-setting-help{font-size:11px;line-height:1.5;color:#89a099;margin:0}.timer-error{font-size:11px;color:#a34c45;line-height:1.4;margin:0}
.timer-transport button:focus-visible,.timer-settings button:focus-visible,.timer-settings input:focus-visible{outline:3px solid #238a79;outline-offset:3px}
.stream{animation:sand-fall .4s linear infinite}@keyframes sand-fall{to{stroke-dashoffset:-5}}
@container(max-width:220px){.timer-face{gap:8px}.timer-readout{gap:6px}.timer-eyebrow{font-size:8px}.timer-status{font-size:9px}.timer-duration{font-size:8px}.timer-hourglass{max-width:85px}}
@media(prefers-reduced-motion:reduce){.stream{animation:none}.timer-progress>span{transition:none}}
</style>
