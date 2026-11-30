/** Logical number-line math, independent of rendered size and viewport zoom. */
export function numberLineTicks(state) {
  const count = Math.round((state.max - state.min) / state.step);
  if (!Number.isFinite(count) || count < 1 || count > 40 || state.step <= 0) return [];
  return Array.from({ length: count + 1 }, (_, i) => Number((state.min + i * state.step).toFixed(3)));
}
export function numberLineValueAt(position, state, start = 44, length = 552) {
  const count = Math.round((state.max - state.min) / state.step);
  if (!Number.isFinite(position) || !Number.isFinite(count) || count < 1 || count > 40 || state.step <= 0 || length <= 0) return state.min;
  const tick = Math.max(0, Math.min(count, Math.round((position - start) / length * count)));
  return Number((state.min + tick * state.step).toFixed(3));
}
export function numberLineLabel(value, notation = 'decimal') {
  if (!Number.isFinite(value)) return '—';
  const normalized = Number(value.toFixed(3));
  if (notation !== 'fraction' || Number.isInteger(normalized)) return String(normalized).replace('-', '−');
  const gcd = (a, b) => b ? gcd(b, a % b) : a;
  const numerator = Math.round(Math.abs(normalized) * 1000), divisor = gcd(numerator, 1000);
  return `${normalized < 0 ? '−' : ''}${numerator / divisor}/${1000 / divisor}`;
}
