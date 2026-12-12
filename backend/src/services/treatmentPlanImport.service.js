import { extractDiagnosisEvidence } from './importedDiagnosisEvidence.service.js';
/**
 * Parse pasted treatment-plan text into a reviewable structured model.
 * Heuristic parser — clinicians always review/edit before save.
 */

function cleanLine(line) {
  return String(line || '')
    .replace(/^[\s>*#-]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Remove leading "Objective 1.1:" style headers from objective body text. */
function stripObjectiveHeader(text) {
  return String(text || '')
    .replace(/^(?:objective|obj)\s+\d+(?:\.\d+)?\s*[:.\-)\]\s—–-]*\s*/i, '')
    .replace(/^(?:objective|obj)\s*:\s*/i, '')
    .trim();
}

export function parseInterventionNameFromStrategyLine(line) {
  const t = String(line || '').trim().replace(/\.+$/, '');
  if (!t) return '';
  if (/^treatment\s+strategy/i.test(t)) return '';
  if (/^estimated\s+completion\b/i.test(t)) return '';
  const before = t.split(/\s*[;|·]\s*(?:modality|frequency|estimated\s+completion|projected\s+completion)\s*:/i)[0].trim();
  if (!before || before.length > 80) return '';
  return before;
}

export function isTreatmentStrategyHeader(line) {
  return /^treatment\s+strategy(?:\s*\/\s*intervention)?s?\b/i.test(String(line || '').trim());
}

function looksLikeInterventionCatalogLine(line) {
  const t = String(line || '').trim();
  if (!t) return false;
  if (isTreatmentStrategyHeader(t)) return true;
  return /;\s*(?:modality|estimated\s+completion|projected\s+completion)\s*:/i.test(t);
}

function pushObjectiveIntervention(currentGoal, name) {
  const label = parseInterventionNameFromStrategyLine(name);
  if (!label || !currentGoal) return;
  const lastObj = currentGoal.objectives?.[currentGoal.objectives.length - 1];
  if (!lastObj) return;
  if (!Array.isArray(lastObj.interventions)) lastObj.interventions = [];
  if (!lastObj.interventions.includes(label)) lastObj.interventions.push(label);
}

/** Strip boilerplate labels that often leak into pasted plan text. */
export function stripPlanBoilerplateLabels(text) {
  return String(text || '')
    .replace(/^(?:treatment\s+)?goal(?:\s+\d+)?\s*[:.\-)\]\s—–-]*\s*/i, '')
    .replace(/^(?:objective|obj)\s+\d+(?:\.\d+)?\s*[:.\-)\]\s—–-]*\s*/i, '')
    .replace(/\bTreatment\s+Goal(?:\s+\d+)?\b[:.\-)\]\s—–-]*/gi, '')
    .replace(/\bTreatment\s+Strategy\s*\/\s*Intervention\b[:.\-)\]\s—–-]*/gi, '')
    .replace(/\bTreatment\s+Strategy\b[:.\-)\]\s—–-]*/gi, '')
    .replace(/\bIntervention\s*:\s*/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function isBoilerplateOnlyLine(text) {
  const t = String(text || '').trim();
  if (!t) return true;
  return /^(?:treatment\s+)?goal(?:\s+\d+)?\.?$/i.test(t)
    || /^(?:objective|obj)\s*\d*(?:\.\d+)?\.?$/i.test(t)
    || /^treatment\s+strategy(?:\s*\/\s*intervention)?\.?$/i.test(t)
    || /^intervention\.?$/i.test(t);
}

export function parseScalePair(text) {
  const s = String(text || '');

  const selfRating = s.match(/\bcurrently\s+(?:self[- ]rates?|rates?|reports?)\b[^\d.!?]{0,100}?\b(?:as|at)\s+(?:an?\s+)?(10|[1-9])\s*(?:\/\s*10|out\s+of\s+10)\b/i);
  if (selfRating) {
    const target = s.slice(selfRating.index + selfRating[0].length).match(
      /\b(?:target(?:ing)?|aim(?:ing)?\s+for|goal\s+of)\s+(?:an?\s+)?(10|[1-9])\s*\/\s*10\b|(?:^|[.!?])\s*(?:an?\s+)?(10|[1-9])\s*\/\s*10\s+would\s+(?:indicate|mean|represent)\b/i
    );
    return { scaleCurrent: Number(selfRating[1]), scaleTarget: target ? Number(target[1] || target[2]) : null };
  }

  const narrativeCurrent = s.match(/\bcurrently\s+(?:functioning|functions|performing|operating)\s+at\s+(?:an?\s+)?(\d{1,2})\b/i);
  const narrativeTarget = s.match(/\b(?:goal|target)\s+is\s+to\s+(?:achieve|reach|attain)\s+(?:an?\s+)?(\d{1,2})\b/i);
  if (/\bscale\s+(?:of\s+)?1\s*[-–—]\s*10\b/i.test(s) && narrativeCurrent && narrativeTarget) {
    const current = Number(narrativeCurrent[1]), target = Number(narrativeTarget[1]);
    if (current >= 1 && current <= 10 && target >= 1 && target <= 10) return { scaleCurrent: current, scaleTarget: target };
  }

  // Bind numbers to rating language before considering durations, frequencies or scale anchors.
  const currentLabel = s.match(/\b(?:current(?:\s+baseline)?|baseline)(?:\s+(?:self[- ]rated|level|rating|score))?\s*(?:(?:is|of|at)\s*)?(?:an?\s+)?[:=]?\s*(\d{1,2})\b/i)
    || s.match(/\bcurrently\s+(?:self[- ]rates?|rates?)\b[^\d.!?]{0,180}?\b(?:as|at)\s+(?:an?\s+)?(\d{1,2})\b/i);
  const targetLabel = s.match(/\b(?:target|goal)(?:\s+(?:level|rating|score))?\s*(?:(?:is|of|at)\s*)?(?:an?\s+)?[:=]?\s*(\d{1,2})\b/i)
    || s.match(/\b(?:reduce|decrease|increase|improve|raise|lower)\s+(?:(?:this|the|their|his|her)\s+)?(?:self[- ]reported\s+)?(?:rating|score|level)\s+to\s+(?:an?\s+)?(\d{1,2})\b/i);
  if (currentLabel && targetLabel) {
    const current = Number(currentLabel[1]);
    const target = Number(targetLabel[1]);
    return { scaleCurrent: current >= 1 && current <= 10 ? current : null, scaleTarget: target >= 1 && target <= 10 ? target : null };
  }


  // "7/10 or higher (currently 3/10)" — target stated first, current in parentheses
  const targetThenCurrent = s.match(
    /(\d{1,2})\s*\/\s*10(?:\s+or\s+higher)?[^0-9]{0,48}?\(\s*currently\s+(\d{1,2})\s*\/\s*10\s*\)/i
  );
  if (targetThenCurrent) {
    const target = Number(targetThenCurrent[1]);
    const current = Number(targetThenCurrent[2]);
    if (current >= 1 && current <= 10 && target >= 1 && target <= 10) {
      return { scaleCurrent: current, scaleTarget: target };
    }
  }

  // "(currently 2/10), aiming for 7/10"
  const currentlyAiming = s.match(
    /(?:\(\s*)?currently\s+(\d{1,2})\s*\/\s*10(?:\s*\))?[^0-9]{0,60}?(?:aiming\s+for|target(?:\s+of)?|goal(?:\s+of)?)\s+(\d{1,2})\s*\/\s*10/i
  );
  if (currentlyAiming) {
    const current = Number(currentlyAiming[1]);
    const target = Number(currentlyAiming[2]);
    if (current >= 1 && current <= 10 && target >= 1 && target <= 10) {
      return { scaleCurrent: current, scaleTarget: target };
    }
  }

  // "from a current level of 7 out of 10 to a target level of 3 out of 10"
  const outOfTen = s.match(
    /(?:from\s+a\s+)?current\s+level\s+of\s+(\d{1,2})\s+out\s+of\s+10\s+\bto\b\s+(?:a\s+)?(?:target\s+level\s+of\s+)?(\d{1,2})(?:\s+out\s+of\s+10)?/i
  );
  if (outOfTen) {
    const current = Number(outOfTen[1]);
    const target = Number(outOfTen[2]);
    if (current >= 1 && current <= 10 && target >= 1 && target <= 10) {
      return { scaleCurrent: current, scaleTarget: target };
    }
  }

  // "from a current baseline level 7 to a level 3 or below"
  // "from a baseline level 8 to a level 3" / "to a level 8 or higher"
  const baselineLevel = s.match(
    /(?:from\s+(?:a\s+)?)?(?:current\s+)?baseline\s+level\s+(\d{1,2})[^0-9]{0,40}?\bto\b\s+(?:a\s+)?level\s+(\d{1,2})/i
  );
  if (baselineLevel) {
    const current = Number(baselineLevel[1]);
    const target = Number(baselineLevel[2]);
    if (current >= 1 && current <= 10 && target >= 1 && target <= 10) {
      return { scaleCurrent: current, scaleTarget: target };
    }
  }

  // "from a current level of 5/10 (…parenthetical…) to a level of 7/10"
  // Allow /10 after current and prose between current and "to".
  const fromTo = s.match(
    /(?:from\s+a\s+)?(?:current|baseline)[^0-9]{0,40}?(\d{1,2})(?:\s*\/\s*10|\s+out\s+of\s+10)?(?:\s*(?:or\s+below|or\s+less))?[\s\S]{0,160}?\bto\b\s*(?:a\s+)?(?:(?:target\s+)?level\s+(?:of\s+)?)?(\d{1,2})(?:\s*\/\s*10|\s+out\s+of\s+10)?/i
  );
  if (fromTo) {
    const current = Number(fromTo[1]);
    const target = Number(fromTo[2]);
    if (current >= 1 && current <= 10 && target >= 1 && target <= 10) {
      return { scaleCurrent: current, scaleTarget: target };
    }
  }

  // "7/10 to 3/10" or "5/10 (note) to a level of 7/10"
  const slashPair = s.match(
    /(\d{1,2})\s*\/\s*10\b[\s\S]{0,120}?(?:→|->|\bto\b)\s*(?:a\s+)?(?:(?:target\s+)?level\s+(?:of\s+)?)?(\d{1,2})(?:\s*\/\s*10)?/i
  );
  if (slashPair) {
    const current = Number(slashPair[1]);
    const target = Number(slashPair[2]);
    if (current >= 1 && current <= 10 && target >= 1 && target <= 10) {
      return { scaleCurrent: current, scaleTarget: target };
    }
  }

  // "4 → 8", "4->8", "(4 to 8)" — word boundary on to (avoids matching "to" inside "out")
  const arrow = s.replace(/\bscale\s+(?:(?:of|from)\s+)?1\s*(?:to|[-–—])\s*10\b/gi, '')
    .match(/\b(\d{1,2})\s*(?:→|->|\bto\b)\s*(?:a\s+)?(\d{1,2})\b/i);
  if (arrow) {
    const current = Number(arrow[1]);
    const target = Number(arrow[2]);
    if (current >= 1 && current <= 10 && target >= 1 && target <= 10) {
      return { scaleCurrent: current, scaleTarget: target };
    }
  }

  const labeled = s.match(
    /current(?:\s+level\s+of|\s+)[^0-9]*(\d{1,2})(?:\s+out\s+of\s+10)?[^0-9]*?(?:goal|target)[^0-9]*(\d{1,2})/i
  );
  if (labeled) {
    const current = Number(labeled[1]);
    const target = Number(labeled[2]);
    if (current >= 1 && current <= 10 && target >= 1 && target <= 10) {
      return { scaleCurrent: current, scaleTarget: target };
    }
  }

  const currentOnly = s.match(
    /(?:\(\s*currently\s+(\d{1,2})\s*\/\s*10\s*\)|currently\s+(\d{1,2})\s*\/\s*10|current\s+level\s+of\s+(\d{1,2})|currently\s+(?:functions|reports)?\s*(?:at\s+)?(?:a\s+)?level\s*(?:of\s*)?(\d{1,2})|baseline\s*(?:of\s*)?(\d{1,2}))(?:\s+out\s+of\s+10)?/i
  );
  const targetOnly = s.match(
    /(?:aiming\s+for\s+(\d{1,2})\s*\/\s*10|(\d{1,2})\s*\/\s*10\s+or\s+higher|to\s+a\s+(?:target\s+)?level\s+(?:of\s+)?(\d{1,2})(?:\s*\/\s*10)?|target\s+level\s+of\s+(\d{1,2})|achieving\s+(?:a\s+)?level\s*(?:of\s*)?(\d{1,2})|(?:^|\s)target\s*(?:level\s*(?:of\s*)?)?(\d{1,2})|(?:^|\s)goal\s*(?:level\s*(?:of\s*)?)?(\d{1,2}))(?:\s+out\s+of\s+10)?/i
  );
  if (currentOnly || targetOnly) {
    const current = currentOnly
      ? Number(currentOnly[1] || currentOnly[2] || currentOnly[3] || currentOnly[4] || currentOnly[5])
      : null;
    const target = targetOnly
      ? Number(targetOnly[1] || targetOnly[2] || targetOnly[3] || targetOnly[4] || targetOnly[5] || targetOnly[6] || targetOnly[7])
      : null;
    if (
      (current == null || (current >= 1 && current <= 10))
      && (target == null || (target >= 1 && target <= 10))
    ) {
      return { scaleCurrent: current, scaleTarget: target };
    }
  }
  return { scaleCurrent: null, scaleTarget: null };
}

export function inferScaleDirection(scaleCurrent, scaleTarget, explicit = null) {
  const cur = Number(scaleCurrent);
  const tgt = Number(scaleTarget);
  if (Number.isFinite(cur) && Number.isFinite(tgt) && cur !== tgt) {
    if (tgt > cur) return 'increase';
    if (tgt < cur) return 'decrease';
  }
  const dir = String(explicit || '').toLowerCase();
  if (dir === 'increase' || dir === 'decrease') return dir;
  return null;
}

function keywordScaleDirection(text) {
  const s = String(text || '');
  if (/decrease|reduce|lower|eliminate|minimize/i.test(s)) return 'decrease';
  if (/increase|improve|enhance|higher|elevate/i.test(s)) return 'increase';
  return null;
}

function parseDateLoose(text) {
  const s = String(text || '');
  const iso = s.match(/\b(20\d{2}|19\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const mdY = s.match(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](20\d{2}|19\d{2})\b/);
  if (mdY) {
    const mm = String(mdY[1]).padStart(2, '0');
    const dd = String(mdY[2]).padStart(2, '0');
    return `${mdY[3]}-${mm}-${dd}`;
  }
  const named = s.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2}),?\s+(20\d{2}|19\d{2})\b/i
  );
  if (named) {
    const months = {
      jan: '01',
      feb: '02',
      mar: '03',
      apr: '04',
      may: '05',
      jun: '06',
      jul: '07',
      aug: '08',
      sep: '09',
      oct: '10',
      nov: '11',
      dec: '12'
    };
    const mm = months[named[1].slice(0, 3).toLowerCase()];
    const dd = String(named[2]).padStart(2, '0');
    if (mm) return `${named[3]}-${mm}-${dd}`;
  }
  return null;
}



