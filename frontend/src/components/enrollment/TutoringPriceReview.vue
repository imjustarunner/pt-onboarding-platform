<script setup>
import {computed, onBeforeUnmount, ref, watch} from 'vue';
import {cachedLearningCatalog, loadPublicLearningCatalog, publishedTutoringFees} from '../../services/publicLearningCatalog';
const props = defineProps({agencySlug: {type: String, default: ''}, locale: {type: String, default: 'en'}});
const catalog = ref(cachedLearningCatalog(props.agencySlug)), loading = ref(!catalog.value), failed = ref(false);
const spanish = computed(() => props.locale.startsWith('es'));
const fees = computed(() => publishedTutoringFees(catalog.value, spanish.value ? 'es-US' : 'en-US'));
const labels = computed(() => spanish.value ? {'virtual':'Virtual', 'in-person':'Presencial', 'small-group':'Grupo pequeño'} : {'virtual':'Virtual', 'in-person':'In person', 'small-group':'Small group'});
let generation = 0;
async function load() {
  const request = ++generation;
  catalog.value = cachedLearningCatalog(props.agencySlug); loading.value = !catalog.value; failed.value = false;
  try { const result = await loadPublicLearningCatalog(props.agencySlug); if (request === generation) catalog.value = result; }
  catch { if (request === generation) failed.value = true; }
  finally { if (request === generation) loading.value = false; }
}
watch(() => props.agencySlug, load, {immediate: true});
onBeforeUnmount(() => { generation++; });
</script>
<template>
  <aside class="tutoring-price-review" aria-live="polite">
    <h3>{{spanish ? 'Precios antes de reservar' : 'Prices before booking'}}</h3>
    <p v-if="loading" role="status">{{spanish ? 'Consultando las tarifas publicadas…' : 'Checking the published tutoring fee schedule…'}}</p>
    <dl v-else-if="fees.length"><div v-for="fee in fees" :key="fee.format"><dt>{{labels[fee.format]}}</dt><dd>{{fee.price}} {{spanish ? 'por hora' : 'per hour'}}</dd></div></dl>
    <p v-else>{{spanish ? 'Su equipo confirmará la tarifa actual con usted.' : 'Your team will confirm the current rate with you.'}}</p>
    <p>{{spanish ? 'Estas son tarifas publicadas, no una cotización personal. Su equipo confirmará el tutor, la duración, el precio exacto y cualquier paquete con usted antes de reservar. Firmar este acuerdo no reserva sesiones ni autoriza cargos.' : 'These are published rates, not a personal quote. Your team will confirm the tutor, session length, exact price, and any package with you before booking. Signing this agreement does not book sessions or authorize charges.'}}</p>
    <button v-if="failed" type="button" @click="load">{{spanish ? 'Reintentar tarifas' : 'Retry fee schedule'}}</button>
  </aside>
</template>
<style scoped>
.tutoring-price-review{padding:16px;border:1px solid #b4cdd3;background:#f1f9fa;border-radius:10px;margin:12px 0;font-size:16px;line-height:1.65;color:#23473b}h3{font-size:18px;margin:0 0 8px}dl>div{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px 20px}dd{margin:0;font-weight:650}p{margin:8px 0}button{font:inherit;padding:8px 12px;border-radius:6px;border:1px solid #23473b;background:white;color:#23473b}
</style>
