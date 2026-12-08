/**
 * Mirror of frontend noteAidBillingAddons for backend generate / claim metadata.
 */
import { h0004UnitSummary } from '../../../frontend/src/navigation/h0004Units.js';
import {evaluate99051Schedule} from './clinicalAfterHoursPolicy.js';
import {isProBonoFunding} from './clinicalFundingPolicy.js';
import {resolveLinkedServiceBilling} from '../../../frontend/src/navigation/linkedServiceBilling.js';
export const ADDON_CODES = {
  INTERACTIVE_COMPLEXITY: '90785',
  CRISIS_ADDON: '90840',
  AFTER_HOURS: '99051'
};

export const CODES_ELIGIBLE_FOR_90785 = new Set([
  '90791', '90792', '90832', '90834', '90837',
  '90833', '90836', '90838', '90853'
]);

export function resolveCrisis90839Billing({ durationMinutes } = {}) {
  const mins = Number(durationMinutes);
  if (!Number.isFinite(mins) || mins <= 0) {
    return {
      primaryCode: '90839',
      primaryUnits: 1,
      addons: [],
      warnings: ['Set duration (minutes) for 90839 crisis billing.'],
      switchedFrom: null
    };
  }
  if (mins <= 30) {
    return {
      primaryCode: '90832',
      primaryUnits: 1,
      addons: [],
      warnings: [
        '90839 requires more than 30 minutes (minimum 31). Duration ≤30 switched the code to 90832.'
      ],
      switchedFrom: '90839'
    };
  }
  const addons = [];
  if (mins >= 75) {
    const units = 1 + Math.floor((mins - 75) / 30);
    addons.push({ code: ADDON_CODES.CRISIS_ADDON, units: Math.max(1, units) });
  }
  return {
    primaryCode: '90839',
    primaryUnits: 1,
    addons,
    warnings: [],
    switchedFrom: null
  };
}

export function resolveExtendedEncounter90837({ durationMinutes, includeInteractiveComplexity = false } = {}) {
  const mins = Number(durationMinutes);
  if (!Number.isFinite(mins) || mins < 75) {
    return {
      primaryCode: '90837',
      primaryUnits: 1,
      addons: [],
      isExtendedEncounter: false,
      allow90785: true,
      warnings: []
    };
  }
  const warnings = [
    'EXTENDED ENCOUNTER: Session longer than 74 minutes — bill two units of 90834 (not 90837). 90785 cannot be billed with an extended encounter.'
  ];
  if (includeInteractiveComplexity) {
    warnings.push('90785 Interactive Complexity removed — not eligible with 90834 × 2 extended encounter.');
  }
  return {
    primaryCode: '90834',
    primaryUnits: 2,
    addons: [],
    isExtendedEncounter: true,
    allow90785: false,
    warnings,
    switchedFrom: '90837'
  };
}

export function hasReviewedExtendedPsychotherapy(metadata, serviceCode, durationMinutes) {
  const review = metadata?.extendedPsychotherapyReview;
  return serviceCode === '90834' && Number(durationMinutes) >= 75
    && review?.durationMinutes === Number(durationMinutes) && review.units === 2
    && Number(review.actorUserId) > 0;
}

export function isEligibleFor90785(primaryCode, { isExtendedEncounter = false } = {}) {
  if (isExtendedEncounter) return false;
  return CODES_ELIGIBLE_FOR_90785.has(String(primaryCode || '').toUpperCase());
}

export function shouldSuggest99051(startAt, { timeZone, primaryCode, metadata } = {}) {
  if(isProBonoFunding({serviceCode:primaryCode,metadata}))return false;
  const schedule=evaluate99051Schedule({startAt,timeZone});
  return schedule.eligible&&schedule.reason!=='weekday_morning_start';
}