/** @returns {{ months: number, label: string }|null} */
export function parseDurationMonths(text) {
  const s = String(text || '').trim();
  if (!s) return null;

  const monthsMatch = s.match(/\b(\d{1,2})\s*[-\s]?\s*months?\b/i);
  if (monthsMatch) {
    const months = Number(monthsMatch[1]);
    if (months >= 1 && months <= 36) {
      return { months, label: `${months} month${months === 1 ? '' : 's'}` };
    }
  }

  const weeksMatch = s.match(/\b(\d{1,2})\s*[-\s]?\s*weeks?\b/i);
  if (weeksMatch) {
    const weeks = Number(weeksMatch[1]);
    const months = Math.max(1, Math.round(weeks / 4));
    return { months, label: `${months} month${months === 1 ? '' : 's'}` };
  }

  const daysMatch = s.match(/\b(\d{2,3})\s*[-\s]?\s*days?\b/i);
  if (daysMatch) {
    const days = Number(daysMatch[1]);
    const months = Math.max(1, Math.round(days / 30));
    return { months, label: `${months} month${months === 1 ? '' : 's'}` };
  }

  return null;
}

/** @param {number} months @param {Date} [fromDate] @returns {string|null} YYYY-MM-DD */
export function completionDateFromDurationMonths(months, fromDate = new Date()) {
  const m = Number(months);
  if (!Number.isFinite(m) || m < 1) return null;
  const base = fromDate instanceof Date ? new Date(fromDate) : new Date(fromDate);
  if (Number.isNaN(base.getTime())) return null;
  const d = new Date(base);
  d.setMonth(d.getMonth() + Math.round(m));
  return d.toISOString().slice(0, 10);
}

