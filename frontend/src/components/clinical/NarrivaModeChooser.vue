<template>
  <section class="narriva-modes" :class="{'narriva-modes--compact':compact}" aria-label="Note writing method">
    <div v-if="!expanded" class="narriva-modes__summary"><span><b>Writing method</b><img v-if="modelValue === 'narriva'" :src="NARRIVA_BRAND.icon" alt="" /><strong>{{ selectedLabel }}</strong></span><button type="button" :disabled="disabled" @click="expanded = true">Change method</button></div>
    <template v-else>
    <div v-if="!compact" class="narriva-modes__heading"><div><span>Note Workspace</span><h2>How would you like to document this {{ documentLabel }}?</h2></div><img :src="NARRIVA_BRAND.logo" alt="Narriva by AuricWell" /></div>
    <div class="narriva-modes__options" :class="{'narriva-modes__options--two':hideSmart}" role="group" aria-label="Note writer">
      <button v-for="mode in availableModes" :key="mode.id" type="button" :disabled="disabled || !isAllowed(mode.id)" :aria-pressed="modelValue === mode.id" :class="{ selected: modelValue === mode.id }" @click="choose(mode.id)">
        <img v-if="mode.id === 'narriva'" :src="NARRIVA_BRAND.icon" alt="" />
        <span v-else class="narriva-modes__symbol" aria-hidden="true">{{ mode.id === 'manual' ? '✎' : '☷' }}</span>
        <span><strong>{{ mode.label }}</strong><small>{{ mode.detail }}</small><em v-if="defaultMode === mode.id">Your default</em></span>
      </button>
    </div>
    <div class="narriva-modes__footer"><span v-if="!allowManual">Manual writing is unavailable under your profile settings.</span><span v-else-if="!allowSmart && !hideSmart">Smart Notes is unavailable for this note type.</span><span v-else>Your content stays with this note when you switch methods.</span><button type="button" :disabled="saving || disabled || modelValue === defaultMode || !isAllowed(modelValue)" @click="$emit('save-default', modelValue)">{{ saving ? 'Saving…' : 'Set as my default' }}</button></div>
    </template>
    <p v-if="error" role="alert" class="narriva-modes__error">{{ error }}</p>
  </section>
</template>
<script setup>
import { computed, ref } from 'vue';
import { NARRIVA_BRAND, NARRIVA_MODES } from '../../config/narrivaBrand.js';
const props = defineProps({ modelValue: { type: String, default: 'manual' }, defaultMode: { type: String, default: 'manual' }, allowManual: { type: Boolean, default: true }, allowNarriva: { type:Boolean, default:true }, allowSmart: { type: Boolean, default: true }, compact:Boolean, disabled: Boolean, saving: Boolean, hideSmart:Boolean,documentLabel:{type:String,default:'session'},error: { type: String, default: '' } });
const emit = defineEmits(['update:modelValue', 'save-default']);
const expanded = ref(false);
const availableModes = computed(()=>NARRIVA_MODES.filter(mode=>!props.hideSmart || mode.id!=='smart_notes'));
const selectedLabel = computed(() => NARRIVA_MODES.find(mode => mode.id === props.modelValue)?.label || 'Choose writing method');
function choose(mode) {
  if (props.disabled || !isAllowed(mode)) return;
  if (mode !== props.modelValue) emit('update:modelValue', mode);
  expanded.value = false;
}
const isAllowed = mode => (mode !== 'manual' || props.allowManual) && (mode !== 'narriva' || props.allowNarriva) && (mode !== 'smart_notes' || props.allowSmart);
</script>
<style scoped>
.narriva-modes__summary>span{flex-wrap:wrap}.narriva-modes__summary b{color:#526680;font-size:14px}.narriva-modes__summary{display:flex;align-items:center;justify-content:space-between;gap:12px}.narriva-modes__summary>span{display:flex;align-items:center;gap:10px}.narriva-modes__summary img{width:25px;height:25px;object-fit:contain}.narriva-modes__summary small{margin:0}.narriva-modes__summary button{font:inherit;border:1px solid #cbdcea;background:white;border-radius:7px;padding:7px 12px;color:#185b91;cursor:pointer}
.narriva-modes{padding:20px;border:1px solid #dce4ed;border-radius:16px;background:linear-gradient(125deg,#fff 40%,#f1f6fc);color:#163858;margin:0 0 18px}.narriva-modes__heading{display:flex;align-items:center;justify-content:space-between;gap:20px;margin-bottom:16px}.narriva-modes__heading span{font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:#647c92}.narriva-modes h2{font-size:18px;margin:5px 0}.narriva-modes__heading>img{width:170px;max-width:30%;height:auto}.narriva-modes__options{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.narriva-modes__options>button{display:flex;align-items:center;gap:12px;text-align:left;padding:16px 12px;border:1px solid #cfdae6;background:white;color:#163858;border-radius:12px;font:inherit;cursor:pointer;min-width:0}.narriva-modes__options>button.selected{border:2px solid #185b91;padding:15px 11px;box-shadow:0 0 0 2px #e0edf7;background:#f6faff}.narriva-modes__options>button:disabled{opacity:.5;cursor:default}.narriva-modes__options img,.narriva-modes__symbol{width:35px;height:35px;object-fit:contain;flex:none}.narriva-modes__symbol{font-size:29px;color:#185b91;text-align:center}.narriva-modes strong{display:block;font-size:16px}.narriva-modes small{display:block;color:#61788c;font-size:12px;line-height:1.5;margin-top:4px}.narriva-modes em{display:block;color:#8c680b;font-size:11px;margin-top:5px;font-style:normal}.narriva-modes__footer{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:12px;color:#61788c;font-size:12px}.narriva-modes__footer button{border:0;background:transparent;text-decoration:underline;color:#185b91;font:inherit;cursor:pointer;flex:none}.narriva-modes__footer button:disabled{color:#8798a7;cursor:default}.narriva-modes__error{color:#a02727;font-size:13px}@media(max-width:650px){.narriva-modes{padding:14px}.narriva-modes__heading{align-items:flex-start}.narriva-modes__heading>img{width:120px}.narriva-modes__options{grid-template-columns:1fr}.narriva-modes__footer{align-items:flex-start}.narriva-modes h2{font-size:16px}}
.narriva-modes--compact .narriva-modes__options{grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}.narriva-modes--compact .narriva-modes__options>button{flex-direction:column;text-align:center;gap:6px;justify-content:center;padding:12px 5px}.narriva-modes--compact .narriva-modes__options>button.selected{padding:11px 4px}.narriva-modes--compact .narriva-modes__options small{display:none}.narriva-modes--compact .narriva-modes__options strong{font-size:12px}.narriva-modes--compact .narriva-modes__options img,.narriva-modes--compact .narriva-modes__symbol{width:25px;height:25px;font-size:23px}.narriva-modes--compact .narriva-modes__footer>span{display:none}.narriva-modes--compact .narriva-modes__footer{justify-content:flex-end;margin-top:9px}.narriva-modes--compact .narriva-modes__options em{font-size:9px}
.narriva-modes .narriva-modes__options--two{grid-template-columns:repeat(2,minmax(0,1fr))}
</style>
