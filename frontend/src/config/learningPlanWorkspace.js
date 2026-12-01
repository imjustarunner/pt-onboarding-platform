// Presentation helpers only. Saved ratings and plan approval remain authoritative.
export const goalStates = {
  not_assessed: { label: 'Not yet assessed', tone: 'neutral', order: 0 },
  needs_review: { label: 'Needs review', tone: 'review', order: 1 },
  emerging: { label: 'Emerging', tone: 'warm', order: 2 },
  developing: { label: 'Developing', tone: 'warm', order: 3 },
  nearly_secure: { label: 'Nearly secure', tone: 'calm', order: 4 },
  secure: { label: 'Secure', tone: 'green', order: 5 },
  mastered: { label: 'Mastered', tone: 'green', order: 6 },
  generalized: { label: 'Generalized', tone: 'green', order: 7 }
};
export const stateForGoal = value => goalStates[value] || { label: String(value || 'Not yet assessed').replaceAll('_', ' '), tone: 'neutral', order: 0 };
export const isSecureGoal = goal => ['secure', 'mastered', 'generalized'].includes(goal.status);
export const activitiesForGoal = goal => Array.isArray(goal?.metadata_json?.teachingActivities) ? goal.metadata_json.teachingActivities : [];
export function localDay(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}
export const formatPlanTitle = (title, approved) => approved ? title?.replace(/\s*\(AI draft\)/gi, '').trim() : title;
export function formatPlanDate(value, options = {}) {
  if (!value) return 'Not recorded';
  // Date-only values are lesson calendar dates, not UTC instants.
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? new Date(`${value}T12:00:00`) : new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not recorded' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...options });
}
export function evidenceForGoal(evidence = [], goalId) {
  const stamp = row => {
    const value = Date.parse(row.observed_at || row.created_at || '');
    return Number.isNaN(value) ? 0 : value;
  };
  return evidence.filter(row => String(row.plan_goal_id) === String(goalId)).slice().sort((a, b) => stamp(b) - stamp(a) || Number(b.id || 0) - Number(a.id || 0));
}
export function filterPlanGoals(goals = [], { query = '', status = '', sort = 'plan' } = {}) {
  const text = query.trim().toLocaleLowerCase();
  const output = goals.filter(goal => (!status || (status === 'secure' ? isSecureGoal(goal) : (goal.status || 'not_assessed') === status)) && (!text || [goal.title, goal.skill_label, goal.skill_key, goal.success_criteria, goal.baseline_text].filter(Boolean).join(' ').toLocaleLowerCase().includes(text)));
  const planOrder = (a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0) || Number(a.id) - Number(b.id);
  return output.sort(sort === 'az' ? (a, b) => String(a.title).localeCompare(String(b.title)) : sort === 'status' ? (a, b) => stateForGoal(a.status).order - stateForGoal(b.status).order || planOrder(a, b) : planOrder);
}
export function planMetrics(goals = [], evidence = [], today = localDay()) {
  const goalIds = new Set(goals.map(goal => String(goal.id)));
  const activities = goals.flatMap(goal => activitiesForGoal(goal).map(activity => ({ ...activity, goalId: goal.id, goalTitle: goal.title })));
  const upcoming = activities.filter(activity => activity.day >= today).sort((a, b) => a.day.localeCompare(b.day));
  return { total: goals.length, secure: goals.filter(isSecureGoal).length, activityCount: activities.length, evidenceCount: evidence.filter(row => goalIds.has(String(row.plan_goal_id))).length, upcoming, next: upcoming[0] || null };
}
export function goalEditorValues(goal = {}) {
  return { title: goal.title || '', description: goal.description || '', baselineText: goal.baseline_text || '', successCriteria: goal.success_criteria || '', measurementMethod: goal.measurement_method || '' };
}
export function goalEditorPayload(values, goalId) {
  const limits = { title: 255, description: 16000, baselineText: 512, successCriteria: 16000, measurementMethod: 128 };
  const result = goalId != null ? { id: goalId } : {};
  for (const [key, limit] of Object.entries(limits)) {
    const value = String(values[key] ?? '').trim();
    if (value.length > limit) throw new Error(`${key === 'baselineText' ? 'Baseline' : key === 'successCriteria' ? 'Success criteria' : key} is too long.`);
    result[key] = value || null;
  }
  if (!result.title) throw new Error('Give this goal a clear title.');
  if (!result.successCriteria) throw new Error('Describe what success will look like.');
  return result;
}
