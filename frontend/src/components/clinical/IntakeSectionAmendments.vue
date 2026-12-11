<template>
 <section class="intake-amendments" aria-label="Intake section amendments">
  <button v-if="!editing" type="button" :disabled="busy" @click="open">Amend intake sections</button>
  <p v-if="error" role="alert">{{error}}</p><p v-if="notice" role="status">{{notice}}</p>
  <form v-if="editing" @submit.prevent="sign">
   <h3>Amend the finalized intake</h3>
   <p>Edit the sections you need to correct. The original text and each signed amendment stay in this record.</p>
   <label v-for="section in fields" :key="section.key">{{section.label}}<textarea v-model="section.body" rows="5" maxlength="100000" :disabled="busy" /></label>
   <details ref="diagnosisEditor"><summary>Correct diagnosis codes and justification</summary>
    <p>Select the codes and clinical justification you confirm in this amendment.</p>
    <p v-if="!diagnoses.length">No structured diagnoses are recorded in this intake. Add a diagnosis below if it belongs in this amendment.</p>
     <ClinicalDiagnosisSearch v-model="query" :agency-id="agencyId" :disabled="busy" show-common @select="addDiagnosis" />
     <article v-for="(diagnosis,index) in diagnoses" :key="index" :data-diagnosis-code="diagnosis.icd10Code">
      <strong>{{index === 0 ? 'Primary' : `Diagnosis ${index+1}`}}: {{diagnosis.icd10Code}} · {{diagnosis.description}}</strong><button v-if="index" type="button" :disabled="busy" @click="diagnoses.unshift(...diagnoses.splice(index,1))">Make primary</button><button type="button" :disabled="busy" @click="diagnoses.splice(index,1)">Remove</button>
      <p v-if="!validCodeFormat(diagnosis.icd10Code)" role="alert">Review this imported entry. Choose a diagnosis from the search, or remove this entry if it is not a diagnosis.</p>
      <label v-if="/^F43\.2/.test(diagnosis.icd10Code)">Precipitating event month and year for {{ diagnosis.icd10Code }}<ClinicalEventMonth :max="dateOfService?.slice(0,7)" v-model="diagnosis.stressorEventMonth" :disabled="busy" /></label>
      <label>Clinical justification<textarea v-model="diagnosis.justification" :disabled="busy" required rows="3" /></label>
     </article>
   </details>
   <label v-if="diagnosesChanged || rationaleChanged"><span><input v-model="publishDiagnoses" type="checkbox" /> Also update diagnoses on file after this amendment is approved</span></label>
   <label>Reason for amendment<textarea v-model="reason" required maxlength="2000" rows="2" :disabled="busy" /></label>
   <label class="attest"><input v-model="attested" type="checkbox" :disabled="busy" /> I reviewed these changes and sign this section amendment as accurate.</label>
   <button type="submit" :disabled="busy || !attested || !reason.trim()">Sign section amendment</button>
   <button type="button" :disabled="busy" @click="editing=false">Cancel</button>
  </form>
  <details v-if="history.length" open><summary>Amendment history</summary>
   <article v-for="amendment in history" :key="amendment.id">
    <strong>Amendment #{{amendment.id}} · {{amendment.approved_at ? 'Approved' : 'Awaiting supervisor review'}}</strong>
    <p>{{amendment.reason}}</p><small>Signed {{new Date(amendment.signed_at).toLocaleString()}} · Author #{{amendment.author_user_id}}</small>
    <details v-for="change in amendment.changes" :key="change.key"><summary>{{change.label}}</summary><h4>Previous text</h4><p class="clinical-text">{{change.key === '__diagnoses' ? diagnosisHistoryText(change.before) : change.before}}</p><h4>Amended text</h4><p class="clinical-text">{{change.key === '__diagnoses' ? diagnosisHistoryText(change.after) : change.after}}</p></details>
    <button v-if="!amendment.approved_at && Number(amendment.supervisor_user_id)===Number(auth.user?.id)" type="button" :disabled="busy" @click="approve(amendment)">Review and cosign this amendment</button>
   </article>
  </details>
 </section>
