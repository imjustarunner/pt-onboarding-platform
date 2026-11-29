export function textConsentStateLabel(choice) {
  switch (choice?.state) {
    case 'on': return 'On · opted in by texting START';
    case 'verbal': return 'On · verbal consent';
    case 'on_other': return 'On · consent on file';
    case 'pending': return 'Consent saved · activation pending';
    case 'opted_out': return `Off · ${choice.keyword || 'opted out'}`;
    case 'stopped': return 'Off · STOP';
    case 'inactive': return 'START received · currently unavailable';
    default: return 'Awaiting consent';
  }
}
