<template>
 <div class="cds">
  <label :for="inputId">{{ label }}</label>
  <input :id="inputId" :value="query" type="search" role="combobox" aria-autocomplete="list" :aria-expanded="open && choices.length>0" :aria-controls="inputId+'-results'" :aria-activedescendant="active>=0?inputId+'-'+active:undefined" :disabled="disabled" autocomplete="off" maxlength="100" placeholder="Search diagnosis or ICD-10-CM code…" @input="change($event.target.value)" @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)" @keydown.enter.prevent="acceptActive" @keydown.esc="open=false" @focus="openSearch" @blur="closeSoon" />
  <span v-if="loading || (open && showingCommon && commonLoading)" role="status">Searching diagnoses…</span><p v-if="error || (open && showingCommon && commonError)" role="alert">{{ error || commonError }}</p>
  <ul v-if="open && choices.length" :id="inputId+'-results'" role="listbox"><li v-for="(item,index) in choices" :id="inputId+'-'+index" :key="item.code" role="option" :aria-selected="active===index" @mousedown.prevent="select(item)"><button type="button" tabindex="-1" @click="select(item)"><strong>{{ item.code }}</strong> — {{ item.description }}<small v-if="item.clinicalTerm" class="cds-clinical-term">{{ item.clinicalTerm }}</small></button></li></ul>
  <details v-if="showCommon && !disabled" ref="commonMenu" class="cds-common" @toggle="browseCommon($event.target.open)">
   <summary>Browse common diagnoses and R/Z codes</summary>
   <p v-if="commonLoading" role="status">Loading common codes…</p>
   <p v-if="commonError" role="alert">{{ commonError }}</p>
   <div v-for="group in commonGroups" v-show="group.items.length" :key="group.prefix">
    <strong>{{ group.label }}</strong>
    <button v-for="item in group.items" :key="item.code" type="button" @click="selectCommon(item)">
      {{ item.code }} · {{ item.description }}
      <small v-if="item.clinicalTerm" class="cds-clinical-term">{{ item.clinicalTerm }}</small>
    </button>
   </div>
  </details>
  <small v-if="!loading && searched && !items.length && !error && !modelValue">No matching code found. Try another word or code.</small>
 </div>
</template>
<script setup>
import {computed,ref,watch,onBeforeUnmount,useId} from 'vue';
const props=defineProps({modelValue:String,inputId:String,label:{type:String,default:'Diagnosis'},agencyId:[Number,String],dateOfService:String,disabled:Boolean,showCommon:Boolean,search:Function,filterResults:Function});
const emit=defineEmits(['update:modelValue','select']);
const generatedId='diagnosis-'+useId();
const inputId=computed(()=>props.inputId || generatedId),query=ref(props.modelValue || ''),items=ref([]),active=ref(-1),open=ref(false),loading=ref(false),searched=ref(false),error=ref('');
let timer,blurTimer,sequence=0,controller;
const commonMenu = ref(null), common = ref([]), commonLoading = ref(false), commonError = ref('');
let commonRequest = 0;
const commonGroups = computed(() => [
 { prefix:'F', label:'Mental and behavioral health diagnoses' },
 { prefix:'R', label:'Symptoms and findings' },
 { prefix:'Z', label:'Encounter and psychosocial context' }
].map(group => ({...group, items:common.value.filter(item => item.code.startsWith(group.prefix)
 && (!props.filterResults || props.filterResults(item)))})));
