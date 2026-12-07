<script setup>
import { ref } from 'vue';
import api from '../../services/api';
import { useFamilyLocale } from '../../composables/useFamilyLocale';
const props = defineProps({ clientId:[Number,String], agencyId:[Number,String], enabled:Boolean });
const emit = defineEmits(['updated']);
const { locale } = useFamilyLocale();
const busy = ref(false), error = ref(false);
async function change(event) {
  const enabled = event.target.checked;
  event.target.checked = props.enabled;
  const {clientId,agencyId} = props;
  busy.value = true;
  error.value = false;
  try {
    const {data} = await api.put(`/guardian-portal/clients/${clientId}/notification-setup/sms-failure-email`, {agencyId,enabled,locale:locale.value});
    if (clientId === props.clientId && agencyId === props.agencyId) emit('updated',data.enabled);
  } catch { error.value = true; }
  finally { busy.value = false; }
}
</script>
<template>
  <label><input type="checkbox" :checked="enabled" :disabled="busy" @change="change">
    {{ locale === 'es' ? 'Avisarme por correo si un mensaje de texto de esta organización no se puede entregar.' : 'Email me if a text from this organization cannot be delivered.' }}
  </label>
  <p v-if="error" role="alert">{{ locale === 'es' ? 'No se pudo guardar su preferencia.' : 'Your email preference could not be saved.' }}</p>
</template>