export function isObjectiveScaleValid(scaleCurrent, scaleTarget) {
  const cur = Number(scaleCurrent);
  const tgt = Number(scaleTarget);
  return (
    Number.isInteger(cur)
    && Number.isInteger(tgt)
    && cur >= 1
    && cur <= 10
    && tgt >= 1
    && tgt <= 10
    && cur !== tgt
  );
}

function applyGoalDuration(goal, text) {
  const duration = parseDurationMonths(text);
  if (!duration || !goal) return false;
  goal.durationMonths = duration.months;
  goal.durationLabel = duration.label;
  goal.projectedCompletion = completionDateFromDurationMonths(duration.months);
  return true;
}

function calendarCandidate(text) {
  const value = parseDateLoose(text);
  const parsed = value && new Date(value + 'T12:00:00Z');
  return parsed && Number.isFinite(+parsed) && parsed.toISOString().slice(0,10) === value ? value : null;
}

function calendarCandidates(text) {
  const tokens = String(text).match(/\b(?:(?:19|20)\d\d-\d{2}-\d{2}|\d{1,2}[\/.-]\d{1,2}[\/.-](?:19|20)\d\d|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},?\s+(?:19|20)\d\d)\b/gi);
  return tokens ? tokens.map(calendarCandidate) : [null];
}

