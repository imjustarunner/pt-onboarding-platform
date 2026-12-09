// Vision may read a form column before its handwritten answers. Associate intake
// cells by coordinates, on whichever PDF page contains the intake table or legacy inline layout.
import { extractSpatialPacketFields } from './paperPacketSpatialExtractor.js';

export function paperDemographicsTableText(annotation) {
  if (!annotation?.pages?.length) return '';
  const spatial = extractSpatialPacketFields([{ page: 1, fullTextAnnotation: annotation }]);
  return spatial.demographicsText || '';
}
