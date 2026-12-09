<template>
  <button v-if="!autoOpen" type="button" class="agreement-open" @click="show">{{ evidenceId ? 'Preview signed attachment' : 'Preview agreement' }}</button>
  <dialog ref="dialog" class="agreement-preview" :aria-label="title + ' preview'" @close="closed">
    <header><h2>{{ title }}</h2><button type="button" @click="dialog.close()">Close</button></header>
    <p v-if="loading" role="status">Opening the assigned agreement…</p>
    <p v-else-if="error" role="alert">{{ error }} <button type="button" @click="load">Retry</button></p>
    <template v-else-if="terms || pdf">
      <p>{{ copyLabel }} · Read-only staff preview</p>
      <article v-if="terms" class="agreement-terms" aria-label="Agreement terms" v-html="terms"></article>
      <template v-else>
        <a :href="pdf" target="_blank" rel="noopener">Open full PDF</a>
        <PDFPreview :pdf-url="pdf" :aria-label="title" />
      </template>
    </template>
  </dialog>
</template>
<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, defineAsyncComponent } from 'vue';
import DOMPurify from 'dompurify';
import api from '../../services/api';
const PDFPreview = defineAsyncComponent(() => import('../documents/PDFPreview.vue'));
const props = defineProps({ userId: [Number,String], agencyId: [Number,String], taskId: [Number,String], evidenceId: [Number,String], title: {type:String,default:'Employment agreement'}, autoOpen:Boolean });
const emit = defineEmits(['close']);
const dialog=ref(null), loading=ref(false), error=ref(''), pdf=ref(''), terms=ref(''), copy=ref('');
const copyLabel=computed(() => ({ attachment:'Recorded signed attachment', signed:'Saved signed PDF', issued:'Agreement as issued', 'issued-original':'Original issued terms' }[copy.value] || 'Retained agreement'));
let controller, version=0;
function clear() {
  version++; controller?.abort(); loading.value=false; terms.value=''; copy.value=''; error.value='';
  if (pdf.value) URL.revokeObjectURL(pdf.value);
  pdf.value='';
}
function closed() { clear(); emit('close'); }
function show() {
  if (!dialog.value.open) dialog.value.showModal();
  load();
}
async function load() {
  clear();
  const request=version;
  controller=new AbortController(); loading.value=true;
  try {
    const resource = props.evidenceId ? '/agreement-evidence/' + props.evidenceId : '/hire-artifacts/agreement/' + props.taskId;
    const { data, headers }=await api.get('/hiring/candidates/' + props.userId + resource, {
      params:{agencyId:props.agencyId},responseType:'blob',signal:controller.signal,timeout:30000,skipGlobalLoading:true
    });
    if (request !== version) return;
    if (data.type.split(';')[0] === 'application/pdf') {
      copy.value=props.evidenceId ? 'attachment' : headers?.['x-hire-agreement-copy'];
      pdf.value=URL.createObjectURL(data);
    } else {
      const source=JSON.parse(await data.text());
      if (request !== version) return;
      if (typeof source.html !== 'string' || !source.html.trim()) throw Error('Missing terms');
      const body=DOMPurify.sanitize(source.html, {
        RETURN_DOM:true,
        ALLOWED_TAGS:['article','section','header','footer','main','div','span','p','h1','h2','h3','h4','h5','h6','b','strong','em','i','u','s','sup','sub','ul','ol','li','dl','dt','dd','table','caption','thead','tbody','tfoot','tr','td','th','br','hr','pre','blockquote','a','img'],
        ALLOWED_ATTR:['rowspan','colspan','start','value','dir','lang','alt','src'],ALLOW_DATA_ATTR:false,
        ALLOWED_URI_REGEXP:/^data:image\/(?:png|jpeg|webp|gif);base64,/i
      });
      for (const image of body.querySelectorAll('img')) {
        if (!/^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(image.getAttribute('src') || '')) image.replaceWith(image.alt || '[External image]');
      }
      if (!body.textContent.trim() && !body.querySelector('img')) throw Error('Empty agreement');
      copy.value=source.copy; terms.value=body.innerHTML;
    }
  } catch(e) {
    if (request !== version) return;
    const status=e.response?.status;
    let detail=e.response?.data?.error?.message;
    if (!detail && e.response?.data?.text) {
      try { detail=JSON.parse(await e.response.data.text()).error?.message; } catch { /* non-JSON response */ }
    }
    if (request === version) error.value=detail || (status===403 ? 'Your account does not have access to this agreement in this company.' : 'The assigned agreement could not be opened. Retry or ask People Operations to check its retained copy.');
  } finally { if (request===version) loading.value=false; }
}
watch(() => [props.agencyId,props.userId,props.taskId,props.evidenceId], () => { clear(); if (dialog.value?.open) dialog.value.close(); }, {flush:'sync'});
onMounted(() => { if (props.autoOpen) show(); });
onBeforeUnmount(clear);
</script>
<style scoped>
.agreement-open { font:inherit; cursor:pointer; padding:.3rem .65rem; border:1px solid #75998a; background:white; color:#17523e; border-radius:.35rem; }
.agreement-preview { color:#1e332b; background:white; width:min(58rem,94vw); max-height:88dvh; padding:1.2rem; border:1px solid #8fa699; border-radius:.65rem; box-sizing:border-box; overflow:auto; }
.agreement-preview::backdrop { background:#16271f80; }
header { display:flex; justify-content:space-between; align-items:baseline; gap:1rem; } h2 { margin:0; overflow-wrap:anywhere; }
.agreement-terms { margin:1rem auto; max-width:78ch; line-height:1.55; overflow-wrap:anywhere; overflow-x:auto; }
.agreement-terms :deep(img) { max-width:100%; height:auto; }
.agreement-terms :deep(table) { width:100%; border-collapse:collapse; } .agreement-terms :deep(td),.agreement-terms :deep(th) { padding:.4rem; border:1px solid #d0d9d4; }
</style>
