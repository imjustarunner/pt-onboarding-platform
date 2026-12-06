<template>
 <section id="nlu-learning-start" class="nlu-tutoring-overview nlu-wrap nlu-section" aria-labelledby="nlu-tutoring-start-title">
  <div><p class="nlu-eyebrow">Tutoring, step by step</p><h2 id="nlu-tutoring-start-title">Know what to expect before you enroll</h2>
   <ol><li><strong>Tell us about your learner.</strong> Share their grade, goals, and times that work for your family.</li><li><strong>Choose a tutor or ask us to help.</strong> Your team reviews fit and confirms availability with you.</li><li><strong>Confirm the plan and price.</strong> Review the rate and schedule before booking your first session.</li></ol>
   <p>You can start with a short interest form or complete enrollment. Enrollment alone does not book or charge for a session.</p>
   <router-link class="nlu-button nlu-outline" to="/join/nlu/learning?program=tutoring">Choose how to start →</router-link>
  </div>
  <div class="nlu-pricing"><h3>Tutoring prices &amp; availability</h3>
   <p v-if="loading" role="status">Checking the published tutoring fee schedule…</p>
   <dl v-else-if="fees.length"><div v-for="fee in fees" :key="fee.format"><dt>{{fee.label}}</dt><dd>{{fee.price}} <span>per hour</span></dd></div></dl>
   <p v-else>Ask our team for the current tutoring rate. We will confirm your price before you book.</p>
   <p>Rates depend on your tutor and format. The published fee schedule is shown here when available; your team confirms your specific quote and any package discount.</p>
   <router-link class="nlu-button" to="/p/nlu/providers?service=tutoring&amp;program=tutoring">See tutors &amp; availability →</router-link>
   <button v-if="failed" class="nlu-button nlu-outline" type="button" @click="load">Retry fee schedule</button>
  </div>
 </section>
</template>
<script setup>
import {computed,onMounted,onBeforeUnmount,ref} from 'vue';
import api from '../../services/api';
const catalog=ref(null),loading=ref(true),failed=ref(false);let generation=0;
const formats=[['virtual','Virtual'],['in-person','In person'],['small-group','Small group']];
const money=c=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:c%100?2:0}).format(c/100);
const fees=computed(()=>formats.flatMap(([format,label])=>{
 const tierFees=(catalog.value?.tiers||[]).map(t=>t.fees?.[format]);
 const rateFees=(catalog.value?.rates||[]).filter(r=>r.service==='tutoring'&&r.format===format).map(r=>r.hourlyRateCents);
 const values=[...tierFees,...rateFees].filter(n=>Number.isSafeInteger(n)&&n>=0);
 if(!values.length)return [];
 const min=Math.min(...values),max=Math.max(...values);
 return [{format,label,price:min===max?money(min):`${money(min)}–${money(max)}`}];
}));
async function load(){const request=++generation;loading.value=true;failed.value=false;try{const{data}=await api.get('/public/agency-services/nlu/learning-catalog',{skipAuthRedirect:true,skipGlobalLoading:true,timeout:10000});if(request===generation)catalog.value=data?.catalog||null;}catch{if(request===generation)failed.value=true;}finally{if(request===generation)loading.value=false;}}
onMounted(load);onBeforeUnmount(()=>{generation++;});
</script>
<style scoped>
.nlu-tutoring-overview{display:grid;grid-template-columns:1.2fr 1fr;gap:32px;scroll-margin-top:24px}.nlu-tutoring-overview h2{font-size:30px}.nlu-tutoring-overview ol{padding-left:24px;line-height:1.7}.nlu-tutoring-overview li{margin:12px 0}.nlu-pricing{padding:24px;border:1px solid #bfdce1;background:#f1f9fa;border-radius:12px}.nlu-pricing h3{margin-top:0;color:#11385a}.nlu-pricing dl>div{display:flex;justify-content:space-between;gap:16px;padding:12px 0;border-bottom:1px solid #cee2e6}.nlu-pricing dd{margin:0;font-weight:700}.nlu-pricing dd span{font-weight:400}.nlu-pricing .nlu-button{margin:6px 6px 0 0}.nlu-pricing p{line-height:1.6}@media(max-width:700px){.nlu-tutoring-overview{grid-template-columns:1fr;gap:20px}.nlu-tutoring-overview h2{font-size:25px}.nlu-pricing{padding:18px}.nlu-pricing dl>div{flex-wrap:wrap}.nlu-pricing .nlu-button{width:100%;box-sizing:border-box}}
</style>
