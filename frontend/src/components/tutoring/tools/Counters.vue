<template>
  <div>
    <p class="equation">{{ s.left }} {{ s.operator }} {{ s.right }} = ?</p>
    <div class="groups">
      <div v-for="(group, i) in groups" :key="i" class="group" role="group" :aria-label="'Group ' + (i + 1)">
        <small v-if="!group.length">Empty group</small>
        <button
          v-for="n in group"
          :key="n"
          type="button"
          class="disc"
          :aria-label="'Counter ' + (n + 1)"
          :aria-pressed="s.flipped.includes(n)"
          :disabled="!enabled"
          :style="{ '--coin-color': s.flipped.includes(n) ? s.back : s.front }"
          @click="send('flip', { piece: n })"
        >
          <span aria-hidden="true">{{ s.flipped.includes(n) ? '−' : '+' }}</span>
        </button>
      </div>
    </div>
    <ToolControls><details v-if="host" open>
      <summary>Problem and colors</summary>
      <form class="tool-controls" @submit.prevent="send('problem', { left, right, operator })">
        <input type="number" aria-label="First number" v-model.number="left" min="0" max="30" required />
        <select v-model="operator" aria-label="Operation">
          <option>+</option>
          <option>−</option>
        </select>
        <input
          type="number"
          aria-label="Second number"
          v-model.number="right"
          min="0"
          :max="operator === '−' ? left : 30"
          required
        /><button>Set problem</button>
      </form>
      <div class="tool-controls">
        <label
          >Front<input
            type="color"
            :value="s.front"
            @change="send('faces', { front: $event.target.value, back: s.back })" /></label
        ><label
          >Back<input
            type="color"
            :value="s.back"
            @change="send('faces', { front: s.front, back: $event.target.value })"
        /></label>
      </div>
    </details></ToolControls>
  </div>
</template>
<script setup>
import ToolControls from './ToolControls.vue';
import { ref, computed, watch } from 'vue';
const props = defineProps({ s: Object, host: Boolean, enabled: Boolean, send: Function });
const left = ref(0),
  right = ref(0),
  operator = ref('+');
watch(
  () => [props.s.left, props.s.right, props.s.operator],
  ([a, b, op]) => {
    left.value = a;
    right.value = b;
    operator.value = op;
  },
  { immediate: true },
);
const groups = computed(() => {
  const range = (size, offset) => Array.from({ length: size }, (_, i) => i + offset);
  return props.s.operator === '+'
    ? [range(props.s.left, 0), range(props.s.right, props.s.left)]
    : [range(props.s.left, 0)];
});
</script>
<style scoped>
.equation {
  font: 600 1.6rem system-ui;
  margin: 0.4rem;
}
.groups {
  display: flex;
  gap: 0.7rem;
  flex-wrap: wrap;
}
.group {
  flex: 1;
  min-width: 7rem;
  padding: 0.6rem;
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
  align-content: flex-start;
  border-radius: 12px;
  background: #eaf3f78c;
}
.group .disc {
  flex: 0 0 35px;
  width: 35px;
  height: 35px;
  min-height: 35px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: radial-gradient(circle at 38% 28%, color-mix(in srgb, var(--coin-color) 55%, white), var(--coin-color) 70%);
  box-shadow: inset 0 2px 2px #ffffff90, inset 0 -3px 3px #4b2a2330, 0 2px 3px #19364a30;
  display: grid;
  place-items: center;
  color: #172d3e;
  touch-action: manipulation;
}
.group .disc:not(:disabled):hover {
  filter: brightness(1.1);
  background: radial-gradient(circle at 38% 28%, color-mix(in srgb, var(--coin-color) 55%, white), var(--coin-color) 70%);
}
.group .disc span {
  font-weight: 700;
}
.group .disc:disabled {
  opacity: 1;
}
</style>