export function resolveNoteAidBillingCodes({
  primaryCode,
  durationMinutes,
  includeInteractiveComplexity = false,
  includeAfterHours99051 = false,
  sessionStartAt = null,
  timeZone = null,
  metadata = null
} = {}) {
  let code = String(primaryCode || '').trim().toUpperCase();
  let primaryUnits = 1;
  const addons = [];
  const warnings = [];
  let isExtendedEncounter = false;
  let switchedFrom = null;

  if (code === 'H0004') {
    const summary = h0004UnitSummary(durationMinutes);
    primaryUnits = summary.units;
    if (summary.reason) warnings.push(summary.reason);
  } else if (code === '90839') {
    const crisis = resolveCrisis90839Billing({ durationMinutes });
    code = crisis.primaryCode;
    primaryUnits = crisis.primaryUnits;
    addons.push(...crisis.addons);
    warnings.push(...crisis.warnings);
    switchedFrom = crisis.switchedFrom;
  } else if (resolveLinkedServiceBilling(code, durationMinutes)) {
    const linked = resolveLinkedServiceBilling(code, durationMinutes);
    primaryUnits = linked.units;
    addons.push(...linked.addons);
    if (linked.reason) warnings.push(linked.reason);
  } else if (code === '90837' || (code === '90834' && Number(durationMinutes) >= 75)) {
    const ext = resolveExtendedEncounter90837({
      durationMinutes,
      includeInteractiveComplexity
    });
    code = ext.primaryCode;
    primaryUnits = ext.primaryUnits;
    isExtendedEncounter = ext.isExtendedEncounter;
    warnings.push(...ext.warnings);
    switchedFrom = ext.switchedFrom || null;
  }

  let wantIc = !!includeInteractiveComplexity;
  if (wantIc && !isEligibleFor90785(code, { isExtendedEncounter })) {
    wantIc = false;
    if (!warnings.some((w) => w.includes('90785'))) {
      warnings.push(
        `90785 Interactive Complexity is not eligible with ${code}${primaryUnits > 1 ? ` × ${primaryUnits}` : ''}.`
      );
    }
  }
  if (wantIc) addons.push({ code: ADDON_CODES.INTERACTIVE_COMPLEXITY, units: 1 });

  if (code && !['90785','90840','99051'].includes(code) && shouldSuggest99051(sessionStartAt,{timeZone,primaryCode:code,metadata})) {
    addons.push({ code: ADDON_CODES.AFTER_HOURS, units: 1 });
  }else if(includeAfterHours99051){
    warnings.push('99051 was not added: verify a saved source timezone and a start outside regular weekday09:00–17:00 hours or a weekend start; weekday mornings require separately verified payer authorization for 99051.');
  }

  const byCode = new Map();
  for (const a of addons) {
    const c = String(a.code || '').toUpperCase();
    byCode.set(c, Math.max(byCode.get(c) || 0, Number(a.units) || 1));
  }

  return {
    primaryCode: code,
    primaryUnits,
    addons: [...byCode.entries()].map(([c, u]) => ({ code: c, units: u })),
    warnings,
    isExtendedEncounter,
    switchedFrom,
    allow90785: isEligibleFor90785(code, { isExtendedEncounter })
  };
}

export const CRISIS_90839_SERVICE_DESCRIPTION = [
  'Service Description (Including example activities):',
  'Urgent assessment and relevant Behavioral Health history of a crisis state, mental status exam, and disposition.',
  'The treatment includes psychotherapy, mobilization of resources to defuse the crisis and restore safety, and implementation of psychotherapeutic interventions to minimize the potential for psychological trauma.',
  'Example Activities:',
  '• Unscheduled therapy session (e.g. walk-in, urgent session), or scheduled session that presents a crisis situation, that provides assessment of crisis state, risk, triage, and support to prevent from needing higher level of care services or further assess and/or coordinate placement for higher level of care.',
  '• Therapy to reinforce and/or practice psychotherapeutic skills on crisis plan or treatment/service plan to increase functioning to return to pre-crisis level of functioning (e.g. practice DBT Distress Tolerance skills for member who is a frequent crisis utilizer and currently decompensating to maintain outpatient level care).',
  '• Utilizing specific therapy/counseling or assessment tools to screen or gather more information about the crisis situation, precipitating event(s), or contributing factors.',
  'Billing: Minimum 31 minutes. Duration ≤30 minutes must use 90832 (not 90839). After 74 minutes, add 90840 units (one unit per ~30 minutes beyond 74).'
].join('\n');
