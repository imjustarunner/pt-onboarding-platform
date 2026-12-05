<template>
  <button type="button" class="followup-launch" @click.stop="open = true">Follow-up &amp; decisions</button>
  <PeopleFollowupDialog v-if="open" :key="`${agencyId}:${userId}`" :user-id="Number(userId)" :agency-id="Number(agencyId)" :person-name="personName" @close="close" @changed="change = $event" />
</template>
<script setup>
import {ref,defineAsyncComponent,watch} from 'vue';
const PeopleFollowupDialog=defineAsyncComponent(()=>import('./PeopleFollowupDialog.vue'));
const props=defineProps({userId:{type:[Number,String],required:true},agencyId:{type:[Number,String],required:true},personName:{type:String,default:''}});
const emit=defineEmits(['changed']);
const open=ref(false),change=ref(null);
function close(){open.value=false;if(change.value){emit('changed',change.value);change.value=null;}}
watch(()=>[props.agencyId,props.userId],()=>{open.value=false;});
</script>
<style scoped>
.followup-launch{font:inherit;padding:9px 13px;border:1px solid var(--border-color,#c9d8ce);border-radius:8px;background:var(--bg-primary,#fff);color:var(--text-primary,#214c3b);cursor:pointer}.followup-launch:focus-visible{outline:3px solid #7da790;outline-offset:3px}
</style>
