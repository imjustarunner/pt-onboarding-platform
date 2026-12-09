// HTTP servers cannot inspect browser-local authentication. Move the legacy
// address to the canonical family host; its existing guard handles sign-in.
export function legacyGuardianHttpDestination(hostname, originalUrl) {
  if (String(hostname || '').toLowerCase() !== 'app.itsco.health') return null;
  if (!/^\/(?:itsco\/)?guardian(?:[/?]|$)/.test(String(originalUrl || '')) || /[\\\r\n]/.test(originalUrl)) return null;
  const url = new URL(originalUrl, 'https://app.itsco.health');
  if (url.searchParams.has('previewMode') || url.searchParams.has('portal') && url.searchParams.get('portal').toLowerCase() !== 'itsco') return null;
  return `https://auricwell.com/itsco${url.pathname.replace(/^\/itsco(?=\/)/, '')}${url.search}`;
}
