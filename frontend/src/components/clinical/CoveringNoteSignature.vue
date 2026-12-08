<template>
 <section aria-label="Covering clinician signature">
  <div v-if="note.coveringAttestation">
    <h4>Covering clinician attestation</h4>
    <p>Rendered by clinician #{{ note.coveringAttestation.renderingUserId }} · Original writer #{{ note.coveringAttestation.writerUserId }} · Signed by {{ note.providerSigner?.name || ('clinician #' + note.coveringAttestation.signerUserId) }}</p>
    <p>{{ note.coveringAttestation.basis }}</p>
  </div>
  <details v-else-if="note.coveringAuthority && note.signingToken && !note.providerSignedAt" data-internal-review-only>
   <summary>Sign as covering clinician</summary>
   <form @submit.prevent="sign">
    <p>Service rendered by {{ note.treatingClinician?.name || ('clinician #' + note.coveringAuthority.renderingUserId) }}. The original draft remains credited to clinician #{{ note.coveringAuthority.writerUserId }}.</p>
    <label>Basis for personally attesting to this encounter<textarea v-model="basis" maxlength="2000" required rows="3" :disabled="busy" /></label>
    <label><input v-model="accurate" type="checkbox" required /> I attest that this encounter occurred, reviewed the complete note for accuracy and accept clinical responsibility for this signature.</label>
    <label><input v-model="necessary" type="checkbox" required /> {{ note.isBillable ? 'I attest to the medical necessity of the documented service.' : 'I reviewed the clinical content of this document.' }}</label>
    <label v-if="planWarning"><input v-model="planAccepted" type="checkbox" required /> {{ planWarning }}</label>
    <p v-if="error" role="alert">{{error}}</p><p v-if="signed" role="status">Signature recorded.</p>
    <button type="submit" :disabled="busy || signed || !basis.trim() || !accurate || !necessary || (!!planWarning && !planAccepted)">Sign this note</button>
   </form>
  </details>
 </section>
</template>
<script setup>
import {ref,watch,onBeforeUnmount} from 'vue';
import api from '../../services/api.js';
const props=defineProps({note:{type:Object,required:true}});
const emit=defineEmits(['signed']);
const PLAN_EXCEPTION_LABEL='I acknowledge the documented treatment-plan exception for this note.';
const initialPlanWarning=()=>props.note.coveringAuthority?.requiresPlanException ? PLAN_EXCEPTION_LABEL : '';
const basis=ref(''),accurate=ref(false),necessary=ref(false),planAccepted=ref(false),planWarning=ref(initialPlanWarning()),busy=ref(false),error=ref(''),signed=ref(false);
let generation=0;
watch(()=>[props.note.id,props.note.agencyId,props.note.signingToken,props.note.coveringAuthority?.requiresPlanException],()=>{generation++;basis.value='';error.value='';planWarning.value=initialPlanWarning();accurate.value=false;necessary.value=false;planAccepted.value=false;busy.value=false;signed.value=false;});
onBeforeUnmount(()=>generation++);
async function sign(){
 const note=props.note,own=generation;
 if(!note.coveringAuthority || !note.signingToken || busy.value || signed.value || !basis.value.trim() || !accurate.value || !necessary.value || (planWarning.value && !planAccepted.value))return;
 busy.value=true;error.value='';
 try{
  const {data}=await api.post(`/medical-billing/notes/${note.id}/sign`,{agencyId:note.agencyId,signingToken:note.signingToken,
    accurateAndComplete:true,medicalNecessityAttested:!!note.isBillable,contentReviewConfirmed:!note.isBillable,acknowledgePlanException:!!planWarning.value && planAccepted.value,
    coveringAttestation:{reviewToken:note.coveringAuthority.reviewToken,basis:basis.value.trim(),responsibilityAccepted:true}},{skipGlobalLoading:true});
  if(own!==generation)return;
  if(!data.ok || !data.signedAt || Number(data.noteId)!==Number(note.id))throw Error('The server did not confirm this signature. Reload the note to check its status.');
  signed.value=true;emit('signed',data);
 }catch(e){
  if(own!==generation)return;
  const details=e.response?.data?.error || {};
  error.value=details.message || e.message || 'Signature could not be confirmed.';
  if(e.response?.status===422 && /treatment plan/i.test(error.value))planWarning.value='I acknowledge the documented treatment-plan exception for this note.';
 }finally{if(own===generation)busy.value=false;}
}
</script>
<style scoped>
label { display:block; margin:.45rem 0 } textarea { display:block; width:100%; box-sizing:border-box } summary {cursor:pointer;font-weight:600} p {white-space:pre-wrap}
</style>
