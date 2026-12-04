<template><dialog ref="dialog" class="pl-learning source-dialog" :aria-labelledby="headingId" @close="$emit('close')" @click="backdrop"><header><div><p class="pl-kicker">ORIGINAL SOURCE MATERIAL</p><h2 :id="headingId">{{ section?.title || 'Course resources' }}</h2></div><button class="pl-btn" autofocus @click="dialog.close()"><Icon name="close"/>Close</button></header><div class="source-dialog-body" v-html="safeHtml" @click="linkClick"/></dialog></template>
<script setup>
import {computed,ref,watch,nextTick,useId} from 'vue';
import DOMPurify from 'dompurify';
import Icon from './LearningIcon.vue';
const props=defineProps({section:Object,open:Boolean});
const emit=defineEmits(['close','source']);
const dialog=ref(null),headingId=`source-title-${useId()}`;
const safeHtml=computed(()=>DOMPurify.sanitize(props.section?.body_html||'',{USE_PROFILES:{html:true}}));
watch(()=>props.open,async value=>{await nextTick();if(value&&!dialog.value?.open)dialog.value?.showModal();else if(!value&&dialog.value?.open)dialog.value.close();},{immediate:true});
function backdrop(event){if(event.target===dialog.value){const r=dialog.value.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.value.close();}}
function linkClick(event){const a=event.target.closest('a');if(!a)return;const href=a.getAttribute('href');if(href?.startsWith('#')){event.preventDefault();emit('source',href.slice(1));}else{a.target='_blank';a.rel='noopener noreferrer';}}
</script>
<style scoped>
.source-dialog{border:1px solid var(--pl-line);padding:0;border-radius:13px;background:var(--pl-card);color:var(--pl-ink);width:min(820px,calc(100vw - 30px));max-height:85dvh;box-shadow:0 25px 100px #132a2540}.source-dialog::backdrop{background:#14291f88;backdrop-filter:blur(3px)}.source-dialog header{display:flex;justify-content:space-between;align-items:start;gap:20px;padding:23px 28px;border-bottom:1px solid var(--pl-line);background:var(--pl-card);position:sticky;top:0;z-index:1}.source-dialog h2{font-size:21px;line-height:1.4;margin:0;font-weight:500}.source-dialog .pl-kicker{font-size:9px;margin-bottom:6px}.source-dialog button{font-size:11px;min-height:38px;padding:8px 12px}.source-dialog button .pl-icon{width:14px;height:14px}.source-dialog-body{padding:24px 30px 32px;font-size:14px;line-height:1.95;overflow-wrap:anywhere}.source-dialog-body :deep(p){margin:0 0 18px}.source-dialog-body :deep(li){margin:9px 0}.source-dialog-body :deep(a){color:var(--pl-link);text-decoration:underline}.source-dialog-body :deep(h2),.source-dialog-body :deep(h3){font:600 18px 'Plotline Inter',sans-serif;line-height:1.6}.source-dialog-body :deep(table){display:block;max-width:100%;overflow:auto;border-collapse:collapse}.source-dialog-body :deep(td),.source-dialog-body :deep(th){border:1px solid var(--pl-line);padding:10px}.source-dialog-body :deep(img){max-width:100%;height:auto}@media(max-width:600px){.source-dialog header{padding:18px;gap:12px}.source-dialog h2{font-size:18px}.source-dialog-body{padding:20px}.source-dialog button{padding:8px}.source-dialog button .pl-icon{display:none}}
</style>
