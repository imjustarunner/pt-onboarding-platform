<template>
  <details class="followup-settings" @toggle="handleToggle">
    <summary>Internal onboarding &amp; orientation setup</summary>
    <p>Choose who reviews submitted hire packages and who meets with new employees. Checklist edits apply to future orientation assignments.</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="message" role="status">{{ message }}</p>
    <p v-if="loading" role="status">Loading company settings…</p>
    <p v-else-if="data && !data.canConfigure">A company administrator can update assignments and the checklist.</p>
    <form v-else-if="data" @submit.prevent="save">
      <label>Internal onboarding reviewer
        <select v-model.number="data.reviewerId" required>
          <option :value="null" disabled>Select reviewer</option>
          <option v-for="person in data.reviewers" :key="person.id" :value="person.id">{{ person.name }}</option>
        </select>
      </label>
      <label>Orientation host
        <select v-model.number="data.orientationId" required>
          <option :value="null" disabled>Select Clinical Practice Assistant</option>
          <option v-for="person in data.hosts" :key="person.id" :value="person.id">{{ person.name }}</option>
        </select>
      </label>
      <label>Hiring monitoring group
        <input v-model.trim="data.monitorEmail" type="email" maxlength="254" placeholder="monitor@yourcompany.example" />
        <small>Use an existing email-enabled group on your People Operations sender’s domain. Plotline blind-copies this group on internal hiring receipts.</small>
      </label>
      <fieldset>
        <legend>Orientation checklist</legend>
        <div v-for="(item, index) in data.checklist" :key="index" class="checklist-item">
          <input v-model.trim="item.label" type="text" :aria-label="`Checklist item ${index + 1}`" required maxlength="180" />
          <label class="school"><input v-model="item.schoolOnly" type="checkbox" /> School assignments only</label>
          <button type="button" :aria-label="`Remove item ${index + 1}`" @click="data.checklist.splice(index, 1)">Remove</button>
        </div>
        <button type="button" :disabled="data.checklist.length >= 30" @click="data.checklist.push({ label: '', schoolOnly: false })">Add checklist item</button>
      </fieldset>
      <button class="primary" type="submit" :disabled="saving">{{ saving ? 'Saving…' : 'Save assignments and checklist' }}</button>
    </form>
    <button v-else type="button" @click="load">Reload settings</button>
  </details>
</template>

<script setup>
import { ref, watch } from 'vue';
import api from '../../services/api';
const props = defineProps({ agencyId: { type: [Number, String], required: true } });
const data = ref(null), opened = ref(false), error = ref(''), message = ref('');
const loading = ref(false), saving = ref(false);
let request = 0;
const endpoint = '/hiring/followup-settings';

function handleToggle(event) {
  opened.value = event.target.open;
  if (opened.value && !data.value && !loading.value) load();
}

async function load() {
  const id = ++request;
  loading.value = true;
  error.value = '';
  try {
    const result = await api.get(endpoint, { params: { agencyId: props.agencyId } });
    if (id === request) data.value = result.data;
  } catch (e) {
    if (id === request) error.value = e.response?.data?.error?.message || 'Could not load company settings.';
  } finally {
    if (id === request) loading.value = false;
  }
}

async function save() {
  const id = request;
  saving.value = true;
  error.value = '';
  message.value = '';
  try {
    const { reviewerId, orientationId, checklist, monitorEmail } = data.value;
    const result = await api.put(endpoint, { reviewerId, orientationId, checklist, monitorEmail }, { params: { agencyId: props.agencyId } });
    if (id === request) {
      data.value = { ...data.value, ...result.data };
      message.value = 'Assignments and orientation checklist saved.';
    }
  } catch (e) {
    if (id === request) error.value = e.response?.data?.error?.message || 'Could not save company settings.';
  } finally {
    if (id === request) saving.value = false;
  }
}

watch(() => props.agencyId, () => {
  request++;
  data.value = null;
  saving.value = false;
  message.value = '';
  if (opened.value) load();
});
</script>

<style scoped>
.followup-settings { padding: 20px; margin: 18px 0; background: #f6faf7; border: 1px solid #d9e6dd; border-radius: 12px; }
summary { font-weight: 700; cursor: pointer; }
form { display: grid; gap: 16px; max-width: 850px; }
form > label { display: grid; gap: 6px; }
select, input[type=text], input[type=email], button { font: inherit; padding: 9px 11px; border: 1px solid #c2d3c8; border-radius: 7px; background: white; color: #1d3d34; }
fieldset { min-width: 0; padding: 12px; border: 1px solid #d9e6dd; border-radius: 8px; }
.checklist-item { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 10px; }
.checklist-item input[type=text] { flex: 1; min-width: 160px; }
.school { display: flex; align-items: center; gap: 6px; }
.primary { justify-self: start; background: #164b39; color: white; }
</style>
