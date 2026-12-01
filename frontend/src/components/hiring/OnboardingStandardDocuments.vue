<template>
  <section class="standards" aria-labelledby="standard-onboarding-heading">
    <header>
      <h3 id="standard-onboarding-heading">Standard onboarding documents</h3>
      <p>Choose the documents that every job includes. New hires get the full set with their role collection automatically.</p>
    </header>
    <div class="packet">
      <div class="packet-heading"><h4>Required for every new hire</h4><span>{{ modelValue.length }} selected</span></div>
      <p v-if="!modelValue.length">No standard documents selected yet.</p>
      <ul v-else>
        <li v-for="id in modelValue" :key="id">
          <div class="packet-document"><strong>{{ byId.get(Number(id))?.name || 'Unavailable document' }}</strong>
            <small>{{ byId.has(Number(id)) ? actionLabel(byId.get(Number(id))) : 'Replace this template before saving.' }}</small>
            <HireSetupDocumentPreview v-if="byId.has(Number(id))" :agency-id="agencyId" :template-id="id" :title="byId.get(Number(id)).name" />
          </div>
          <button type="button" @click="remove(id)" :aria-label="'Remove ' + (byId.get(Number(id))?.name || 'unavailable document')">Remove</button>
        </li>
      </ul>
      <button v-if="addableCollectionIds.length" type="button" @click="includeCollectionDocuments">Include {{ addableCollectionIds.length }} documents from the default role collection</button>
      <p>The published workplace handbook already has its own signed acknowledgment.</p>
    </div>
    <details>
      <summary>Choose templates from Documents Library</summary>
      <div class="picker">
        <label>Find a template<input v-model="search" type="search" placeholder="Search W-4, I-9, or notice" /></label>
        <p v-if="!filtered.length">No matching active templates in this organization.</p>
        <fieldset v-for="group in actionGroups" :key="group.action">
          <legend>{{ group.label }}</legend>
          <label v-for="template in filtered.filter(item => item.document_action_type === group.action)" :key="template.id" class="choice">
            <input type="checkbox" :checked="chosen.has(Number(template.id))" @change="$event.target.checked ? add(template.id) : remove(template.id)" />
            {{ template.name }}
          </label>
        </fieldset>
      </div>
    </details>
    <details v-if="nlu">
      <summary>Create a Next Level Up insurance election</summary>
      <form class="picker" @submit.prevent="createElection">
        <p>Enter the current plan name and the approved Next Level Up eligibility and premium rules. Describe how qualifying caseload or service hours are counted, when eligibility begins, and who confirms enrollment.</p>
        <label>Plan name<input v-model.trim="plan" required maxlength="70" placeholder="Carrier and current plan name" /></label>
        <label>Approved eligibility and premium terms<textarea v-model.trim="terms" required maxlength="1050" rows="5" /></label>
        <p v-if="error" role="alert">{{ error }}</p>
        <p v-if="message" role="status">{{ message }}</p>
        <button type="submit" :disabled="creating || !plan || !terms">{{ creating ? 'Creating…' : 'Create fillable election form' }}</button>
      </form>
    </details>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue';
import api from '../../services/api';
import HireSetupDocumentPreview from './HireSetupDocumentPreview.vue';
import { availableHiringTemplate } from '../../navigation/hireDocuments';
const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  templates: { type: Array, default: () => [] },
  collectionDocuments: { type: Array, default: () => [] },
  agencyId: [Number, String],
  nlu: Boolean
});
const emit = defineEmits(['update:modelValue', 'created']);
const search = ref(''), plan = ref(''), terms = ref(''), creating = ref(false), error = ref(''), message = ref('');
const actionGroups = [{ action: 'signature', label: 'Fill and sign' }, { action: 'review', label: 'Read and acknowledge' }];
const actionLabel = template => actionGroups.find(group => group.action === template.document_action_type)?.label || '';
const templates = computed(() => props.templates.filter(template =>
  Number(template.agency_id) === Number(props.agencyId) && !template.organization_id && availableHiringTemplate(template) &&
  template.document_stage !== 'pre_hire' && actionLabel(template)
));
const byId = computed(() => new Map(templates.value.map(item => [Number(item.id), item])));
const chosen = computed(() => new Set(props.modelValue.map(Number)));
const addableCollectionIds = computed(() => props.collectionDocuments.map(item => Number(item.document_template_id)).filter(id =>
  byId.value.has(id) && !chosen.value.has(id)));
function includeCollectionDocuments() { emit('update:modelValue', [...new Set([...chosen.value, ...addableCollectionIds.value])]); }
const filtered = computed(() => templates.value.filter(item => item.name.toLowerCase().includes(search.value.trim().toLowerCase())));
function add(id) { emit('update:modelValue', [...new Set([...chosen.value, Number(id)])]); }
function remove(id) { emit('update:modelValue', props.modelValue.filter(item => Number(item) !== Number(id))); }
async function createElection() {
  if (creating.value || !props.nlu || !props.agencyId || !plan.value || !terms.value) return;
  const agencyId = props.agencyId;
  creating.value = true; error.value = ''; message.value = '';
  try {
    const { nluHealthElectionPdf } = await import('../../utils/nluHealthElectionPdf');
    const { bytes, fields } = await nluHealthElectionPdf({ plan: plan.value, terms: terms.value });
    const payload = new FormData();
    payload.set('file', new Blob([bytes], { type: 'application/pdf' }), 'nlu-health-insurance-election.pdf');
    payload.set('name', `Next Level Up health insurance election · ${plan.value}`);
    payload.set('agencyId', agencyId);
    payload.set('documentType', 'administrative');
    payload.set('documentActionType', 'signature');
    payload.set('fieldDefinitions', JSON.stringify(fields));
    const { data } = await api.post('/document-templates/upload', payload);
    if (agencyId !== props.agencyId) return;
    emit('created', data);
    add(data.id);
    message.value = 'Form created and selected. Review your packet, then save onboarding settings.';
    plan.value = ''; terms.value = '';
  } catch (e) { if (agencyId === props.agencyId) error.value = e.response?.data?.error?.message || e.message || 'Could not create the election form.'; }
  finally { creating.value = false; }
}
</script>

<style scoped>
.standards,.packet,.picker{display:grid;gap:12px}.standards{padding:22px;border:1px solid #d7e5df;border-radius:14px;background:#fff;color:#183c31}.standards h3,.standards h4,.standards p{margin:0}.standards p,small{color:#526d62;font-size:.875rem;line-height:1.5}.packet{padding:16px;background:#f0f6f3;border-radius:10px}.packet-heading,li{display:flex;align-items:center;justify-content:space-between;gap:12px}ul{margin:0;padding:0;list-style:none}li{padding:9px 0;border-bottom:1px solid #d7e5df}small{display:block}.picker{padding:14px 0}fieldset{border:1px solid #d7e5df;border-radius:8px;margin:0;padding:12px;min-width:0}label{display:grid;gap:7px}.choice{display:flex;align-items:center;padding:7px 0}input:not([type=checkbox]),textarea{width:100%;box-sizing:border-box;border:1px solid #b7cdc3;border-radius:7px;padding:9px;font:inherit}button{justify-self:start;padding:7px 12px;border:1px solid #adc9bd;border-radius:7px;background:#fff;color:#17553f;font:inherit;cursor:pointer}summary{cursor:pointer;font-weight:600}
.packet-document{min-width:0;flex:1}.packet-document :deep(.setup-document-preview){margin:6px 0}
</style>
