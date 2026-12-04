<template>
  <div class="medication-fields">
    <p v-if="!model.items.length">No medications on file.</p>
    <fieldset v-for="(medication, index) in model.items" :key="index" :disabled="disabled">
      <legend>Medication {{ index + 1 }}</legend>
      <label v-for="{ key, label } in fields" :key="key">{{ label }}
        <input v-model="medication[key]" type="text" :required="key === 'name'" maxlength="300" />
      </label>
      <button type="button" @click="model.items.splice(index, 1)">Remove medication</button>
    </fieldset>
    <label v-if="model.items.length || model.commentsHtml">Medication comments
      <textarea v-model="model.commentsHtml" :disabled="disabled" maxlength="4000" rows="2" />
    </label>
    <button type="button" :disabled="disabled || model.items.length >= 50" @click="model.items.push({ name: '', dose: '', frequency: '', route: '', prescriber: '' })">Add medication</button>
  </div>
</template>

<script setup>
defineProps({ disabled: Boolean });
const model = defineModel({ type: Object, required: true });
const fields = [
  { key: 'name', label: 'Name' },
  { key: 'dose', label: 'Dose' },
  { key: 'frequency', label: 'Frequency' },
  { key: 'route', label: 'Route' },
  { key: 'prescriber', label: 'Prescriber' }
];
</script>

<style scoped>
.medication-fields { display: grid; gap: 12px; }
.medication-fields fieldset { display: grid; grid-template-columns: repeat(auto-fit,minmax(135px,1fr)); gap: 8px; border: 1px solid #cbdbe6; border-radius: 8px; min-width: 0; }
.medication-fields label { display: grid; gap: 4px; }
input, textarea, button { font: inherit; padding: 7px 9px; border: 1px solid #a9bdcf; border-radius: 6px; }
button { justify-self: start; align-self: end; background: white; color: inherit; cursor: pointer; }
</style>
