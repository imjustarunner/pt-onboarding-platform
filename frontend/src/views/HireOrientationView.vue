<template>
  <main class="orientation-workspace">
    <PlotlineSignature context="People Operations" product="PO" />
    <h1>New hire orientation</h1>
    <p v-if="loading" role="status">Loading your assignments…</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="message" role="status">{{ message }}</p>
    <div v-if="!loading && !error && !hires.length">You have no new hires assigned for orientation in this company.</div>
    <article v-for="hire in hires" :id="`hire-${hire.user_id}`" :key="hire.user_id" class="hire">
      <header>
        <div><h2>{{ hire.first_name }} {{ hire.last_name }}</h2><span>{{ hire.completed_at ? 'Completed' : 'Ready for orientation' }}</span></div>
        <a v-if="hire.work_email" :href="`mailto:${hire.work_email}`">Email employee</a>
      </header>
      <template v-if="!hire.completed_at">
        <nav aria-label="Orientation meeting">
          <RouterLink :to="`${prefix}/my-schedule`">Schedule a virtual or in-person meeting</RouterLink>
          <RouterLink :to="`${prefix}/my-meetings`">View meeting records</RouterLink>
        </nav>
        <ManualMeetingLog v-if="selectedId === hire.user_id" :agency-id="agencyId" :initial-attendee-id="hire.user_id" :initial-title="`New hire orientation · ${hire.first_name} ${hire.last_name}`" />
        <button v-else type="button" @click="selectedId = hire.user_id">Open meeting time log</button>
        <form @submit.prevent="save(hire, true)">
          <label v-if="hire.checklist.some(item => item.schoolOnly)"><input v-model="school[hire.user_id]" type="checkbox" /> This employee works in schools</label>
          <fieldset>
            <legend>Orientation checklist</legend>
            <template v-for="(item, index) in hire.checklist" :key="item.label">
              <label v-if="!item.schoolOnly || school[hire.user_id]">
                <input v-model="checks[hire.user_id]" type="checkbox" :value="index" /> {{ item.label }}
              </label>
            </template>
          </fieldset>
          <button type="button" :disabled="busy" @click="save(hire, false)">Save checklist progress</button>
          <button type="submit" :disabled="busy || !allChecked(hire)">Complete orientation</button>
        </form>
      </template>
    </article>
  </main>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import api from '../services/api';
import { useAgencyStore } from '../store/agency';
import ManualMeetingLog from '../components/meetings/ManualMeetingLog.vue';
import PlotlineSignature from '../components/plotline/PlotlineSignature.vue';

const route = useRoute(), agency = useAgencyStore();
const agencyId = computed(() => Number(route.query.agencyId || agency.currentAgency?.id));
const prefix = computed(() => route.params.organizationSlug ? `/${route.params.organizationSlug}` : '');
const hires = ref([]), checks = ref({}), school = ref({}), selectedId = ref(Number(route.query.hire));
const error = ref(''), message = ref(''), loading = ref(false), busy = ref(false);
let generation = 0;
const allChecked = hire => hire.checklist.every((item, index) =>
  (item.schoolOnly && !school.value[hire.user_id]) || checks.value[hire.user_id]?.includes(index));

async function load() {
  const current = ++generation;
  const id = agencyId.value;
  if (!id) return;
  loading.value = true;
  error.value = '';
  try {
    const { data } = await api.get('/hiring/orientations', { params: { agencyId: id } });
    if (generation !== current) return;
    hires.value = data;
    checks.value = Object.fromEntries(data.map(hire => [hire.user_id, hire.savedProgress?.checked || []]));
    school.value = Object.fromEntries(data.map(hire => [hire.user_id, hire.savedProgress?.school ?? !!hire.school_expected]));
    await nextTick();
    if (route.query.hire) document.getElementById(`hire-${Number(route.query.hire)}`)?.scrollIntoView?.({ block: 'nearest' });
  } catch (e) {
    if (generation === current) error.value = e.response?.data?.error?.message || 'Could not load assigned orientations.';
  } finally {
    if (generation === current) loading.value = false;
  }
}

async function save(hire, complete) {
  const current = generation;
  busy.value = true;
  error.value = '';
  try {
    const endpoint = `/hiring/orientations/${hire.user_id}`;
    const payload = { checked: checks.value[hire.user_id], school: !!school.value[hire.user_id] };
    const config = { params: { agencyId: agencyId.value } };
    if (complete) await api.post(`${endpoint}/complete`, payload, config);
    else await api.patch(endpoint, payload, config);
    if (current !== generation) return;
    message.value = complete ? 'Orientation completed and added to the employee lifecycle.' : 'Orientation checklist saved.';
    if (complete) await load();
  } catch (e) {
    if (current === generation) error.value = e.response?.data?.error?.message || 'Could not save orientation.';
  } finally {
    busy.value = false;
  }
}

watch(agencyId, () => { hires.value = []; message.value = ''; load(); }, { immediate: true });
</script>

<style scoped>
.orientation-workspace { max-width: 1050px; margin: auto; padding: 24px; color: #1b3e34; }
.hire { border: 1px solid #d7e5dc; border-radius: 12px; background: #f6faf7; padding: 20px; margin: 16px 0; }
header, nav { display: flex; flex-wrap: wrap; gap: 12px 18px; align-items: center; margin-bottom: 16px; }
header { justify-content: space-between; }
h2 { margin: 0 0 6px; }
fieldset { padding: 12px; border: 1px solid #d7e5dc; border-radius: 8px; }
form { margin-top: 12px; }
form label { display: block; padding: 5px 0; }
button { padding: 9px 15px; border: 1px solid #b8cbbc; border-radius: 7px; font: inherit; color: #1b3e34; background: white; }
form button { margin-top: 8px; background: #174736; color: white; }
button:disabled { opacity: .5; }
</style>
