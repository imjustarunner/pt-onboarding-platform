<script setup>
import {computed,ref,watch,onBeforeUnmount} from 'vue';
import api from '../../services/api';
import GuardianSmsFailureEmailPreference from './GuardianSmsFailureEmailPreference.vue';
import {useFamilyLocale} from '../../composables/useFamilyLocale';
import {tenantLegalProfiles,canonicalLegalSlug} from '../../content/tenantLegalProfiles';
const props=defineProps({clientId:[Number,String],agencyId:[Number,String],clientIds:{type:Array,default:()=>[]},textControls:Boolean,hideMessages:Boolean});
const emit=defineEmits(['context','messages']);
const {ft,locale}=useFamilyLocale();
const context=ref(null),setup=ref(null),loading=ref(false),busy=ref(false),error=ref(''),textError=ref(''),notice=ref('');let sequence=0,requestKey=crypto.randomUUID();
const contact=computed(()=>{const saved=context.value?.contact||{},published=tenantLegalProfiles[canonicalLegalSlug(saved.slug)]||{};return {name:published.name||saved.name,phone:saved.phone||published.phone,email:saved.email||published.email,slug:canonicalLegalSlug(saved.slug),reminderNumber:saved.reminderNumber,providerNumber:saved.providerNumber,fax:saved.fax,extensions:saved.extensions||[{number:'0',label:'Main line'},{number:'1',label:'Support'},{number:'2',label:'Billing'}]};});
const phoneLink=computed(()=>phoneHref(contact.value.phone));
const emailLink=computed(()=>`mailto:${contact.value.email}`);
const disclosureId=computed(()=>`agency-text-disclosure-${props.agencyId}`);
const spanish=computed(()=>locale.value==='es');
const active=computed(()=>setup.value?.smsStatus==='enrolled');
const status=purpose=>setup.value?.programStatuses?.[purpose] || (active.value?'enrolled':setup.value?.smsStatus);
const phoneHref=phone=>`tel:${String(phone||'').replace(/[^+0-9]/g,'')}`;
const smsHref=(phone,body='')=>`sms:${String(phone||'').replace(/[^+0-9]/g,'')}${body?'?body='+body:''}`;
async function loadText(own){
 if(!props.textControls)return;
 try{
  const ids=props.clientIds.length?props.clientIds:[props.clientId];
  const rows=await Promise.all(ids.map(id=>api.get(`/guardian-portal/clients/${id}/notification-setup`,{params:{agencyId:props.agencyId},skipGlobalLoading:true}).then(r=>r.data)));
  if(own!==sequence)return;
  const priority=['stopped','needs_phone','unavailable','off','needs_consent','awaiting_review','enrolled'];
  const combined=values=>priority.find(value=>values.includes(value));
  setup.value={...rows[0],textConsent:rows.find(r=>r.textConsent)?.textConsent||null,smsStatus:combined(rows.map(r=>r.smsStatus)),
   programStatuses:Object.fromEntries(['reminders','care'].map(p=>[p,combined(rows.map(r=>r.programStatuses?.[p]||r.smsStatus))]))};
  textError.value='';
 }catch{if(own===sequence)textError.value='Texting choices could not be loaded. Your contact numbers are still available.';}
}
async function load(){const request=++sequence;context.value=null;setup.value=null;error.value='';textError.value='';notice.value='';requestKey=crypto.randomUUID();loading.value=false;emit('context',null);if(!props.agencyId||!props.clientId)return;loading.value=true;
 try{const {data}=await api.get('/guardian-portal/help-context',{params:{agencyId:props.agencyId,clientId:props.clientId},skipGlobalLoading:true});if(request===sequence){context.value=data;emit('context',data);await loadText(request);}}
 catch{if(request===sequence)error.value='Contact details could not be loaded. Try again or use secure messages.';}
 finally{if(request===sequence)loading.value=false;}
}
async function update(purpose=null, enable=false){
 if(busy.value)return;const own=sequence;busy.value=true;textError.value='';notice.value='';
 try{
  const consent=setup.value?.textConsent;
  const path=`/guardian-portal/clients/${props.clientId}/notification-setup/${purpose && !enable ? 'sms-category' : 'sms-consent'}`;
  const {data}=await api.post(path,{agencyId:props.agencyId,phone:consent?.phone||setup.value?.recipientPhone,confirm:'yes',requestKey,
   ...(purpose && !enable ? {purpose} : {...(purpose ? {purpose} : {}),clientIds:props.clientIds.length?props.clientIds:[Number(props.clientId)],campaignChoice:true,version:consent.version,disclosure:consent.disclosure})});
  if(own!==sequence)return;await loadText(own);if(own!==sequence)return;
  notice.value=purpose && !enable ? (purpose==='reminders'?'Appointment reminder and support texts are off. Provider texting is unchanged.':'Provider texting is off. Appointment reminder and support texts are unchanged.')
   :!data.activated||Object.values(data.outcomes||{}).some(o=>o.confirmation==='review')?'Your agreement is saved. A profile or confirmation needs care-team review.':(purpose ? 'The selected text service is on for your linked dependents.' : 'You are opted into both texting services. Each number sends a confirmation explaining its purpose.');
  requestKey=crypto.randomUUID();
 }catch(e){if(own===sequence)textError.value=e.response?.data?.error?.message||'Your texting choice could not be saved.';}
 finally{busy.value=false;}
}
watch(()=>[props.agencyId,props.clientId,props.textControls,props.clientIds.join(',')],load,{immediate:true});onBeforeUnmount(()=>sequence++);
</script>
<template>
<section class="practice-contact" :aria-label="ft('Contact your practice')">
 <h2>{{ contact.name || ft('Contact your practice') }}</h2>
 <p v-if="loading" role="status">{{ ft('Loading contact details…') }}</p>
 <p v-if="error" role="alert">{{ ft(error) }} <button type="button" @click="load">{{ ft('Try again') }}</button></p>
 <template v-if="context">
  <dl class="contact-lines">
   <dt>{{ ft('Main number') }}</dt><dd><a v-if="contact.phone" :href="phoneLink">{{ contact.phone }}</a><span v-else>{{ ft('Ask your care team for this number.') }}</span><ul v-if="contact.phone" class="extensions"><li v-for="extension in contact.extensions" :key="extension.number"><a :href="`${phoneLink};ext=${extension.number}`">{{ ft('ext.') }} {{ extension.number }} — {{ ft(extension.label) }}</a></li></ul></dd>
   <dt>{{ spanish ? 'Recordatorios de citas y mensajes de apoyo' : 'Appointment reminders & support texting' }}</dt>
   <dd><a v-if="contact.reminderNumber" :href="smsHref(contact.reminderNumber)">{{ contact.reminderNumber }}</a><span v-else>{{ ft('Your care team has not listed this number yet.') }}</span><p>{{ spanish ? 'Use este número para recordatorios, cambios de horario y preguntas de apoyo no urgentes.' : 'Use this number for appointment reminders, schedule changes and non-urgent support questions.' }}</p><small v-if="status('reminders')==='enrolled'">{{ spanish ? 'Activados' : 'Texts are on' }}</small><small v-else-if="status('reminders')==='off'">{{ spanish ? 'Desactivados' : 'Texts are off' }}</small><button v-if="textControls && status('reminders')==='enrolled'" type="button" :disabled="busy" @click="update('reminders')">{{ spanish ? 'Desactivar solo recordatorios y apoyo' : 'Turn off reminder & support texts only' }}</button></dd>
   <dt>{{ spanish ? 'Mensajes con su proveedor' : 'Provider texting' }}</dt>
   <dd><a v-if="contact.providerNumber" :href="smsHref(contact.providerNumber)">{{ contact.providerNumber }}</a><span v-else>{{ ft('Your care team has not listed this number yet.') }}</span><p>{{ spanish ? 'Envíe mensajes a su proveedor durante su horario de atención sobre asuntos no urgentes. Las respuestas dependen de su disponibilidad. No se monitorea para emergencias.' : 'Text your provider during their office hours about non-urgent matters. Replies depend on provider availability. Texting is not monitored for emergencies.' }}</p><small v-if="status('care')==='enrolled'">{{ spanish ? 'Activados' : 'Texts are on' }}</small><small v-else-if="status('care')==='off'">{{ spanish ? 'Desactivados' : 'Texts are off' }}</small><button v-if="textControls && status('care')==='enrolled'" type="button" :disabled="busy" @click="update('care')">{{ spanish ? 'Desactivar solo mensajes del proveedor' : 'Turn off provider texts only' }}</button></dd>
   <dt>{{ ft('Fax') }}</dt><dd>{{ contact.fax || ft('Your care team has not listed this number yet.') }}</dd>
   <template v-if="contact.email"><dt>{{ ft('Support email') }}</dt><dd><a :href="emailLink">{{ contact.email }}</a></dd></template>
   <dt>{{ ft('Support hours') }}</dt><dd>{{ ft('8 AM–5 PM Mountain Time') }}</dd>
  </dl>
  <p class="privacy">{{ spanish ? 'Use el portal seguro para información privada. Los SMS no tienen cifrado de extremo a extremo y pueden aparecer en la pantalla bloqueada.' : 'Use the secure portal for private information. Standard SMS is not end-to-end encrypted and can appear on a lock screen.' }} <a v-if="contact.slug" :href="`/${contact.slug}/platformhipaa`">{{ spanish ? 'Aviso de privacidad HIPAA' : 'HIPAA privacy notice' }}</a></p>
  <div v-if="textControls && setup" class="text-enrollment">
   <GuardianSmsFailureEmailPreference v-if="typeof setup.failureEmailEnabled === 'boolean'" :client-id="props.clientId"
     :agency-id="props.agencyId" :enabled="setup.failureEmailEnabled" @updated="setup.failureEmailEnabled = $event" />
   <p v-if="setup.recipientPhone || setup.textConsent?.phone">{{ spanish ? 'Su teléfono guardado termina en' : 'Your saved phone ends in' }} {{ (setup.recipientPhone || setup.textConsent.phone).slice(-4) }}.</p>
   <p>{{ spanish ? 'Una campaña de mensajes de esta agencia, con dos números. Una aceptación activa ambos. STOP detiene ambos; NOREMIND detiene recordatorios y NOPROVIDER detiene mensajes del proveedor.' : 'One texting campaign covers all linked dependents where the campaign is available. One opt-in activates both numbers. STOP stops both; NOREMIND stops appointment texts and NOPROVIDER stops provider texts.' }}</p>
   <p v-if="active" role="status">{{ spanish ? 'Está inscrito en ambos servicios de mensajes.' : 'You are opted in to both texting services.' }}</p>
   <template v-else-if="setup.smsStatus==='stopped'"><p>{{ spanish ? 'Los mensajes están detenidos. Envíe START desde su teléfono guardado para reiniciarlos.' : 'Texts are stopped. Send START from your saved phone to restart this agency’s texting campaign.' }}</p><a v-if="contact.reminderNumber" :href="smsHref(contact.reminderNumber,'START')">{{ spanish ? 'Enviar START' : 'Send START' }}</a></template>
   <template v-else-if="setup.textConsent"><details><summary>{{ spanish ? 'Acuerdo de mensajes' : 'Texting agreement' }}</summary><p :id="disclosureId">{{ setup.textConsent.disclosure }}</p></details>
     <button v-if="status('reminders')==='off'" type="button" :aria-describedby="disclosureId" :disabled="busy" @click="update('reminders',true)">{{ ft('Turn on appointment texts only') }}</button>
     <button v-if="status('care')==='off'" type="button" :aria-describedby="disclosureId" :disabled="busy" @click="update('care',true)">{{ ft('Turn on provider texts only') }}</button>
     <button type="button" :aria-describedby="disclosureId" :disabled="busy" @click="update()">{{ spanish ? 'Acepto — activar ambos números' : 'I agree — opt in to both texting numbers' }}</button></template>
   <p v-else>{{ setup.smsStatus==='needs_phone'?ft('Add your phone number in Settings, then return here to enroll.'):ft('Text enrollment is not available for this agency yet. Your email choices are saved.') }}</p>
  </div>
  <p v-if="textError" role="alert">{{ ft(textError) }} <button type="button" :disabled="busy" @click="loadText(sequence)">{{ ft('Try again') }}</button></p>
  <p v-if="notice" role="status">{{ ft(notice) }}</p>
  <button v-if="!hideMessages" type="button" @click="$emit('messages')">{{ ft('Open secure messages') }}</button>
 </template>
