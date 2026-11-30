import baseline from './vitest.nov30-retest.config.js';
export default {
  
  test:{environment:'node',restoreMocks:true,maxWorkers:2,env:{SKIP_DB_CONNECT:'1',SKIP_CLINICAL_DB_CONNECT:'1'},
    include:[...new Set([...baseline.test.include,
      "src/services/__tests__/appointmentScheduleLocks.test.js",
      "src/services/__tests__/appointmentCalendarLocks.test.js",
      "src/services/__tests__/appointmentBookingHistory.test.js",
      "src/services/__tests__/safetyPlansAppointment.test.js",
      "src/services/__tests__/safetyPlans.test.js",
      "src/services/__tests__/scheduling.appointmentReschedule.test.js",
      "src/services/__tests__/scheduling.officeMove.test.js",
      "src/services/__tests__/clinicalDraftSessionContext.test.js",
      "src/services/__tests__/clinicalSessionRecording.test.js",
      "src/services/__tests__/attendanceLetterPdf.test.js",
      "src/services/__tests__/attendanceLetterDelivery.test.js",
      "src/services/__tests__/clinicalDraftAttendanceIntent.test.js",
      "src/controllers/__tests__/scheduling.appointmentReschedule.test.js",
      "src/controllers/__tests__/officeRescheduleTimezone.test.js",
      "src/services/__tests__/scheduleSummaryPrivacy.service.test.js",
      "src/utils/__tests__/scheduling.officeCalendarSummary.test.js",
      "src/models/__tests__/scheduling.calendarWeek.test.js",
])]
  }
};
