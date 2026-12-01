<template>
  <details @toggle="$event.target.open && load()"><summary>Preview {{ title || 'training' }}</summary>
    <p v-if="loading" role="status">Loading preview…</p><p v-else-if="error" role="alert">{{ error }} <button type="button" @click="load">Retry</button></p>
    <template v-else-if="preview">
      <Book v-if="preview.course?.book" neutral :handbook="preview.course.book" :analytics="{enabled:false}" />
      <template v-else-if="preview.content"><TrainingBlockRenderer v-for="(block,index) in preview.content" :key="block.id" :block="block" :index="index" :module-id="preview.item.id" read-only disabled />
        <p v-if="!preview.content.length">No lesson content yet. Complete and publish this lesson before approving it.</p></template>
      <TrainingReviewPreview v-for="lesson in preview.lessons || []" :key="lesson.id" :agency-id="agencyId" :content-key="'module:'+lesson.id" :title="lesson.title" />
    </template>
  </details>
</template>
<script setup>
import {ref,watch,defineAsyncComponent} from 'vue';
import api from '../../services/api';
import {parseModuleContentData} from '../../utils/trainingContentNormalize.js';
import {normalizeContentType} from '../../utils/trainingBlockTypes.js';
const TrainingBlockRenderer=defineAsyncComponent(()=>import('../training/TrainingBlockRenderer.vue'));
const Book=defineAsyncComponent(()=>import('../handbook/WorkplaceHandbookBook.vue'));
const props=defineProps({agencyId:[String,Number],contentKey:String,title:String});
const emit=defineEmits(['previewed']);
const preview=ref(null),loading=ref(false),error=ref('');let generation=0;
async function load(){if(loading.value||preview.value)return;const current=++generation;loading.value=true;error.value='';try{
 const{data}=await api.get('/hiring/onboarding-workbench/training-preview',{params:{agencyId:props.agencyId,key:props.contentKey},skipGlobalLoading:true});
 if(current!==generation)return;
 if(data.content)data.content=data.content.map(block=>({...block,content_data:parseModuleContentData(block.content_data),content_type:normalizeContentType(block.content_type,parseModuleContentData(block.content_data))}));
 preview.value=data;emit('previewed',data.item.fingerprint);
}catch(e){if(current===generation)error.value=e.response?.data?.error?.message||'Could not open this training preview.';}finally{if(current===generation)loading.value=false;}}
watch(()=>[props.agencyId,props.contentKey],()=>{generation++;preview.value=null;loading.value=false;error.value='';});
</script>
<style scoped>details{border:1px solid #d7e4de;background:white;border-radius:12px;padding:14px;min-width:0}summary{cursor:pointer;color:#205344;font-weight:600}details :deep(img),details :deep(video){max-width:100%}</style>
