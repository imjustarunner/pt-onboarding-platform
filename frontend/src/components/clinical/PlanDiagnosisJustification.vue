<template>
  <details class="plan-dx-help" @toggle="seedFindings">
    <summary>Draft justification with Narriva</summary>
    <label>Source reviewed
      <select v-model="source" :disabled="busy">
        <option value="">Choose a source</option>
        <option value="clinical_findings">Clinician findings</option>
        <option value="reviewed_enrollment">Enrollment information</option>
        <option value="reviewed_screening">Screening results</option>
        <option value="reviewed_assessment">Clinical assessment</option>
      </select>
    </label>
    <label>Relevant findings
      <textarea v-model="facts" rows="3" maxlength="8000" :disabled="busy"
        placeholder="Use client or caregiver. Include the reported findings, duration and impact, plus any assessment still needed." />
    </label>
    <button type="button" :disabled="busy || !source || facts.trim().length < 10" @click="draft">
      {{ busy ? 'Drafting…' : 'Draft clinical justification' }}
    </button>
    <p v-if="error" role="alert">{{ error }}</p>
    <div v-if="preview">
      <p v-if="preview.evidence.length"><strong>Findings used</strong></p>
      <ul v-if="preview.evidence.length"><li v-for="fact in preview.evidence" :key="fact">{{ fact }}</li></ul>
      <p v-if="preview.gaps.length"><strong>Evidence still needed</strong></p>
      <ul v-if="preview.gaps.length"><li v-for="gap in preview.gaps" :key="gap">{{ gap }}</li></ul>
      <label v-if="preview.justification">Review and edit the draft for {{ code }}
        <textarea v-model="text" rows="3" maxlength="4000" />
      </label>
      <button v-if="preview.justification" type="button" :disabled="!text.trim()" @click="apply">Use reviewed justification</button>
      <p v-else>Review the available evidence before writing a justification for {{ code }}.</p>
    </div>
  </details>
</template>

<script setup>
import { onBeforeUnmount, ref, watch } from 'vue';
import api from '../../services/api';

const props = defineProps({ agencyId: [Number,String], clientId: [Number,String], code:{type:String,required:true}, effectiveDate:String, intake:Boolean, presentingProblem:String, justification:String });
const emit = defineEmits(['apply']);
const source = ref('');
const facts = ref('');
const preview = ref(null);
const text = ref('');
const error = ref('');
const busy = ref(false);
let version = 0;
let request;
function seedFindings(event) {
  if (!props.intake || !event.target.open || facts.value) return;
  source.value = 'clinical_findings';
  facts.value = [props.justification, props.presentingProblem].filter(Boolean).join('\n\n');
}
watch(() => [props.agencyId, props.clientId, props.code], () => {
  facts.value = ''; source.value = '';
});
watch(() => [props.justification, props.presentingProblem], () => {
  if (props.intake) { version++; request?.abort(); busy.value = false; facts.value = ''; preview.value = null; text.value = ''; }
});

watch(() => [props.agencyId, props.clientId, props.code, props.effectiveDate, source.value, facts.value], () => {
  version++;
  request?.abort();
  busy.value = false;
  preview.value = null;
  text.value = '';
  error.value = '';
});
onBeforeUnmount(() => { version++; request?.abort(); });

async function draft() {
  const own = ++version;
  request = new AbortController();
  busy.value = true;
  error.value = '';
  preview.value = null;
  try {
    const { data } = await api.post(props.intake ? '/medical-billing/intakes/diagnosis-justification' : '/medical-billing/treatment-plans/diagnosis-justification', {
      agencyId: Number(props.agencyId), clientId: Number(props.clientId),
      icd10Code: props.code, effectiveDate: props.effectiveDate, source: source.value, evidence: facts.value.trim()
    }, { skipGlobalLoading:true, signal:request.signal });
    if (own !== version || data.code !== props.code) return;
    preview.value = data;
    text.value = data.justification;
  } catch (e) {
    if (own === version) error.value = e.response?.data?.error?.message || 'Narriva could not draft a justification. Your entries are preserved.';
  } finally {
    if (own === version) busy.value = false;
  }
}
function apply() {
  emit('apply', text.value.trim());
  preview.value = null;
}
</script>

<style scoped>
.plan-dx-help{margin-top:8px;padding:10px;border:1px solid #b4c7da;border-radius:8px;background:#f3f8fd;color:#173754}
summary{font-weight:650;cursor:pointer}
label{display:grid;gap:4px;margin:8px 0}
select,textarea,button{font:inherit;padding:6px;border:1px solid #a6bed3;border-radius:6px;background:#fff;color:inherit}
textarea{resize:vertical}
button{cursor:pointer;font-weight:650}
button:disabled{opacity:.6;cursor:default}
</style>
