export const meetingHistoryCategories = {
  administrative: 'All administrative',
  admin: 'Admin meeting',
  cpa: 'CPA meeting',
  mentorship: 'Mentorship',
  huddle: 'Huddle',
  leadership_circle: 'Leadership circle',
  supervisors_meeting: 'Supervisors meeting',
  training: 'Training',
  supervision: 'Individual supervision',
  group_supervision: 'Group supervision',
  general: 'General team meeting',
  town_hall: 'Town hall',
  interview: 'Interview',
  evaluation: 'Evaluation'
};

export const administrativeMeetingCategories = ['admin', 'cpa', 'mentorship', 'huddle', 'leadership_circle', 'supervisors_meeting'];

export function canViewStaffMeetingHistory(user) {
  return ['admin', 'support', 'super_admin', 'superadmin'].includes(String(user?.effectiveRole || user?.role || '').toLowerCase());
}
