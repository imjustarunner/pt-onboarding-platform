import {ref,watch,onMounted,onScopeDispose,toValue} from 'vue';
import api from '../services/api';

async function runBatches(batches, action, isCurrent) {
  let offset=0;
  await Promise.all(Array.from({length:Math.min(2,batches.length)},async()=>{
    while(isCurrent() && offset<batches.length) await action(batches[offset++]);
  }));
}

export function useClientSessionSnapshots(clients) {
  const snapshots=ref({}),error=ref(''),refreshToken=ref(0); let generation=0;
  watch(()=>JSON.stringify({scope:(toValue(clients)||[]).flatMap(c=>[c,...(c.linkedCaseloadCharts||[])]).map(c=>[Number(c.id),Number(c.agency_id)]),revision:refreshToken.value}),async raw=>{
    const current=++generation; snapshots.value={}; error.value='';
    const isCurrent=()=>current===generation;
    const agencies=new Map(),batches=[];
    for(const [id,agencyId] of JSON.parse(raw).scope) if(id && agencyId) {
      if(!agencies.has(agencyId)) agencies.set(agencyId,new Set());
      agencies.get(agencyId).add(id);
      snapshots.value[`${agencyId}:${id}`]={clientId:id,loading:true,messagesLoading:true};
    }
    for(const [agencyId,ids] of agencies){
      const list=[...ids];
      for(let offset=0;offset<list.length;offset+=200) batches.push({agencyId,clientIds:list.slice(offset,offset+200)});
    }
    const read=async(batch,detail)=>{
      try{
        const {data}=await api.post('/clients/caseload-session-dates',{...batch,detail},
          {headers:{'X-Agency-Id':String(batch.agencyId)},skipGlobalLoading:true});
        if(!isCurrent())return;
        const byId=new Map((data.items||[]).map(item=>[Number(item.clientId),item]));
        for(const id of batch.clientIds){
          const key=`${batch.agencyId}:${id}`,item=byId.get(id);
          snapshots.value[key]={...snapshots.value[key],...item,...(detail==='dates'
            ? {loading:false,...(!item?{unavailable:true}:{})}
            : {messagesLoading:false,...(!item?{messagesUnavailable:true,correspondenceUnavailable:true}:{})})};
        }
      }catch{
        if(!isCurrent())return;
        if(detail==='dates')error.value='Appointment dates could not load. Refresh to retry.';
        for(const id of batch.clientIds){const key=`${batch.agencyId}:${id}`;
          snapshots.value[key]={...snapshots.value[key],...(detail==='dates'
            ? {loading:false,unavailable:true}
            : {messagesLoading:false,messagesUnavailable:true,correspondenceUnavailable:true})};
        }
      }
    };
    // Show each completed date batch immediately. Unread counts cannot delay dates.
    await runBatches(batches,batch=>read(batch,'dates'),isCurrent);
    if(isCurrent())await runBatches(batches,batch=>read(batch,'messages'),isCurrent);
  },{immediate:true});
  const refresh=()=>refreshToken.value++;
  onMounted(()=>window.addEventListener('focus',refresh));
  onScopeDispose(()=>{generation++;window.removeEventListener('focus',refresh);});
  return {snapshots,error,refresh};
}
export function sessionSnapshotKey(client) {return `${client.agency_id}:${client.id}`;}
export function sessionDateLabel(value) {
  if(!value)return '—';
  const raw=String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return new Date(raw+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
  const date=new Date(/(?:Z|[+-]\d{2}:?\d{2})$/.test(raw)?raw:raw.replace(' ','T')+'Z');
  return Number.isNaN(date.getTime())?'—':date.toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
}