const showingCommon = computed(() => props.showCommon && !query.value.trim());
const choices = computed(() => showingCommon.value ? commonGroups.value.flatMap(group => group.items) : items.value);
function openSearch() {
 clearTimeout(blurTimer);
 open.value = true;
 if (showingCommon.value) void browseCommon(true);
}
async function browseCommon(opened) {
 if (!opened || common.value.length || commonLoading.value) return;
 const current = ++commonRequest;
 commonLoading.value = true;
 commonError.value = '';
 try {
  const payload = {agencyId:Number(props.agencyId), query:'', common:true, ...(props.dateOfService ? {dateOfService:props.dateOfService} : {})};
  const result = props.search ? await props.search(payload) : await (await import('../../services/api')).default.post('/clinical-notes/diagnosis-search',payload,{skipGlobalLoading:true});
  if (current === commonRequest) common.value = (result.data || result).items || [];
 } catch (e) {
  if (current === commonRequest) commonError.value = e.response?.data?.error?.message || 'Common codes are unavailable.';
 } finally { if (current === commonRequest) commonLoading.value = false; }
}
function selectCommon(item) {
 select(item);
 commonMenu.value.open = false;
 commonMenu.value.querySelector('summary')?.focus();
}
watch(()=>props.modelValue,value=>{if(!value && props.modelValue!==query.value)query.value='';else if(value && !query.value.startsWith(value))query.value=value;});
watch(()=>[props.agencyId,props.dateOfService],()=>{
 cancel();items.value=[];searched.value=false;
 common.value=[];commonRequest++;commonLoading.value=false;
 void browseCommon(commonMenu.value?.open || (open.value && showingCommon.value));
});
function cancel(){sequence++;clearTimeout(timer);controller?.abort();loading.value=false;}
function change(value) {
 cancel();query.value=value;items.value=[];active.value=-1;error.value='';searched.value=false;open.value=true;emit('update:modelValue',value);
 if(value.trim().length<2){if(showingCommon.value)void browseCommon(true);return;}
 const current=sequence;
 timer=setTimeout(async()=>{
  controller=new AbortController();loading.value=true;
  try {
   const payload={agencyId:Number(props.agencyId),query:value.trim(),...(props.dateOfService?{dateOfService:props.dateOfService}:{})};
   const result=props.search?await props.search(payload,{signal:controller.signal}):await (await import('../../services/api')).default.post('/clinical-notes/diagnosis-search',payload,{skipGlobalLoading:true,signal:controller.signal});
   if(current!==sequence)return;
   const found=(result.data || result).items || [];items.value=props.filterResults?found.filter(props.filterResults):found;searched.value=true;
  } catch(e){if(current===sequence)error.value=e.response?.data?.error?.message || 'Diagnosis search is unavailable. Your note is preserved.';}
  finally{if(current===sequence)loading.value=false;}
 },250);
}
function select(item){if(props.filterResults && !props.filterResults(item))return;cancel();query.value=`${item.code} — ${item.clinicalTerm || item.description}`;items.value=[];active.value=-1;open.value=false;emit('update:modelValue',item.code);emit('select',item);}
function move(step) {
 openSearch();
 const size = choices.value.length;
 if (size) active.value = active.value < 0 ? (step > 0 ? 0 : size-1) : (active.value + step + size) % size;
}
function acceptActive(){if(active.value>=0&&choices.value[active.value])select(choices.value[active.value]);}
function closeSoon(){blurTimer=setTimeout(()=>{open.value=false;},150);}
onBeforeUnmount(()=>{commonRequest++;cancel();clearTimeout(blurTimer);});
</script>
<style scoped>
.cds .cds-clinical-term { display: block; color: #52677d; margin-top: 3px; }
.cds{position:relative;display:grid;gap:6px;min-width:0;margin:9px 0}.cds label{font-size:13px;font-weight:600}.cds input{box-sizing:border-box;width:100%;padding:11px;border:1px solid #bacddd;border-radius:7px;font:inherit;color:inherit}.cds ul{position:absolute;top:100%;left:0;right:0;z-index:30;max-height:280px;overflow:auto;list-style:none;padding:4px;margin:0;background:white;border:1px solid #bacddd;border-radius:7px;box-shadow:0 5px 18px #1233}.cds li[aria-selected=true]{background:#e9f2ff}.cds button{width:100%;padding:10px;text-align:left;border:0;background:transparent;color:inherit;font:inherit;cursor:pointer}.cds button:hover{background:#e9f2ff}.cds span,.cds small,.cds p{font-size:12px;margin:0}.cds p{color:#9c2727}
.cds-common{font-size:13px;border:1px solid #bacddd;border-radius:7px;padding:8px;max-height:280px;overflow:auto}.cds-common summary{cursor:pointer;font-weight:650}.cds-common strong{display:block;margin:8px 0 3px}.cds-common button{padding:5px 7px}
</style>
