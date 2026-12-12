import {formatAuditTimestamp} from './formatDate.js';

export function diagnosisHistoryDates(record) {
  if (!record) return '';
  const dates = [];
  if (record.serviceDate) dates.push('Service date ' + formatAuditTimestamp(record.serviceDate, {dateOnly:true}));
  if (record.effectiveDate) dates.push('Effective date ' + formatAuditTimestamp(record.effectiveDate, {dateOnly:true}));
  if (record.approvedAt && ['signed_intake','approved_import','intake'].includes(record.source || record.kind))
    dates.push('Signed or approved ' + formatAuditTimestamp(record.approvedAt));
  else if (record.intakeApprovedAt) dates.push('Intake approved ' + formatAuditTimestamp(record.intakeApprovedAt));
  if (record.signedAt) dates.push('Signed ' + formatAuditTimestamp(record.signedAt));
  if (['chart','reviewed_chart'].includes(record.source || record.kind) && (record.recordedAt || record.approvedAt))
    dates.push('Updated ' + formatAuditTimestamp(record.recordedAt || record.approvedAt));
  if (!dates.length && record.documentedAt) dates.push('Source date ' + formatAuditTimestamp(record.documentedAt));
  return dates.join(' · ') || 'Date unavailable';
}
