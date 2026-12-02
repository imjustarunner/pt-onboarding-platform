import { isSchoolCareBridgeHost, isSchoolCareBridgePath } from './schoolCareBridge.js';

export function schoolPortalLoaderLogo(route, hostname, activeBrand) {
  return activeBrand || isSchoolCareBridgePath(route.path) || isSchoolCareBridgeHost(hostname)
    || route.meta?.schoolCareBridgeEntry ? '/assets/schoolcarebridge/icon.png' : null;
}
