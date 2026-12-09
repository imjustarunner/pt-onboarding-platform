import { describe, it, expect } from 'vitest';
import { legacyGuardianHttpDestination as destination } from '../legacyGuardianHttpRedirect.js';
describe('legacy family HTTP redirect', () => {
  it.each(['/guardian', '/guardian/', '/itsco/guardian', '/guardian/messages?clientId=42&tab=insurance'])('moves %s before serving the SPA', path => {
    expect(destination('app.itsco.health', path)).toBe(`https://auricwell.com/itsco${path.replace(/^\/itsco/, '')}`);
  });
  it.each([
    ['auricwell.com', '/itsco/guardian'], ['app.mh4kidz.com', '/guardian'],
    ['app.itsco.health', '/guardian?previewMode=1'], ['app.itsco.health', '/guardian?previewMode='],
    ['app.itsco.health', '/guardian?portal=nlu'], ['app.itsco.health', '/api/guardian'],
    ['app.itsco.health', '/guardian-other'], ['app.itsco.health', '/itsco/login'],
    ['app.itsco.health', '/guardian/\\evil.example'], ['app.itsco.health', '//evil.example/guardian']
  ])('leaves non-family or preview request %s %s alone', (host, path) => expect(destination(host, path)).toBeNull());
  it('keeps the destination origin fixed even with an external redirect query', () => {
    expect(destination('app.itsco.health', '/guardian?redirect=https://evil.example')).toBe('https://auricwell.com/itsco/guardian?redirect=https://evil.example');
  });
});