function finalizeObjective(obj) {
  obj.objectiveText = stripPlanBoilerplateLabels(stripObjectiveHeader(obj.objectiveText));
  const valid = isObjectiveScaleValid(obj.scaleCurrent, obj.scaleTarget);
  obj.scaleNeedsRewrite = !valid;
  if (valid && !obj.measurementMethod) {
    obj.measurementMethod = '1–10 scale (client self-report)';
  }
  if (valid) {
    obj.scaleDirection = inferScaleDirection(obj.scaleCurrent, obj.scaleTarget, obj.scaleDirection);
  }
  if (!Array.isArray(obj.interventions)) obj.interventions = [];
  return obj;
}

function finalizeGoal(goal) {
  if (!goal) return goal;
  goal.goalText = stripPlanBoilerplateLabels(goal.goalText);
  goal.objectives = (goal.objectives || []).map((o) => finalizeObjective(o));
  return goal;
}

function emptyGoalShell(goalText = '') {
  return {
    goalText,
    projectedCompletion: null,
    durationMonths: null,
    durationLabel: null,
    parsedDateHint: null,
    objectives: []
  };
}

/** Split compound goal text into clauses. Returns [] unless natural clause count matches `want`. */
function splitGoalClauses(goalText, want) {
  const text = String(goalText || '').trim();
  if (!text || want < 2) return [];
  const parts = text
    .split(/\s*;\s*|\s*,\s*(?:and\s+)?|\s+\band\b\s+/i)
    .map((p) => p.replace(/^client will\s+/i, '').trim())
    .filter((p) => p.length > 8);
  if (parts.length !== want) return [];
  return parts.map((p) => (/^client will/i.test(p) ? p : `Client will ${p}`));
}

function goalTextFromObjective(objectiveText) {
  const raw = stripPlanBoilerplateLabels(String(objectiveText || ''));
  const withoutScale = raw
    .replace(/\s*Progress will be measured[^.]*\./i, '')
    .replace(/\s*where\s+1\s*=[^.]*\./i, '')
    .trim();
  const first = withoutScale.split(/(?<=\.)\s+/)[0] || withoutScale;
  return first.replace(/\.\s*$/, '').trim().slice(0, 400);
}

/**
 * When a single goal carries multiple objectives (common paste shape), expand to
 * one goal per objective so ratings and chart edits stay goal-scoped.
 */
