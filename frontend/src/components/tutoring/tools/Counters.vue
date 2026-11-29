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
          :style="{ background: s.flipped.includes(n) ? s.back : s.front }"
          @click="send('flip', { piece: n })"
        >
          <span>{{ s.flipped.includes(n) ? '−' : '+' }}</span>
        </button>
      </div>
    </div>
    <output v-if="s.mode !== 'assess'"
      >{{ groups.flat().length - s.flipped.length }} front · {{ s.flipped.length }} flipped</output
    >
    <ToolControls><details v-if="host">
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
  border: 2px dashed #99b1bd;
  border-radius: 10px;
}
.disc {
  border-radius: 50%;
  width: 32px;
  height: 32px;
  border: 1.5px solid #324652;
  box-shadow: inset 0 1px 2px #fff;
  display: grid;
  place-items: center;
  color: #172d3e;
}
.disc span {
  background: #ffffffe0;
  border-radius: 40%;
  padding: 0 3px;
}
.disc:disabled {
  opacity: 1;
}
</style>