</template>
<script setup>
import ClinicalEventMonth from './ClinicalEventMonth.vue';
import {computed,ref,watch,onBeforeUnmount,nextTick} from 'vue';
import api from '../../services/api';
import ClinicalDiagnosisSearch from './ClinicalDiagnosisSearch.vue';
import {useAuthStore} from '../../store/auth';
const props=defineProps({dateOfService:String,clientId:[Number,String],intakeDraftId:[Number,String],agencyId:[Number,String],confirmedDiagnoses:{type:Array,default:()=>[]}});
const emit=defineEmits(['updated']);
const auth=useAuthStore(),editing=ref(false),busy=ref(false),error=ref(''),notice=ref(''),history=ref([]),fields=ref([]),reason=ref(''),attested=ref(false),sourceHash=ref('');
const diagnoses=ref([]),loadedDiagnoses=ref(null),diagnosisBaseline=ref('[]'),query=ref('');
const publishDiagnoses=ref(false), originalSections=ref({});
const rationaleChanged=computed(()=>fields.value.some(row=>/diagnostic[ _](justification|rationale)/i.test(row.key+' '+row.label) && originalSections.value[row.key]!==row.body));
const normalizedDiagnoses=rows=>(rows || []).map(d=>({...d,icd10Code:String(d.icd10Code || d.icd10_code || d.code || '').trim().toUpperCase(),description:d.description || '',justification:d.justification || ''}));
const diagnosesChanged=computed(()=>JSON.stringify(diagnoses.value)!==diagnosisBaseline.value);
function diagnosisHistoryText(raw) {
 let stored;
 try { stored = typeof raw === 'string' ? JSON.parse(raw) : raw; }
 catch { return 'Original diagnosis details require source review.'; }
 const rows = Array.isArray(stored) ? stored : stored?.diagnoses || (stored?.code || stored?.icd10Code || stored?.icd10_code ? [stored] : []);
 if (!Array.isArray(rows)) return 'Original diagnosis details require source review.';
 if (!rows.length) return 'No diagnoses recorded.';
 return normalizedDiagnoses(rows).map((row, index) => [
  [index === 0 ? 'Primary' : 'Secondary', row.icd10Code, row.description].filter(Boolean).join(' · '),
  row.justification,
  row.stressorEventMonth ? 'Event month: ' + row.stressorEventMonth : ''
 ].filter(Boolean).join('\n')).join('\n\n');
}
const validCodeFormat=code=>/^[A-Z][0-9]{2}(?:\.[A-Z0-9]{1,4})?$/.test(code);
function addDiagnosis(row){if(!diagnoses.value.some(d=>d.icd10Code===row.code))diagnoses.value.push({icd10Code:row.code,description:row.description,justification:''});query.value='';}
let generation=0;
const endpoint=()=>`/clients/${props.clientId}/intake-note/${props.intakeDraftId}/amendments`;
async function load(){const own=++generation;error.value='';try{const {data}=await api.get(endpoint(),{skipGlobalLoading:true});if(own!==generation)return;history.value=data.amendments || [];loadedDiagnoses.value=Array.isArray(data.diagnoses)?normalizedDiagnoses(data.diagnoses):null;fields.value=(data.sections || []).map(section=>({...section}));originalSections.value=Object.fromEntries(fields.value.map(row=>[row.key,row.body]));sourceHash.value=data.sourceHash;}catch(e){if(own===generation)error.value=e.response?.data?.error?.message || 'Could not load amendment history.';}}
const diagnosisEditor = ref(null);
async function open(section){
 if (editing.value) { if (section === 'diagnoses') focusDiagnosisEditor(); return; }
 const source=endpoint();await load();if(error.value || source!==endpoint())return;editing.value=true;publishDiagnoses.value=false;reason.value='';attested.value=false;diagnoses.value=normalizedDiagnoses(loadedDiagnoses.value ?? props.confirmedDiagnoses);diagnosisBaseline.value=JSON.stringify(diagnoses.value);query.value='';
 if (section === 'diagnoses') { await nextTick(); focusDiagnosisEditor(); }
}
function focusDiagnosisEditor() {
 if (!diagnosisEditor.value) return;
 diagnosisEditor.value.open = true;
 diagnosisEditor.value.querySelector('summary')?.focus();
}

async function sign(){
 const own=generation;busy.value=true;error.value='';
 try{const {data}=await api.post(endpoint(),{sections:fields.value,sourceHash:sourceHash.value,reason:reason.value,attested:attested.value,historicalIntakeOnly:!publishDiagnoses.value,...(diagnosesChanged.value?{diagnoses:diagnoses.value.map((d,index)=>({...d,isPrimary:index===0}))}:{})},{skipGlobalLoading:true});if(own!==generation)return;editing.value=false;notice.value=data.awaitingSupervisor?'Amendment signed and awaiting supervisor review.':'Section amendment signed and saved.';await load();emit('updated');}
 catch(e){if(own===generation)error.value=e.response?.data?.error?.message || 'Could not sign the amendment. Your edits are preserved.';}
 finally{if(own===generation || own+1===generation)busy.value=false;}
}
async function approve(amendment){
 if(!window.confirm('I reviewed the previous and amended sections and electronically cosign this exact amendment as accurate.'))return;
 const own=generation;busy.value=true;error.value='';
 try{await api.post(`${endpoint()}/${amendment.id}/approve`,{contentHash:amendment.content_hash,attested:true},{skipGlobalLoading:true});if(own!==generation)return;notice.value='Amendment approved.';await load();emit('updated');}
 catch(e){if(own===generation)error.value=e.response?.data?.error?.message || 'Could not approve the amendment.';}
 finally{if(own===generation || own+1===generation)busy.value=false;}
}
watch(()=>[props.agencyId,props.clientId,props.intakeDraftId],()=>{busy.value=false;editing.value=false;notice.value='';void load();},{immediate:true});
onBeforeUnmount(()=>generation++);
defineExpose({open});
</script>
<style scoped>
.intake-amendments{padding:14px;margin:12px 0;border:1px solid #b4cad9;border-radius:10px;background:#f5f9fd;color:#193b56}label{display:grid;gap:6px;margin:12px 0}textarea{font:inherit;width:100%;box-sizing:border-box;padding:10px;border:1px solid #aec2d1;border-radius:7px}.attest{display:flex;align-items:flex-start}button{font:inherit;padding:9px 13px;margin:4px 8px 4px 0;cursor:pointer;border:1px solid #acc0d1;border-radius:7px;background:white;color:inherit}article{padding:12px 0;border-top:1px solid #c5d5df}.clinical-text{white-space:pre-wrap}summary{cursor:pointer}small{display:block}h4{margin-bottom:4px}
</style>
