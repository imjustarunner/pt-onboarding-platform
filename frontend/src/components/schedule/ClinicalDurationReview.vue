<template>
  <Teleport to="body"><div v-if="decision" class="clinical-duration-backdrop" @keydown.esc.stop.prevent="$emit('decide',false)">
    <section role="alertdialog" aria-modal="true" aria-labelledby="clinical-duration-title" tabindex="-1" ref="dialog">
      <h2 id="clinical-duration-title">Review the session’s service code</h2>
      <p>The updated start and end times total {{ decision.minutes }} minutes. This does not match {{ decision.currentCode }}.</p>
      <p v-if="decision.proposedCode">Keep these times and change the session’s service to {{ decision.proposedLabel }}?</p>
      <p v-else>Choose a supported service or restore the previous time before saving.</p>
      <p v-if="decision.proposedLabel?.includes('×')">Confirm payer eligibility for the displayed units before accepting.</p>
      <p>Saving updates the actual scheduled session and its unsigned clinical encounter. Signed notes keep their original times.</p>
      <button v-if="decision.proposedCode" type="button" @click="$emit('decide',true)">Accept and update service code</button>
      <button type="button" @click="$emit('decide',false)">Go back and correct time</button>
    </section>
  </div></Teleport>
</template>
<script setup>
import {nextTick,ref,watch} from 'vue';
const props=defineProps({decision:Object});defineEmits(['decide']);const dialog=ref(null);
watch(()=>props.decision,async value=>{if(value){await nextTick();dialog.value?.focus();}});
</script>
<style scoped>
.clinical-duration-backdrop{position:fixed;inset:0;z-index:100100;background:#11243d99;display:grid;place-items:center;padding:20px}.clinical-duration-backdrop section{background:white;color:#17314b;border-radius:16px;max-width:580px;width:100%;padding:24px;box-sizing:border-box;line-height:1.6}.clinical-duration-backdrop button{font:inherit;padding:10px 14px;margin:8px 12px 0 0;border:1px solid #29577c;border-radius:8px;background:#f0f6fc;color:#17314b}
</style>
