<template>
  <div>
    <ToolControls tray><div class="tool-controls">
      <button
        v-for="l in s.labels"
        :key="l.id"
        type="button"
        :aria-pressed="selected === l.id"
        :disabled="!enabled"
        @pointerdown="beginLabel($event, l)"
        @pointerup="dropLabel"
        @click="selected = l.id"
      >
        {{ l.text }}
      </button>
    </div></ToolControls>
    <div class="diagram" ref="surface">
      <svg v-if="s.template==='geometry'" viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="Triangle diagram"><path d="M50 19L76 77H24Z" fill="#c3e8df" stroke="#218277" vector-effect="non-scaling-stroke" stroke-width="3"/></svg>
      <button
        v-for="t in s.targets"
        :key="t.id"
        type="button"
        :data-target="t.id"
        :style="{ left: t.x + '%', top: t.y + '%' }"
        :disabled="!enabled"
        @pointerdown="beginTarget($event, t)"
        @pointerup="releaseTarget"
        @click="attach(t.id)"
      >
        <strong>{{ t.text }}</strong
        ><span v-for="l in s.labels.filter((l) => l.targetId === t.id)" :key="l.id">{{ l.text }}</span>
      </button>
    </div>
    <p v-if="enabled">Drag a label onto the diagram, or tap the label and its target.</p>
    <ToolControls><div v-if="host" class="tool-controls">
      <label>Name<input v-model.trim="name" maxlength="60" /></label
      ><button :disabled="!name" @click="add('newLabel')">Add label</button
      ><button :disabled="!name" @click="add('newTarget')">Add target</button>
      <label><input type="checkbox" v-model="moving" />Move targets</label>
      <template v-if="moving"
        ><label
          >Target<select v-model.number="target">
            <option v-for="t in s.targets" :key="t.id" :value="t.id">{{ t.text }}</option>
          </select></label
        >
        <label>Across %<input type="number" v-model.number="x" min="5" max="95" /></label
        ><label>Down %<input type="number" v-model.number="y" min="5" max="95" /></label>
        <button @click="send('positionTarget', { target, x, y })">Place target</button></template
      >
    </div></ToolControls>
  </div>
</template>
<script setup>
import ToolControls from './ToolControls.vue';
import { ref } from 'vue';
const props = defineProps({ s: Object, host: Boolean, enabled: Boolean, send: Function });
const surface = ref(null),
  name = ref(''),
  moving = ref(false),
  selected = ref(2),
  target = ref(1),
  x = ref(50),
  y = ref(50);
function attach(id) {
  if (props.enabled && !(props.host && moving.value))
    props.send('attach', { label: selected.value, target: id });
}
function beginLabel(event, label) {
  selected.value = label.id;
  event.currentTarget.setPointerCapture(event.pointerId);
}
function dropLabel(event) {
  const el = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-target]');
  if (el && surface.value.contains(el)) attach(Number(el.dataset.target));
}
function beginTarget(event, t) {
  if (props.host && moving.value) {
    target.value = t.id;
    event.currentTarget.setPointerCapture(event.pointerId);
  }
}
function releaseTarget(e) {
  if (!props.host || !moving.value) return;
  const box = surface.value.getBoundingClientRect();
  const bound = (n) => Math.max(5, Math.min(95, Math.round(n * 100)));
  x.value = bound((e.clientX - box.left) / box.width);
  y.value = bound((e.clientY - box.top) / box.height);
  props.send('positionTarget', { target: target.value, x: x.value, y: y.value });
}
function add(action) {
  props.send(action, { text: name.value });
  name.value = '';
}
</script>
<style scoped>
.diagram {
  position: relative;
  min-height: 12rem;
  background: #f5faf9;
  border: 1px solid #aacac7;
  border-radius: 0.5rem;
  overflow: hidden;
}
.diagram svg{position:absolute;inset:0;width:100%;height:100%}.diagram [data-target]{border:2px solid #398d86;border-radius:18px;color:#13475a;background:white}.tool-controls [aria-pressed=true]{background:#d5f4e8;border-color:#188477}
.diagram button {
  position: absolute;
  transform: translate(-50%, -50%);
  max-width: 45%;
  overflow-wrap: anywhere;
  touch-action: none;
}
.diagram span {
  display: block;
  color: #12556a;
}
.tool-controls button {
  touch-action: none;
}
</style>
