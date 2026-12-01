import { gradeNumber } from './catalog.js';

// Display helpers. Persisted activities continue to use planning.js validation.
export function activityDayLabel(day) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
  if (!match) return 'Choose a lesson date';
  // Local noon preserves the calendar day in every browser timezone.
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(date);
}
export function activityGradeLabel(value) {
  if (value === '' || value === null || value === undefined) return 'All grades';
  const grade = gradeNumber(value);
  return grade === 0 ? 'Kindergarten' : `Grade ${grade ?? value}`;
}
export function groupPlanActivities(activities) {
  const groups = new Map();
  activities.forEach((activity, index) => {
    if (!groups.has(activity.day)) groups.set(activity.day, []);
    groups.get(activity.day).push({ activity, index });
  });
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, entries]) => ({ day, entries }));
}
export function latestGoalTutorRating(evidence, goalId) {
  const time = row => {
    const value = Date.parse(row.observed_at || row.created_at || '');
    return Number.isFinite(value) ? value : -Infinity;
  };
  return (Array.isArray(evidence) ? evidence : [])
    .filter(row => Number(row.plan_goal_id) === Number(goalId) && row.evidence_type === 'tutor_rating' && row.rating)
    .slice().sort((a, b) => time(b) - time(a) || Number(b.id || 0) - Number(a.id || 0))[0]?.rating || '';
}
