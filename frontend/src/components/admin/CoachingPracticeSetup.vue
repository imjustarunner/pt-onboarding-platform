<template>
  <section class="practice-setup" aria-labelledby="practice-setup-title">
    <h2 id="practice-setup-title">Set up your agency</h2>
    <p>Use your own signed-in account to manage your practice. Clinical, learning, and coaching clients have separate service categories and information.</p>
    <p v-if="loading" role="status">Checking your practice configuration…</p>
    <p v-else-if="error" role="alert">{{ error }} <button type="button" @click="load">Try again</button></p>
    <template v-else-if="setup">
      <p><strong>Enabled client categories:</strong> {{ setup.serviceCategories.join(' · ') || 'Choose service categories in Settings.' }}</p>
      <section id="consultation-requests">
        <h3>Consultation requests</h3>
        <p v-if="!setup.inquiries?.length">No completed coaching inquiries yet.</p>
        <p v-else>Latest {{ setup.inquiries.length }} requests. Contact the person to confirm a time; these are appointment preferences.</p>
        <details v-for="inquiry in setup.inquiries || []" :key="inquiry.id" class="inquiry">
          <summary>{{ inquiry.name }} · Request #{{ inquiry.id }}</summary>
          <p>{{ inquiry.email }}<span v-if="inquiry.phone"> · {{ inquiry.phone }}</span></p>
          <p><strong>Format:</strong> {{ inquiry.format || 'Discuss together' }}</p>
          <p><strong>Preferred times:</strong> {{ inquiry.availability || 'Discuss together' }}</p>
          <p><strong>Goals:</strong> {{ inquiry.goals || 'Discuss together' }}</p>
          <p v-if="inquiry.package"><strong>Package interest:</strong> {{ inquiry.package }}</p>
        </details>
      </section>
      <ol>
        <li><h3>Business details and your account</h3><p>Complete the details below, then review your agreements and payout setup. Your agency access does not change your role at another employer.</p></li>
        <li><h3>Publish consultation availability</h3><p>{{ setup.availability.configured ? 'Coaching intake hours are configured. Check the public page for actual openings.' : 'Add coaching intake hours, select the clients you accept, and publish the times you want to offer.' }} Visitors can send preferred times while you arrange your schedule.</p><router-link :to="`/${slug}/dashboard?tab=my&my=availability`">My availability</router-link> · <router-link :to="`/${slug}/admin/public-services`">Public booking settings</router-link></li>
        <li><h3>Review coaching intake and agreements</h3><p>{{ setup.inquiry.configured ? 'Consultation request form configured.' : 'A consultation request form needs configuration.' }} {{ setup.enrollment.configured ? `${setup.enrollment.agreementCount} active coaching agreements are attached to enrollment.` : 'Enrollment needs active coaching agreements.' }} Review your goals and life-coaching questions before sharing the form.</p><a v-if="setup.inquiry.path" :href="setup.inquiry.path" target="_blank" rel="noopener">Preview request form</a> · <a v-if="setup.enrollment.path" :href="setup.enrollment.path" target="_blank" rel="noopener">Preview coaching enrollment</a> · <router-link :to="`/${slug}/admin/documents`">Document templates</router-link></li>
        <li><h3>Set fees and packages</h3><p>Confirm your hourly rates, session counts, package prices, and cancellation terms before accepting a paid booking.</p><router-link :to="`/${slug}/admin/package-catalog`">Coaching packages</router-link> · <router-link :to="`/${slug}/dashboard?tab=my&my=account`">My rates</router-link></li>
        <li><h3>Connect practice email</h3><p>{{ setup.sender.configured ? `${setup.sender.address} is configured. A delivery test is still required.` : 'Your practice sender is not configured yet. Your Workspace administrator must connect and verify the address first.' }}</p><p>For Kimi: verify kimicain.com in Google Workspace, set up support@kimicain.com, authorize that address on the app’s sending mailbox, then select it in this agency’s Email settings. Adding a reply-to address alone does not authorize sending.</p><router-link :to="`/${slug}/admin/settings?category=system&item=email-settings`">Email settings</router-link></li>
        <li><h3>Test the complete experience</h3><p>Use a unique address such as kimi-consultation-01@example.com. App-generated test mail for example.com is redirected to {{ setup.testInbox }}; inspect its original-recipient subject label. Complete a request, enrollment, each signature, and the matching client portal. Login/security-code verification still uses the normal sign-in flow. Unscheduled inquiries receive an on-screen confirmation and appear in Consultation requests above.</p><a :href="`/p/${slug}/consultation`" target="_blank" rel="noopener">Open consultation page</a> · <router-link :to="`/${slug}/admin/clients`">Clinical, Learning &amp; Coaching clients</router-link> · <router-link :to="`/${slug}/admin/availability-intake`">Scheduled requests and enrollments</router-link></li>
      </ol>
      <p class="setup-note">Configuration checks do not confirm mail delivery, current calendar openings, or completion of your signed-in tests.</p>
      <button type="button" @click="load">Refresh configuration checks</button>
    </template>
  </section>
</template>
<script setup>
import { ref, watch } from 'vue';
import api from '../../services/api';
const props = defineProps({agencyId:{type:Number,required:true},slug:{type:String,required:true}});
const setup=ref(null),loading=ref(false),error=ref('');
let version=0;
async function load(){
  const request=++version;setup.value=null;error.value='';loading.value=true;
  try{const {data}=await api.get(`/agencies/${props.agencyId}/coaching-setup`,{skipGlobalLoading:true});if(request===version)setup.value=data;}
  catch(e){if(request===version)error.value=e.response?.data?.error?.message||'Unable to check practice configuration.';}
  finally{if(request===version)loading.value=false;}
}
watch(()=>[props.agencyId,props.slug],load,{immediate:true});
</script>
<style scoped>
.practice-setup{border:1px solid #cbd3bd;border-radius:16px;padding:24px;margin-top:24px;background:var(--bg-primary,#fff)}h2{margin-top:0}h3{font-size:1.08rem;margin:0 0 8px}ol{padding-left:24px}li{padding:16px 8px;border-bottom:1px solid #dce4d7}p{line-height:1.6}a{color:var(--primary,#4e624b);text-underline-offset:3px}button{margin-top:8px;border:1px solid #4e624b;border-radius:6px;padding:10px;background:transparent;color:inherit;cursor:pointer}.setup-note{font-size:.9rem;color:var(--text-secondary,#55634f)}
</style>
