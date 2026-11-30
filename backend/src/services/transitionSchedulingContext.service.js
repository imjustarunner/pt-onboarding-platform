import { AsyncLocalStorage } from 'node:async_hooks';
import { hasTransitionClientImportAccess } from './transitionClientImportAccess.service.js';

const context = new AsyncLocalStorage();
export const transitionSchedulingAdministrator = actor => ['admin','super_admin','superadmin'].includes(String(actor?.role || '').toLowerCase());
export async function canUseTransitionScheduleImport(actor,agencyId) {
  if (!Number.isSafeInteger(Number(actor?.id)) || Number(actor.id)<1 || !Number.isSafeInteger(Number(agencyId)) || Number(agencyId)<1) return false;
  return transitionSchedulingAdministrator(actor) || await hasTransitionClientImportAccess(actor,Number(agencyId));
}

/** Called only by the authorized import commit, never from an HTTP body flag.
 * This grants administrative scheduling for one reviewed service, not clinical
 * credentials, billing authority, a different identity, or provider activation. */
export async function withTransitionSchedulingContext({actor,row,transitionImport},work) {
  if (transitionImport!==true) return work();
  if (!await canUseTransitionScheduleImport(actor,row.agencyId)) throw Object.assign(new Error('Transition scheduling access is no longer available for this practice.'),{status:403,code:'TRANSITION_SCHEDULING_REQUIRED'});
  return context.run({actorUserId:Number(actor.id),agencyId:Number(row.agencyId),providerId:Number(row.providerId),
    tenantServiceId:Number(row.tenantServiceId),serviceCode:String(row.serviceCode || '').toUpperCase(),
    clientId:Number(row.clientId),schoolId:Number(row.schoolId),serviceLocationId:Number(row.serviceLocationId)},work);
}

/** The confirmed importer writes this exact school affiliation when linking the
 * saved visit. Do not reject its provisional booking before that transaction. */
export function isTransitionSchoolPlacement(selection) {
  const scope=context.getStore();
  return !!scope && ['agencyId','providerId','clientId','schoolId','serviceLocationId'].every(key=>Number(selection[key])>0&&Number(selection[key])===scope[key]);
}

export function isTransitionSchedulingSelection(selection) {
  const scope=context.getStore();
  return !!scope && ['actorUserId','agencyId','providerId','tenantServiceId'].every(key=>Number(selection[key])>0&&Number(selection[key])===scope[key])
    && String(selection.serviceCode || '').toUpperCase()===scope.serviceCode;
}