export function expandGoalsOnePerObjective(goals = []) {
  const out = [];
  for (const g of goals || []) {
    const objs = Array.isArray(g.objectives) ? g.objectives : [];
    if (objs.length <= 1) {
      out.push(g);
      continue;
    }
    const clauses = splitGoalClauses(g.goalText, objs.length);
    const useClauses = clauses.length === objs.length;
    for (let i = 0; i < objs.length; i += 1) {
      const goalText =
        (useClauses && clauses[i])
        || goalTextFromObjective(objs[i]?.objectiveText)
        || String(g.goalText || '').trim()
        || `Goal ${out.length + 1}`;
      out.push({
        ...emptyGoalShell(goalText),
        projectedCompletion: g.projectedCompletion ?? null,
        durationMonths: g.durationMonths ?? null,
        durationLabel: g.durationLabel ?? null,
        parsedDateHint: g.parsedDateHint ?? null,
        objectives: [objs[i]]
      });
    }
  }
  return out;
}

function ensureGoalAtIndex(goals, index1Based, template = null) {
  const idx = Math.max(1, Number(index1Based) || 1) - 1;
  while (goals.length <= idx) {
    goals.push(emptyGoalShell(template?.goalText ? '' : `Goal ${goals.length + 1}`));
  }
  if (template) {
    const g = goals[idx];
    if (template.durationMonths != null && g.durationMonths == null) {
      g.durationMonths = template.durationMonths;
      g.durationLabel = template.durationLabel ?? null;
      g.projectedCompletion = template.projectedCompletion ?? null;
    }
  }
  return goals[idx];
}

function parseObjectiveMajorMinor(trimmed) {
  const m =
    String(trimmed || '').match(/^(?:objective|obj)\s*(\d+)(?:\.(\d+))?/i)
    || String(trimmed || '').match(/^o(\d+)(?:\.(\d+))?/i);
  if (!m) return null;
  return { major: Number(m[1]), minor: m[2] != null ? Number(m[2]) : null };
}

/**
 * @returns {{
 *   effectiveDate: string|null,
 *   diagnoses: Array<{icd10Code:string|null, description:string, justification:string, isPrimary:boolean}>,
 *   primaryDiagnosisIndex: number,
 *   presentingProblem: string|null,
 *   prescribedFrequency: string|null,
 *   dischargePlan: string|null,
 *   goals: Array<{goalText:string, projectedCompletion:string|null, objectives:Array}>
 * }}
 */
