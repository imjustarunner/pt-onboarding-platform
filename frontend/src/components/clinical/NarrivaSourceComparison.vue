<template>
  <details class="na-session-card">
    <summary>Compare the generated draft with its sources</summary>
    <p>These excerpts refer to the draft at generation time. Review each statement and any subsequent edits before signing.</p>
    <div v-for="(entry, i) in evidence.entries" :key="i">
      <strong>{{ entry.section }}</strong> · {{ entry.statement }} <small v-if="entry.basis === 'inferred'">(inferred from session behavior)</small>
      <blockquote v-for="(cite, j) in entry.citations" :key="j">{{ cite.quote }} <small>({{ cite.source }}, line {{ cite.line }})</small></blockquote>
    </div>
    <section v-if="evidence.suggestions?.length">
      <h4>Possible techniques for your review</h4>
      <p>Compare the excerpts and add a technique if it reflects your clinical judgment.</p>
      <div v-for="(item, i) in evidence.suggestions" :key="i">
        <strong>{{ item.label }}</strong>
        <button type="button" class="na-link-btn" :disabled="!canAdd(item)" @click="$emit('add', item)">Add to Interventions</button>
        <blockquote v-for="(cite, j) in item.citations" :key="j">{{ cite.quote }} <small>({{ cite.source }}, line {{ cite.line }})</small></blockquote>
      </div>
    </section>
  </details>
</template>

<script setup>
defineProps({ evidence: { type: Object, required: true }, canAdd: { type: Function, required: true } });
defineEmits(['add']);
</script>
