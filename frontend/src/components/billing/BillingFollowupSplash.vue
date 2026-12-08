<template><InsuranceEmailReview v-if="task" :task="task" @done="handled" /><div v-if="notice" class="billing-notice" role="status">{{notice}} <button @click="notice=''" aria-label="Dismiss billing update">×</button></div></template>
<script setup>
import {ref,onMounted,onBeforeUnmount} from 'vue';
import api from '../../services/api';
import {canPollWorkspace} from '../../composables/useSessionPolling';
import InsuranceEmailReview from './InsuranceEmailReview.vue';
const task=ref(null),notice=ref('');let disposed=false,loading=false,timer,initialTimer,after=0,noticeTimer,lastFetchedAt=0;
async function load(force=false){
  if(disposed||loading||task.value||document.visibilityState==='hidden'||document.querySelector('[aria-modal="true"]')||!canPollWorkspace())return;
  if(!force && lastFetchedAt && Date.now()-lastFetchedAt < 60000)return;
  loading=true;
  try{
    const {data}=await api.get('/family-billing/insurance-cards/review-queue',{params:{after,limit:1,dueOnly:1},skipGlobalLoading:true});
    lastFetchedAt=Date.now();
    if(disposed)return;
    task.value=(data.rows||[]).find(t=>t.reminderDue)||null;
    after=data.nextAfter||0;
  }catch{/* Manual task access remains in Billing Workspace; retry on focus. */}finally{loading=false;}
}
function onFocus(){load(false);}
function handled(result){task.value=null;after=0;lastFetchedAt=0;notice.value=result.status==='sent'?'Reviewed email sent.':result.snoozedUntil?`Your reminder is snoozed until ${new Date(result.snoozedUntil).toLocaleString()}.`:'';clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>{notice.value='';},8000);}
onMounted(()=>{initialTimer=setTimeout(()=>load(true),2500);timer=setInterval(()=>load(true),180000);window.addEventListener('focus',onFocus);});
onBeforeUnmount(()=>{disposed=true;task.value=null;clearTimeout(initialTimer);clearInterval(timer);clearTimeout(noticeTimer);window.removeEventListener('focus',onFocus);});
</script>
<style scoped>.billing-notice{position:fixed;bottom:24px;right:24px;z-index:18000;max-width:340px;background:#fff;color:#193354;box-shadow:0 4px 24px #0002;border:1px solid #cfdded;border-radius:12px;padding:16px}.billing-notice button{background:none;border:0;cursor:pointer;font-size:20px;color:inherit}</style>