</section>
</template>
<style scoped>
.practice-contact{padding:20px;margin-bottom:16px;border:1px solid #d9e5ef;border-radius:14px;background:#fff;color:#173451}.practice-contact h2{font-size:19px;margin-top:0}.contact-lines{display:grid;grid-template-columns:minmax(130px,1fr) minmax(0,2fr);gap:14px 20px}.contact-lines dt{font-weight:600}.contact-lines dd{margin:0;overflow-wrap:anywhere}.contact-lines p{margin:6px 0;font-size:13px}.contact-lines button{display:block;margin-top:8px}.extensions{display:flex;flex-wrap:wrap;gap:8px 15px;list-style:none;margin:8px 0 0;padding:0}.practice-contact p{line-height:1.6}.practice-contact a{color:#174b78}.practice-contact button{font:inherit;font-size:13px;padding:10px 14px;border:1px solid #bed2e4;border-radius:8px;background:#edf5fb;color:#17436f;cursor:pointer}.practice-contact button:disabled{opacity:.6;cursor:wait}.privacy{font-size:12px}.text-enrollment{padding:12px;background:#f4f8fc;border-radius:10px;margin-bottom:14px}.text-enrollment details{margin-bottom:12px;font-size:13px}[role=alert]{color:#a02828}@media(max-width:560px){.contact-lines{grid-template-columns:1fr;gap:4px}.contact-lines dd{margin-bottom:12px}}
</style>
