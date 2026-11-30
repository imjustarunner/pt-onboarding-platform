<template>
  <div ref="anchor" class="agenda-search-select">
    <input ref="input" v-model="query" type="text" role="combobox" autocomplete="off"
      :aria-label="label" :placeholder="placeholder" :disabled="disabled" :aria-expanded="open"
      aria-autocomplete="list" :aria-controls="listId" :aria-activedescendant="open && active >= 0 ? `${listId}-${active}` : undefined"
      @focus="show" @click="show" @input="onSearch" @keydown="onKey" @blur="onBlur" />
    <button v-if="modelValue != null && modelValue !== ''" type="button" class="agenda-select-clear"
      :aria-label="`Clear ${label}`" :disabled="disabled" @click="choose(null)">×</button>
    <Teleport to="body">
      <div v-if="open && !disabled" ref="menu" class="agenda-select-menu" :style="position">
        <ul :id="listId" role="listbox" :aria-label="label">
          <li v-for="(option, index) in matches" :id="`${listId}-${index}`" :key="option.id" role="option"
            :aria-selected="String(option.id) === String(modelValue)" :class="{ active: active === index }"
            @mousedown.prevent @click="choose(option.id)" @mousemove="active = index">{{ option.label }}</li>
          <li v-if="!matches.length" class="agenda-select-empty">No matching choices. Try another name or number.</li>
        </ul>
        <small v-if="filtered.length > matches.length">Showing {{ matches.length }} of {{ filtered.length }} matches. Type more to narrow the list.</small>
      </div>
    </Teleport>
  </div>
</template>
<script>
let sequence = 0;
</script>
<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
const props = defineProps({
  modelValue: { type: [Number, String], default: null }, options: { type: Array, default: () => [] },
  label: { type: String, required: true }, placeholder: { type: String, default: 'Search choices' }, disabled: Boolean
});
const emit = defineEmits(['update:modelValue', 'change', 'search']);
const listId = `agenda-choice-${++sequence}`;
const input = ref(null), anchor = ref(null), menu = ref(null), open = ref(false), query = ref(''), active = ref(-1), position = ref({});
const selected = computed(() => props.options.find(option => String(option.id) === String(props.modelValue)));
const normalize = value => String(value || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const filtered = computed(() => {
  const terms = normalize(query.value).trim().split(/\s+/).filter(Boolean);
  return props.options.filter(option => terms.every(term => normalize(`${option.label} ${option.searchText || ''}`).includes(term)));
});
const matches = computed(() => filtered.value.slice(0, 100));
function place() {
  const rect = anchor.value?.getBoundingClientRect();
  if (!rect) return;
  const width = Math.min(Math.max(rect.width, 280), Math.max(180, window.innerWidth - 16));
  const below = window.innerHeight - rect.bottom - 8, above = rect.top - 8;
  const height = Math.min(300, Math.max(120, below >= 180 || below >= above ? below : above));
  position.value = { position: 'fixed', width: `${width}px`, maxHeight: `${height}px`,
    left: `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`,
    ...(below >= 180 || below >= above ? { top: `${rect.bottom + 4}px` } : { bottom: `${window.innerHeight - rect.top + 4}px` }) };
}
function show() {
  if (props.disabled || open.value) return;
  query.value = ''; active.value = -1; open.value = true; place();
  document.addEventListener('pointerdown', outside);
  window.addEventListener('resize', place); window.addEventListener('scroll', place, true);
}
function close() {
  open.value = false; query.value = selected.value?.label || ''; active.value = -1;
  document.removeEventListener('pointerdown', outside);
  window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true);
}
function outside(event) { if (!anchor.value?.contains(event.target) && !menu.value?.contains(event.target)) close(); }
function onBlur() { if (open.value) close(); }
function onSearch() { const typed = query.value; if (!open.value) { show(); query.value = typed; } active.value = -1; emit('search', query.value); }
async function choose(id) { emit('update:modelValue', id); emit('change', id); await nextTick(); close(); }
async function onKey(event) {
  if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
    event.preventDefault(); show();
    active.value = event.key === 'ArrowDown' ? Math.min(active.value + 1, matches.value.length - 1) : Math.max(0, active.value - 1);
    await nextTick(); document.getElementById(`${listId}-${active.value}`)?.scrollIntoView?.({ block: 'nearest' });
  } else if (event.key === 'Enter' && open.value) {
    event.preventDefault(); if (matches.value[active.value]) choose(matches.value[active.value].id);
  } else if (event.key === 'Escape' && open.value) { event.preventDefault(); event.stopPropagation(); close(); }
  else if (event.key === 'Tab') close();
}
watch([() => props.modelValue, () => props.options], () => { if (!open.value) query.value = selected.value?.label || ''; }, { immediate: true });
watch(() => props.disabled, value => { if (value) close(); });
onBeforeUnmount(close);
</script>
<style scoped>
.agenda-search-select{position:relative;min-width:180px}.agenda-search-select input{box-sizing:border-box;width:100%;font:inherit;border:1px solid var(--border-color,#b8c8bf);border-radius:6px;padding:10px 30px 10px 10px;background:var(--bg-primary,#fff);color:var(--text-primary,#1b302c)}.agenda-select-clear{position:absolute;right:4px;top:4px;padding:3px 7px;border:0;background:transparent;font-size:1.2rem;color:inherit;cursor:pointer}.agenda-search-select input:focus{outline:2px solid #267566;outline-offset:1px}.agenda-select-menu{z-index:20000;box-sizing:border-box;overflow:auto;background:var(--bg-primary,#fff);color:var(--text-primary,#1b302c);box-shadow:0 6px 24px #0003;border:1px solid var(--border-color,#b8c8bf);border-radius:8px;font-size:.9rem;font-weight:400}.agenda-select-menu ul{list-style:none;margin:0;padding:5px}.agenda-select-menu li{padding:10px;border-radius:5px;overflow-wrap:anywhere;cursor:pointer}.agenda-select-menu li.active{background:var(--bg-secondary,#e6f2ee);outline:1px solid #267566}.agenda-select-menu li[aria-selected=true]{font-weight:700}.agenda-select-menu small{display:block;padding:10px}.agenda-select-empty{cursor:default!important}
</style>
