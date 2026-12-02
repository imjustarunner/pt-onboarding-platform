<template>
  <div class="directory-sort">
    <select v-model="field" :aria-label="label">
      <option v-for="(option, key) in fields" :key="key" :value="key">{{ option.label }}</option>
    </select>
    <select v-model="order" :aria-label="`${label} direction`">
      <option value="asc">Ascending</option>
      <option value="desc">Descending</option>
    </select>
  </div>
</template>

<script setup>
defineProps({ fields: { type: Object, required: true }, label: { type: String, required: true } });
const field = defineModel('field', { type: String, required: true });
const order = defineModel('order', { type: String, required: true });
</script>

<style scoped>
.directory-sort { display: inline-flex; flex-wrap: wrap; gap: .4rem; }
select { padding: .5rem .65rem; border: 1px solid var(--border, #cbd5e1); border-radius: 7px; background: var(--card-bg, white); color: inherit; font: inherit; }
</style>
