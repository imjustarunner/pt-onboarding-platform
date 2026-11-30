<script setup>
defineProps({ size: { type: Number, default: 20 }, plus: Boolean });
</script>
<template>
  <svg viewBox="0 0 32 32" :width="size" :height="size" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">
    <path d="m19 3 10 10-4 2-4 8-5-1-8 8 4-12-3-4 8-6z" stroke-linejoin="round" />
    <template v-if="plus"><circle cx="25" cy="25" r="6" fill="#fff" stroke="#fff" /><path d="M25 21v8m-4-4h8" stroke="#06325b" /></template>
  </svg>
</template>
