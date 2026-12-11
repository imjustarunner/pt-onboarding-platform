<template><form :lang="signingLocale" class="signing" @submit.prevent="submit"><h3>{{ portal ? ft('Sign {title}', {title:plan.template.title}) : `Sign with ${signer.name}` }}</h3><p>{{ ft('Review version {version} above before signing.', {version:plan.version}) }} {{ witnessed?'The signer must be present and enter their own signature on this device.':'' }}</p><label>{{ ft('Signer’s full name') }}<input v-model="name" required maxlength="200" autocomplete="off" /></label><AdaptiveSignatureCapture v-model="signature" :signer-name="name" :locale="signingLocale" :title="ft('Your signature')" :legal-notice="ft('Capture your own signature, then confirm below to sign this saved version.')" /><label class="check"><input v-model="consent" type="checkbox" required />{{ ft('I reviewed this document and agree to sign this version electronically.') }}</label><label v-if="witnessed" class="check"><input v-model="witness" type="checkbox" required />As the staff witness, I confirm this person is present, their identity and authority have been checked, and they entered their own signature.</label><p v-if="error" role="alert">{{ error }}</p><button :disabled="busy||!signature||!name.trim()||!consent||(witnessed&&!witness)">{{ ft(busy?'Saving signature…':updateData?'Sign and submit':'Sign this version') }}</button><button type="button" :disabled="busy" @click="$emit('cancel')">{{ ft('Cancel') }}</button></form></template>
<script setup>
import {computed,ref} from 'vue';
import {familyTranslator,useFamilyLocale} from '../../composables/useFamilyLocale';
import liveApi from '../../services/api';
import {inject} from 'vue';
const api=inject('clinicalFormsHttp',liveApi);
import AdaptiveSignatureCapture from '../adaptive-intake/AdaptiveSignatureCapture.vue';
const props=defineProps({plan:{type:Object,required:true},signer:{type:Object,required:true},portal:Boolean,shareId:Number,updateData:Object,submitHandler:Function});
const {locale}=useFamilyLocale();
const signingLocale=computed(()=>props.plan.template.source?.context?.locale || (props.portal ? locale.value : 'en'));
const ft=familyTranslator(signingLocale);
const emit=defineEmits(['signed','cancel']);
const name=ref(''),signature=ref(''),consent=ref(false),witness=ref(false),busy=ref(false),error=ref('');
const witnessed=computed(()=>!props.portal&&props.signer.kind!=='clinician');
async function submit(){
 busy.value=true;
 error.value='';
 const payload={data:props.updateData,version:props.plan.version,contentHash:props.plan.contentHash,
  name:name.value,signature:signature.value,consent:consent.value,witnessConfirmed:witness.value};
 try{
  if(props.submitHandler)await props.submitHandler(payload);
  else await api.post(props.portal?`/clinical-forms/portal/${props.shareId}/${props.updateData?'submit-update':'sign'}`:
    `/clinical-forms/${props.plan.id}/signers/${props.signer.id}/sign`,payload);
  emit('signed');
 }catch(e){error.value=e.response?.data?.error?.message||e.message||'Signature was not saved. Please try again.';}
 finally{busy.value=false;}
}
</script>
<style scoped>.signing{padding:24px;background:#f1f6f2;border:1px solid #b8cdbf;border-radius:12px;margin:20px 0;color:#243c32}.signing p{line-height:1.7}label{display:grid;gap:8px;margin:16px 0}.check{display:flex;align-items:flex-start;gap:12px;font-size:13px;line-height:1.6}input:not([type=checkbox]){font:inherit;padding:12px;border:1px solid #aebeb3;border-radius:6px}button{font:inherit;padding:11px 18px;margin:8px 10px 0 0;border:1px solid #175b48;border-radius:7px;background:white;color:#175b48}button:disabled{opacity:.5}[role=alert]{color:#932d23}</style>
