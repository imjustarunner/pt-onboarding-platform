import { treatmentGoalIdentity } from '../../../frontend/src/utils/treatmentGoalIdentity.js';
import { objectiveTargetReached } from '../../../frontend/src/utils/treatmentGoalAchievement.js';
const day = value => value instanceof Date ? value.toISOString().slice(0,10) : String(value || '').slice(0,10) || null;
const removed = row => row.superseded_at || ['superseded','archived','inactive','removed'].includes(row.status);
const achieved = row => ['achieved','met','completed'].includes(row.status);

/** Project immutable plan versions into continuous clinical identities. A gap
 * or clinical text change starts a new episode. Never merge
 * by goal index or across provider/service streams. No historical rows change.
 */
export function treatmentPlanGoalHistory(plans = [], ratings = [], viewerUserId) {
  const history = [], streams = new Map();
  const ordered = [...plans].sort((a,b) => (Date.parse(a.created_at)||0)-(Date.parse(b.created_at)||0) || Number(a.id)-Number(b.id));
  const published = ratings.filter(r => (!r.rater_kind || ['clinician','client'].includes(r.rater_kind)) || (r.rater_kind === 'other' && r.rater_label === `guardian:${viewerUserId}`));
  for (const plan of ordered) {
    const stream = `${plan.created_by_user_id || 0}:${plan.service_id || ''}`;
    const previous = streams.get(stream) || new Map(), next = new Map();
    const startedOn = day(plan.effective_date || plan.created_at);
    for (const goal of plan.goals || []) {
      const key = treatmentGoalIdentity(goal.goal_text), prior = previous.get(key);
      const entry = prior && !prior.endedOn ? prior : {
        id:`goal-${goal.id}`, goalText:goal.goal_text, startedOn, endedOn:null, status:'active', versions:[], objectives:[], currentObjectives:new Map()
      };
      if (!history.includes(entry)) history.push(entry);
      entry.goalText = goal.goal_text;
      entry.versions.push({ planId:plan.id, goalId:goal.id, title:plan.title, effectiveDate:startedOn, goalText:goal.goal_text });
      const nextObjectives = new Map();
      for (const objective of goal.objectives || []) {
        const identity = treatmentGoalIdentity(objective.objective_text), priorObjective = entry.currentObjectives.get(identity);
        const item = priorObjective && !priorObjective.endedOn ? priorObjective : {
          id:`objective-${objective.id}`, objectiveText:objective.objective_text, startedOn, endedOn:null, status:'active', versions:[], ratings:[]
        };
        if (!entry.objectives.includes(item)) entry.objectives.push(item);
        item.objectiveText = objective.objective_text;
        item.versions.push({planId:plan.id,objectiveId:objective.id,effectiveDate:startedOn,objectiveText:objective.objective_text,
          baseline:objective.scale_start, target:objective.scale_target, direction:objective.scale_direction});
        const observations = published.filter(r => Number(r.objective_id)===Number(objective.id));
        for (const r of observations) {
          if(item.ratings.some(saved=>saved.id===r.id))continue;
          item.ratings.push({id:r.id,planId:plan.id,objectiveId:objective.id,scaleValue:r.scale_value,target:r.scale_target_at_rating,
            disposition:r.disposition,dateOfService:day(r.date_of_service),ratedAt:r.rated_at,
            raterKind:r.rater_kind==='other'?'guardian':r.rater_kind || 'clinician',
            // Keep different observers as separate series without exposing account IDs or comments.
            series:r.rater_kind==='other'?'guardian-own':`${r.rater_kind || 'clinician'}-${r.rated_by_user_id || 0}`});
        }
        const providerReached = observations.filter(r=>(!r.rater_kind || r.rater_kind==='clinician') && (!r.disposition || r.disposition==='rated') &&
          objectiveTargetReached({value:r.scale_value,target:r.scale_target_at_rating ?? objective.scale_target,direction:objective.scale_direction,baseline:objective.scale_start}))
          .sort((a,b)=>(day(a.date_of_service || a.rated_at)||'9999').localeCompare(day(b.date_of_service || b.rated_at)||'9999'))[0];
        if (achieved(objective) || providerReached) {item.status='achieved';item.achievedOn ||= day(providerReached?.date_of_service || providerReached?.rated_at || objective.updated_at);}
        if (removed(objective)) {item.endedOn=day(objective.superseded_at)||startedOn;if(item.status!=='achieved')item.status='removed';}
        item.ratings.sort((a,b)=>String(a.dateOfService || a.ratedAt || '').localeCompare(String(b.dateOfService || b.ratedAt || '')) || Number(a.id)-Number(b.id));
        if(!removed(objective))nextObjectives.set(identity,item);
      }
      for (const [identity,item] of entry.currentObjectives) if(!nextObjectives.has(identity) && !item.endedOn) {item.endedOn=startedOn;if(item.status!=='achieved')item.status='removed';}
      entry.currentObjectives=nextObjectives;
      if (achieved(goal) || (nextObjectives.size && [...nextObjectives.values()].every(o=>o.status==='achieved'))) {
        entry.status='achieved';entry.achievedOn ||= [...nextObjectives.values()].map(o=>o.achievedOn).filter(Boolean).sort().at(-1) || day(goal.updated_at);
      }
      if (removed(goal)) {entry.endedOn=day(goal.superseded_at)||startedOn;if(entry.status!=='achieved')entry.status='removed';}
      if(!removed(goal))next.set(key,entry);
    }
    for (const [key,entry] of previous) if(!next.has(key) && !entry.endedOn) {
      entry.endedOn=startedOn;if(entry.status!=='achieved')entry.status='removed';
      for(const objective of entry.objectives)if(!objective.endedOn)objective.endedOn=startedOn;
    }
    streams.set(stream,next);
  }
  return history.map(({currentObjectives,...entry})=>entry);
}
