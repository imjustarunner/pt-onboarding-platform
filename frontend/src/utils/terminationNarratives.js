export function terminationQuickSections({kind,reason,details='',recommendation=''}) {
  if(!['before_services','before_progress'].includes(kind) || !String(reason||'').trim())throw new Error('Select the reason for termination first.');
  const cause=[reason,details.trim()].filter(Boolean).join(': ').replace(/[.\s]+$/,'');
  const before=kind==='before_services';
  return {
    'Reason for Termination':`Due to ${cause}, ${before?'care is being terminated prior to initiating services. No treatment services were provided during this episode of care.':'care is being terminated before progress toward treatment goals could be established.'}`,
    'Treatment Modality and Interventions':before?'Services were not initiated; no treatment modalities or interventions were provided.':'See the documented course of care for the treatment modalities and interventions provided during this brief episode of care.',
    'Treatment Goals and Outcome':before?'Progress toward treatment goals could not be assessed because treatment was not initiated.':'Termination occurred before measurable progress could be identified. Documented observations and objective ratings remain available for review.',
    Recommendations:String(recommendation||'').trim()
  };
}
