// Pure fraction presentation and geometry helpers. Stored values remain unit fractions.
export const FRACTION_GEOMETRY = Object.freeze({ barWidth: 100, barHeight: 24, squareSize: 80, circleCenter: 46, circleRadius: Math.sqrt(6400 / Math.PI) });

export function fractionLabel(denominator, mode = 'fraction') {
  if (!Number.isInteger(denominator) || denominator < 1) return '';
  if (mode === 'fraction') return denominator === 1 ? '1' : `1/${denominator}`;
  let remainder = denominator;
  while (remainder % 2 === 0) remainder /= 2;
  while (remainder % 5 === 0) remainder /= 5;
  const value = (mode === 'percent' ? 100 : 1) / denominator;
  const digits = mode === 'percent' ? 2 : 3;
  const rendered = Number(value.toFixed(digits));
  const exact = remainder === 1 && Math.abs(rendered - value) < 1e-12;
  return `${exact ? '' : '≈'}${rendered}${mode === 'percent' ? '%' : ''}`;
}

export function sumFractionPieces(pieces) {
  const gcd = (a, b) => b === 0n ? a : gcd(b, a % b);
  let numerator = 0n, denominator = 1n;
  for (const piece of pieces) {
    const d = BigInt(piece.d);
    const count = BigInt(piece.shape === 'partitioned-circle' ? new Set(piece.shaded || []).size : 1);
    numerator = numerator * d + count * denominator;
    denominator *= d;
    const divisor = gcd(numerator, denominator);
    numerator /= divisor;
    denominator /= divisor;
  }
  return denominator === 1n ? String(numerator) : `${numerator}/${denominator}`;
}

export function fractionDimensions(piece) {
  if (piece.shape === 'circle' || piece.shape === 'partitioned-circle') return { width: 92, height: 92 };
  return { width: (piece.shape === 'square' ? 80 : 100) / piece.d, height: piece.shape === 'square' ? 80 : 24 };
}

export function boundedFractionCoordinate(value, maximum) {
  return Math.round(Math.max(0, Math.min(maximum, value)) * 1000) / 1000;
}

// Align both horizontal edges and rows, without pulling unrelated pieces together.
// Tolerance is in logical board units; callers convert a screen-pixel threshold.
export function snapFractionPiece(piece, pieces, tolerance = 4) {
  if (!['bar', 'square'].includes(piece.shape) || piece.rotation % 360 !== 0) return { x: piece.x, y: piece.y, guides: [] };
  const own = fractionDimensions(piece);
  let x = piece.x, y = piece.y, bestX = tolerance + 1, bestY = tolerance + 1;
  const guides = [];
  for (const other of pieces) {
    if (other.id === piece.id || other.shape !== piece.shape || other.rotation % 360 !== 0) continue;
    const dimensions = fractionDimensions(other);
    const nearRow = Math.abs(other.y - piece.y) <= tolerance;
    const adjacentRow = Math.abs(other.y + dimensions.height - piece.y) <= tolerance || Math.abs(other.y - (piece.y + own.height)) <= tolerance;
    if (!nearRow && !adjacentRow) continue;
    const xCandidates = [other.x, other.x + dimensions.width, other.x - own.width, other.x + dimensions.width - own.width];
    for (const value of xCandidates) {
      const distance = Math.abs(piece.x - value);
      if (distance <= tolerance && distance < bestX) { bestX = distance; x = value; }
    }
    const horizontalOverlap = piece.x < other.x + dimensions.width + tolerance && piece.x + own.width > other.x - tolerance;
    if (!horizontalOverlap) continue;
    const yCandidates = [other.y, other.y + dimensions.height, other.y - own.height];
    for (const value of yCandidates) {
      const distance = Math.abs(piece.y - value);
      if (distance <= tolerance && distance < bestY) { bestY = distance; y = value; }
    }
  }
  if (bestX <= tolerance) guides.push({ axis: 'x', value: x });
  if (bestY <= tolerance) guides.push({ axis: 'y', value: y });
  return { x, y, guides };
}
