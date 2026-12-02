<template>
  <details class="google-room-repair" @toggle="opened = $event.target.open">
    <summary>Google Meet links</summary>
    <p v-if="opened">Repair upcoming Google Meet links for this provider and practice. Visits that already have verified guest access keep their link.</p>
    <button v-if="opened" type="button" :disabled="busy" @click="repair">{{ busy ? 'Checking upcoming visits…' : 'Repair upcoming guest links' }}</button>
    <p v-if="result" role="status">{{ result }}</p>
    <ul v-if="issues.length">
      <li v-for="row in issues" :key="row.id">Appointment {{ row.id }} · {{ row.message || 'Review the previous meeting link.' }}</li>
    </ul>
    <p v-if="error" role="alert">{{ error }}</p>
  </details>
</template>

<script setup>
import { ref } from 'vue';
import api from '../../services/api';

const props = defineProps({ agencyId:{type:Number,required:true}, providerId:{type:Number,required:true} });
const emit = defineEmits(['changed']);
const opened = ref(false), busy = ref(false), result = ref(''), error = ref(''), issues = ref([]);

async function repair() {
  if (busy.value || !window.confirm('Repair upcoming Google Meet links for this provider and practice? Only scheduled Google Meet appointments are included.')) return;
  busy.value = true;
  error.value = '';
  issues.value = [];
  result.value = '';
  const agencyId = props.agencyId, providerId = props.providerId;
  let cursor = 0, changed = 0, skipped = 0;
  try {
    do {
      const { data } = await api.post('/appointments/virtual-rooms/repair-upcoming',
        { agencyId, providerId, afterId:cursor, confirmFuture:true }, { timeout:120000, skipGlobalLoading:true });
      const rows = data.results || [];
      changed += rows.filter(row => row.generated).length;
      skipped += rows.filter(row => row.skipped).length;
      issues.value.push(...rows.filter(row => row.needsReview || row.previousRoomNeedsReview));
      result.value = `${changed} new links generated. ${skipped} visits already covered. ${issues.value.length} need review.`;
      cursor = data.nextAfterId;
    } while (cursor);
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Repair paused. Run it again to check the remaining visits.';
  } finally {
    busy.value = false;
    if (changed) emit('changed');
  }
}
</script>

<style scoped>
.google-room-repair{margin:8px 0;padding:8px 12px;border:1px solid var(--border-color,#d9e3ec);border-radius:8px}
.google-room-repair summary{cursor:pointer;font-size:13px;font-weight:600}
.google-room-repair p{margin:8px 0}.google-room-repair button{padding:8px 12px;cursor:pointer}
</style>
