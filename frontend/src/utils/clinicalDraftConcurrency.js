const revisionErrorCodes = new Set(['CLINICAL_DRAFT_CONFLICT', 'CLINICAL_DRAFT_REVISION_REQUIRED']);

export function isClinicalDraftRevisionError(error) {
  return revisionErrorCodes.has(error?.response?.data?.error?.code);
}

export const clinicalDraftConflictMessage = 'This draft has a newer saved version. Your current text is still here, and automatic saving is paused. Copy your changes before reopening the saved draft to compare versions.';
