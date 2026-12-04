const plotlinePrimary = '#294F40';
const plotlineAccent = '#D96F56';

function color(value, fallback) {
  const hex = typeof value === 'string' ? value.trim() : '';
  if (/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  if (/^#[0-9a-f]{3}$/i.test(hex)) {
    return '#' + Array.from(hex.slice(1), digit => digit.repeat(2)).join('');
  }
  return fallback;
}

const channels = hex => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));

function mix(from, to, amount) {
  const target = channels(to);
  const mixed = channels(from).map((channel, index) => (
    Math.round(channel + (target[index] - channel) * amount).toString(16).padStart(2, '0')
  ));
  return '#' + mixed.join('');
}

function luminance(hex) {
  const [red, green, blue] = channels(hex).map(channel => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function readableColor(seed, backgrounds, destination, minimumRatio) {
  const levels = backgrounds.map(luminance);
  for (let step = 0; step <= 100; step++) {
    const candidate = mix(seed, destination, step / 100);
    const value = luminance(candidate);
    if (levels.every(level => (Math.max(level, value) + 0.05) / (Math.min(level, value) + 0.05) >= minimumRatio)) {
      return candidate;
    }
  }
  return destination;
}

export function resolveLearningTheme({ primary, secondary, accent, dark }) {
  const primaryColor = color(primary, plotlinePrimary);
  const secondaryColor = color(secondary, primaryColor);
  const accentColor = color(accent, color(primary, plotlineAccent));
  const paper = dark ? mix('#11151B', secondaryColor, 0.07) : '#FAF9F7';
  const card = dark ? mix('#1B2028', secondaryColor, 0.06) : '#FFFFFF';
  const soft = dark ? mix('#262D36', secondaryColor, 0.10) : mix('#FFFFFF', secondaryColor, 0.07);
  const surfaces = [paper, card, soft];
  const readableEnd = dark ? '#FFFFFF' : '#000000';
  // Keep the brand color visible against the surface while maintaining button text contrast.
  const onAction = dark ? '#11151B' : '#FFFFFF';
  const action = readableColor(primaryColor, [...surfaces, onAction], readableEnd, 4.5);
  const link = readableColor(primaryColor, surfaces, readableEnd, 6);
  const focus = readableColor(accentColor, surfaces, readableEnd, 4.5);

  return {
    colorScheme: dark ? 'dark' : 'light',
    '--learning-paper': paper,
    '--learning-card': card,
    '--learning-soft': soft,
    '--learning-ink': dark ? '#EDF1F5' : '#192735',
    '--learning-muted': dark ? '#B9C4D1' : '#536271',
    '--learning-line': dark ? '#43505E' : '#CFD6DD',
    '--learning-action': action,
    '--learning-action-hover': mix(action, readableEnd, 0.16),
    '--learning-on-action': onAction,
    '--learning-link': link,
    '--learning-focus': focus,
    '--learning-warm': dark ? '#3D302B' : '#FAEDE6',
    '--learning-warm-ink': dark ? '#F4C0AA' : '#7B422D',
    '--learning-error': dark ? '#FFC3B6' : '#8C3326',
    '--learning-error-bg': dark ? '#40251E' : '#FFF0EC'
  };
}
