export const SCHEDULE_DEFAULTS_VERSION=1;
const defaults={weekStartsOn:'monday',hideWeekend:true,showMyRooms:true,rowHeightMode:'xl',timeFormat:'12h',calendarDisplayTimezone:'',clientNameDisplay:'initials'};
// Apply the requested rollout once. Afterward, retain the user's own changes.
export function scheduleDisplayDefaults(raw,local=null){
  const prefs=raw&&typeof raw==='object'?raw:{};
  if(prefs.scheduleDefaultsVersion===SCHEDULE_DEFAULTS_VERSION)return {...prefs};
  const preferred=local?.scheduleDefaultsVersion===SCHEDULE_DEFAULTS_VERSION?local:defaults;
  return {...prefs,...Object.fromEntries(Object.keys(defaults).map(key=>[key,preferred[key]??defaults[key]])),scheduleDefaultsVersion:SCHEDULE_DEFAULTS_VERSION};
}
export function scheduleVisibleDays(ordered,hideWeekend,scheduledWeekendDays=[]){
  return hideWeekend?ordered.filter(day=>!['Saturday','Sunday'].includes(day)||scheduledWeekendDays.includes(day)):[...ordered];
}