export function parseTreatmentPlanText(rawText, { preserveGrouping = false } = {}) {
  const raw = String(rawText || '').replace(/\r\n/g, '\n').trim();
  const empty = {
    effectiveDate: null,
    diagnoses: [],
    primaryDiagnosisIndex: 0,
    diagnosticJustification: null,
    presentingProblem: null,
    prescribedFrequency: null,
    sourceReviewSchedule: null,
    dischargePlan: null,
    goals: []
  };
  if (!raw) return empty;

  const lines = raw.split('\n').map((l) => l.trimEnd());
  const effectiveDates = [];
  const signatureDates = [];
  const dateWarnings = [];
  const evidence = extractDiagnosisEvidence(rawText);
  const diagnoses = evidence.diagnoses.map(({ code, ...row }) => ({ ...row, icd10Code: code }));
  let dischargePlan = null;
  let presentingProblem = null;
  let prescribedFrequency = null;
  let sourceReviewSchedule = null;
  const goals = [];
  let currentGoal = null;
  let mode = null; // dx | discharge | goals | presenting | frequency | justification | null
  let justificationBuffer = [];
  let diagnosticJustification = '';
  let presentingBuffer = [];

  const flushJustification = () => {
    if (!justificationBuffer.length) {
      justificationBuffer = [];
      return;
    }
    const j = justificationBuffer.join(' ').trim();
    if (j) {
      diagnosticJustification = [diagnosticJustification, j].filter(Boolean).join(' ').trim();

    }
    justificationBuffer = [];
  };

  const flushPresenting = () => {
    if (!presentingBuffer.length) return;
    presentingProblem = presentingBuffer.join(' ').trim() || presentingProblem;
    presentingBuffer = [];
  };

  for (const line of lines) {
    const trimmed = cleanLine(line);
    if (!trimmed) continue;

    const review = trimmed.match(/^review\s+interval\s*:\s*(\d+)\s*days?(?:\s*[,;]\s*reminder\s*(\d+)\s*days?)?\.?$/i);
    if (review) {
      flushJustification(); flushPresenting(); mode = null;
      sourceReviewSchedule = { renewAfterDays: Number(review[1]), flagAfterDays: review[2] ? Number(review[2]) : null };
      continue;
    }
    if (/^(?:(?:provider|client|guardian|clinician)\s+)?(?:signed\b|signature(?:\s+date)?\s*:|date\s+signed\b)/i.test(trimmed)) {
      signatureDates.push(...calendarCandidates(trimmed).filter(Boolean));
      continue;
    }
    if (/^(?:no effective date or signature has been supplied\b|(?:provider|client|guardian)\s+signature\s*:)/i.test(trimmed)) {
      flushJustification(); flushPresenting(); mode = null;
      continue;
    }

    const dateHeader = trimmed.match(/^(?:(?:treatment\s+)?plan(?:\s+effective)?|effective)\s*date\s*[:\-]?\s*(.*)$/i);
    if (dateHeader) {
      effectiveDates.push(...calendarCandidates(dateHeader[1]));
      continue;
    }

    if (/^diagnostic\s+justification\b/i.test(trimmed) || /^justification\b/i.test(trimmed)) {
      flushPresenting();
      mode = 'justification';
      const rest = trimmed
        .replace(/^diagnostic\s+justification\s*[:\-]?\s*/i, '')
        .replace(/^justification\s*[:\-]?\s*/i, '')
        .trim();
      if (rest) justificationBuffer.push(rest);
      continue;
    }

    if (/^presenting\s+(?:problem|concern)\b/i.test(trimmed)) {
      flushJustification();
      mode = 'presenting';
      const rest = trimmed.replace(/^presenting\s+(?:problem|concern)\s*[:\-]?\s*/i, '').trim();
      if (rest) presentingBuffer.push(rest);
      continue;
    }

    if (/^prescribed\s+frequency\b/i.test(trimmed) || /^frequency\s+of\s+treatment\b/i.test(trimmed)) {
      flushJustification();
      flushPresenting();
      mode = 'frequency';
      const rest = trimmed
        .replace(/^prescribed\s+frequency(?:\s+of\s+treatment)?\s*[:\-]?\s*/i, '')
        .replace(/^frequency\s+of\s+treatment\s*[:\-]?\s*/i, '')
        .trim();
      prescribedFrequency = rest || '';
      continue;
    }

    if (
      /^discharge\s*criteria\s*\/\s*planning\b/i.test(trimmed)
      || /^discharge\s*(?:criteria|plan)\b/i.test(trimmed)
      || (/^discharge\b/i.test(trimmed) && !/^discharge\s+from\b/i.test(trimmed))
    ) {
      flushJustification();
      flushPresenting();
      mode = 'discharge';
      const rest = trimmed
        .replace(/^discharge\s*criteria\s*\/\s*planning\s*[:\-]?\s*/i, '')
        .replace(/^discharge(?:\s*(?:criteria|plan))?\s*[:\-]?\s*/i, '')
        .trim();
      // New section header resets; narrative "Discharge from…" is handled elsewhere.
      dischargePlan = rest || '';
      continue;
    }

    if (/^medically\s+necessary\b/i.test(trimmed) || /^i\s+declare\s+that\b/i.test(trimmed)) {
      flushJustification();
      flushPresenting();
      mode = null;
      continue;
    }

    if (/^(?:diagnos(?:is|es)|dx|primary\s*diagnos)/i.test(trimmed)) {
      flushJustification();
      flushPresenting();
      mode = 'dx';
      continue;
    }

    if (
      /^treatment\s+goal\s*\d*\b/i.test(trimmed)
      || /^goal\s*\d*\b/i.test(trimmed)
      || /^g\d+\b/i.test(trimmed)
    ) {
      flushJustification();
      flushPresenting();
      mode = 'goals';
      const text = stripPlanBoilerplateLabels(
        trimmed
          .replace(/^treatment\s+goal\s*\d*\s*[:.\-)\]\s]*/i, '')
          .replace(/^goal\s*\d*\s*[:.\-)\]\s]*/i, '')
          .replace(/^g\d+\s*[:.\-)\]\s]*/i, '')
          .trim()
      );
      currentGoal = {
        goalText: isBoilerplateOnlyLine(text) ? '' : text,
        projectedCompletion: null,
        durationMonths: null,
        durationLabel: null,
        parsedDateHint: null,
        objectives: []
      };
      goals.push(currentGoal);
      applyGoalDuration(currentGoal, trimmed);
      continue;
    }

    // Numbered goal titles after a "Treatment Goal" header, e.g. "1) Improve …"
    if (
      mode === 'goals'
      && currentGoal
      && !(currentGoal.objectives || []).length
      && /^\d+\)\s+\S/.test(trimmed)
    ) {
      const numberedText = stripPlanBoilerplateLabels(trimmed.replace(/^\d+\)\s+/, '').trim());
      if (numberedText) {
        if (!String(currentGoal.goalText || '').trim()) {
          currentGoal.goalText = numberedText;
        } else {
          currentGoal = emptyGoalShell(numberedText);
          goals.push(currentGoal);
        }
        applyGoalDuration(currentGoal, trimmed);
        continue;
      }
    }

    const numberedInterventions = trimmed.match(/^Interventions?(?:\s+\d+(?:\.\d+)?)?\s*:\s*(.*)$/i)
      || trimmed.match(/^Interventions?\s+\d+\.\d+\s+(.*)$/i);
    if (numberedInterventions) {
      flushJustification();
      flushPresenting();
      mode = 'interventions';
      for (const name of numberedInterventions[1].replace(/;\s*(?:modality|frequency|estimated completion|projected completion)\s*:[^,;]*/gi, '').split(/[,;]/)) pushObjectiveIntervention(currentGoal, name);
      continue;
    }

    if (isTreatmentStrategyHeader(trimmed)) {
      flushJustification();
      flushPresenting();
      mode = 'interventions';
      continue;
    }

    if (
      /^(?:objective|obj)\s*\d*(?:\.\d+|[a-z])?\b/i.test(trimmed)
      || /^o\d+(?:\.\d+)?\b/i.test(trimmed)
    ) {
      flushJustification();
      flushPresenting();
      mode = 'goals';
      const numbered = parseObjectiveMajorMinor(trimmed);
      if (numbered?.major) {
        currentGoal = ensureGoalAtIndex(goals, numbered.major, currentGoal);
      } else if (!currentGoal) {
        currentGoal = emptyGoalShell('Goal');
        goals.push(currentGoal);
      }
      const text = stripPlanBoilerplateLabels(
        stripObjectiveHeader(
          trimmed
            .replace(/^(?:objective|obj)\s+\d+(?:\.\d+|[a-z])?\s*[:.\-)\]\s]*/i, '')
            .replace(/^o\d+(?:\.\d+)?\s*[:.\-)\]\s]*/i, '')
            .trim() || trimmed
        )
      );
      // Header-only lines ("Objective 1.1") still open an objective; body arrives on following lines.
      if (isBoilerplateOnlyLine(text) && !/^(?:objective|obj)\s*\d+/i.test(trimmed) && !/^o\d+/i.test(trimmed)) {
        continue;
      }
      const scales = parseScalePair(text);
      const directionHint = keywordScaleDirection(text);
      currentGoal.objectives.push(
        finalizeObjective({
          objectiveText: isBoilerplateOnlyLine(text) ? '' : text,
          scaleCurrent: scales.scaleCurrent,
          scaleTarget: scales.scaleTarget,
          scaleDirection: inferScaleDirection(scales.scaleCurrent, scales.scaleTarget, directionHint),
          measurementMethod: null,
          projectedCompletion: null,
          interventions: []
        })
      );
      continue;
    }

    if (
      /^estimated\s+completion\b/i.test(trimmed)
      || /^projected(?:\s+(?:time\s+to\s+)?completion)?\b/i.test(trimmed)
      || /^timeframe\b/i.test(trimmed)
      || /^target\s+date\b/i.test(trimmed)
    ) {
      mode = 'completion';
      const objective = currentGoal?.objectives.at(-1);
      if (objective && /^target\s+date\b/i.test(trimmed)) {
        (objective.targetCandidates ||= []).push(...calendarCandidates(trimmed));
        mode = 'goals';
        continue;
      }
      const rest = trimmed
        .replace(/^estimated\s+completion\s*[:\-]?\s*/i, '')
        .replace(/^projected(?:\s+(?:time\s+to\s+)?completion)?\s*[:\-]?\s*/i, '')
        .replace(/^timeframe\s*[:\-]?\s*/i, '')
        .replace(/^target\s+date\s*[:\-]?\s*/i, '');
      if (applyGoalDuration(currentGoal, rest) || applyGoalDuration(currentGoal, trimmed)) {
        continue;
      }
      const dateHit = parseDateLoose(rest) || parseDateLoose(trimmed);
      if (currentGoal && dateHit) {
        currentGoal.parsedDateHint = dateHit;
      }
      continue;
    }

    if (mode === 'completion') {
      if (!applyGoalDuration(currentGoal, trimmed)) {
        const dateHit = parseDateLoose(trimmed);
        if (currentGoal && dateHit) currentGoal.parsedDateHint = dateHit;
      }
      continue;
    }

    if (mode === 'interventions' || looksLikeInterventionCatalogLine(trimmed)) {
      flushJustification();
      flushPresenting();
      const name = parseInterventionNameFromStrategyLine(trimmed);
      if (name) pushObjectiveIntervention(currentGoal, name);
      mode = 'interventions';
      continue;
    }

    if (mode === 'discharge') {
      dischargePlan = [dischargePlan, trimmed].filter(Boolean).join('\n');
      continue;
    }

    if (mode === 'presenting') {
      presentingBuffer.push(trimmed);
      continue;
    }

    if (mode === 'frequency') {
      prescribedFrequency = [prescribedFrequency, trimmed].filter(Boolean).join(' ').trim();
      continue;
    }

    if (mode === 'justification') {
      justificationBuffer.push(trimmed);
      continue;
    }

    if (mode === 'dx') continue;

    if (mode === 'goals' && currentGoal) {
      // Continuation lines for long objectives / goals
      if (isBoilerplateOnlyLine(trimmed)) continue;
      if (looksLikeInterventionCatalogLine(trimmed) || isTreatmentStrategyHeader(trimmed)) {
        const name = parseInterventionNameFromStrategyLine(trimmed);
        if (name) pushObjectiveIntervention(currentGoal, name);
        mode = 'interventions';
        continue;
      }
      const cleaned = stripPlanBoilerplateLabels(trimmed);
      if (!cleaned) continue;
      const lastObj = currentGoal.objectives[currentGoal.objectives.length - 1];
      if (lastObj) {
        lastObj.objectiveText = stripPlanBoilerplateLabels(
          stripObjectiveHeader(`${lastObj.objectiveText} ${cleaned}`.trim())
        );
        const scales = parseScalePair(lastObj.objectiveText);
        if (scales.scaleCurrent != null) lastObj.scaleCurrent = scales.scaleCurrent;
        if (scales.scaleTarget != null) lastObj.scaleTarget = scales.scaleTarget;
        lastObj.scaleDirection = inferScaleDirection(
          lastObj.scaleCurrent,
          lastObj.scaleTarget,
          keywordScaleDirection(lastObj.objectiveText)
        );
        finalizeObjective(lastObj);
      } else {
        currentGoal.goalText = stripPlanBoilerplateLabels(
          `${currentGoal.goalText} ${cleaned}`.trim()
        );
        applyGoalDuration(currentGoal, trimmed);
      }
      continue;
    }


  }

  flushJustification();
  flushPresenting();

  // If no explicit goals but free text exists, stash as a single goal
  if (!goals.length && raw.length > 40) {
    const body = raw.slice(0, 4000);
    goals.push({
      goalText: body.split('\n').find((l) => cleanLine(l)) || 'Imported treatment plan',
      projectedCompletion: null,
      durationMonths: null,
      durationLabel: null,
      parsedDateHint: null,
      objectives: []
    });
  }

  for (const goal of goals) {
    finalizeGoal(goal);
    for (const [index, objective] of goal.objectives.entries()) {
      const inline = objective.objectiveText.split(/\btarget\s+date\s*[:\-]?\s*/i).slice(1);
      const targets = [...new Set([...(objective.targetCandidates || []), ...inline.flatMap(calendarCandidates)])];
      delete objective.targetCandidates;
      if (targets.length === 1 && targets[0]) objective.projectedCompletion = targets[0];
      else if (targets.length) {
        objective.targetDateNeedsReview = true;
        dateWarnings.push('Goal ' + (goals.indexOf(goal)+1) + ', objective ' + (index+1)
        + ' has ambiguous target dates (' + targets.map(day=>day || 'unreadable').join(', ') + '). Choose its target date.');
      }
    }
    if (!goal.durationMonths && goal.projectedCompletion && /^\d{4}-\d{2}-\d{2}$/.test(goal.projectedCompletion)) {
      goal.parsedDateHint = goal.parsedDateHint || goal.projectedCompletion;
      goal.projectedCompletion = null;
    }
  }

  const structuredGoals = (preserveGrouping ? goals : expandGoalsOnePerObjective(goals)).filter(
    (g) => String(g.goalText || '').trim() || (g.objectives || []).some((o) => String(o.objectiveText || '').trim())
  );

  const primaryDiagnosisIndex = Math.max(
    0,
    diagnoses.findIndex((d) => d.isPrimary)
  );

  const effectiveDate = effectiveDates.length && effectiveDates.every(d => d === effectiveDates[0]) ? effectiveDates[0] : null;
  if (effectiveDates.length && !effectiveDate) dateWarnings.push('Review the plan effective dates (' +
    [...new Set(effectiveDates)].map(day=>day || 'unreadable').join(', ') + ') and choose the intended date.');
  const signatures = [...new Set(signatureDates)];
  if (effectiveDate && signatures.some(day => day < effectiveDate)) dateWarnings.push('A source signature precedes the plan effective date. Confirm the intended effective date.');
  return {
    dateReview: {objectiveConflicts:structuredGoals.flatMap((goal,goalIndex)=>goal.objectives.flatMap((obj,objectiveIndex)=>
      obj.targetDateNeedsReview ? [{goalIndex, objectiveIndex, objectiveText:obj.objectiveText}] : [])), effectiveDates:[...new Set(effectiveDates.filter(Boolean))], signatureDates:signatures, warnings:dateWarnings},
    // Missing source dates stay missing. The review form can offer today's
    // local calendar date without claiming it was read from the source text.
    effectiveDate,
    sourceReviewSchedule,
    unresolved: evidence.unresolved,
    diagnoses: diagnoses.map((d, i) => ({
      ...d,
      isPrimary: i === (primaryDiagnosisIndex >= 0 ? primaryDiagnosisIndex : 0)
    })),
    primaryDiagnosisIndex: primaryDiagnosisIndex >= 0 ? primaryDiagnosisIndex : 0,
    diagnosticJustification: diagnosticJustification || null,
    presentingProblem: presentingProblem ? String(presentingProblem).trim() : null,
    prescribedFrequency: prescribedFrequency ? String(prescribedFrequency).trim() : null,
    dischargePlan: dischargePlan ? String(dischargePlan).trim() : null,
    goals: structuredGoals
  };
}

export default {
  parseTreatmentPlanText,
  expandGoalsOnePerObjective,
  inferScaleDirection,
  parseDurationMonths,
  completionDateFromDurationMonths,
  isObjectiveScaleValid
};

/** Read legacy scale anchors from the approved objective text. Stored anchors
 * remain authoritative; this does not rewrite a plan or supply invented scores. */
export function withRecordedObjectiveScale(objective) {
  if (objective.skipScale === true || /^alternate measure:/i.test(objective.measurement_method || '')) return objective;
  const parsed=parseScalePair(objective.objective_text || objective.objectiveText || '');
  const baseline=objective.scale_start ?? objective.scaleStart ?? parsed?.scaleCurrent ?? null;
  const target=objective.scale_target ?? objective.scaleTarget ?? parsed?.scaleTarget ?? null;
  return {...objective,scale_start:baseline,scale_target:target,
    scale_direction:objective.scale_direction || inferScaleDirection(baseline,target)};
}
