import pool from '../config/database.js';
import { documentedServiceLocation } from '../../../frontend/src/utils/clinicalEncounterRequirements.js';

// Read only the named service site on this encounter. A site can be retired
// after the visit. An existing historical label always takes precedence.
export async function withBookedServiceLocation(session, metadata = {}, db = pool) {
  if (!session || !session.service_location_id || !session.agency_id ||
      metadata.sessionContext?.locationCleared || documentedServiceLocation(metadata, session).locationLabel) return session;
  const [[site]] = await db.execute(
    'SELECT name, place_of_service FROM agency_service_locations WHERE id=? AND agency_id=?',
    [session.service_location_id, session.agency_id]
  );
  return site ? { ...session, location_label: site.name, place_of_service: session.place_of_service || site.place_of_service } : session;
}
