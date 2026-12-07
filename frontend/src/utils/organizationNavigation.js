// Navigation guards run concurrently. Explicit picks also invalidate work when
// the selected URL is already displayed and Vue Router skips beforeEach.
let revision = 0;

export function beginOrganizationNavigation() {
  return ++revision;
}

export function captureOrganizationNavigation(auth, expectedRevision = revision) {
  const actorId = auth.user?.id;
  const visit = auth.loginVisitId;
  return () => revision === expectedRevision && auth.user?.id === actorId && auth.loginVisitId === visit;
}
