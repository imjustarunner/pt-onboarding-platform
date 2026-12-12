<template>
  <aside v-if="codes.length" class="event-warning" aria-label="Missing precipitating event date">
    <strong>{{ codes.join(', ') }} · Precipitating event month and year missing</strong>
    <p>Enter the event month and year in Diagnoses, or acknowledge the missing date before signing this intake.</p>
    <button v-if="canFocus" type="button" @click="$emit('enter')">Enter month and year</button>
    <label><input type="checkbox" :checked="modelValue" @change="$emit('update:modelValue',$event.target.checked)" />
      I acknowledge the missing event date and will sign with it unknown.</label>
  </aside>
</template>
<script setup>
defineProps({codes:{type:Array,required:true},modelValue:Boolean,canFocus:Boolean});
defineEmits(['update:modelValue','enter']);
</script>
<style scoped>
.event-warning{border-inline-start:4px solid #a76712;padding:.65rem;background:#fff6e4;color:#39270e}
.event-warning p{margin:.3rem 0}.event-warning label{display:block;margin-top:.4rem}
</style>
