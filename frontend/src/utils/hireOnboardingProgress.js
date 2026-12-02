// An employee's submission and the completed two-party agreement are separate.
// Only a server-confirmed supervision step may wait for another person's signature.
export function employeeStepComplete(step) {
  return step?.complete === true || (step?.kind === 'supervision-agreement' && step.submissionComplete === true);
}
export function awaitingSupervisor(step) {
  return step?.kind === 'supervision-agreement' && !step.complete && step.submissionComplete === true;
}
