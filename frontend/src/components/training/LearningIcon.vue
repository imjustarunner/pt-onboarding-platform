<template><svg class="pl-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path v-for="(d,i) in paths" :key="i" :d="d" /></svg></template>
<script setup>
import { computed } from 'vue';
const props = defineProps({ name: { type: String, default: 'book' } });
const shapes = {
 book:['M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Z','M12 6v14'],
 arrow:['M4 12h16','m14 6 6 6-6 6'], back:['M20 12H4','m10 6-6 6 6 6'],
 check:['m5 12 4 4L19 6'], circlecheck:['M21 11v1a9 9 0 1 1-5.3-8.2','m9 11 3 3L22 4'],
 play:['m9 5 10 7-10 7Z'], clock:['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0','M12 7v5l3 2'],
 search:['M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0','m15 15 6 6'],
 shield:['M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6L12 3Z','m8 12 3 3 5-6'],
 chat:['M21 4H3v14h5l4 3 4-3h5V4Z','M7 9h10M7 13h6'],
 document:['M14 3H5v18h14V8L14 3Z','M14 3v5h5M8 12h8M8 16h6'],
 menu:['M4 6h16M4 12h16M4 18h16'], close:['m6 6 12 12M6 18 18 6'],
 external:['M14 3h7v7M21 3 10 14','M10 3H3v18h18v-7'],
 save:['M19 9a7 7 0 0 0-13-2 5 5 0 0 0 0 10h3m7 0h3a4 4 0 0 0 0-8','m9 19 3 3 6-6'],
 layers:['m12 3 10 5-10 5L2 8 12 3Z','m2 12 10 5 10-5M2 16l10 5 10-5'],
 help:['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0','M9 9a3 3 0 1 1 4 3v2M12 17h.01'],
 download:['M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5'],
 chevron:['m9 5 7 7-7 7'], spark:['m12 3 2 7 7 2-7 2-2 7-2-7-7-2 7-2 2-7Z']
};
const paths = computed(() => shapes[props.name] || shapes.book);
</script>
