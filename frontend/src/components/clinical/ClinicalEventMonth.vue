<template>
  <span class="clinical-event-month" role="group" aria-label="Precipitating event month and year">
    <select v-model="month" aria-label="Event month" :disabled="disabled" :required="required" @change="update">
      <option value="">Month</option>
      <option v-for="(name, index) in months" :key="name" :value="String(index + 1).padStart(2, '0')">{{ name }}</option>
    </select>
    <select v-model="year" aria-label="Event year" :disabled="disabled" :required="required" @change="update">
      <option value="">Year</option>
      <option v-for="option in years" :key="option" :value="String(option)">{{ option }}</option>
    </select>
    <small v-if="reviewDue" role="status">Review the continued use of this diagnosis with the clinician. Keep the documented event date.</small>
    <small v-if="modelValue && max && modelValue > max" role="alert">The event is after the record month ({{ max }}). Check the documented date.</small>
  </span>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
const props = defineProps({ modelValue: String, max: String, disabled: Boolean, required: Boolean });
const emit = defineEmits(['update:modelValue']);
const months = Array.from({ length: 12 }, (_, index) =>
  new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, index, 1))));
const year = ref(''), month = ref('');
const years = computed(() => {
  const last = Math.max(new Date().getFullYear(), Number(props.max?.slice(0, 4)) || 0, Number(props.modelValue?.slice(0, 4)) || 0);
  const first = Math.min(1900, Number(props.modelValue?.slice(0, 4)) || 1900);
  return Array.from({ length: last - first + 1 }, (_, index) => last - index);
});
const reviewDue = computed(() => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(props.modelValue || '')) return false;
  const reference = props.max || new Date().toISOString().slice(0, 7);
  const monthNumber = iso => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7));
  return monthNumber(reference) - monthNumber(props.modelValue) >= 6;
});
let lastEmitted;
watch(() => props.modelValue, value => {
  if (value !== undefined && value === lastEmitted) { lastEmitted = undefined; return; }
  [year.value, month.value] = /^\d{4}-(0[1-9]|1[0-2])$/.test(value || '') ? value.split('-') : ['', ''];
}, { immediate: true });
function update() {
  const value = year.value && month.value ? year.value + '-' + month.value : '';
  if (value !== props.modelValue) { lastEmitted = value; emit('update:modelValue', value); }
}
</script>

<style scoped>
.clinical-event-month { display: inline-flex; gap: .4rem; align-items: center; flex-wrap: wrap; }
.clinical-event-month select { color: var(--text-primary); background: var(--bg); border: 1px solid var(--border); border-radius: .35rem; padding: .35rem; }
</style>
