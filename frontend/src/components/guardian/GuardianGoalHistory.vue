<template>
 <section class="goal-history" aria-label="Goals and objectives over time">
  <h3>Goals and objectives over time</h3>
  <p>Ratings remain separate for each observer. A score or target update continues the same goal; a new clinical focus starts a new goal.</p>
  <article v-for="goal in history" :key="goal.id">
   <h4>{{goal.goalText}} <span class="history-status">{{goal.status}}</span></h4>
   <p class="history-dates">Started {{date(goal.startedOn)}} · {{goal.endedOn ? `Ended ${date(goal.endedOn)}` : 'Continuing'}}</p>
   <p v-if="goal.achievedOn" class="history-dates">Achieved {{date(goal.achievedOn)}}</p>
   <p>Associated plans: <template v-for="(version,index) in goal.versions" :key="`${version.planId}-${version.goalId}`"><span v-if="index"> · </span><a :href="`#${planAnchor}`" @click.prevent="selectedPlanId=version.planId">{{version.title || 'Treatment plan'}} · {{date(version.effectiveDate)}}</a></template></p>
   <section v-for="objective in goal.objectives" :key="objective.id" class="history-objective">
    <h5>{{objective.objectiveText}} <span class="history-status">{{objective.status}}</span></h5>
    <p class="history-dates">Started {{date(objective.startedOn)}} · {{objective.endedOn ? `Ended ${date(objective.endedOn)}` : 'Continuing'}}</p>
    <p v-if="objective.achievedOn" class="history-dates">Achieved {{date(objective.achievedOn)}}</p>
    <details v-for="series in seriesFor(objective)" :key="series.key" :open="seriesFor(objective).length===1">
     <summary>{{series.label}} · {{series.ratings.length}} recorded {{series.ratings.length===1?'rating':'ratings'}}</summary>
     <div class="history-table"><table><thead><tr><th>Date of observation</th><th>Rating</th><th>Target at that time</th><th>Associated plan</th></tr></thead>
      <tbody><tr v-for="rating in series.ratings" :key="rating.id"><td>{{date(rating.dateOfService || rating.ratedAt)}}</td><td>{{rating.scaleValue ?? '—'}}<span v-if="rating.disposition && rating.disposition!=='rated'"> · {{rating.disposition.replace(/_/g,' ')}}</span></td><td>{{rating.target ?? '—'}}</td><td><a :href="`#${planAnchor}`" @click.prevent="selectedPlanId=rating.planId">Open plan</a></td></tr></tbody>
     </table></div>
    </details>
    <p v-if="!objective.ratings.length">No ratings recorded yet.</p>
   </section>
  </article>
  <section v-if="selectedPlan" :id="planAnchor" class="history-plan" aria-label="Associated plan version">
   <header><h3>{{selectedPlan.title || 'Treatment plan'}} · {{date(selectedPlan.effectiveDate)}}</h3><button type="button" @click="selectedPlanId=null">Close plan</button></header>
   <p v-if="selectedPlan.presentingProblem">{{selectedPlan.presentingProblem}}</p>
   <p v-if="selectedPlan.prescribedFrequency">{{selectedPlan.prescribedFrequency}}</p>
   <div v-for="(diagnosis,index) in selectedPlan.diagnoses || []" :key="index"><h4>{{diagnosis.description}}</h4><p>{{diagnosis.justification}}</p></div>
   <div v-for="goal in selectedPlan.goals" :key="goal.id"><h4>{{goal.goalText}}</h4><p v-if="goal.projectedCompletion">Target completion: {{goal.projectedCompletion}}</p><ul><li v-for="objective in goal.objectives" :key="objective.id">{{objective.objectiveText}}<span v-if="objective.baseline!=null || objective.target!=null"> · Starting score {{objective.baseline ?? '—'}} · Target {{objective.target ?? '—'}}</span><p v-if="objective.measurementMethod">{{objective.measurementMethod}}</p><ul v-if="objective.interventions?.length"><li v-for="intervention in objective.interventions" :key="intervention">{{intervention}}</li></ul></li></ul></div>
   <p v-if="selectedPlan.dischargePlan">{{selectedPlan.dischargePlan}}</p>
  </section>
 </section>
</template>
<script setup>
import {computed,ref,useId,watch} from 'vue';
const props=defineProps({history:{type:Array,default:()=>[]},plans:{type:Array,default:()=>[]}});
const selectedPlanId=ref(null),planAnchor=`plan-history-${useId()}`;
const selectedPlan=computed(()=>props.plans.find(p=>Number(p.id)===Number(selectedPlanId.value)));
const date=value=>value ? new Date(String(value).length===10 ? `${value}T12:00:00` : value).toLocaleDateString() : 'Not recorded';
function seriesFor(objective){
 const groups=new Map();
 for(const rating of objective.ratings || []){
  const key=rating.series || rating.raterKind;
  if(!groups.has(key))groups.set(key,{key,label:rating.raterKind==='client'?'Client ratings':rating.raterKind==='guardian'?'Your guardian ratings':'Provider ratings',ratings:[]});
  groups.get(key).ratings.push(rating);
 }
 return [...groups.values()].map((series,index,all)=>({...series,label:series.label==='Provider ratings' && all.filter(s=>s.label==='Provider ratings').length>1 ? `${series.label} ${index+1}` : series.label}));
}
watch(()=>props.history,()=>{selectedPlanId.value=null;});
</script>
<style scoped>
.goal-history{margin-top:24px;border-top:1px solid #ccdbd9;padding-top:16px}.goal-history>article,.history-plan{margin-top:16px;padding:18px;border:1px solid #c9dbd7;border-radius:12px;background:#fbfdfc}.goal-history h4,.goal-history h5{font-size:15px;margin:8px 0;line-height:1.5}.history-dates{font-size:13px;color:#526676}.history-status{display:inline-block;font-size:12px;padding:3px 9px;border-radius:20px;background:#e8f2ee;text-transform:capitalize}.history-objective{padding:12px 0;border-top:1px solid #d9e4e0}.history-table{overflow-x:auto}table{border-collapse:collapse;width:100%;margin:12px 0}th,td{text-align:left;font-size:13px;padding:10px;border-bottom:1px solid #d9e4e0}summary{cursor:pointer;padding:10px 0}a{color:#176557;text-decoration:underline}.history-plan header{display:flex;justify-content:space-between;gap:12px;align-items:center}.history-plan p{white-space:pre-wrap;line-height:1.6}.goal-history button{padding:8px 12px;background:white;border:1px solid #9abbb4;border-radius:8px;cursor:pointer}
</style>
