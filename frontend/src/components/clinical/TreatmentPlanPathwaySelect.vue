<template>
  <fieldset class="plan-pathways" :disabled="disabled || loading || !!error">
    <legend>Treatment plan template</legend>
    <div role="group" aria-label="Treatment plan type">
      <button v-for="pathway in pathways" :key="pathway.id" type="button"
        :aria-pressed="selected.id === pathway.id" :class="{ selected: selected.id === pathway.id }"
        @click="$emit('update:modelValue', pathway.id)">{{ pathway.label }}</button>
    </div>
    <p>The template sets the plan’s writing format. Select the session’s service code in the note’s Encounter details.</p>
    <p v-if="selected.id === 'tpt_plan'">Maintain the learning plan in the client’s Learning record and share it with the family from there. <router-link v-if="learningPlanLocation" :to="learningPlanLocation">Open learning plan</router-link></p>
    <p v-if="error" role="alert">{{ error }}</p>
  </fieldset>
</template>
<script setup>
import { computed, ref, watch } from 'vue';
import api from '../../services/api.js';
import { useRoute } from 'vue-router';
import { treatmentPlanPathways, treatmentPlanPathway } from '../../utils/treatmentPlanPathway.js';
const props = defineProps({ modelValue: String, sourceToolId: String, agencyId: [Number,String], credentialTier: String, clientId: [Number,String], disabled: Boolean });
const emit = defineEmits(['update:modelValue']);
const route=useRoute();
const learningPlanLocation=computed(()=>props.clientId ? {path:`${route?.params?.organizationSlug ? '/'+route.params.organizationSlug : ''}/admin/clients/${props.clientId}`,query:{tab:'learning-plans',agencyId:String(props.agencyId)}} : null);
const organizationSlug = ref('');
const pathways = computed(() => treatmentPlanPathways({ organizationSlug: organizationSlug.value, credentialTier: tier.value }));
const tier = ref(props.credentialTier || ''), loading = ref(false), error = ref('');
const selected = computed(() => treatmentPlanPathway({ selected: props.modelValue, sourceToolId: props.sourceToolId || '', credentialTier: tier.value, organizationSlug: organizationSlug.value }));
let generation = 0;
watch(() => [props.agencyId, props.credentialTier], async () => {
  const own = ++generation;
  tier.value = props.credentialTier || ''; organizationSlug.value = ''; error.value = '';
  if (props.agencyId) {
    loading.value = true;
    try {
      const { data } = await api.get('/clinical-notes/context', { params: { agencyId: Number(props.agencyId) }, skipGlobalLoading: true });
      if (own !== generation) return;
      tier.value = data?.derivedTier || props.credentialTier || 'unknown';
      organizationSlug.value = data?.organizationSlug || '';
    } catch {
      if (own === generation) error.value = 'Provider plan defaults could not be loaded. Confirm the appropriate plan type before continuing.';
    } finally { if (own === generation) loading.value = false; }
  }
  if (own === generation && !error.value) emit('update:modelValue', selected.value.id);
}, { immediate: true });
watch(selected, pathway => { if (!loading.value && !error.value && pathway.id !== props.modelValue) emit('update:modelValue', pathway.id); });
</script>
<style scoped>
.plan-pathways { border: 0; padding: 12px 0; margin: 0; }
.plan-pathways legend { font-weight: 700; }
.plan-pathways div { display: flex; gap: 8px; flex-wrap: wrap; }
.plan-pathways button { padding: 10px 16px; border: 2px solid #cbd5e1; border-radius: 9px; background: white; color: #173e63; cursor: pointer; font: inherit; }
.plan-pathways button.selected { border-color: #174e84; background: #174e84; color: white; font-weight: 700; }
.plan-pathways button[disabled] { opacity: .5; cursor: default; }
.plan-pathways p { margin: 8px 0 0; }
</style>
