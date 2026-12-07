// The request marker distinguishes complete chart OCR from older packet extracts.
// On completion it is part of the authenticated encryption context for the result.
export const chartOcrMode = 'whole_document';
export function requestOcrMode(row) {
  try { return JSON.parse(row?.encryption_aad)?.mode === chartOcrMode ? chartOcrMode : null; }
  catch { return null; }
}

export function renderDocumentPages(responses, pageCount) {
  if (!Number.isSafeInteger(pageCount) || pageCount < 1 || responses.length !== pageCount) {
    throw new Error('Extraction did not return every page. Retry the document.');
  }
  const pages = new Map();
  for (const response of responses) {
    const page = Number(response?.context?.pageNumber);
    if ((response?.error?.code || response?.error?.message) || !Number.isSafeInteger(page) || page < 1 || page > pageCount || pages.has(page)) {
      throw new Error('Extraction returned an incomplete or ambiguous page. Retry the document.');
    }
    pages.set(page, String(response.fullTextAnnotation?.text || response.textAnnotations?.[0]?.description || '').trim());
  }
  if (![...pages.values()].some(Boolean)) throw new Error('No readable text was found in this document.');
  return Array.from({length:pageCount}, (_, index) => {
    const page = index + 1;
    return [`[Page ${page}]`, pages.get(page)].filter(Boolean).join('\n');
  }).join('\n\n');
}
