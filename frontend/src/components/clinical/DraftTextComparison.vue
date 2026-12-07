<template>
  <section class="draft-text-comparison" aria-label="Compare draft text">
    <p>{{ description }}</p>
    <div class="draft-text-comparison__columns">
      <section aria-label="Current draft text">
        <h3>Current draft</h3>
        <h4>Source narrative</h4>
        <pre>{{ currentText.inputText || 'No source narrative' }}</pre>
        <template v-for="title in sectionTitles" :key="`current-${title}`">
          <h4>{{ title }}</h4><pre>{{ currentText.sections?.[title] || 'No text in this version' }}</pre>
        </template>
        <template v-for="key in guidedKeys" :key="`current-guided-${key}`">
          <h4>Smart Notes · {{ guidedLabel(key) }}</h4><pre>{{ guidedText(currentText.smartNotes?.[key]) || 'No answer in this version' }}</pre>
        </template>
      </section>
      <section aria-label="Selected draft text">
        <h3>{{ selectedLabel }}</h3>
        <h4>Source narrative</h4>
        <pre>{{ selectedText.inputText || 'No source narrative' }}</pre>
        <template v-for="title in sectionTitles" :key="`selected-${title}`">
          <h4>{{ title }}</h4><pre>{{ selectedText.sections?.[title] || 'No text in this version' }}</pre>
        </template>
        <template v-for="key in guidedKeys" :key="`selected-guided-${key}`">
          <h4>Smart Notes · {{ guidedLabel(key) }}</h4><pre>{{ guidedText(selectedText.smartNotes?.[key]) || 'No answer in this version' }}</pre>
        </template>
      </section>
    </div>
    <p v-if="hasGuidedAnswers">This recovery copy also contains unfinished Smart Notes answers. Encounter details and clinical confirmations will remain current.</p>
    <p>Only authored text is copied. The current client, appointment, service date, chart information, and signatures remain authoritative. Review the result before saving.</p>
    <p v-if="blockedReason" role="status">{{ blockedReason }}</p>
    <label class="draft-text-comparison__confirm">
      <input v-model="reviewed" type="checkbox" :disabled="disabled || !!blockedReason" />
      I reviewed the comparison and want to replace the current draft text.
    </label>
    <div class="draft-text-comparison__actions">
      <button type="button" :disabled="disabled || !!blockedReason || !reviewed" @click="chooseText">Use this text</button>
      <button type="button" :disabled="disabled" @click="$emit('cancel')">Keep current text</button>
    </div>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue';

const props = defineProps({
  currentText: { type: Object, required: true },
  selectedText: { type: Object, required: true },
  selectedLabel: { type: String, default: 'Selected version' },
  description: { type: String, default: 'Compare this saved version with the text currently open.' },
  blockedReason: { type: String, default: '' },
  disabled: Boolean
});
const emit = defineEmits(['choose', 'cancel']);
const reviewed = ref(false);
const comparison = computed(() => JSON.stringify([props.currentText, props.selectedText]));
watch(comparison, () => { reviewed.value = false; }, { flush: 'sync' });
const sectionTitles = computed(() => [...new Set([
  ...Object.keys(props.currentText.sections || {}), ...Object.keys(props.selectedText.sections || {})
])]);
const hasGuidedAnswers = computed(() => props.selectedText.smartNotes && Object.keys(props.selectedText.smartNotes).length > 0);
const guidedKeys = computed(() => [...new Set([
  ...Object.keys(props.currentText.smartNotes || {}), ...Object.keys(props.selectedText.smartNotes || {})
])].filter(key => guidedText(props.currentText.smartNotes?.[key]) || guidedText(props.selectedText.smartNotes?.[key])));
const guidedLabel = value => value.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, letter => letter.toUpperCase());
function guidedText(value) {
  if (value == null) return '';
  if (Array.isArray(value)) return value.map(guidedText).filter(Boolean).join(', ');
  if (typeof value === 'object') return Object.entries(value).filter(([, text]) => guidedText(text)).map(([key, text]) => `${guidedLabel(key)}: ${guidedText(text)}`).join('\n');
  return String(value);
}
function chooseText() {
  if (!reviewed.value || props.disabled || props.blockedReason) return;
  emit('choose', { comparisonFingerprint: JSON.stringify(props.currentText) });
}
</script>

<style scoped>
.draft-text-comparison { margin-top: .75rem; color: #243746; }
.draft-text-comparison__columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .75rem; }
.draft-text-comparison__columns > section { border: 1px solid #cbd5e1; border-radius: 6px; padding: .75rem; min-width: 0; }
h3 { font-size: .95rem; margin: 0 0 .75rem; }
h4 { font-size: .85rem; margin: .75rem 0 .25rem; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 18rem; overflow: auto; font: inherit; font-size: .875rem; margin: 0; }
p, label { font-size: .875rem; line-height: 1.5; }
.draft-text-comparison__confirm { display: flex; gap: .5rem; align-items: flex-start; }
.draft-text-comparison__actions { display: flex; flex-wrap: wrap; gap: .5rem; margin-top: .75rem; }
button { border: 1px solid #b4c4d4; border-radius: 5px; padding: .45rem .7rem; background: #fff; color: #194e78; font: inherit; cursor: pointer; }
button:disabled { opacity: .55; cursor: default; }
@media (max-width: 700px) { .draft-text-comparison__columns { grid-template-columns: 1fr; } }
</style>
