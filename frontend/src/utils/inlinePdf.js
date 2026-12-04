import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

// Pair the compatibility build with its bundled worker. The modern PDF.js
// instance used by other screens can select a different worker independently.
GlobalWorkerOptions.workerSrc = workerUrl;

export function openInlinePdf({ url, bytes, withCredentials = false }) {
  // PDF.js transfers its input to the worker. Keep the authenticated download
  // available for retries, switching editors, and the browser's PDF viewer.
  const source = bytes ? { data: bytes.slice() } : { url, withCredentials };
  return getDocument({ ...source, isEvalSupported: false });
}
