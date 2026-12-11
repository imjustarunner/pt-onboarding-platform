/**
 * Shared "school_year" label helpers for the `clients.school_year` column, stored as `YYYY-YYYY`
 * (e.g. "2025-2026"). Portal default year switches on the last Monday of July
 * (see schoolYearCalendar.js); before that Monday in July, prior year remains current.
 */
import { lastWeekdayOfMonth } from './schoolYearCalendar.js';

export function normalizeSchoolYearLabel(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const m = s.match(/^(\d{4})\s*-\s*(\d{4})$/);
  if (m) return `${m[1]}-${m[2]}`;
  const m2 = s.match(/^(\d{4})\s*\/\s*(\d{4})$/);
  if (m2) return `${m2[1]}-${m2[2]}`;
  // Tolerate "2025 2026" / "2025–2026" dirty labels from imports
  const m3 = s.match(/^(\d{4})\s*[–—\s]\s*(\d{4})$/);
  if (m3) return `${m3[1]}-${m3[2]}`;
  // Tolerate "2026-27" short range
  const mShort = s.match(/^(\d{4})\s*[-/–—]\s*(\d{2})$/);
  if (mShort) return `${mShort[1]}-${mShort[1].slice(0, 2)}${mShort[2]}`;
  // Normalize bare 4-digit year (e.g. "2026") to "2026-2027"
  const mSingle = s.match(/^(\d{4})$/);
  if (mSingle) {
    const start = parseInt(mSingle[1], 10);
    return `${start}-${start + 1}`;
  }
  return s;
}

/**
 * Enrollment school year (June–May):
 * - June through December of year Y -> "Y-(Y+1)" (e.g. Dec 10, 2026 -> "2026-2027", June 2027 -> "2027-2028")
 * - January through May of year Y   -> "(Y-1)-Y" (e.g. May 2027 -> "2026-2027")
 */
export function computeEnrollmentSchoolYearLabel(now = new Date()) {
  const d = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  return m >= 6 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}

/**
 * Fixed dropdown options for school_year (YYYY-YYYY), centered around the
 * current June–May enrollment school year.
 */
export function buildSchoolYearOptions(currentValue = null, now = new Date()) {
  const current = computeEnrollmentSchoolYearLabel(now);
  const startYear = parseInt(String(current).slice(0, 4), 10);
  const set = new Set();
  for (let offset = -2; offset <= 2; offset += 1) {
    const y = startYear + offset;
    set.add(`${y}-${y + 1}`);
  }
  const normalized = normalizeSchoolYearLabel(currentValue);
  if (normalized && /^\d{4}-\d{4}$/.test(normalized)) {
    set.add(normalized);
  }
  return Array.from(set).sort();
}

function ymdLocal(d) {
  if (!(d instanceof Date) || !Number.isFinite(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * School year label for "now" (e.g. after last Monday of July 2026 → "2026-2027").
 * Aligns portal default year with July rollover automation.
 */
export function computeCurrentSchoolYearLabel(now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  if (m < 7) {
    return `${y - 1}-${y}`;
  }
  if (m > 7) {
    return `${y}-${y + 1}`;
  }
  // July: switch on/after last Monday of July
  const rollover = lastWeekdayOfMonth(y, 7, 1);
  const today = ymdLocal(now);
  const rolloverYmd = ymdLocal(rollover);
  if (rolloverYmd && today && today >= rolloverYmd) {
    return `${y}-${y + 1}`;
  }
  return `${y - 1}-${y}`;
}

function parseSchoolYearDate(dateLike) {
  if (dateLike instanceof Date && Number.isFinite(dateLike.getTime())) return dateLike;
  const s = String(dateLike || '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  const d = new Date(s);
  return Number.isFinite(d.getTime()) ? d : null;
}

/** True when the date falls in the active school year (last Monday of July rollover). */
export function isDateInCurrentSchoolYear(dateLike, now = new Date()) {
  const dt = parseSchoolYearDate(dateLike);
  if (!dt) return false;
  return computeCurrentSchoolYearLabel(dt) === computeCurrentSchoolYearLabel(now);
}

/** Prior roster year for a label (2026-2027 → 2025-2026). */
export function previousSchoolYearLabel(label = null) {
  const current = normalizeSchoolYearLabel(label) || computeCurrentSchoolYearLabel();
  const m = String(current).match(/^(\d{4})-(\d{4})$/);
  if (!m) return null;
  const start = parseInt(m[1], 10);
  return `${start - 1}-${start}`;
}

/**
 * Inclusive start / exclusive end dates for a school-year label.
 * Matches portal rollover: last Monday of July.
 */
export function schoolYearDateRange(label = null) {
  const year = normalizeSchoolYearLabel(label) || computeCurrentSchoolYearLabel();
  const m = String(year).match(/^(\d{4})-(\d{4})$/);
  if (!m) return null;
  const startY = parseInt(m[1], 10);
  const endY = parseInt(m[2], 10);
  const start = lastWeekdayOfMonth(startY, 7, 1);
  const end = lastWeekdayOfMonth(endY, 7, 1);
  return {
    schoolYear: year,
    startYmd: ymdLocal(start),
    endYmdExclusive: ymdLocal(end)
  };
}

/** PYU-style short year label (YYYY-YY). */
export function computeCurrentSchoolYearShort(now = new Date()) {
  const full = computeCurrentSchoolYearLabel(now);
  const m = String(full || '').match(/^(\d{4})-(\d{4})$/);
  if (!m) return full;
  return `${m[1]}-${m[2].slice(-2)}`;
}

/** Current year plus optional prior labels (prefer API-driven roster years in school portal). */
export function buildSchoolYearPickerOptions(now = new Date(), priorCount = 0) {
  const current = computeCurrentSchoolYearLabel(now);
  const m = String(current).match(/^(\d{4})-(\d{4})$/);
  if (!m) return [current];
  let start = parseInt(m[1], 10);
  const out = [current];
  for (let i = 0; i < priorCount; i += 1) {
    start -= 1;
    out.push(`${start}-${start + 1}`);
  }
  return out;
}

/** Prior roster years from server data — excludes the current label. */
export function priorSchoolYearsFromAvailable(availableYears = [], currentLabel = null) {
  const current = normalizeSchoolYearLabel(currentLabel) || computeCurrentSchoolYearLabel();
  const seen = new Set();
  const out = [];
  for (const raw of availableYears || []) {
    const label = normalizeSchoolYearLabel(raw);
    if (!label || label === current || seen.has(label)) continue;
    seen.add(label);
    out.push(label);
  }
  return out.sort((a, b) => String(b).localeCompare(String(a)));
}
