<script setup>
import {AURICWELL_MARK_URL} from '../../constants/auricwellBrand';
defineProps({disabled:Boolean});
</script>
<template><button type="button" class="clinical-recorder-button" :disabled="disabled" aria-label="Open AuricWell session recorder"><img :src="AURICWELL_MARK_URL" alt="" /><span><small>AuricWell</small><strong>Session Recorder</strong></span><span aria-hidden="true">›</span></button></template>
<style scoped>.clinical-recorder-button{display:inline-flex;align-items:center;gap:12px;border:0;border-radius:999px;background:linear-gradient(140deg,#085dcc,#001946);color:white;padding:9px 17px;font:inherit;cursor:pointer;max-width:100%;min-height:48px;text-align:left}.clinical-recorder-button img{width:34px;height:34px}.clinical-recorder-button span{display:grid}.clinical-recorder-button small{font-size:11px}.clinical-recorder-button strong{font-size:15px}.clinical-recorder-button span:last-child{color:#f2c63c;font-size:28px}.clinical-recorder-button:disabled{opacity:.5;cursor:default}</style>
