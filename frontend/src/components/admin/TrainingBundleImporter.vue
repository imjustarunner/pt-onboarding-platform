<template>
  <section class="training-bundle" aria-labelledby="training-bundle-heading">
    <h3 id="training-bundle-heading">Training ZIP</h3>
    <label>
      Choose a ZIP with one or more course editions (up to 28 MiB)
      <input type="file" accept=".zip,application/zip" :disabled="!!busy" @change="chooseFile" />
    </label>
    <p v-if="error" class="pl-alert" role="alert">{{ error }}</p>
    <p v-if="busy" role="status">{{ busy === 'inspect' ? 'Validating course editions…' : 'Staging selected editions…' }}</p>
    <template v-if="rows.length">
      <div class="bundle-actions">
        <button type="button" class="pl-btn" :disabled="!!busy" @click="inspect">Revalidate ZIP</button>
        <button type="button" class="pl-btn pl-btn-primary" :disabled="!!busy || !selectedRows.length" @click="stage">
          Stage selected ({{ selectedRows.length }})
        </button>
      </div>
      <ul class="bundle-editions" aria-label="ZIP course editions">
        <li v-for="row in rows" :key="row.path">
          <div>
            <strong>{{ row.summary?.title || row.title || row.path }}</strong>
            <p>{{ row.company?.name || row.target || 'Organization unresolved' }}<template v-if="row.company"> · {{ row.company.slug }} · ID {{ row.company.id }}</template><template v-if="row.version"> · v{{ row.version }}</template></p>
            <p v-if="row.error" class="bundle-error">{{ row.error }}</p>
            <p v-else-if="row.status === 'draft'">Staged for review</p>
            <p v-else-if="row.status === 'published'">Matching edition already published</p>
            <p v-else-if="row.canStage">Validated<template v-if="row.assetCount"> · {{ row.assetCount }} media files</template></p>
            <label v-if="row.matches?.length > 1 && !row.id" class="bundle-company">
              Organization for {{ row.title || row.path }}
              <select :value="choices[row.path] || row.company?.id || ''" :disabled="!!busy" @change="chooseCompany(row.path, $event.target.value)">
                <option value="">Select organization</option>
                <option v-for="agency in row.matches" :key="agency.id" :value="agency.id">{{ agency.name }} ({{ agency.slug }}, {{ agency.id }})</option>
              </select>
            </label>
          </div>
          <button v-if="row.id" type="button" class="pl-btn" :disabled="!!busy || reviewBusy" @click="$emit('review', row)">
            {{ row.status === 'draft' ? 'Review draft' : 'Preview edition' }}
          </button>
          <label v-else-if="row.canStage" class="bundle-select">
            <input type="checkbox" v-model="selected" :value="row.path" :disabled="!!busy" />
            Stage <span class="pl-sr-only">{{ row.title }} for {{ row.company.name }}</span>
          </label>
        </li>
      </ul>
    </template>
  </section>
</template>

<script setup>
import { computed, ref, shallowRef } from 'vue';

const props = defineProps({ http: { type: Object, required: true }, reviewBusy: Boolean });
const emit = defineEmits(['review', 'staged']);
const base = '/provider-update/document-learning/packages/bundles';
const file = shallowRef(null);
const rows = ref([]);
const choices = ref({});
const selected = ref([]);
const bundleHash = ref('');
const busy = ref('');
const error = ref('');
const selectedRows = computed(() => rows.value.filter(row => row.canStage && selected.value.includes(row.path)));

function chooseFile(event) {
  file.value = event.target.files?.[0] || null;
  event.target.value = '';
  rows.value = [];
  selected.value = [];
  choices.value = {};
  bundleHash.value = '';
  error.value = '';
  if (file.value?.size > 28 * 1024 * 1024) error.value = 'Choose a training ZIP under 28 MiB.';
  else if (file.value) inspect();
}

function chooseCompany(path, value) {
  choices.value[path] = value ? Number(value) : null;
  selected.value = selected.value.filter(selectedPath => selectedPath !== path);
  rows.value = rows.value.map(row => row.path === path ? { ...row, canStage: false, error: 'Revalidate ZIP to verify this organization.' } : row);
}

async function request(action, selections) {
  if (!file.value || busy.value) return;
  const form = new FormData();
  form.append('bundle', file.value);
  form.append('selections', JSON.stringify(selections));
  if (action === 'stage') form.append('bundleHash', bundleHash.value);
  busy.value = action;
  error.value = '';
  try {
    const { data } = await props.http.post(`${base}/${action}`, form);
    const results = data.editions;
    bundleHash.value = data.bundleHash;
    if (action === 'inspect') {
      rows.value = results;
      selected.value = results.filter(row => row.canStage).map(row => row.path);
    } else {
      const updates = new Map(results.map(row => [row.path, row]));
      rows.value = rows.value.map(row => updates.get(row.path) || row);
      if (results.some(row => row.id)) emit('staged');
    }
  } catch (err) {
    error.value = err.response?.data?.error?.message || 'The training ZIP could not be processed. Try again.';
  } finally { busy.value = ''; }
}

const inspect = () => request('inspect', Object.entries(choices.value)
  .filter(([, agencyId]) => agencyId)
  .map(([path, agencyId]) => ({ path, agencyId })));
const stage = () => request('stage', selectedRows.value.map(row => ({ path: row.path, agencyId: row.company.id })));

</script>

<style scoped>
.training-bundle { padding: 16px; margin-block: 16px; border: 1px solid var(--pl-line); border-radius: 8px; background: var(--pl-paper); }
.training-bundle h3 { margin: 0 0 8px; }
.training-bundle input[type="file"] { display: block; margin-top: 8px; max-width: 100%; }
.bundle-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.bundle-editions { list-style: none; padding: 0; margin: 12px 0 0; }
.bundle-editions li { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; border-top: 1px solid var(--pl-line); padding: 10px 0; }
.bundle-editions p { margin: 4px 0; }
.bundle-error { color: var(--pl-error); }
.bundle-company { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.bundle-company select { min-height: 40px; max-width: 100%; }
.bundle-select { display: flex; gap: 8px; align-items: center; min-height: 44px; }
</style>
