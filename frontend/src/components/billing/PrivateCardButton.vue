<template>
  <section>
    <button type="button" @click="preview ? close() : open()">{{preview?'Close card':'View card'}}</button>
    <p v-if="preview?.error" role="alert">{{preview.error}}</p>
    <p v-else-if="preview && !preview.url" role="status">Loading private card…</p>
    <template v-else-if="preview?.url">
      <img v-if="preview.type.startsWith('image/')" :src="preview.url" alt="Submitted insurance card" />
      <PdfPreview v-else :pdf-url="preview.url" @preview-error="preview.error='Request a replacement for this unreadable PDF.'" />
    </template>
  </section>
</template>
<script setup>
import {defineAsyncComponent,onBeforeUnmount,ref,watch} from 'vue';
import api from '../../services/api.js';
import {cardMime} from '../../utils/privateCardMime.js';
const PdfPreview=defineAsyncComponent(()=>import('../documents/PDFPreview.vue'));
const props=defineProps({clientId:[String,Number],slotName:String});
const preview=ref(null);
let generation=0;
function close(){generation++;if(preview.value?.url)URL.revokeObjectURL(preview.value.url);preview.value=null;}
async function open(){
 const own=++generation;preview.value={};
 try{
  const {data}=await api.get(`/clients/${props.clientId}/insurance-card`,{params:{slot:props.slotName},responseType:'blob',skipGlobalLoading:true});
  const type=await cardMime(data);
  if(own===generation)preview.value={type,url:URL.createObjectURL(new Blob([data],{type}))};
 }catch{if(own===generation)preview.value.error='Ask the designated billing reviewer to check this card or request a replacement.';}
}
watch(()=>[props.clientId,props.slotName],close);
onBeforeUnmount(close);
</script>
<style scoped>img{max-width:100%;max-height:65vh;object-fit:contain}</style>
