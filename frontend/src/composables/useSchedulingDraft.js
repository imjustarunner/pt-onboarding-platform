import {computed,nextTick,onBeforeUnmount,ref,watch} from 'vue';
import api from '../services/api';
// Drafts can contain client names. Persist only to authenticated encrypted storage;
// never localStorage/sessionStorage. Preview tokens and confirmations are not saved.
export function useSchedulingDraft({context,snapshot,restore,delay=400}) {
 const status=ref('Loading saved draft…'),error=ref(''),ready=ref(false),dirty=ref(false),saving=ref(false);
 let active=null,revision=0,last='',timer=null,inflight=null,generation=0,disposed=false,conflict=false;
 const capture=()=>JSON.stringify(snapshot());
 const message=e=>e.response?.data?.error?.message||'Draft was not saved. Keep this page open and try Save draft.';
 const label=computed(()=>error.value||status.value);
 async function save({keepalive=false}={}) {
  clearTimeout(timer);
  if(inflight){await inflight;if(!dirty.value)return;}
  if(!ready.value||!active||!dirty.value||conflict)return;
  const own=active,body=capture(),version=generation;
  saving.value=true;status.value='Saving draft…';error.value='';
  inflight=(async()=>{
   try {
    const {data}=await api.put(own.url,{agencyId:own.agencyId,providerId:own.providerId,revision,draft:JSON.parse(body)},
     {skipGlobalLoading:true,headers:{'X-Agency-Id':String(own.agencyId)},...(keepalive&&body.length<48000?{adapter:'fetch',fetchOptions:{keepalive:true}}:{})});
    if(version!==generation)return;
    revision=data.revision;last=body;dirty.value=capture()!==last;status.value=dirty.value?'Unsaved changes':'Draft saved';
   }catch(e){if(version===generation){conflict=e.response?.status===409;dirty.value=true;error.value=message(e);status.value='Draft not saved';}}
   finally{saving.value=false;inflight=null;}
  })();
  await inflight;
  if(dirty.value&&!error.value&&!disposed)return save({keepalive});
 }
 async function load() {
  await save();const version=++generation;active={...context()};ready.value=false;conflict=false;error.value='';status.value='Loading saved draft…';
  const own=active;
  try {
   const {data}=await api.get(own.url,{params:{agencyId:own.agencyId,providerId:own.providerId},skipGlobalLoading:true,headers:{'X-Agency-Id':String(own.agencyId)}});
   if(version!==generation||disposed)return;
   revision=Number(data.revision||0);if(data.draft)restore(data.draft);
   await nextTick();last=capture();dirty.value=false;ready.value=true;status.value=data.draft?'Saved draft restored — check appointments again before booking.':'Draft saving ready';
  }catch(e){if(version===generation){error.value=message(e);status.value='Draft storage unavailable';}}
 }
 watch(snapshot,()=>{
  if(!ready.value)return;
  dirty.value=capture()!==last;if(!dirty.value)return;
  status.value='Unsaved changes';clearTimeout(timer);timer=setTimeout(()=>void save(),delay);
 },{deep:true,flush:'sync'});
 const warn=event=>{if(dirty.value||saving.value){void save({keepalive:true});event.preventDefault();event.returnValue='';}};
 window.addEventListener('beforeunload',warn);
 onBeforeUnmount(()=>{disposed=true;clearTimeout(timer);void save({keepalive:true});window.removeEventListener('beforeunload',warn);});
 return {load,save,label,error,dirty,saving,ready};
}
