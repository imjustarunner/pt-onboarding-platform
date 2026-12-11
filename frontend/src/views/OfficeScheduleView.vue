<template>
  <div class="office-schedule">
    <section v-if="showOfficeApprovals && canManageSchedule" class="building-approval-workspace">
      <button class="btn btn-secondary" @click="closeOfficeApprovals">← Building Master grid</button>
      <OfficeApprovalsView @decided="loadGrid" />
    </section>
    <div v-show="!showOfficeApprovals || !canManageSchedule">
    <div class="header" data-tour="buildings-schedule-header">
      <div>
        <h3 style="margin: 0;" data-tour="buildings-schedule-title">Building Master</h3>
        <div class="subtitle" data-tour="buildings-schedule-subtitle">
          Weekly office grid (7am–9pm)
          <span v-if="officeTimezoneLabel"> · Times are in {{ officeTimezoneLabel }}</span>
        </div>
      </div>
      <div class="controls" data-tour="buildings-schedule-controls">
        <router-link v-if="canManageSchedule" class="btn btn-primary btn-sm" :to="officeApprovalsTo">Office approvals<span v-if="officeApprovalCount !== null"> · {{ officeApprovalCount }}</span></router-link>
        <div class="field" data-tour="buildings-schedule-week">
          <label>Week of</label>
          <input v-model="weekStart" type="date" @change="loadGrid" :disabled="!officeId" />
        </div>
        <div class="btn-group">
          <button class="btn btn-secondary btn-sm" @click="goToPreviousWeek" :disabled="loading || !officeId">Previous week</button>
          <button class="btn btn-secondary btn-sm" @click="goToNextWeek" :disabled="loading || !officeId">Next week</button>
          <button class="btn btn-secondary btn-sm" @click="goToCurrentWeek" :disabled="loading || !officeId">Current week</button>
        </div>
        <button class="btn btn-secondary btn-sm" @click="toggleWeekStartMode" :disabled="loading || !officeId">
          {{ weekStartMode === 'MONDAY' ? 'Mon' : 'Sun' }} start
        </button>
        <button class="btn btn-secondary btn-sm" @click="loadGrid" :disabled="loading || !officeId">Refresh</button>
      </div>
    </div>

    <div v-if="!officeId" class="muted">Select a building above to view the schedule.</div>
    <div v-else-if="error" class="error-box">{{ error }}</div>
    <div v-else-if="loading && !grid" class="loading">Loading…</div>
    <div v-if="successToast" class="success-toast">{{ successToast }}</div>

    <UnassignedOfficeRequests v-if="grid" :requests="grid.unassignedRoomRequests || []" :review-path="canManageSchedule ? officeApprovalsTo : ''" @review="openRequestReview" />

    <div v-if="grid" class="grid-wrap" data-tour="buildings-schedule-gridwrap">
      <div class="office-schedule-legend" data-tour="buildings-schedule-legend">
        <div class="legend-item"><span class="dot open"></span> Open</div>
        <div class="legend-item"><span class="dot requested"></span> Requested (pending)</div>
        <div class="legend-item"><span class="dot assigned_available"></span> Assigned</div>
        <div class="legend-item"><span class="dot office_gap_blocked"></span> Blocked between sessions</div>
        <div class="legend-item"><span class="dot assigned_temporary"></span> Temporary hold</div>
        <div class="legend-item"><span class="dot assigned_booked"></span> Booked</div>
        <div class="legend-item"><span class="dot company_hold"></span> Company hold</div>
        <div class="legend-item"><span class="dot conflict"></span> Conflict</div>
        <div class="legend-item"><span class="dot own-slot"></span> Your schedule</div>
      </div>
      <div v-if="gridConflictCount > 0" class="schedule-conflict-banner">
        <strong>{{ gridConflictCount }} room/time conflict{{ gridConflictCount === 1 ? '' : 's' }} detected.</strong>
        Resolve these before approving more office bookings.
        <router-link to="/admin/booking-conflict-resolver">Open conflict resolver</router-link>
      </div>
      <div v-if="cancelledGoogleEvents.length" class="cancelled-google-card">
        <div class="cancelled-google-title">Cancelled slots still linked to Google (cleanup queue)</div>
        <div class="muted" style="margin-bottom: 8px;">
          These were deleted/cancelled in-app. We now auto-delete from Google too; older records are listed here so they can be removed from Google resource calendars if still present.
        </div>
        <div class="cancelled-google-list">
          <div v-for="x in cancelledGoogleEvents" :key="`cge-${x.id}`" class="cancelled-google-row">
            <div>
              <strong>{{ x.roomText }}</strong>
              <div class="muted" style="font-size: 12px;">{{ x.when }}</div>
            </div>
            <div class="cancelled-google-meta">
              <div><strong>Provider cal:</strong> {{ x.googleProviderCalendarId || 'n/a' }}</div>
              <div><strong>Google event id:</strong> {{ x.googleProviderEventId || 'n/a' }}</div>
              <div><strong>Room resource:</strong> {{ x.googleRoomResourceEmail || 'n/a' }}</div>
              <div><strong>Sync:</strong> {{ x.googleSyncStatus || 'unknown' }}</div>
            </div>
            <div>
              <button
                class="btn btn-danger btn-sm"
                type="button"
                :disabled="deletingGoogleEventIds.includes(Number(x.id))"
                @click="deleteFromGoogleNow(x.id)"
              >
                {{ deletingGoogleEventIds.includes(Number(x.id)) ? 'Deleting…' : 'Delete from Google now' }}
              </button>
            </div>
          </div>
        </div>
      </div>
      <div v-if="bulkActionsVisible && !bulkActionsExpanded && !showModal" class="bulk-actions-mini card">
        <div class="bulk-mini-title">Selected: {{ selectedSlots.length }}</div>
        <div class="bulk-mini-actions">
          <button class="btn btn-secondary btn-sm" @click="bulkActionsExpanded = true" :disabled="saving">Open actions</button>
          <button class="btn btn-secondary btn-sm" @click="clearSelection" :disabled="saving">Clear</button>
        </div>
      </div>

      <div v-if="canManageSchedule && bulkActionsVisible && bulkActionsExpanded && !showModal" class="bulk-actions card" role="dialog" aria-label="Selected hours">
        <div class="bulk-head">
          <div class="bulk-title">{{ selectionSummary }}</div>
          <div class="bulk-head-actions">
            <button class="btn btn-secondary btn-sm" @click="bulkActionsExpanded = false" :disabled="saving">Continue selecting</button>
            <button class="btn btn-secondary btn-sm" @click="clearSelection" :disabled="saving">Clear</button>
          </div>
        </div>
        <div class="bulk-grid">
          <div class="bulk-col">
            <div class="muted">Assign {{ selectedOpenSlots.length }} open hours as Assigned Available</div>
            <label for="bulk-assignment-agency">Agency / tenant</label>
            <select id="bulk-assignment-agency" v-model.number="assignmentAgencyId" class="select" :disabled="saving || providersLoading">
              <option :value="0">Select agency…</option>
              <option v-for="a in assignmentAgencies" :key="a.id" :value="a.id">{{ a.name }}</option>
            </select>
            <div v-if="providersError" role="alert" class="error-box">{{ providersError }}</div>
            <PersonSearchSelect
              v-model="bulkProviderId"
              :options="assignmentPeople"
                  show-photos
              placeholder="Type name to search…"
              :disabled="saving || providersLoading || !assignmentAgencyId"
            />
            <select v-model="bulkAssignRecurrenceFreq" class="select">
              <option v-for="opt in RECURRENCE_OPTIONS" :key="`bulk-assign-${opt.value}`" :value="opt.value">
                {{ opt.value === 'ONCE' ? 'Single occurrence' : opt.label }}
              </option>
            </select>
            <input v-if="bulkAssignRecurrenceFreq !== 'ONCE'" v-model="bulkAssignUntilDate" type="date" class="input" />
            <div v-if="bulkAssignRecurrenceFreq !== 'ONCE'" class="weekday-picker">
              <label class="weekday-label">Days</label>
              <label v-for="wd in weekdayOptions" :key="`bwd-${wd.value}`" class="weekday-check">
                <input type="checkbox" :checked="bulkAssignWeekdays.includes(wd.value)" @change="toggleBulkAssignWeekday(wd.value)" />
                <span>{{ wd.label }}</span>
              </label>
            </div>
            <button class="btn btn-primary" @click="bulkAssignSelected" :disabled="saving || !bulkCanAssign">
              Assign selected
            </button>
          </div>
          <div class="bulk-col">
            <div class="muted">Edit/delete selected assigned slots</div>
            <select v-model="bulkEditRecurrenceFreq" class="select">
              <option
                v-for="opt in RECURRENCE_OPTIONS.filter((o) => o.value !== 'ONCE')"
                :key="`bulk-edit-${opt.value}`"
                :value="opt.value"
              >
                {{ opt.label }}
              </option>
            </select>
            <input v-model="bulkEditRecurrenceUntil" type="date" class="input" />
            <button class="btn btn-secondary" @click="bulkEditRecurrenceSelected" :disabled="saving || !selectedAssignedSlots.length">
              Set recurrence
            </button>
            <button class="btn btn-danger" @click="bulkDeleteSelected" :disabled="saving || !selectedAssignedSlots.length">
              Delete selected
            </button>
          </div>
        </div>
      </div>

      <details v-if="canManageSchedule" class="card avail-search" data-tour="buildings-schedule-avail-search">
        <summary class="avail-search-title">Find availability <span class="muted">· date and time</span></summary>
        <div class="avail-search-head">
          <div>
            <div class="avail-search-title">Find availability</div>
            <div class="muted">
              Find a room for your time window.
            </div>
          </div>
          <button class="btn btn-secondary btn-sm" type="button" @click="runAvailabilitySearch" :disabled="searching">
            Search
          </button>
        </div>

        <div class="avail-search-form">
          <div class="field">
            <label>Date</label>
            <input v-model="searchDate" type="date" :disabled="!officeId || searching" />
          </div>
          <div class="field">
            <label>Start time</label>
            <select v-model.number="searchHour" class="select" :disabled="!grid || searching">
              <option v-for="h in grid.hours" :key="`sh-${h}`" :value="h">{{ formatHour(h) }}</option>
            </select>
          </div>
          <div class="field">
            <label>Include</label>
            <select v-model="searchFilter" class="select" :disabled="!grid || searching">
              <option value="all">Open + assigned available</option>
              <option value="open">Open only</option>
              <option value="assigned">Assigned available only</option>
            </select>
          </div>
          <div class="field">
            <label>Results</label>
            <div class="muted" style="padding-top: 10px;">
              {{ availabilityResults.length }} found
            </div>
          </div>
        </div>

        <div v-if="searchError" class="error-box" style="margin-top: 10px;">{{ searchError }}</div>

        <div v-if="availabilityResults.length" class="avail-results">
          <div v-for="r in availabilityResults" :key="`ar-${r.roomId}`" class="avail-row">
            <div class="avail-room">
              <div class="avail-room-title">
                <strong>{{ r.roomLabel }}</strong>
              </div>
              <div class="muted" style="font-size: 12px;">
                {{ r.date }} • {{ formatHour(r.hour) }}
              </div>
            </div>
            <div class="avail-meta">
              <span class="pill" :class="`pill-${r.state}`">
                {{ r.stateLabel }}{{ r.providerInitials ? ` (${r.providerInitials})` : '' }}
              </span>
              <div class="muted" style="font-size: 12px; margin-top: 4px;">
                Window: {{ formatHour(r.windowStartHour) }}–{{ formatHour(r.windowEndHour) }}
                <span v-if="r.prevHours || r.nextHours">
                  • prev {{ r.prevHours }}h / next {{ r.nextHours }}h
                </span>
              </div>
            </div>
            <div class="avail-actions">
              <button class="btn btn-secondary btn-sm" type="button" @click="jumpToSlot(r.roomId, r.date, r.hour)">
                Jump
              </button>
            </div>
          </div>
        </div>
        <div v-else class="muted" style="margin-top: 10px;">
          No matching availability for this time.
        </div>
      </details>

      <div class="room-nav" data-tour="buildings-schedule-room-nav">
        <label style="font-weight: 800;">Room</label>
        <select v-model.number="selectedRoomId" class="select" :disabled="!grid" @change="rememberSelectedRoom">
          <option v-for="r in sortedRooms" :key="`room-opt-${r.id}`" :value="Number(r.id)">
            {{ officeRoomTitle(r) }}
          </option>
        </select>
        <div class="btn-group">
          <button class="btn btn-secondary btn-sm" type="button" @click="prevRoom" :disabled="sortedRooms.length <= 1">Prev</button>
          <button class="btn btn-secondary btn-sm" type="button" @click="nextRoom" :disabled="sortedRooms.length <= 1">Next</button>
        </div>
        <button
          type="button"
          class="btn btn-sm room-toggle"
          :class="{ 'room-toggle-active': singleRoomMode }"
          @click="singleRoomMode = !singleRoomMode"
          :disabled="!grid || sortedRooms.length <= 1"
          title="Show only one room at a time"
        >
          Show one office
        </button>
      </div>

      <div v-for="room in displayedRooms" :key="room.id" class="room-card" data-tour="buildings-schedule-room-card">
        <div class="room-head">
          <div class="room-title" style="display:flex; align-items:center; gap:8px;">
            <strong>{{ officeRoomTitle(room) }}</strong><small v-if="room.roomType" class="muted">{{ room.roomType }}</small>
            <OfficeRoomPhotoButton
              :room-id="Number(room.id)"
              :office-id="Number(officeId || 0)"
              :photo-url="String(room.photoUrl || room.photo_url || '')"
              :room-label="officeRoomTitle(room)"
              @open="openOfficeRoomPhotoGallery"
            />
          </div>
        </div>

        <div class="week-table" data-tour="buildings-schedule-week-table">
          <div class="cell corner"></div>
          <div v-for="d in displayedDays" :key="d" class="cell day-head" :class="{ today: isTodayDate(d) }">
            <span>{{ new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' }) }}</span><small>{{ d.slice(5).replace('-', '/') }}</small>
          </div>

          <template v-for="h in grid.hours" :key="h">
            <div class="cell hour-head">{{ formatHour(h) }}</div>
            <div
              v-for="d in displayedDays"
              :key="`${room.id}-${d}-${h}`"
              class="cell slot" role="button" tabindex="0" @keydown.enter.prevent="onSlotClick(room.id, d, h)" @keydown.space.prevent="onSlotClick(room.id, d, h)"
              :class="[
                slotClass(room.id, d, h),
                {
                  selected: isSlotSelected(room.id, d, h),
                  office_gap_blocked: getSlot(room.id, d, h)?.officeGapBlocked,
                  'own-provider': isOwnProviderSlot(room.id, d, h),
                  today: isTodayDate(d),
                  'ics-gap': showIcsGaps && slotHasIcsGap(room.id, d, h)
                }
              ]"
              :style="slotStyle(room.id, d, h)"
              :title="slotTitle(room.id, d, h)"
              @mousedown.left.prevent="onSlotMouseDown(room.id, d, h)"
              @mouseenter="onSlotMouseEnter(room.id, d, h)"
              @click="onSlotClick(room.id, d, h)"
            >
              <span class="slot-label">{{ slotDisplayLabel(room.id, d, h) }}</span>
              <span
                v-if="showIcsGaps && slotHasIcsGap(room.id, d, h)"
                class="ics-pill"
                :title="icsGapTitle(room.id, d, h)"
              >ICS</span>
            </div>
          </template>
        </div>
      </div>
    </div>

    <div v-if="draggingSelection && selectedSlots.length" class="selection-preview" role="status" aria-live="polite">
      <strong>{{ selectionSummary }}</strong>
      <span>Release to open selected hours</span>
    </div>

    <!-- Slot actions modal -->
    <Teleport to="body"><div v-if="showModal" class="modal-overlay" @click="closeModal">
      <div class="modal" @click.stop>
        <h3 style="margin-top: 0;">{{ modalRoomLabel }}</h3>
        <button class="modal-close" aria-label="Close office details" @click="closeModal">×</button>
        <div v-if="error" class="error-box" style="margin-bottom: 10px;">{{ error }}</div>
        <div class="muted" style="margin-bottom: 10px;">
          {{ modalSlot ? `${modalSlot.date} ${formatHour(reservationStartHour)}–${formatHour(reservationEndHour)} · ${reservationEndHour - reservationStartHour} hour${reservationEndHour - reservationStartHour === 1 ? '' : 's'} — ${modalSlot.officeGapBlocked ? 'Blocked between sessions' : slotStateLabel(modalSlot.state)}` : '' }}
          <template v-if="officeTimezoneLabel"> · {{ officeTimezoneLabel }}</template>
        </div>
        <div class="recurrence-summary" v-if="modalSlot" aria-live="polite">
          <template v-if="isAssignmentDraft">
            <div><strong>Recurrence:</strong> {{ assignmentRecurrenceLabel }}</div>
            <div v-if="assignRecurrenceFreq !== 'ONCE'"><strong>Days:</strong> {{ assignmentDaysLabel || 'Select days below' }}</div>
            <div v-if="assignMode === 'provider' && assignmentAgencyName"><strong>Agency / tenant:</strong> {{ assignmentAgencyName }}</div>
            <div v-if="assignMode === 'provider' && assignmentPersonName"><strong>Assigned to:</strong> {{ assignmentPersonName }}</div>
          </template>
          <template v-else>
            <div><strong>Recurrence:</strong> {{ modalSlot.frequencyLabel || 'One-time' }}</div>
            <div v-if="modalSlot.bookingStartDate"><strong>Starts:</strong> {{ modalSlot.bookingStartDate }}</div>
            <div v-if="modalSlot.bookingActiveUntilDate"><strong>Until:</strong> {{ modalSlot.bookingActiveUntilDate }}</div>
            <div v-if="modalSlot.bookingOccurrenceCount"><strong>Booked occurrences:</strong> {{ modalSlot.bookingOccurrenceCount }}</div>
          </template>
        </div>
        <section v-if="modalSlot?.pendingRequests?.length" class="pending-slot-review">
          <strong>Pending office request</strong>
          <button v-for="r in modalSlot.pendingRequests" :key="r.key" class="btn btn-primary" @click="openRequestReview(r.key)" v-if="canManageSchedule">
            Review {{ r.providerName }} · {{ formatHour(r.startHour) }}–{{ formatHour(r.endHour) }}
          </button>
          <p v-else>Awaiting office approval.</p>
        </section>
        <div v-if="modalSlot?.state !== 'open'" class="slot-details">
          <strong>{{ modalSlot?.holdTitle || providerDisplayName(modalSlot?.bookedProviderFullName || modalSlot?.assignedProviderFullName || modalSlot?.bookedProviderName || modalSlot?.assignedProviderName, modalSlot?.providerInitials, 'Office reservation') }}</strong>
          <p>{{ slotStateLabel(modalSlot?.state) }}</p>
          <router-link v-if="modalSlot?.appointmentId" :to="linkedAppointmentTo">Open linked appointment →</router-link>
          <p v-else class="muted">Office reservation · no linked app appointment</p>
        </div>
        <div v-if="modalSlot?.state === 'open' && !modalSlot?.pendingRequests?.length">
          <div v-if="canManageSchedule" class="section">
            <div class="section-title">Staff/admin action</div>
            <div class="muted" style="margin-bottom: 8px;">
              Block time for the company (no person attached) or assign the room to a specific provider.
            </div>

            <div class="row" style="margin-bottom: 10px;">
              <label class="office-slot-choice">
                <input type="radio" v-model="assignMode" value="company_hold" :disabled="saving" />
                <span>Company hold</span>
              </label>
              <label class="office-slot-choice">
                <input type="radio" v-model="assignMode" value="provider" :disabled="saving" />
                <span>Assign to person</span>
              </label>
            </div>

            <div class="slot-assignment-form">
              <div v-if="assignMode === 'company_hold'" class="slot-assignment-field slot-assignment-wide">
                <label for="assignment-title">Label</label>
                <input id="assignment-title" v-model="companyHoldTitle" class="input" type="text" maxlength="255" placeholder="Company hold" :disabled="saving" />
              </div>
              <template v-else>
                <div class="slot-assignment-field">
                  <label for="assignment-agency">Agency / tenant</label>
                  <select id="assignment-agency" v-model.number="assignmentAgencyId" class="select" :disabled="saving || providersLoading">
                    <option :value="0">Select agency…</option>
                    <option v-for="a in assignmentAgencies" :key="a.id" :value="a.id">{{ a.name }}</option>
                  </select>
                </div>
                <div class="slot-assignment-field">
                  <label>Person</label>
                  <PersonSearchSelect
                    v-model="selectedProviderId"
                    :options="assignmentPeople"
                    show-photos
                    placeholder="Type name to search…"
                    :disabled="saving || providersLoading || !assignmentAgencyId"
                  />
                </div>
                <div v-if="providersLoading" role="status" class="muted slot-assignment-wide">Loading people…</div>
                <div v-else-if="providersError" role="alert" class="error-box slot-assignment-wide">{{ providersError }}</div>
                <div v-else-if="assignmentAgencyId && !assignmentPeople.length" class="muted slot-assignment-wide">No active staff or providers in this agency at this office.</div>
                <div class="muted slot-assignment-wide">Assigned Available reserves these hours for the person without booking a client appointment. You can plan a start date up to one year ahead.</div>
              </template>
              <div class="slot-assignment-field">
                <label for="assignment-end">End</label>
                <select id="assignment-end" v-model.number="assignEndHour" class="select" :disabled="!modalSlot">
                  <option v-for="h in assignEndHourOptions" :key="`end-${h}`" :value="h">{{ formatHour(h) }}</option>
                </select>
              </div>
              <div class="slot-assignment-field">
                <label for="assignment-recurrence">Recurrence</label>
                <select id="assignment-recurrence" v-model="assignRecurrenceFreq" class="select" :disabled="!modalSlot">
                  <option v-for="opt in RECURRENCE_OPTIONS" :key="`assign-rec-${opt.value}`" :value="opt.value">
                    {{ opt.value === 'ONCE' ? 'Single occurrence' : opt.label }}
                  </option>
                </select>
              </div>

              <div v-if="assignRecurrenceFreq !== 'ONCE'" class="slot-assignment-field">
                <label for="assignment-until">Recurring until</label>
                <input id="assignment-until" v-model="assignRecurringUntilDate" type="date" class="input" :disabled="!modalSlot" />
              </div>
              <div v-if="assignRecurrenceFreq !== 'ONCE'" class="weekday-picker slot-assignment-wide">
                <label class="weekday-label">Days</label>
                <label v-for="wd in weekdayOptions" :key="`wd-${wd.value}`" class="weekday-check">
                  <input type="checkbox" :checked="assignWeekdays.includes(wd.value)" @change="toggleAssignWeekday(wd.value)" />
                  <span>{{ wd.label }}</span>
                </label>
              </div>
              <div class="slot-assignment-wide">
                <button class="btn btn-primary" @click="assignOpenSlot" :disabled="saving || !canAssignSubmit" :title="assignDisabledReason || ''">
                  {{ assignMode === 'company_hold' ? (saving ? 'Blocking…' : 'Block slot') : (saving ? 'Assigning…' : 'Assign') }}
                </button>
              </div>
            </div>

            <div v-if="assignConflict" class="assign-conflict card">
              <div class="assign-conflict-title">Slot conflict</div>
              <p class="assign-conflict-message">{{ assignConflict.message }}</p>
              <div class="assign-conflict-details">
                <div><strong>Assigned to:</strong> {{ assignConflict.conflict?.providerName || 'Unknown' }}</div>
                <div><strong>When:</strong> {{ assignConflict.conflict?.weekdayLabel }} {{ assignConflict.conflict?.hourLabel }}</div>
                <div><strong>Room:</strong> {{ assignConflict.conflict?.roomLabel }}</div>
                <div><strong>Recurrence:</strong> {{ (assignConflict.conflict?.assignedFrequency || 'weekly').toLowerCase() }}</div>
                <div v-if="assignConflict.conflict?.isBooked">
                  <strong>Status:</strong> Booked<span v-if="assignConflict.conflict?.clientName"> for {{ assignConflict.conflict.clientName }}</span>
                </div>
                <div v-else-if="assignConflict.conflict?.hasActiveBookingPlan">
                  <strong>Status:</strong> Has {{ (assignConflict.conflict?.bookedFrequency || 'recurring').toLowerCase() }} booking plan (not booked on next occurrence)
                </div>
                <div v-else><strong>Status:</strong> Assigned available</div>
              </div>

              <div class="assign-conflict-reschedule">
                <div class="section-title" style="margin-top: 0;">Reschedule existing provider</div>
                <div class="muted" style="margin-bottom: 8px;">
                  Move {{ assignConflict.conflict?.providerName || 'this provider' }} to another recurring slot, then retry your assignment.
                </div>
                <div class="row">
                  <label style="font-weight: 700;">Room</label>
                  <select v-model.number="rescheduleRoomId" class="select" :disabled="saving">
                    <option v-for="r in sortedRooms" :key="`rc-room-${r.id}`" :value="Number(r.id)">
                      {{ r.label || r.name || `Room ${r.id}` }}
                    </option>
                  </select>
                  <label style="font-weight: 700;">Day</label>
                  <select v-model.number="rescheduleWeekday" class="select" :disabled="saving">
                    <option v-for="wd in weekdayOptions" :key="`rc-wd-${wd.value}`" :value="wd.value">{{ wd.label }}</option>
                  </select>
                  <label style="font-weight: 700;">Start</label>
                  <select v-model.number="rescheduleHour" class="select" :disabled="saving">
                    <option v-for="h in rescheduleHourOptions" :key="`rc-h-${h}`" :value="h">{{ formatHour(h) }}</option>
                  </select>
                  <label class="office-slot-choice" style="align-self: center;">
                    <input type="checkbox" v-model="rescheduleNotifyProvider" :disabled="saving" />
                    <span>Notify provider</span>
                  </label>
                  <button
                    class="btn btn-secondary"
                    type="button"
                    @click="submitRescheduleConflict"
                    :disabled="saving || !canSubmitRescheduleConflict"
                  >
                    {{ saving ? 'Rescheduling…' : 'Reschedule & retry assign' }}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div v-else class="muted">
            Building room slots are not assignable for your role.
          </div>
        </div>

        <template v-else-if="['assigned_booked','assigned_available','assigned_temporary','company_hold'].includes(modalSlot?.state) && canSelfManageModalSlot">
          <div class="reservation-actions">
            <button v-if="modalSlot?.state !== 'company_hold' && (modalSlot?.eventId || modalSlot?.standingAssignmentId)" class="btn btn-secondary" @click="startReservationMove">Move reservation</button>
            <button class="btn btn-secondary" @click="releaseExpanded = !releaseExpanded">Release to open</button>
          </div>
          <form v-if="moveExpanded" class="reservation-form" @submit.prevent="saveReservationMove">
            <h4>Move office reservation</h4>
            <label>Office<select v-model.number="moveDraft.roomId" required><option v-for="r in sortedRooms" :key="r.id" :value="Number(r.id)">{{ officeRoomTitle(r) }}</option></select></label>
            <label>Date<input type="date" v-model="moveDraft.date" required /></label>
            <label>Start<select v-model.number="moveDraft.hour"><option v-for="h in grid.hours" :key="h" :value="h">{{ formatHour(h) }}</option></select></label>
            <label>Apply to<select v-model="moveDraft.scope"><option value="occurrence" :disabled="!modalSlot?.eventId">This occurrence only</option><option v-if="modalSlot?.standingAssignmentId" value="future">All upcoming occurrences of this office time</option></select></label>
            <label>Reason for the move<textarea v-model="moveDraft.reason" required rows="2" maxlength="500" /></label>
            <p class="muted">The provider receives the previous and new office, day and time, and which occurrences changed. Linked appointments move with the reservation.</p>
            <button class="btn btn-primary" :disabled="saving">{{ saving ? 'Saving…' : 'Check conflicts and save' }}</button>
          </form>
          <div v-if="releaseExpanded" class="reservation-form">
            <label>Release<select v-model="forfeitScope"><option value="occurrence">This occurrence only</option><option v-if="modalSlot?.standingAssignmentId" value="future">This and future occurrences</option></select></label>
            <label class="office-slot-choice"><input v-model="ackForfeit" type="checkbox" /> Make this office time available to others. Linked appointments must be handled in their appointment.</label>
            <button class="btn btn-danger" :disabled="saving || !ackForfeit" @click="forfeit">Release office time</button>
          </div>
        </template>

        <div class="actions">
          <button class="btn btn-secondary" @click="closeModal" :disabled="saving">Close</button>
        </div>
      </div>
    </div>

    </Teleport>
    <Teleport to="body"><div v-if="inlineRequestKey" class="modal-overlay" @click.self="inlineRequestKey = ''"><div class="modal approval-modal" role="dialog" aria-modal="true" aria-label="Review office request"><button class="modal-close" aria-label="Close request" @click="inlineRequestKey = ''">×</button><OfficeApprovalsView embedded :request-key="inlineRequestKey" @decided="requestDecided" /></div></div></Teleport>

    <OfficeRoomPhotoGalleryModal
      :open="officeRoomPhotoGallery.open"
      :office-id="officeRoomPhotoGallery.officeId"
      :room-id="officeRoomPhotoGallery.roomId"
      :room-label="officeRoomPhotoGallery.roomLabel"
      @close="closeOfficeRoomPhotoGallery"
      @updated="loadGrid"
    />
    </div>
  </div>
</template>

<script setup>
import { officeRoomTitle } from '../utils/officeRoomTitle.js';
import { confirmOneTimeRoom } from '../utils/officeRequestConfirmation';
import OfficeApprovalsView from './admin/OfficeApprovalsView.vue';
import UnassignedOfficeRequests from '../components/schedule/UnassignedOfficeRequests.vue';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import api from '../services/api';
import { useAuthStore } from '../store/auth';
import { useAgencyStore } from '../store/agency';
import { timezoneLabelFor } from '../utils/timezones.js';
import { isMedicalBillingEnabled } from '../config/medicalBillingAccess.js';
import { RECURRENCE_OPTIONS, RECURRING_FREQUENCIES } from '../utils/scheduleRecurrence.js';
import { toUploadsUrl } from '../utils/uploadsUrl.js';
import PersonSearchSelect from '../components/schedule/PersonSearchSelect.vue';
import OfficeRoomPhotoButton from '../components/schedule/OfficeRoomPhotoButton.vue';
import OfficeRoomPhotoGalleryModal from '../components/schedule/OfficeRoomPhotoGalleryModal.vue';
const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const agencyStore = useAgencyStore();

const inlineRequestKey = ref('');
function openRequestReview(key) { if (!canManageSchedule.value || !key) return; closeModal(); inlineRequestKey.value = key; }
async function requestDecided() { inlineRequestKey.value = ''; await loadGrid(); await loadOfficeApprovalCount(); }
const moveExpanded = ref(false), releaseExpanded = ref(false);
const moveDraft = ref({ roomId: 0, date: '', hour: 9, scope: 'occurrence', reason: '' });
const slotStateLabel = state => ({open: 'Open', requested: 'Pending approval', assigned_booked: 'Booked', assigned_available: 'Assigned', assigned_temporary: 'Temporary hold', company_hold: 'Company hold', conflict: 'Conflict'})[state] || state;
const modalRoomLabel = computed(() => { const r = grid.value?.rooms?.find(r => Number(r.id) === Number(modalSlot.value?.roomId)); return r ? officeRoomTitle(r) : 'Office details'; });
const linkedAppointmentTo = computed(() => ({ path: `${route.params.organizationSlug ? `/${route.params.organizationSlug}` : ''}/my-schedule`, query: { scheduleAction: 'appointment', scheduleAppointmentId: modalSlot.value?.appointmentId, date: modalSlot.value?.date } }));
function eventLocalHour(value) {
  if (!value) return null;
  const raw = String(value).replace(' ', 'T');
  const date = new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(raw) ? raw : `${raw}Z`);
  if (!Number.isFinite(+date)) return null;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: officeTimezoneIana.value, hour: 'numeric', hourCycle: 'h23' }).formatToParts(date);
  return Number(parts.find(p => p.type === 'hour').value);
}
const reservationStartHour = computed(() => eventLocalHour(modalSlot.value?.eventStartAt) ?? Number(modalSlot.value?.hour));
const reservationEndHour = computed(() => {
  const end = eventLocalHour(modalSlot.value?.eventEndAt);
  return end === 0 ? 24 : end ?? Number(assignEndHour.value);
});
function startReservationMove() {
  const s = modalSlot.value;
  moveDraft.value = { roomId: Number(s.roomId), date: s.date, hour: reservationStartHour.value, scope: s.eventId ? 'occurrence' : 'future', reason: '' };
  moveExpanded.value = true; releaseExpanded.value = false;
}
async function saveReservationMove() {
  if (!moveDraft.value.reason.trim()) return;
  saving.value = true; error.value = '';
  try {
    const s = modalSlot.value, d = moveDraft.value;
    const wall = h => `${d.date} ${String(h).padStart(2, '0')}:00:00`;
    const parse = value => new Date(String(value).replace(' ', 'T').replace(/Z$/, '') + 'Z');
    const duration = s.eventStartAt && s.eventEndAt ? (parse(s.eventEndAt) - parse(s.eventStartAt)) / 3600000 : 1;
    if (!Number.isInteger(duration) || duration < 1 || d.hour + duration > 24) throw new Error('Open the linked appointment to change this appointment’s time.');
    const { data } = s.eventId
      ? await api.post(`/office-slots/${officeId.value}/events/${s.eventId}/reschedule`, { roomId: d.roomId, startAt: wall(d.hour), endAt: wall(d.hour + duration), scope: d.scope, reason: d.reason })
      : await api.post(`/office-slots/${officeId.value}/assignments/${s.standingAssignmentId}/reschedule`, { newRoomId: d.roomId, newWeekday: new Date(`${d.date}T12:00:00Z`).getUTCDay(), newHour: d.hour, reason: d.reason, notifyProvider: true });
    closeModal(); await loadGrid(); setSuccessToast(data.pendingApproval ? data.message : 'Reservation moved. The provider will receive an email update.');
  } catch (e) { error.value = e.response?.data?.error?.message || e.message || 'Unable to move this reservation.'; }
  finally { saving.value = false; }
}
const officeApprovalCount = ref(null);
const showOfficeApprovals = computed(() => route.query.approvals === '1' || !!route.query.request);
function closeOfficeApprovals() {
  router.replace({ query: { ...route.query, approvals: undefined, request: undefined, tab: undefined } });
  loadGrid();
}
const officeApprovalsTo = computed(() => ({
  path: route.path,
  query: { ...route.query, approvals: '1' }
}));
async function loadOfficeApprovalCount() {
  if (!canManageSchedule.value) return;
  try {
    const { data } = await api.get('/office-schedule/approvals', { params: { summary: 1 } });
    officeApprovalCount.value = data.total;
  } catch {
    officeApprovalCount.value = null;
  }
}

const officeId = computed(() => (typeof route.query.officeId === 'string' ? route.query.officeId : ''));
const officeRoomPhotoGallery = ref({ open: false, officeId: 0, roomId: 0, roomLabel: '' });
function openOfficeRoomPhotoGallery(payload = {}) {
  const roomId = Number(payload?.roomId || 0);
  const oid = Number(payload?.officeId || officeId.value || 0);
  if (!roomId || !oid) return;
  officeRoomPhotoGallery.value = {
    open: true,
    officeId: oid,
    roomId,
    roomLabel: String(payload?.roomLabel || 'Room')
  };
}
function closeOfficeRoomPhotoGallery() {
  officeRoomPhotoGallery.value = { open: false, officeId: 0, roomId: 0, roomLabel: '' };
}
const currentAgencyId = computed(() => Number(agencyStore.currentAgency?.id || 0) || null);
const medicalBillingOn = computed(() => isMedicalBillingEnabled(agencyStore.currentAgency?.feature_flags));
const normalizeServiceCode = (value) => String(value || '').trim().toUpperCase();
const resolveSlotServiceCode = (slot) =>
  normalizeServiceCode(slot?.serviceCode || slot?.service_code || slot?.appointment?.serviceCode || slot?.appointment?.service_code || '');
const resolveSlotAppointmentTypeCode = (slot) =>
  String(
    slot?.appointmentTypeCode
    || slot?.appointment_type_code
    || slot?.appointmentType?.code
    || slot?.appointment_type?.code
    || ''
  ).trim().toUpperCase();
const resolveSlotNoteType = (slot) => {
  const serviceCode = resolveSlotServiceCode(slot);
  const appointmentTypeCode = resolveSlotAppointmentTypeCode(slot);
  if (serviceCode === '90791' || serviceCode === 'H0031') return 'INTAKE_NOTE';
  if (appointmentTypeCode.includes('INTAKE')) return 'INTAKE_NOTE';
  if (appointmentTypeCode.includes('GROUP')) return 'GROUP_NOTE';
  if (serviceCode === '90846' || serviceCode === '90847') return 'FAMILY_NOTE';
  return 'PROGRESS_NOTE';
};
const resolveSlotTemplateVersion = (slot, noteType) => {
  const serviceCode = resolveSlotServiceCode(slot);
  const appointmentTypeCode = resolveSlotAppointmentTypeCode(slot);
  if (serviceCode) return `${serviceCode.toLowerCase()}_v1`;
  if (appointmentTypeCode) return `${appointmentTypeCode.toLowerCase()}_v1`;
  return `${String(noteType || 'progress_note').toLowerCase()}_v1`;
};
const normalizeCodeValue = (value) => String(value || '').trim().toUpperCase();
const DEFAULT_BOOKING_TYPE = '';

const loading = ref(false);
const refreshingEhrBookings = ref(false);
const error = ref('');
const grid = ref(null);
const officeTimezoneIana = computed(() => {
  const tz = String(grid.value?.location?.timezone || '').trim();
  return tz || 'America/Denver';
});
const officeTimezoneLabel = computed(() => timezoneLabelFor(officeTimezoneIana.value));
const initialWeek = String(route.query.weekStart || route.query.date || '');
const weekStart = ref(/^\d{4}-\d{2}-\d{2}$/.test(initialWeek) ? initialWeek : new Date().toISOString().slice(0, 10));

const searching = ref(false);
const searchError = ref('');
const searchDate = ref(new Date().toISOString().slice(0, 10));
const searchHour = ref(9);
const searchFilter = ref('all'); // all | open | assigned
const weekStartMode = ref(
  typeof window !== 'undefined' && window.localStorage.getItem('schedule.weekStartMode') === 'SUNDAY' ? 'SUNDAY' : 'MONDAY'
);
const availabilityResults = ref([]);
const selectedSlotKeys = ref([]);
const dragAnchor = ref(null);
const draggingSelection = ref(false);
const suppressNextClick = ref(false);
const bulkActionsExpanded = ref(false);
const bulkActionsVisible = ref(false);
let suppressClickTimer = null;

const formatDay = (d) => {
  try {
    const dt = new Date(`${d}T00:00:00`);
    return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  } catch {
    return d;
  }
};

const formatHour = (h) => {
  const hour = Number(h);
  const d = new Date();
  d.setHours(hour, 0, 0, 0);
  return d.toLocaleTimeString([], { hour: 'numeric' });
};

const formatDateOnly = (value) => {
  const raw = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return value || '';
  const dt = new Date(`${raw}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return raw;
  return dt.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
};

const formatDateTime = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const mysqlUtcNoZone = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}$/.test(raw);
  const normalizedBase = raw.includes('T') ? raw : raw.replace(' ', 'T');
  // Backend often returns MySQL datetime strings without timezone; treat them as UTC.
  const normalized = mysqlUtcNoZone ? `${normalizedBase}Z` : normalizedBase;
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) return raw.slice(0, 16).replace('T', ' ');
  return dt.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
};

const providerDisplayName = (name, initials = null, fallback = 'Unknown') => {
  const full = String(name || '').trim();
  if (full) return full;
  const short = String(initials || '').trim();
  if (short) return `Initials ${short}`;
  return fallback;
};

const slotMap = computed(() => {
  const m = new Map();
  const slots = grid.value?.slots || [];
  for (const s of slots) {
    m.set(`${s.roomId}:${s.date}:${s.hour}`, s);
  }
  return m;
});

const getSlot = (roomId, date, hour) => slotMap.value.get(`${roomId}:${date}:${hour}`) || null;
const cancelledGoogleEvents = computed(() => {
  const rows = Array.isArray(grid.value?.cancelledGoogleEvents) ? grid.value.cancelledGoogleEvents : [];
  return rows.map((x) => {
    const roomText = `${x?.roomNumber ? `#${x.roomNumber} ` : ''}${x?.roomLabel || `Room ${x?.roomId || ''}`}`.trim();
    const start = String(x?.startAt || '').replace('T', ' ').slice(0, 16);
    const end = String(x?.endAt || '').replace('T', ' ').slice(11, 16);
    return {
      ...x,
      roomText,
      when: start && end ? `${start} - ${end}` : (start || '')
    };
  });
});

const gridConflictCount = computed(() => {
  const diagnosticCount = Number(grid.value?.diagnostics?.duplicateRoomSlotConflictCount || 0) || 0;
  const slotCount = (grid.value?.slots || []).filter((s) => String(s?.state || '') === 'conflict').length;
  return Math.max(diagnosticCount, slotCount);
});

const isAvailableState = (state) => {
  const s = String(state || '');
  return s === 'open';
};
const isOpenState = (state) => String(state || '') === 'open';
const isAssignedAvailableState = (state) => {
  const s = String(state || '');
  return s === 'assigned_available' || s === 'assigned_temporary';
};

const roomLabel = (roomId) => {
  const r = (grid.value?.rooms || []).find((x) => Number(x.id) === Number(roomId));
  if (!r) return `Room ${roomId}`;
  return officeRoomTitle(r);
};

const stateLabel = (state) => {
  const s = String(state || '');
  if (s === 'open') return 'Open';
  if (s === 'assigned_available') return 'Assigned';
  if (s === 'assigned_temporary') return 'Temporary hold';
  if (s === 'assigned_booked') return 'Booked';
  if (s === 'company_hold') return 'Company hold';
  if (s === 'requested') return 'Requested (pending)';
  return s || 'Unknown';
};

const slotClass = (roomId, date, hour) => {
  const s = getSlot(roomId, date, hour);
  const pending = Number(s?.pendingRequestCount || 0) > 0;
  const state = s?.state || 'open';
  if (pending && state === 'open') return 'requested';
  return state;
};

const slotInitials = (roomId, date, hour) => {
  const s = getSlot(roomId, date, hour);
  return s?.providerInitials || '';
};

const slotDisplayLabel = (roomId, date, hour) => {
  const s = getSlot(roomId, date, hour);
  if (!s) return '';
  if (s.officeGapBlocked) return 'Blocked';
  if (String(s?.state || '') === 'company_hold') {
    return String(s?.holdTitle || 'Company hold').trim();
  }
  if (Number(s?.pendingRequestCount || 0) > 0 && String(s?.state || '') === 'open') {
    const names = Array.isArray(s?.pendingRequestNames) ? s.pendingRequestNames : [];
    return names.length ? `Req: ${names[0]}` : 'Requested';
  }
  const full =
    String(s?.bookedProviderFullName || s?.bookedProviderName || s?.assignedProviderFullName || s?.assignedProviderName || '').trim();
  if (full) return full;
  return String(s?.providerInitials || '').trim();
};

const slotTitle = (roomId, date, hour) => {
  const s = getSlot(roomId, date, hour);
  if (!s) return '';
  const pending = Number(s?.pendingRequestCount || 0) > 0;
  const state = pending && String(s.state || '') === 'open' ? 'requested' : s.state;
  const inPersonLabel = slotHasInPersonIntake(roomId, date, hour) ? ' • in-person intake on' : '';
  const virtualLabel = s?.virtualIntakeEnabled ? ' • virtual intake on' : '';
  const ownLabel = isOwnProviderSlot(roomId, date, hour) ? ' • your schedule' : '';
  const pendingNames = Array.isArray(s?.pendingRequestNames) ? s.pendingRequestNames.filter(Boolean) : [];
  const providerLabel = pendingNames.length
    ? pendingNames.join(', ')
    : providerDisplayName(
      s?.bookedProviderFullName || s?.bookedProviderName || s?.assignedProviderFullName || s?.assignedProviderName,
      s?.providerInitials,
      ''
    );
  const icsLabel = showIcsGaps.value && slotHasIcsGap(roomId, date, hour)
    ? ` • ${icsGapTitle(roomId, date, hour)}`
    : '';
  return `${date} ${formatHour(hour)} — ${s.officeGapBlocked ? 'Blocked between sessions' : stateLabel(state)}${state === 'company_hold' ? '' : (providerLabel ? ` • ${providerLabel}` : '')}${inPersonLabel}${virtualLabel}${ownLabel}${icsLabel}`;
};

const slotHasIcsGap = (roomId, date, hour) => {
  const s = getSlot(roomId, date, hour);
  return Boolean(s?.icsFlagType) && String(s?.state || '') === 'assigned_booked';
};

const icsGapTitle = (roomId, date, hour) => {
  const s = getSlot(roomId, date, hour);
  const t = String(s?.icsFlagType || '');
  if (t === 'no_coverage') return 'No Therapy Notes session during booking';
  if (t === 'non_clinical_busy') return 'Busy without therapy session';
  if (t === 'partial_coverage') return 'Partial Therapy Notes coverage';
  return 'No Therapy Notes session during booking';
};

const slotHasVirtualIntake = (roomId, date, hour) => {
  const s = getSlot(roomId, date, hour);
  return Boolean(s?.virtualIntakeEnabled);
};
const slotHasLearningLink = (roomId, date, hour) => {
  const s = getSlot(roomId, date, hour);
  return Boolean(s?.learningLinked);
};
const slotHasInPersonIntake = (roomId, date, hour) => {
  const s = getSlot(roomId, date, hour);
  return Boolean(s?.inPersonIntakeEnabled);
};
const isOwnProviderSlot = (roomId, date, hour) => {
  const s = getSlot(roomId, date, hour);
  const pid = Number(s?.providerId || 0);
  return pid > 0 && pid === currentUserId.value;
};

const stableColorForId = (id) => {
  const n = Number(id || 0);
  if (!n) return null;
  // Deterministic HSL palette based on id
  const hue = (n * 47) % 360;
  return `hsl(${hue} 70% 45%)`;
};

const slotStyle = (roomId, date, hour) => {
  const s = getSlot(roomId, date, hour);
  const pid = Number(s?.providerId || 0);
  if (!pid) return {};
  const c = stableColorForId(pid);
  if (!c) return {};
  return {
    borderLeft: `5px solid ${c}`
  };
};

const slotKey = (roomId, date, hour) => `${Number(roomId)}:${String(date)}:${Number(hour)}`;
const parseSlotKey = (k) => {
  const [roomId, date, hour] = String(k || '').split(':');
  return { roomId: Number(roomId), date, hour: Number(hour) };
};
const isSlotSelected = (roomId, date, hour) => selectedSlotKeys.value.includes(slotKey(roomId, date, hour));
const selectedSlots = computed(() => {
  const out = [];
  for (const key of selectedSlotKeys.value) {
    const parsed = parseSlotKey(key);
    const s = getSlot(parsed.roomId, parsed.date, parsed.hour);
    if (s) out.push(s);
  }
  return out;
});
const selectionSummary = computed(() => {
  const slots = selectedSlots.value;
  if (!slots.length) return '';
  const dates = [...new Set(slots.map(s => s.date))].sort();
  const start = Math.min(...slots.map(s => Number(s.hour)));
  const end = Math.max(...slots.map(s => Number(s.hour))) + 1;
  const datesLabel = dates.length === 1 ? dates[0] : `${dates[0]}–${dates.at(-1)} (${dates.length} days)`;
  return `${slots.length} hour${slots.length === 1 ? '' : 's'} · ${formatHour(start)}–${formatHour(end)} · ${datesLabel}`;
});
const selectedOpenSlots = computed(() => selectedSlots.value.filter((s) => String(s?.state || '') === 'open'));
const selectedAssignedSlots = computed(() => selectedSlots.value.filter((s) => {
  const state = String(s?.state || '');
  return state !== 'open';
}));

const addDaysYmd = (ymd, days) => {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return ymd;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo, d));
  dt.setUTCDate(dt.getUTCDate() + Number(days || 0));
  return dt.toISOString().slice(0, 10);
};

const startOfWeekForMode = (ymd, mode = weekStartMode.value) => {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return ymd;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const day = dt.getUTCDay(); // 0..6
  const offset = mode === 'SUNDAY' ? day : (day + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - offset);
  return dt.toISOString().slice(0, 10);
};

const todayLocalYmd = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const goToCurrentWeek = async () => {
  weekStart.value = startOfWeekForMode(todayLocalYmd(), weekStartMode.value);
  await loadGrid();
};

const toggleWeekStartMode = async () => {
  weekStartMode.value = weekStartMode.value === 'MONDAY' ? 'SUNDAY' : 'MONDAY';
  if (typeof window !== 'undefined') window.localStorage.setItem('schedule.weekStartMode', weekStartMode.value);
  weekStart.value = startOfWeekForMode(weekStart.value, weekStartMode.value);
  await loadGrid();
};

const isTodayDate = (ymd) => String(ymd || '').slice(0, 10) === todayLocalYmd();

const goToNextWeek = async () => {
  const next = addDaysYmd(weekStart.value, 7);
  weekStart.value = next;
  await loadGrid();
};

const goToPreviousWeek = async () => {
  const prev = addDaysYmd(weekStart.value, -7);
  weekStart.value = prev;
  await loadGrid();
};

let gridRequestId=0;
const loadGrid = async ({preserveSelection=false} = {}) => {
  const requestId=++gridRequestId;
  loadOfficeApprovalCount();
  if (!officeId.value) return;
  const hadGrid = !!grid.value;
  try {
    if (!hadGrid) loading.value = true;
    error.value = '';
    const normalizedWeekStart = startOfWeekForMode(weekStart.value, weekStartMode.value);
    weekStart.value = normalizedWeekStart;
    const resp = await api.get(`/office-schedule/locations/${officeId.value}/weekly-grid`, { params: { weekStart: normalizedWeekStart } });
    if(requestId!==gridRequestId) return;
    grid.value = resp.data;
    if(!preserveSelection) selectedSlotKeys.value = [];
  } catch (e) {
    if(requestId===gridRequestId) error.value = e.response?.data?.error?.message || 'Failed to load weekly grid';
  } finally {
    if(requestId===gridRequestId) loading.value = false;
  }
};



const runAvailabilitySearch = async () => {
  if (!officeId.value) return;
  if (!grid.value) return;
  const date = String(searchDate.value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    searchError.value = 'Date must be YYYY-MM-DD';
    return;
  }
  const hour = Number(searchHour.value);
  const hours = (grid.value?.hours || []).map((h) => Number(h));
  if (!hours.includes(hour)) {
    searchError.value = 'Invalid hour';
    return;
  }

  try {
    searching.value = true;
    searchError.value = '';

    // Ensure the currently loaded grid contains the target date; if not, reload the week for that date.
    if (!Array.isArray(grid.value?.days) || !grid.value.days.includes(date)) {
      weekStart.value = date; // backend normalizes to Monday
      await loadGrid();
    }

    const rooms = sortedRooms.value || [];
    const maxSpan = 2;
    const results = [];

    for (const room of rooms) {
      const s0 = getSlot(room.id, date, hour);
      // Slots with no DB record are implicitly open (no assignment or booking).
      const st = s0 ? String(s0.state || '') : 'open';
      if (!isAvailableState(st)) continue;

      if (searchFilter.value === 'open' && !isOpenState(st)) continue;
      if (searchFilter.value === 'assigned' && !isAssignedAvailableState(st)) continue;

      let prev = 0;
      for (let i = 1; i <= maxSpan; i++) {
        const h = hour - i;
        if (!hours.includes(h)) break;
        const s = getSlot(room.id, date, h);
        const sst = s ? String(s.state || '') : 'open';
        if (!isAvailableState(sst)) break;
        prev++;
      }
      let next = 0;
      for (let i = 1; i <= maxSpan; i++) {
        const h = hour + i;
        if (!hours.includes(h)) break;
        const s = getSlot(room.id, date, h);
        const sst = s ? String(s.state || '') : 'open';
        if (!isAvailableState(sst)) break;
        next++;
      }

      results.push({
        roomId: room.id,
        roomLabel: roomLabel(room.id),
        date,
        hour,
        state: st,
        stateLabel: stateLabel(st),
        providerInitials: s0?.providerInitials || null,
        prevHours: prev,
        nextHours: next,
        windowStartHour: hour - prev,
        windowEndHour: hour + next + 1
      });
    }

    const stateRank = (s) => (s === 'open' ? 0 : 1);
    results.sort((a, b) => {
      const ra = stateRank(a.state);
      const rb = stateRank(b.state);
      if (ra !== rb) return ra - rb;
      const wa = (a.prevHours || 0) + (a.nextHours || 0);
      const wb = (b.prevHours || 0) + (b.nextHours || 0);
      if (wa !== wb) return wb - wa;
      return String(a.roomLabel || '').localeCompare(String(b.roomLabel || ''));
    });

    availabilityResults.value = results;
  } catch (e) {
    availabilityResults.value = [];
    searchError.value = e?.response?.data?.error?.message || 'Failed to search availability';
  } finally {
    searching.value = false;
  }
};

const jumpToSlot = (roomId, date, hour) => {
  singleRoomMode.value = true;
  selectedRoomId.value = Number(roomId);
  rememberSelectedRoom();
  if (String(weekStart.value || '').slice(0, 10) !== String(date || '').slice(0, 10)) {
    weekStart.value = String(date || '').slice(0, 10);
    void loadGrid();
  }
  const s = getSlot(roomId, date, hour);
  modalSlot.value = s ? { ...s, roomId, date, hour } : { roomId, date, hour, state: 'open' };
  showModal.value = true;
};

const canManageSchedule = computed(() => {
  const role = String(authStore.user?.role || '').toLowerCase();
  return ['clinical_practice_assistant', 'provider_plus', 'admin', 'super_admin', 'superadmin', 'support', 'staff'].includes(role);
});
/** ICS gap overlay: schedule managers who triage coverage (not a live ICS fetch). */
const canViewIcsCoverage = computed(() => {
  const role = String(authStore.user?.role || '').toLowerCase();
  return ['clinical_practice_assistant', 'provider_plus', 'admin', 'super_admin', 'superadmin', 'support'].includes(role);
});
const officeApprovalsConflictsTo = computed(() => {
  const slug = typeof route.params.organizationSlug === 'string' ? route.params.organizationSlug : '';
  const path = slug ? `/${slug}/admin/office-approvals` : '/admin/office-approvals';
  return { path, query: { tab: 'conflicts' } };
});
const ICS_GAPS_STORAGE_KEY = 'officeSchedule.showIcsGaps';
const showIcsGaps = ref(false);
const toggleIcsGaps = () => {
  showIcsGaps.value = !showIcsGaps.value;
  try {
    window.localStorage.setItem(ICS_GAPS_STORAGE_KEY, showIcsGaps.value ? '1' : '0');
  } catch {
    // ignore
  }
};
const isSuperAdmin = computed(() => String(authStore.user?.role || '').toLowerCase() === 'super_admin');
const currentUserId = computed(() => Number(authStore.user?.id || 0));

const sortedRooms = computed(() => {
  const rooms = (grid.value?.rooms || []).slice();
  const numVal = (r) => {
    const n = r?.roomNumber ?? r?.room_number ?? null;
    const parsed = parseInt(n, 10);
    return Number.isFinite(parsed) ? parsed : null;
  };
  rooms.sort((a, b) => {
    const an = numVal(a);
    const bn = numVal(b);
    if (an !== null && bn !== null && an !== bn) return an - bn;
    if (an !== null && bn === null) return -1;
    if (an === null && bn !== null) return 1;
    const al = String(a?.label || a?.name || '').toLowerCase();
    const bl = String(b?.label || b?.name || '').toLowerCase();
    return al.localeCompare(bl);
  });
  return rooms;
});

const singleRoomMode = ref(false);
const selectedRoomId = ref(Number(route.query.roomId) || 0);
function rememberSelectedRoom() {
  if (officeId.value && selectedRoomId.value) {
    void router.replace({ query: { ...route.query, officeId: String(officeId.value), roomId: String(selectedRoomId.value) } });
  }
}
const displayedRooms = computed(() => {
  const rooms = sortedRooms.value || [];
  if (!rooms.length) return [];
  const id = Number(selectedRoomId.value || 0) || Number(rooms[0].id);
  const idx = rooms.findIndex((r) => Number(r.id) === id);
  const selectedIdx = idx >= 0 ? idx : 0;
  if (!singleRoomMode.value) {
    // Keep "all offices" visible, but rotate order so Prev/Next changes which office appears first.
    return selectedIdx === 0 ? rooms : [...rooms.slice(selectedIdx), ...rooms.slice(0, selectedIdx)];
  }
  const found = rooms[selectedIdx] || rooms[0];
  return found ? [found] : [];
});
const displayedDays = computed(() => {
  const base = Array.isArray(grid.value?.days) ? grid.value.days.slice() : [];
  if (!base.length) return [];
  const order = weekStartMode.value === 'SUNDAY' ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 0];
  const rank = new Map(order.map((d, idx) => [d, idx]));
  return base.sort((a, b) => {
    const aw = weekdayFromYmd(a);
    const bw = weekdayFromYmd(b);
    return (rank.get(aw) ?? 99) - (rank.get(bw) ?? 99);
  });
});

watch(sortedRooms, (rooms) => {
  if (!Array.isArray(rooms) || !rooms.length) return;
  const current = Number(selectedRoomId.value || 0);
  const exists = rooms.some((r) => Number(r.id) === current);
  if (!current || !exists) selectedRoomId.value = Number(rooms[0].id);
}, { immediate: true });

const prevRoom = () => {
  const rooms = sortedRooms.value || [];
  if (rooms.length <= 1) return;
  const cur = Number(selectedRoomId.value || rooms[0].id);
  const idx = rooms.findIndex((r) => Number(r.id) === cur);
  const nextIdx = idx <= 0 ? rooms.length - 1 : idx - 1;
  selectedRoomId.value = Number(rooms[nextIdx].id);
  rememberSelectedRoom();
};
const nextRoom = () => {
  const rooms = sortedRooms.value || [];
  if (rooms.length <= 1) return;
  const cur = Number(selectedRoomId.value || rooms[0].id);
  const idx = rooms.findIndex((r) => Number(r.id) === cur);
  const nextIdx = idx < 0 || idx >= rooms.length - 1 ? 0 : idx + 1;
  selectedRoomId.value = Number(rooms[nextIdx].id);
  rememberSelectedRoom();
};

const showModal = ref(false);
const modalSlot = ref(null);
const saving = ref(false);
const bookingMetadataLoading = ref(false);
const bookingMetadataError = ref('');
const bookingMetadata = ref({
  appointmentTypes: [],
  appointmentSubtypes: [],
  serviceCodes: [],
  serviceLocations: []
});
const bookingAppointmentType = ref(DEFAULT_BOOKING_TYPE);
const bookingAppointmentSubtype = ref('');
const bookingServiceCode = ref('');
const bookingModality = ref('');
const bookingServiceLocationId = ref(0);
const bookingUnitPreview = ref('');
let bookingUnitPreviewTimer = null;
const purgingFuture = ref(false);
const deletingGoogleEventIds = ref([]);
const successToast = ref('');
let successToastTimer = null;
const bookFreq = ref('');
const bookOccurrenceCount = ref(6);
const editRecurrenceFreq = ref('');
const editRecurrenceUntil = ref('');
const ackForfeit = ref(false);
const cancelScope = ref('occurrence');
const cancelUntilDate = ref('');
const forfeitScope = ref('occurrence');
const selectedOutcome = ref('');
const outcomeCancellationReason = ref('');

const providers = ref([]);
const assignmentAgencies = ref([]);
const assignmentAgencyId = ref(0);
const providersLoading = ref(false);
const providersError = ref('');
let providerRequestId = 0;
const assignmentPeople = computed(() => providers.value.filter(p => p.agencyIds?.includes(Number(assignmentAgencyId.value))));
const selectedProviderId = ref(0);
const assignMode = ref('provider');
const companyHoldTitle = ref('Company hold');
const learningClients = ref([]);
const learningServices = ref([]);
const selectedLearningClientId = ref(0);
const selectedLearningServiceId = ref(0);
const learningPaymentMode = ref('PAY_PER_EVENT');
const creatingLearningSession = ref(false);
const assignEndHour = ref(8);
const assignRecurrenceFreq = ref('ONCE');
const assignTemporary4Weeks = ref(false);
const assignRecurringUntilDate = ref('');
const assignWeekdays = ref([]);
const assignConflict = ref(null);
const rescheduleRoomId = ref(0);
const rescheduleWeekday = ref(0);
const rescheduleHour = ref(9);
const rescheduleNotifyProvider = ref(true);
const weekdayOptions = [
  { value: 0, label: 'Sun' },
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' }
];
const isAssignmentDraft = computed(() => modalSlot.value?.state === 'open' && canManageSchedule.value);
const assignmentRecurrenceLabel = computed(() => assignRecurrenceFreq.value === 'ONCE'
  ? 'One-time' : RECURRENCE_OPTIONS.find(o => o.value === assignRecurrenceFreq.value)?.label || 'One-time');
const assignmentDaysLabel = computed(() => weekdayOptions.filter(d => assignWeekdays.value.includes(d.value)).map(d => d.label).join(', '));
const assignmentAgencyName = computed(() => assignmentAgencies.value.find(a => Number(a.id) === Number(assignmentAgencyId.value))?.name || '');
const assignmentPersonName = computed(() => {
  const person = assignmentPeople.value.find(p => Number(p.id) === Number(selectedProviderId.value));
  return person ? `${person.first_name || ''} ${person.last_name || ''}`.trim() : '';
});
const bulkProviderId = ref(0);
const bulkAssignRecurrenceFreq = ref('ONCE');
const bulkAssignUntilDate = ref(addDaysYmd(new Date().toISOString().slice(0, 10), 364));
const bulkAssignWeekdays = ref([]);
const bulkEditRecurrenceFreq = ref('WEEKLY');
const bulkEditRecurrenceUntil = ref(addDaysYmd(new Date().toISOString().slice(0, 10), 364));
const assignEndHourOptions = computed(() => {
  const start = Number(modalSlot.value?.hour ?? 0);
  const out = [];
  // Grid is 7..21 so end is max 22
  for (let h = start + 1; h <= 22; h++) out.push(h);
  return out;
});
const rescheduleHourOptions = computed(() => {
  const out = [];
  for (let h = 7; h <= 21; h++) out.push(h);
  return out;
});
const canSubmitRescheduleConflict = computed(() => {
  const conflict = assignConflict.value?.conflict;
  if (!conflict?.standingAssignmentId) return false;
  if (!rescheduleRoomId.value) return false;
  return true;
});
const canAssignSubmit = computed(() => {
  if (!modalSlot.value?.roomId) return false;
  if (assignMode.value === 'company_hold') {
    if (assignRecurrenceFreq.value === 'ONCE' && !confirmOneTimeRoom(assignRecurrenceFreq.value)) return;
  if (assignRecurrenceFreq.value !== 'ONCE') {
      return Array.isArray(assignWeekdays.value) && assignWeekdays.value.length > 0;
    }
    return true;
  }
  if (!assignmentAgencyId.value || providersLoading.value || providersError.value) return false;
  if (!assignmentPeople.value.some(p => Number(p.id) === Number(selectedProviderId.value))) return false;
  if (assignRecurrenceFreq.value === 'ONCE') return true;
  return Array.isArray(assignWeekdays.value) && assignWeekdays.value.length > 0;
});
const bookingTypeOptions = computed(() => {
  const rows = Array.isArray(bookingMetadata.value?.appointmentTypes) ? bookingMetadata.value.appointmentTypes : [];
  const out = rows.map((row) => ({
    code: normalizeCodeValue(row?.code),
    label: String(row?.label || row?.code || '').trim()
  })).filter((row) => row.code);
  const selected = normalizeCodeValue(bookingAppointmentType.value);
  if (selected && !out.some((row) => row.code === selected)) {
    out.push({ code: selected, label: `Legacy (${selected})` });
  }
  return out;
});
const bookingSubtypeOptions = computed(() => {
  const typeCode = normalizeCodeValue(bookingAppointmentType.value);
  const rows = Array.isArray(bookingMetadata.value?.appointmentSubtypes) ? bookingMetadata.value.appointmentSubtypes : [];
  const out = rows
    .map((row) => ({
      code: normalizeCodeValue(row?.code),
      appointmentTypeCode: normalizeCodeValue(row?.appointmentTypeCode),
      label: String(row?.label || row?.code || '').trim()
    }))
    .filter((row) => row.code && (!typeCode || row.appointmentTypeCode === typeCode));
  const selected = normalizeCodeValue(bookingAppointmentSubtype.value);
  if (selected && !out.some((row) => row.code === selected)) {
    out.push({ code: selected, appointmentTypeCode: typeCode, label: `Legacy (${selected})` });
  }
  return out;
});
const bookingServiceCodeOptions = computed(() => {
  const rows = Array.isArray(bookingMetadata.value?.serviceCodes) ? bookingMetadata.value.serviceCodes : [];
  const out = rows.map((row) => ({
    code: normalizeCodeValue(row?.code),
    label: String(row?.label || row?.code || '').trim(),
    minDurationMinutes: Number(row?.minDurationMinutes || 0) || null,
    unitMinutes: Number(row?.unitMinutes || 0) || null,
    maxUnitsPerDay: Number(row?.maxUnitsPerDay || 0) || null,
    maxUnitsPerSession: Number(row?.maxUnitsPerSession || 0) || null,
    unitCalcMode: row?.unitCalcMode || null,
    overflowServiceCode: row?.overflowServiceCode || null,
    medical: !!row?.medical
  })).filter((row) => row.code);
  const selected = normalizeCodeValue(bookingServiceCode.value);
  if (selected && !out.some((row) => row.code === selected)) {
    out.push({
      code: selected,
      label: `Legacy (${selected})`,
      minDurationMinutes: null,
      unitMinutes: null,
      maxUnitsPerDay: null,
      maxUnitsPerSession: null,
      unitCalcMode: null,
      overflowServiceCode: null,
      medical: false
    });
  }
  return out;
});
const bookingServiceLocationOptions = computed(() => {
  const rows = Array.isArray(bookingMetadata.value?.serviceLocations) ? bookingMetadata.value.serviceLocations : [];
  return rows.map((row) => ({
    id: Number(row?.id || 0),
    name: String(row?.name || '').trim() || `Location #${row?.id}`,
    placeOfService: String(row?.place_of_service || row?.placeOfService || '').trim(),
    billingOfficeName: String(row?.billing_office_name || row?.billingOfficeName || '').trim()
  })).filter((row) => row.id > 0);
});
const serviceCodeOptionHints = (opt) => {
  const hints = [];
  if (Number(opt?.minDurationMinutes || 0) > 0) hints.push(`min ${Number(opt.minDurationMinutes)}m`);
  if (Number(opt?.unitMinutes || 0) > 0) hints.push(`${Number(opt.unitMinutes)}m units`);
  if (Number(opt?.maxUnitsPerSession || 0) > 0) hints.push(`max ${Number(opt.maxUnitsPerSession)} units`);
  if (Number(opt?.maxUnitsPerDay || 0) > 0) hints.push(`max ${Number(opt.maxUnitsPerDay)}/day`);
  if (opt?.overflowServiceCode) hints.push(`overflow → ${opt.overflowServiceCode}`);
  return hints.length ? ` (${hints.join(', ')})` : '';
};
const bookingRequiresServiceCode = computed(() => ['SESSION', 'ASSESSMENT'].includes(normalizeCodeValue(bookingAppointmentType.value)));
const showClinicalSessionControls = computed(() => medicalBillingOn.value);
const modalSlotDurationMinutes = computed(() => {
  const s = modalSlot.value || {};
  const startRaw = s.startAt || s.start_at;
  const endRaw = s.endAt || s.end_at;
  if (startRaw && endRaw) {
    const ms = new Date(endRaw).getTime() - new Date(startRaw).getTime();
    if (Number.isFinite(ms) && ms > 0) return Math.round(ms / 60000);
  }
  // Office grid cells are hour blocks
  return 60;
});
const bookingClassificationInvalidReason = computed(() => {
  const hasAnyClassificationInput = Boolean(
    normalizeCodeValue(bookingAppointmentType.value)
    || normalizeCodeValue(bookingAppointmentSubtype.value)
    || normalizeCodeValue(bookingServiceCode.value)
    || normalizeCodeValue(bookingModality.value)
    || Number(bookingServiceLocationId.value || 0) > 0
  );
  if (!hasAnyClassificationInput) return '';
  if (!normalizeCodeValue(bookingAppointmentType.value)) return 'Select an appointment type.';
  if (bookingRequiresServiceCode.value && !normalizeCodeValue(bookingServiceCode.value)) {
    return 'A service code is required for this appointment type.';
  }
  if (bookingRequiresServiceCode.value && !Number(bookingServiceLocationId.value || 0)) {
    return 'Select a service location (place of service) for this session.';
  }
  return '';
});
const canSubmitBookedWithClassification = computed(() => !bookingClassificationInvalidReason.value);
const outcomeRequiresReason = computed(() => String(selectedOutcome.value || '').trim().toUpperCase() === 'CANCELED');
const canSubmitOutcome = computed(() => {
  const outcome = String(selectedOutcome.value || '').trim().toUpperCase();
  if (!outcome) return false;
  if (!['MISSED', 'NO_SHOW', 'CANCELED', 'COMPLETED'].includes(outcome)) return false;
  if (outcome === 'CANCELED' && !String(outcomeCancellationReason.value || '').trim()) return false;
  return true;
});
const bulkCanAssign = computed(() => {
  if (!selectedOpenSlots.value.length) return false;
  if (!assignmentAgencyId.value || providersLoading.value || providersError.value) return false;
  if (!assignmentPeople.value.some(p => Number(p.id) === Number(bulkProviderId.value))) return false;
  if (bulkAssignRecurrenceFreq.value === 'ONCE') return true;
  return Array.isArray(bulkAssignWeekdays.value) && bulkAssignWeekdays.value.length > 0;
});
const assignDisabledReason = computed(() => {
  if (saving.value) return 'Saving...';
  if (!officeId.value) return 'Select an office first.';
  if (!modalSlot.value?.roomId) return 'Select an open slot.';
  if (assignMode.value === 'company_hold') {
    if (assignRecurrenceFreq.value !== 'ONCE' && (!Array.isArray(assignWeekdays.value) || !assignWeekdays.value.length)) {
      return 'Select at least one weekday for recurring company hold.';
    }
    return '';
  }
  if (!assignmentAgencyId.value) return 'Select an agency before assigning.';
  if (!selectedProviderId.value) return 'Select a person before assigning.';
  if (assignRecurrenceFreq.value !== 'ONCE' && (!Array.isArray(assignWeekdays.value) || !assignWeekdays.value.length)) {
    return 'Select at least one weekday for recurring assignment.';
  }
  return '';
});
const loadProviders = async () => {
  const requestId = ++providerRequestId;
  if (!canManageSchedule.value || !officeId.value) {
    providers.value = [];
    assignmentAgencies.value = [];
    providersLoading.value = false;
    return;
  }
  providersLoading.value = true;
  providersError.value = '';
  try {
    const { data } = await api.get(`/office-schedule/locations/${officeId.value}/assignment-options`);
    if (requestId !== providerRequestId) return;
    assignmentAgencies.value = data.agencies || [];
    providers.value = (data.people || []).map(p => ({ ...p, photoUrl: toUploadsUrl(p.profile_photo_path || p.photoUrl || '') }));
    if (!assignmentAgencies.value.some(a => a.id === assignmentAgencyId.value)) {
      assignmentAgencyId.value = assignmentAgencies.value.some(a => a.id === currentAgencyId.value)
        ? currentAgencyId.value : assignmentAgencies.value.length === 1 ? assignmentAgencies.value[0].id : 0;
    }
  } catch (e) {
    if (requestId !== providerRequestId) return;
    providers.value = [];
    assignmentAgencies.value = [];
    providersError.value = e?.response?.data?.error?.message || 'Unable to load people and agencies. Close and reopen to retry.';
  } finally {
    if (requestId === providerRequestId) providersLoading.value = false;
  }
};
watch(assignmentPeople, (people) => {
  // A staff member can reserve rooms for any of their eligible tenants, even
  // without a clinical caseload there. Keep the person when switching tenants.
  const eligible = new Set(people.map(p => Number(p.id)));
  if (!eligible.has(Number(selectedProviderId.value))) selectedProviderId.value = 0;
  if (!eligible.has(Number(bulkProviderId.value))) bulkProviderId.value = 0;
});

const loadLearningBillingOptions = async () => {
  const aid = Number(currentAgencyId.value || 0);
  if (!aid || !canManageSchedule.value) {
    learningClients.value = [];
    learningServices.value = [];
    return;
  }
  try {
    const [clientsResp, servicesResp] = await Promise.all([
      api.get('/clients', { params: { agency_id: aid } }),
      api.get('/learning-billing/services', { params: { agencyId: aid } })
    ]);
    const rawClients = Array.isArray(clientsResp?.data) ? clientsResp.data : [];
    const rawServices = Array.isArray(servicesResp?.data?.services) ? servicesResp.data.services : [];
    learningClients.value = rawClients
      .map((c) => ({
        id: Number(c.id || 0),
        label: String(c.full_name || c.initials || `Client ${c.id}`)
      }))
      .filter((c) => c.id > 0)
      .sort((a, b) => a.label.localeCompare(b.label));
    learningServices.value = rawServices
      .map((s) => ({ id: Number(s.id || 0), name: String(s.name || '').trim() || `Service ${s.id}` }))
      .filter((s) => s.id > 0);
  } catch {
    learningServices.value = [];
    learningClients.value = [];
  }
};

const resetBookingSelectionDefaults = () => {
  bookingAppointmentType.value = DEFAULT_BOOKING_TYPE;
  bookingAppointmentSubtype.value = '';
  bookingServiceCode.value = '';
  bookingModality.value = '';
  bookingServiceLocationId.value = 0;
  bookingUnitPreview.value = '';
};

const hydrateBookingSelectionFromSlot = (slot = null) => {
  const s = slot || modalSlot.value || {};
  const currentType = normalizeCodeValue(s?.appointmentType || s?.appointment_type_code);
  const currentSubtype = normalizeCodeValue(s?.appointmentSubtype || s?.appointment_subtype_code);
  const currentServiceCode = normalizeCodeValue(s?.serviceCode || s?.service_code);
  const currentModality = normalizeCodeValue(s?.modality);
  const currentLocationId = Number(s?.serviceLocationId || s?.service_location_id || 0) || 0;
  const state = String(s?.state || '').trim().toLowerCase();
  const shouldPromoteToSession =
    showClinicalSessionControls.value &&
    (state === 'assigned_available' || state === 'assigned_temporary' || state === 'assigned_booked')
    && (!currentType || currentType === 'AVAILABLE_SLOT' || currentType === 'SCHEDULE_BLOCK');
  bookingAppointmentType.value = shouldPromoteToSession
    ? 'SESSION'
    : (currentType || (state === 'assigned_booked' ? 'SESSION' : DEFAULT_BOOKING_TYPE));
  bookingAppointmentSubtype.value = currentSubtype || '';
  bookingServiceCode.value = currentServiceCode || '';
  bookingModality.value = ['IN_PERSON', 'TELEHEALTH'].includes(currentModality) ? currentModality : '';
  bookingServiceLocationId.value = currentLocationId;
};

const normalizeBookingSelectionPayload = () => {
  if (!showClinicalSessionControls.value) {
    return {
      appointmentTypeCode: 'AVAILABLE_SLOT',
      appointmentSubtypeCode: null,
      serviceCode: null,
      modality: null,
      serviceLocationId: null
    };
  }
  const appointmentTypeCode = normalizeCodeValue(bookingAppointmentType.value) || null;
  const appointmentSubtypeCode = normalizeCodeValue(bookingAppointmentSubtype.value) || null;
  const serviceCode = normalizeCodeValue(bookingServiceCode.value) || null;
  const modality = normalizeCodeValue(bookingModality.value) || null;
  const serviceLocationId = Number(bookingServiceLocationId.value || 0) || null;
  return {
    appointmentTypeCode,
    appointmentSubtypeCode,
    serviceCode,
    modality,
    serviceLocationId
  };
};

const refreshBookingUnitPreview = async () => {
  bookingUnitPreview.value = '';
  if (!showClinicalSessionControls.value || !currentAgencyId.value) return;
  const code = normalizeCodeValue(bookingServiceCode.value);
  if (!code) return;
  const minutes = modalSlotDurationMinutes.value;
  try {
    const res = await api.post('/medical-billing/service-codes/preview-units', {
      agencyId: currentAgencyId.value,
      serviceCode: code,
      minutes
    });
    const d = res?.data || {};
    if (d.claimable === false) {
      bookingUnitPreview.value = d.reason || `Not claimable at ${minutes} min for ${code}.`;
      return;
    }
    const parts = [`~${minutes} min → ${d.units || 0} unit(s)`];
    if (d.effectiveServiceCode && d.effectiveServiceCode !== code) {
      parts.push(`bills as ${d.effectiveServiceCode}`);
    }
    if (d.overflowApplied) parts.push('overflow code applied');
    bookingUnitPreview.value = parts.join(' · ');
  } catch {
    // Code may not be in agency medical catalog yet — skip preview
    bookingUnitPreview.value = '';
  }
};

const loadBookingMetadataForProvider = async (providerId) => {
  const pid = Number(providerId || 0);
  bookingMetadataError.value = '';
  bookingMetadata.value = {
    appointmentTypes: [],
    appointmentSubtypes: [],
    serviceCodes: [],
    serviceLocations: []
  };
  if (!pid || !officeId.value) return;
  try {
    bookingMetadataLoading.value = true;
    const res = await api.get('/office-schedule/booking-metadata', {
      params: { providerId: pid }
    });
    bookingMetadata.value = {
      appointmentTypes: Array.isArray(res?.data?.appointmentTypes) ? res.data.appointmentTypes : [],
      appointmentSubtypes: Array.isArray(res?.data?.appointmentSubtypes) ? res.data.appointmentSubtypes : [],
      serviceCodes: Array.isArray(res?.data?.serviceCodes) ? res.data.serviceCodes : [],
      serviceLocations: Array.isArray(res?.data?.serviceLocations) ? res.data.serviceLocations : []
    };
  } catch (e) {
    bookingMetadataError.value = e?.response?.data?.error?.message || 'Could not load booking metadata for this provider.';
  } finally {
    bookingMetadataLoading.value = false;
  }
};

watch(bookingAppointmentType, (nextType) => {
  const normalizedType = normalizeCodeValue(nextType);
  if (!normalizedType) return;
  const subtypeCode = normalizeCodeValue(bookingAppointmentSubtype.value);
  if (!subtypeCode) return;
  const matches = bookingSubtypeOptions.value.some(
    (row) => normalizeCodeValue(row?.code) === subtypeCode && normalizeCodeValue(row?.appointmentTypeCode) === normalizedType
  );
  if (!matches) bookingAppointmentSubtype.value = '';
});

watch([bookingServiceCode, modalSlotDurationMinutes, currentAgencyId, showClinicalSessionControls], () => {
  if (bookingUnitPreviewTimer) clearTimeout(bookingUnitPreviewTimer);
  bookingUnitPreviewTimer = setTimeout(() => {
    void refreshBookingUnitPreview();
  }, 250);
});

const closeModal = () => {
  showModal.value = false;
  moveExpanded.value = false; releaseExpanded.value = false;
  modalSlot.value = null;
  error.value = '';
  bookingMetadataLoading.value = false;
  bookingMetadataError.value = '';
  bookingMetadata.value = { appointmentTypes: [], appointmentSubtypes: [], serviceCodes: [], serviceLocations: [] };
  resetBookingSelectionDefaults();
  bookFreq.value = '';
  bookOccurrenceCount.value = 6;
  editRecurrenceFreq.value = '';
  ackForfeit.value = false;
  cancelScope.value = 'occurrence';
  cancelUntilDate.value = '';
  forfeitScope.value = 'occurrence';
  selectedOutcome.value = '';
  outcomeCancellationReason.value = '';
  selectedProviderId.value = 0;
  assignMode.value = 'provider';
  companyHoldTitle.value = 'Company hold';
  assignEndHour.value = 8;
  assignRecurrenceFreq.value = 'ONCE';
  assignTemporary4Weeks.value = false;
  assignRecurringUntilDate.value = '';
  assignWeekdays.value = [];
  assignConflict.value = null;
  rescheduleRoomId.value = 0;
  rescheduleWeekday.value = 0;
  rescheduleHour.value = 9;
  rescheduleNotifyProvider.value = true;
  editRecurrenceUntil.value = '';
  selectedLearningClientId.value = 0;
  selectedLearningServiceId.value = 0;
  learningPaymentMode.value = 'PAY_PER_EVENT';
  creatingLearningSession.value = false;
};

const clearSelection = () => {
  selectedSlotKeys.value = [];
  dragAnchor.value = null;
  draggingSelection.value = false;
  bulkActionsVisible.value = false;
  bulkActionsExpanded.value = false;
};

const setSuccessToast = (message) => {
  successToast.value = String(message || '').trim();
  if (successToastTimer) clearTimeout(successToastTimer);
  successToastTimer = setTimeout(() => {
    successToast.value = '';
  }, 2600);
};

const deleteFromGoogleNow = async (eventId) => {
  const eid = Number(eventId || 0);
  if (!officeId.value || !eid) return;
  if (deletingGoogleEventIds.value.includes(eid)) return;
  try {
    deletingGoogleEventIds.value = [...deletingGoogleEventIds.value, eid];
    error.value = '';
    await api.post(`/office-slots/${officeId.value}/events/${eid}/google-delete-now`, {});
    setSuccessToast('Google event cleanup requested.');
    await loadGrid();
  } catch (e) {
    error.value = e?.response?.data?.error?.message || 'Failed to delete event from Google';
  } finally {
    deletingGoogleEventIds.value = deletingGoogleEventIds.value.filter((id) => id !== eid);
  }
};

const onSlotClick = (roomId, date, hour) => {
  if (suppressNextClick.value) {
    suppressNextClick.value = false;
    return;
  }
  const s = getSlot(roomId, date, hour);
  if (!s) return;
  if (s.pendingRequests?.length === 1 && canManageSchedule.value) { openRequestReview(s.pendingRequests[0].key); return; }
  modalSlot.value = s;
  bookFreq.value = String(s?.bookedFrequency || '').toUpperCase();
  bookOccurrenceCount.value = Number(s?.bookingOccurrenceCount || 6);
  editRecurrenceFreq.value = String(s?.bookedFrequency || s?.assignedFrequency || 'WEEKLY').toUpperCase();
  editRecurrenceUntil.value = String(s?.bookingActiveUntilDate || addDaysYmd(String(s?.date || ''), 364) || '');
  showModal.value = true;
  cancelScope.value = 'occurrence';
  cancelUntilDate.value = addDaysYmd(String(date || ''), 14);
  forfeitScope.value = 'occurrence';
  assignEndHour.value = Number(hour) + 1;
  assignRecurringUntilDate.value = addDaysYmd(String(date || ''), 364);
  assignRecurrenceFreq.value = 'ONCE';
  assignTemporary4Weeks.value = false;
  selectedOutcome.value = String(s?.statusOutcome || '').trim().toUpperCase();
  outcomeCancellationReason.value = String(s?.cancellationReason || '').trim();
  const clickedWeekday = weekdayFromYmd(String(date || ''));
  assignWeekdays.value = Number.isInteger(clickedWeekday) ? [clickedWeekday] : [];
  moveExpanded.value = false; releaseExpanded.value = false;
  if (s.state === 'open' && !s.pendingRequests?.length) void loadProviders();
};

const dragSelectionKeys = (anchor, current) => {
  if (!grid.value || !anchor || !current) return [];
  if (Number(anchor.roomId) !== Number(current.roomId)) return [slotKey(anchor.roomId, anchor.date, anchor.hour)];
  const days = displayedDays.value || [];
  const d1 = days.indexOf(anchor.date);
  const d2 = days.indexOf(current.date);
  if (d1 < 0 || d2 < 0) return [slotKey(anchor.roomId, anchor.date, anchor.hour)];
  const minDay = Math.min(d1, d2);
  const maxDay = Math.max(d1, d2);
  const minHour = Math.min(Number(anchor.hour), Number(current.hour));
  const maxHour = Math.max(Number(anchor.hour), Number(current.hour));
  const keys = [];
  for (let di = minDay; di <= maxDay; di++) {
    for (let h = minHour; h <= maxHour; h++) {
      const key = slotKey(anchor.roomId, days[di], h);
      if (getSlot(anchor.roomId, days[di], h)) keys.push(key);
    }
  }
  return keys;
};

const onSlotMouseDown = (roomId, date, hour) => {
  dragAnchor.value = { roomId: Number(roomId), date: String(date), hour: Number(hour) };
  draggingSelection.value = true;
  selectedSlotKeys.value = [slotKey(roomId, date, hour)];
};

const onSlotMouseEnter = (roomId, date, hour) => {
  if (!draggingSelection.value || !dragAnchor.value) return;
  selectedSlotKeys.value = dragSelectionKeys(dragAnchor.value, {
    roomId: Number(roomId),
    date: String(date),
    hour: Number(hour)
  });
};

const onGlobalMouseUp = () => {
  if (!draggingSelection.value) return;
  draggingSelection.value = false;
  dragAnchor.value = null;
  const slots = [...selectedSlots.value].sort((a, b) => Number(a.hour) - Number(b.hour));
  if (!slots.length) return;
  const first = slots[0];
  const oneOpenBlock = slots.every((s, i) => s.state === 'open' && s.roomId === first.roomId
    && s.date === first.date && Number(s.hour) === Number(first.hour) + i);
  if (slots.length === 1 || (canManageSchedule.value && oneOpenBlock)) {
    suppressNextClick.value = false;
    onSlotClick(first.roomId, first.date, first.hour);
    if (oneOpenBlock) assignEndHour.value = Number(slots.at(-1).hour) + 1;
  } else if (canManageSchedule.value) {
    bulkActionsVisible.value = true;
    bulkActionsExpanded.value = true;
    bulkAssignWeekdays.value = [...new Set(slots.map(s => weekdayFromYmd(s.date)))];
    void loadProviders();
  }
  // The browser emits click after mouseup; don't replace the range with one cell.
  suppressNextClick.value = true;
  clearTimeout(suppressClickTimer);
  suppressClickTimer = setTimeout(() => { suppressNextClick.value = false; }, 0);
};

const weekdayFromYmd = (ymd) => {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCDay();
};

const toggleAssignWeekday = (value) => {
  const v = Number(value);
  if (!Number.isInteger(v) || v < 0 || v > 6) return;
  const set = new Set(assignWeekdays.value || []);
  if (set.has(v)) set.delete(v);
  else set.add(v);
  assignWeekdays.value = Array.from(set.values()).sort((a, b) => a - b);
};

const toggleBulkAssignWeekday = (value) => {
  const v = Number(value);
  if (!Number.isInteger(v) || v < 0 || v > 6) return;
  const set = new Set(bulkAssignWeekdays.value || []);
  if (set.has(v)) set.delete(v);
  else set.add(v);
  bulkAssignWeekdays.value = Array.from(set.values()).sort((a, b) => a - b);
};

const bulkAssignSelected = async () => {
  if (!officeId.value || !bulkCanAssign.value) return;
  const slots = selectedOpenSlots.value.slice();
  let okCount = 0;
  try {
    saving.value = true;
    error.value = '';
    for (const s of slots) {
      // eslint-disable-next-line no-await-in-loop
      await api.post(`/office-slots/${officeId.value}/open-slots/assign`, {
        roomId: s.roomId,
        date: s.date,
        hour: s.hour,
        endHour: Number(s.hour) + 1,
        assignedUserId: bulkProviderId.value,
        agencyId: assignmentAgencyId.value,
        recurrenceFrequency: bulkAssignRecurrenceFreq.value,
        recurringUntilDate: bulkAssignRecurrenceFreq.value === 'ONCE' ? null : bulkAssignUntilDate.value,
        weekdays: bulkAssignRecurrenceFreq.value === 'ONCE' ? [] : bulkAssignWeekdays.value
      });
      okCount += 1;
    }
    setSuccessToast(`Assigned ${okCount} slot${okCount === 1 ? '' : 's'}.`);
    await loadGrid();
    clearSelection();
  } catch (e) {
    const errPayload = e.response?.data?.error || {};
    error.value = errPayload.message || `Assigned ${okCount} slots before an error occurred.`;
    if (errPayload.code === 'STANDING_SLOT_CONFLICT' && errPayload.conflict) {
      error.value = `${errPayload.message || 'Slot conflict.'} Assigned ${okCount} slot(s) before the conflict. Open the conflicting slot in the grid to reschedule the existing provider.`;
    }
  } finally {
    saving.value = false;
  }
};

const bulkDeleteSelected = async () => {
  if (!officeId.value || !selectedAssignedSlots.value.length) return;
  const ok = window.confirm(`Delete ${selectedAssignedSlots.value.length} selected assigned slot(s)? Recurring assignments will be removed from today forward.`);
  if (!ok) return;
  let okCount = 0;
  try {
    saving.value = true;
    error.value = '';
    for (const s of selectedAssignedSlots.value) {
      const recurring = Boolean(s.standingAssignmentId)
        || RECURRING_FREQUENCIES.includes(String(s.frequency || s.frequencyLabel || '').toUpperCase());
      const scope = recurring ? 'future' : 'occurrence';
      const applyToSet = recurring;
      if (s.eventId) {
        // eslint-disable-next-line no-await-in-loop
        await api.post(`/office-slots/${officeId.value}/events/${s.eventId}/cancel`, { scope, applyToSet });
      } else if (s.standingAssignmentId) {
        // eslint-disable-next-line no-await-in-loop
        await api.post(`/office-slots/${officeId.value}/assignments/${s.standingAssignmentId}/cancel`, {
          scope,
          applyToSet,
          date: s.date,
          hour: s.hour
        });
      }
      okCount += 1;
    }
    setSuccessToast(`Deleted ${okCount} slot${okCount === 1 ? '' : 's'}.`);
    await loadGrid();
    clearSelection();
  } catch (e) {
    error.value = e.response?.data?.error?.message || `Deleted ${okCount} slots before an error occurred.`;
  } finally {
    saving.value = false;
  }
};

const bulkEditRecurrenceSelected = async () => {
  if (!officeId.value || !selectedAssignedSlots.value.length) return;
  const uniqueTargets = new Map();
  for (const s of selectedAssignedSlots.value) {
    if (s.eventId) uniqueTargets.set(`e:${s.eventId}`, { type: 'event', id: s.eventId, date: s.date });
    else if (s.standingAssignmentId) uniqueTargets.set(`a:${s.standingAssignmentId}`, { type: 'assignment', id: s.standingAssignmentId, date: s.date });
  }
  let okCount = 0;
  try {
    saving.value = true;
    error.value = '';
    for (const t of uniqueTargets.values()) {
      if (t.type === 'event') {
        // eslint-disable-next-line no-await-in-loop
        await api.post(`/office-slots/${officeId.value}/events/${t.id}/recurrence`, {
          recurrenceFrequency: bulkEditRecurrenceFreq.value,
          recurringUntilDate: bulkEditRecurrenceUntil.value || addDaysYmd(t.date, 364)
        });
      } else {
        // eslint-disable-next-line no-await-in-loop
        await api.post(`/office-slots/${officeId.value}/assignments/${t.id}/recurrence`, {
          recurrenceFrequency: bulkEditRecurrenceFreq.value,
          recurringUntilDate: bulkEditRecurrenceUntil.value || addDaysYmd(t.date, 364)
        });
      }
      okCount += 1;
    }
    setSuccessToast(`Updated recurrence on ${okCount} slot target${okCount === 1 ? '' : 's'}.`);
    await loadGrid();
    clearSelection();
  } catch (e) {
    error.value = e.response?.data?.error?.message || `Updated ${okCount} targets before an error occurred.`;
  } finally {
    saving.value = false;
  }
};

const canSelfManageModalSlot = computed(() => {
  if (canManageSchedule.value) return true;
  const s = modalSlot.value;
  if (!s) return false;
  const providerId = Number(modalSlot.value?.providerId || 0);
  if (providerId > 0) return providerId === currentUserId.value;

  // Fallback for data edge-cases where assigned/booked owner ids are missing on the
  // slot payload: allow self-service path and let backend enforce true ownership.
  const state = String(s?.state || '');
  const isAssignedState = state === 'assigned_available' || state === 'assigned_temporary' || state === 'assigned_booked';
  return isAssignedState && Boolean(s?.standingAssignmentId || s?.eventId);
});

const isRecurringSlot = computed(() => {
  const s = modalSlot.value;
  if (!s) return false;
  if (s.standingAssignmentId) return true;
  const f = String(s.frequency || '').toUpperCase();
  return RECURRING_FREQUENCIES.includes(f);
});

const isAssignedUnbooked = computed(() => {
  const s = String(modalSlot.value?.state || '');
  return s === 'assigned_available' || s === 'assigned_temporary';
});
const isModalBooked = computed(() => String(modalSlot.value?.state || '') === 'assigned_booked');
const modalRetentionClientId = computed(() => Number(modalSlot.value?.clientId || 0) || null);
const modalRetentionOfficeEventId = computed(() => Number(modalSlot.value?.eventId || 0) || null);
const canMountModalRetentionContext = computed(() => (
  isModalBooked.value
  && Number(currentAgencyId.value || 0) > 0
  && Number(modalRetentionClientId.value || 0) > 0
  && Number(modalRetentionOfficeEventId.value || 0) > 0
));
const canOpenNoteAidFromModal = computed(() => (
  isModalBooked.value
  && Number(modalSlot.value?.eventId || 0) > 0
  && Number(modalSlot.value?.clientId || 0) > 0
));
const noteAidLaunchContextLabel = computed(() => {
  const s = modalSlot.value || {};
  const noteType = resolveSlotNoteType(s);
  const templateVersion = resolveSlotTemplateVersion(s, noteType);
  const serviceCode = resolveSlotServiceCode(s) || 'none';
  return `type ${noteType}, template ${templateVersion}, code ${serviceCode}`;
});
const modalVirtualIntakeEnabled = computed(() => Boolean(modalSlot.value?.virtualIntakeEnabled));
const modalInPersonIntakeEnabled = computed(() => Boolean(modalSlot.value?.inPersonIntakeEnabled));
const canToggleVirtualIntake = computed(() => canSelfManageModalSlot.value && Boolean(modalSlot.value?.eventId));
const canToggleInPersonIntake = computed(() => canSelfManageModalSlot.value && Boolean(modalSlot.value?.eventId));
const canCreateLearningSession = computed(() => {
  if (saving.value || creatingLearningSession.value) return false;
  if (!canManageSchedule.value) return false;
  if (!modalSlot.value?.eventId) return false;
  if (String(modalSlot.value?.state || '') !== 'assigned_booked') return false;
  return Number(selectedLearningClientId.value || 0) > 0;
});

const refreshModalSlotFromGrid = () => {
  const s = modalSlot.value;
  if (!s) return;
  const latest = getSlot(s.roomId, s.date, s.hour);
  if (latest) modalSlot.value = { ...latest };
};

const openNoteAidFromModal = () => {
  openNoteAidForModalSlot('note');
};

const openRecordSessionFromModal = () => {
  openSessionRecordingForModalSlot();
};

const openNoteAidForModalSlot = (launchIntent = 'note') => {
  if (!canOpenNoteAidFromModal.value) {
    error.value = 'Booked slot must be linked to both an event and a client before opening Note Workspace.';
    return;
  }
  const slot = modalSlot.value || {};
  const noteType = resolveSlotNoteType(slot);
  const templateVersion = resolveSlotTemplateVersion(slot, noteType);
  const serviceCode = resolveSlotServiceCode(slot);
  const organizationSlug = typeof route.params.organizationSlug === 'string' ? route.params.organizationSlug : '';
  const path = organizationSlug ? `/${organizationSlug}/admin/note-aid` : '/admin/note-aid';
  const query = {
    officeEventId: String(slot.eventId),
    clientId: String(slot.clientId),
    noteType,
    templateVersion,
    launchIntent: String(launchIntent === 'note' ? 'progress_note' : (launchIntent || 'progress_note'))
  };
  if (serviceCode) query.serviceCode = serviceCode;
  const dos = String(slot.date || slot.startAt || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(dos)) query.dateOfService = dos;
  closeModal();
  router.push({ path, query });
};

const openSessionRecordingForModalSlot = () => {
  if (!canOpenNoteAidFromModal.value) {
    error.value = 'Booked slot must be linked to both an event and a client before opening Session Recording.';
    return;
  }
  const slot = modalSlot.value || {};
  const serviceCode = resolveSlotServiceCode(slot);
  const organizationSlug = typeof route.params.organizationSlug === 'string' ? route.params.organizationSlug : '';
  const path = organizationSlug ? `/${organizationSlug}/admin/session-recording` : '/admin/session-recording';
  const query = {
    officeEventId: String(slot.eventId),
    clientId: String(slot.clientId),
    launchIntent: 'record_session'
  };
  if (serviceCode) query.serviceCode = serviceCode;
  closeModal();
  router.push({ path, query });
};

const assignOpenSlot = async () => {
  if (!officeId.value || !modalSlot.value?.roomId) {
    error.value = assignDisabledReason.value || 'Select a slot before continuing.';
    return;
  }
  if (assignMode.value === 'provider' && !selectedProviderId.value) {
    error.value = assignDisabledReason.value || 'Select provider/slot before assigning.';
    return;
  }
  if (assignRecurrenceFreq.value !== 'ONCE' && (!Array.isArray(assignWeekdays.value) || !assignWeekdays.value.length)) {
    error.value = 'Select at least one weekday for recurring assignment.';
    return;
  }
  try {
    saving.value = true;
    error.value = '';
    assignConflict.value = null;
    await api.post(`/office-slots/${officeId.value}/open-slots/assign`, {
      roomId: modalSlot.value.roomId,
      date: modalSlot.value.date,
      hour: modalSlot.value.hour,
      endHour: assignEndHour.value,
      assignedUserId: assignMode.value === 'provider' ? selectedProviderId.value : undefined,
      agencyId: assignmentAgencyId.value || undefined,
      assignmentMode: assignMode.value === 'company_hold' ? 'COMPANY_HOLD' : 'PROVIDER',
      title: assignMode.value === 'company_hold' ? String(companyHoldTitle.value || '').trim() || 'Company hold' : undefined,
      recurrenceFrequency: assignRecurrenceFreq.value,
      recurringUntilDate: assignRecurrenceFreq.value === 'ONCE' ? null : assignRecurringUntilDate.value,
        weekdays: assignRecurrenceFreq.value === 'ONCE' ? [] : assignWeekdays.value,
        temporaryWeeks: assignMode.value === 'provider' && assignTemporary4Weeks.value && assignRecurrenceFreq.value !== 'ONCE' ? 4 : 0
    });
    setSuccessToast(assignMode.value === 'company_hold' ? 'Company hold saved.' : 'Slot assigned successfully.');
    await loadGrid();
    closeModal();
    clearSelection();
  } catch (e) {
    const errPayload = e.response?.data?.error || {};
    if (errPayload.code === 'STANDING_SLOT_CONFLICT' && errPayload.conflict) {
      assignConflict.value = {
        message: errPayload.message || 'That recurring slot is already assigned.',
        conflict: errPayload.conflict
      };
      const c = errPayload.conflict;
      const conflictWd = Number(c.weekday);
      const conflictHr = Number(c.hour);
      const modalWd = weekdayFromYmd(modalSlot.value?.date);
      const modalHr = Number(modalSlot.value?.hour);
      let targetWd = Number.isInteger(modalWd) ? modalWd : conflictWd;
      let targetHr = Number.isFinite(modalHr) ? modalHr : conflictHr;
      if (targetWd === conflictWd && targetHr === conflictHr) {
        targetHr = Math.min(21, conflictHr + 1);
        if (targetHr === conflictHr) targetWd = (conflictWd + 1) % 7;
      }
      rescheduleRoomId.value = Number(c.roomId || modalSlot.value?.roomId || 0);
      rescheduleWeekday.value = targetWd;
      rescheduleHour.value = targetHr;
      error.value = '';
    } else {
      error.value = errPayload.message || 'Failed to assign slot';
    }
  } finally {
    saving.value = false;
  }
};

const submitRescheduleConflict = async () => {
  const conflict = assignConflict.value?.conflict;
  if (!officeId.value || !conflict?.standingAssignmentId) return;
  try {
    saving.value = true;
    error.value = '';
    await api.post(`/office-slots/${officeId.value}/assignments/${conflict.standingAssignmentId}/reschedule`, {
      newRoomId: rescheduleRoomId.value,
      newWeekday: rescheduleWeekday.value,
      newHour: rescheduleHour.value,
      notifyProvider: rescheduleNotifyProvider.value
    });
    assignConflict.value = null;
    await loadGrid();
    await assignOpenSlot();
  } catch (e) {
    const errPayload = e.response?.data?.error || {};
    if (errPayload.code === 'STANDING_SLOT_CONFLICT' && errPayload.conflict) {
      assignConflict.value = {
        message: errPayload.message || 'The target slot is already assigned.',
        conflict: errPayload.conflict
      };
      error.value = '';
    } else {
      error.value = errPayload.message || 'Failed to reschedule existing provider';
    }
  } finally {
    saving.value = false;
  }
};

const bookSlot = async () => {
  if (!officeId.value) return;
  if (!confirmOneTimeRoom(bookFreq.value)) return;
  try {
    saving.value = true;
    const bookingSelection = normalizeBookingSelectionPayload();
    if (modalSlot.value?.standingAssignmentId) {
      await api.post(`/office-slots/${officeId.value}/assignments/${modalSlot.value.standingAssignmentId}/booking-plan`, {
        bookedFrequency: bookFreq.value,
        bookedOccurrenceCount: Number(bookOccurrenceCount.value || 6),
        bookingStartDate: modalSlot.value.date,
        recurringUntilDate: addDaysYmd(modalSlot.value.date, 364),
        ...bookingSelection
      });
      if (modalSlot.value?.eventId) {
        const assigneeId = Number(modalSlot.value?.assignedProviderId || modalSlot.value?.providerId || 0) || 0;
        await api.post(`/office-slots/${officeId.value}/events/${modalSlot.value.eventId}/book`, {
          booked: true,
          ...(assigneeId ? { requestedProviderId: assigneeId } : {}),
          ...bookingSelection
        });
      }
    } else if (modalSlot.value?.eventId) {
      await api.post(`/office-slots/${officeId.value}/events/${modalSlot.value.eventId}/booking-plan`, {
        bookedFrequency: bookFreq.value,
        bookedOccurrenceCount: Number(bookOccurrenceCount.value || 6),
        bookingStartDate: modalSlot.value.date,
        recurringUntilDate: addDaysYmd(modalSlot.value.date, 364),
        ...bookingSelection
      });
      const assigneeId = Number(modalSlot.value?.assignedProviderId || modalSlot.value?.providerId || 0) || 0;
      await api.post(`/office-slots/${officeId.value}/events/${modalSlot.value.eventId}/book`, {
        booked: true,
        ...(assigneeId ? { requestedProviderId: assigneeId } : {}),
        ...bookingSelection
      });
    } else {
      return;
    }
    setSuccessToast('Booking saved and current occurrence marked booked.');
    await loadGrid();
    closeModal();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to set booking plan';
  } finally {
    saving.value = false;
  }
};

const saveRecurrence = async () => {
  if (!officeId.value || !editRecurrenceFreq.value) return;
  try {
    saving.value = true;
    if (modalSlot.value?.standingAssignmentId) {
      await api.post(`/office-slots/${officeId.value}/assignments/${modalSlot.value.standingAssignmentId}/recurrence`, {
        recurrenceFrequency: editRecurrenceFreq.value,
        recurringUntilDate: editRecurrenceUntil.value || addDaysYmd(modalSlot.value.date, 364)
      });
    } else if (modalSlot.value?.eventId) {
      await api.post(`/office-slots/${officeId.value}/events/${modalSlot.value.eventId}/recurrence`, {
        recurrenceFrequency: editRecurrenceFreq.value,
        recurringUntilDate: editRecurrenceUntil.value || addDaysYmd(modalSlot.value.date, 364)
      });
    } else {
      return;
    }
    setSuccessToast('Recurrence saved.');
    await loadGrid();
    closeModal();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to save recurrence';
  } finally {
    saving.value = false;
  }
};

const keepAvailable = async () => {
  if (!officeId.value || !modalSlot.value?.standingAssignmentId) return;
  try {
    saving.value = true;
    await api.post(`/office-slots/${officeId.value}/assignments/${modalSlot.value.standingAssignmentId}/keep-available`, {
      acknowledged: true
    });
    setSuccessToast('Assigned slot confirmed.');
    await loadGrid();
    closeModal();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to keep available';
  } finally {
    saving.value = false;
  }
};

const snoozeStandingReview = async () => {
  if (!officeId.value || !modalSlot.value?.standingAssignmentId) return;
  try {
    saving.value = true;
    await api.post(`/office-slots/${officeId.value}/assignments/${modalSlot.value.standingAssignmentId}/snooze-review`, {});
    setSuccessToast('Standing review snoozed for 6 weeks.');
    await loadGrid();
    closeModal();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to snooze review';
  } finally {
    saving.value = false;
  }
};

const downgradeStanding = async (to = 'assigned') => {
  if (!officeId.value || !modalSlot.value?.standingAssignmentId) return;
  const target = String(to || 'assigned').toLowerCase();
  if (target === 'open') {
    const ok = window.confirm('Release this standing assignment and open the room for others?');
    if (!ok) return;
  }
  try {
    saving.value = true;
    await api.post(`/office-slots/${officeId.value}/assignments/${modalSlot.value.standingAssignmentId}/downgrade`, {
      to: target
    });
    setSuccessToast(target === 'open' ? 'Slot released to open.' : 'Booking downgraded to assigned.');
    await loadGrid();
    closeModal();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to downgrade slot';
  } finally {
    saving.value = false;
  }
};

const setTemporary = async () => {
  if (!officeId.value || !modalSlot.value?.standingAssignmentId) return;
  try {
    saving.value = true;
    await api.post(`/office-slots/${officeId.value}/assignments/${modalSlot.value.standingAssignmentId}/temporary`, { weeks: 4 });
    setSuccessToast('Temporary mode set for this assignment.');
    await loadGrid();
    closeModal();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to set temporary';
  } finally {
    saving.value = false;
  }
};

const forfeit = async () => {
  if (!officeId.value) return;
  const scope = forfeitScope.value === 'future' && isRecurringSlot.value ? 'future' : 'occurrence';
  try {
    saving.value = true;
    if (modalSlot.value?.eventId) {
      await api.post(`/office-slots/${officeId.value}/events/${modalSlot.value.eventId}/forfeit`, {
        acknowledged: true,
        scope
      });
    } else if (modalSlot.value?.standingAssignmentId) {
      if (scope !== 'future') {
        throw new Error('This slot only supports future-scope forfeit');
      }
      await api.post(`/office-slots/${officeId.value}/assignments/${modalSlot.value.standingAssignmentId}/forfeit`, {
        acknowledged: true,
        scope: 'future'
      });
    } else {
      return;
    }
    setSuccessToast('Office time released.');
    await loadGrid();
    closeModal();
  } catch (e) {
    error.value = e.response?.data?.error?.message || e.message || 'Failed to forfeit';
  } finally {
    saving.value = false;
  }
};

const staffBook = async (booked = true) => {
  if (!officeId.value || !modalSlot.value?.eventId) return;
  try {
    saving.value = true;
    const payload = { booked };
    if (booked) {
      Object.assign(payload, normalizeBookingSelectionPayload());
    }
    if (booked) {
      const assigneeId = Number(modalSlot.value?.assignedProviderId || modalSlot.value?.providerId || 0) || 0;
      if (assigneeId) payload.requestedProviderId = assigneeId;
    }
    await api.post(`/office-slots/${officeId.value}/events/${modalSlot.value.eventId}/book`, {
      ...payload
    });
    setSuccessToast(booked ? 'Occurrence marked booked.' : 'Occurrence marked unbooked.');
    await loadGrid();
    closeModal();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to update booked status';
  } finally {
    saving.value = false;
  }
};

const setOutcomeForEvent = async () => {
  if (!officeId.value || !modalSlot.value?.eventId) return;
  if (!canSubmitOutcome.value) {
    error.value = outcomeRequiresReason.value
      ? 'Cancellation reason is required for canceled outcomes.'
      : 'Select an outcome before saving.';
    return;
  }
  try {
    saving.value = true;
    error.value = '';
    await api.post(`/office-slots/${officeId.value}/events/${modalSlot.value.eventId}/outcome`, {
      outcome: String(selectedOutcome.value || '').trim().toUpperCase(),
      cancellationReason: outcomeRequiresReason.value ? String(outcomeCancellationReason.value || '').trim() : null
    });
    setSuccessToast('Session outcome saved.');
    await loadGrid();
    closeModal();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to save session outcome';
  } finally {
    saving.value = false;
  }
};

const enableVirtualIntake = async () => {
  if (!officeId.value || !modalSlot.value?.eventId) return;
  try {
    saving.value = true;
    error.value = '';
    await api.post(`/office-slots/${officeId.value}/events/${modalSlot.value.eventId}/virtual-intake`, {
      enabled: true,
      agencyId: currentAgencyId.value
    });
    setSuccessToast('Virtual intake enabled for this slot.');
    await loadGrid();
    refreshModalSlotFromGrid();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to enable virtual intake';
  } finally {
    saving.value = false;
  }
};

const enableInPersonIntake = async () => {
  if (!officeId.value || !modalSlot.value?.eventId) return;
  try {
    saving.value = true;
    error.value = '';
    await api.post(`/office-slots/${officeId.value}/events/${modalSlot.value.eventId}/in-person-intake`, {
      enabled: true,
      agencyId: currentAgencyId.value
    });
    setSuccessToast('In-person intake enabled for this slot.');
    await loadGrid();
    refreshModalSlotFromGrid();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to enable in-person intake';
  } finally {
    saving.value = false;
  }
};

const disableInPersonIntake = async () => {
  if (!officeId.value || !modalSlot.value?.eventId) return;
  try {
    saving.value = true;
    error.value = '';
    await api.post(`/office-slots/${officeId.value}/events/${modalSlot.value.eventId}/in-person-intake`, {
      enabled: false,
      agencyId: currentAgencyId.value
    });
    setSuccessToast('In-person intake disabled for this slot.');
    await loadGrid();
    refreshModalSlotFromGrid();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to disable in-person intake';
  } finally {
    saving.value = false;
  }
};

const disableVirtualIntake = async () => {
  if (!officeId.value || !modalSlot.value?.eventId) return;
  try {
    saving.value = true;
    error.value = '';
    await api.post(`/office-slots/${officeId.value}/events/${modalSlot.value.eventId}/virtual-intake`, {
      enabled: false,
      agencyId: currentAgencyId.value
    });
    setSuccessToast('Virtual intake disabled for this slot.');
    await loadGrid();
    refreshModalSlotFromGrid();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to disable virtual intake';
  } finally {
    saving.value = false;
  }
};

const createLearningSessionFromModal = async () => {
  const aid = Number(currentAgencyId.value || 0);
  const eventId = Number(modalSlot.value?.eventId || 0);
  const clientId = Number(selectedLearningClientId.value || 0);
  if (!aid || !eventId || !clientId) return;
  try {
    creatingLearningSession.value = true;
    error.value = '';
    const payload = {
      agencyId: aid,
      officeEventId: eventId,
      clientId,
      paymentMode: String(learningPaymentMode.value || 'PAY_PER_EVENT').toUpperCase()
    };
    const serviceId = Number(selectedLearningServiceId.value || 0);
    if (serviceId > 0) payload.learningServiceId = serviceId;
    payload.sourceTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Denver';
    const resp = await api.post('/learning-billing/sessions/from-office-event', payload);
    const covered = Boolean(resp?.data?.coverage?.covered);
    const mode = String(resp?.data?.coverage?.mode || payload.paymentMode).toUpperCase();
    if (covered && mode === 'TOKEN') {
      setSuccessToast('Learning session linked and covered by token.');
    } else if (covered && mode === 'SUBSCRIPTION') {
      setSuccessToast('Learning session linked and covered by active subscription.');
    } else {
      setSuccessToast('Learning session linked and pending charge created.');
    }
    await loadGrid();
    await loadModalSlotFromGrid();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to create linked learning session';
  } finally {
    creatingLearningSession.value = false;
  }
};

const cancelEventAction = async () => {
  if (!officeId.value || (!modalSlot.value?.eventId && !modalSlot.value?.standingAssignmentId)) return;
  const selected = String(cancelScope.value || 'occurrence');
  let scope = 'occurrence';
  let applyToSet = false;
  if (selected === 'future_day') {
    scope = 'future';
    applyToSet = false;
  } else if (selected === 'week') {
    scope = 'week';
    applyToSet = true;
  } else if (selected === 'future_set') {
    scope = 'future';
    applyToSet = true;
  } else if (selected === 'until') {
    scope = 'until';
    applyToSet = true;
  }
  const prompt =
    selected === 'future_set'
      ? 'Cancel this recurring set from today forward?'
      : selected === 'future_day'
        ? 'Cancel this day of week from today forward (leave other days in the set)?'
        : selected === 'week'
          ? 'Cancel this recurring set for this week only?'
          : selected === 'until'
            ? `Cancel this recurring set until ${cancelUntilDate.value || 'the selected date'}?`
            : 'Delete this occurrence from schedule?';
  const ok = window.confirm(prompt);
  if (!ok) return;
  try {
    saving.value = true;
    let resp = null;
    if (modalSlot.value?.eventId) {
      resp = await api.post(`/office-slots/${officeId.value}/events/${modalSlot.value.eventId}/cancel`, {
        scope,
        applyToSet,
        untilDate: selected === 'until' ? cancelUntilDate.value : null
      });
    } else {
      resp = await api.post(`/office-slots/${officeId.value}/assignments/${modalSlot.value.standingAssignmentId}/cancel`, {
        scope,
        applyToSet,
        date: modalSlot.value.date,
        hour: modalSlot.value.hour,
        untilDate: selected === 'until' ? cancelUntilDate.value : null
      });
    }
    if (resp?.data?.requiresApproval) {
      setSuccessToast('Delete request submitted for supervisor/admin approval.');
      closeModal();
      return;
    }
    setSuccessToast('Schedule update saved.');
    await loadGrid();
    closeModal();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to delete event';
  } finally {
    saving.value = false;
  }
};

const purgeFutureBookedSlot = async () => {
  const targetOfficeId = Number(officeId.value || modalSlot.value?.officeLocationId || 0);
  const targetEventId = Number(modalSlot.value?.eventId || 0);
  if (!targetOfficeId || !targetEventId) {
    error.value = 'Unable to purge: slot is missing office/event linkage.';
    return;
  }
  const ok = window.confirm('Purge future booked occurrences for this provider + room + day/time slot? This is superadmin-only cleanup.');
  if (!ok) return;
  try {
    purgingFuture.value = true;
    const resp = await api.post(`/office-slots/${targetOfficeId}/events/${targetEventId}/purge-future-slot`, {});
    const count = Number(resp?.data?.purgedEventCount || 0);
    setSuccessToast(count > 0
      ? `Purged ${count} future booked occurrence${count === 1 ? '' : 's'} for this provider + slot.`
      : 'No future booked occurrences matched this provider + slot.');
    await loadGrid();
    closeModal();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to purge future booked occurrences';
  } finally {
    purgingFuture.value = false;
  }
};

watch(() => officeId.value, async () => {
  await loadGrid();
  if (canManageSchedule.value) await loadProviders();
}, { immediate: true });

watch(() => route.query.weekStart || route.query.date, (date) => {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
  weekStart.value = date;
  void loadGrid();
});

let officeRefreshTimer;
let lastVisibleRefresh = 0;
const refreshVisibleGrid = () => {
  if (document.visibilityState === 'hidden' || loading.value || saving.value || draggingSelection.value || Date.now()-lastVisibleRefresh<15000) return;
  lastVisibleRefresh = Date.now();
  void loadGrid({preserveSelection:true});
};
onMounted(loadGrid);
onMounted(() => {
  if (canManageSchedule.value) void loadProviders();
  window.addEventListener('mouseup', onGlobalMouseUp);
  window.addEventListener('focus', refreshVisibleGrid);
  document.addEventListener('visibilitychange', refreshVisibleGrid);
  officeRefreshTimer = setInterval(refreshVisibleGrid,45000);
});
onBeforeUnmount(() => {
  if (successToastTimer) clearTimeout(successToastTimer);
  if (suppressClickTimer) clearTimeout(suppressClickTimer);
  window.removeEventListener('mouseup', onGlobalMouseUp);
  window.removeEventListener('focus', refreshVisibleGrid);
  document.removeEventListener('visibilitychange', refreshVisibleGrid);
  clearInterval(officeRefreshTimer);
});

watch([() => selectedSlots.value.length, draggingSelection, showModal], ([count, dragging, modalOpen]) => {
  if (modalOpen || dragging || count <= 1) {
    bulkActionsVisible.value = false;
    bulkActionsExpanded.value = false;
  }
});

</script>

<style scoped>
.day-head span, .day-head small { display: block; }
.day-head small { font-size: 10px; font-weight: 500; }
.avail-search > summary { cursor: pointer; min-height: 28px; }
.modal-overlay { z-index: 2147483000 !important; }
.modal { position: relative; }
.modal-close { position: absolute; right: 8px; top: 8px; min-width: 44px; min-height: 44px; border: 0; background: transparent; font-size: 26px; cursor: pointer; }
.reservation-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 18px; }
.reservation-form { display: grid; gap: 12px; margin-top: 16px; }
.reservation-form label { display: grid; gap: 5px; }
.reservation-form input, .reservation-form select, .reservation-form textarea { width: 100%; min-width: 0; padding: 10px; box-sizing: border-box; font: inherit; }
.approval-modal { padding-top: 48px !important; }
.pending-slot-review { display: grid; gap: 8px; }
@media (max-width: 600px) {
  .office-schedule .header { display: block; }
  .office-schedule .controls { margin-top: 10px; width: 100%; min-width: 0; }
  .office-schedule .controls .btn-group { max-width: 100%; }
  .office-schedule .controls .btn { min-width: 0; padding-inline: 9px; }
  .office-schedule .grid-wrap, .office-schedule .room-card { padding: 8px; }
  .office-schedule .week-table { gap: 2px; grid-template-columns: 36px repeat(7, minmax(0, 1fr)); }
  .office-schedule .cell { min-width: 0; overflow: hidden; padding: 3px 1px; font-size: 10px; border-radius: 5px; }
  .office-schedule .hour-head { background: transparent; border: 0; box-shadow: none; display: flex; align-items: center; }
  .office-schedule .slot { min-height: 38px; box-sizing: border-box; }
  .modal-overlay { padding: 8px !important; }
  .modal-overlay .modal { width: 100%; max-height: calc(100dvh - 16px); padding: 18px 14px; border-radius: 16px; box-sizing: border-box; }
  .modal h3 { padding-right: 36px; }
  .office-schedule .avail-search { padding: 10px 12px; }
}

.selection-preview {
  position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%);
  z-index: 2000; pointer-events: none; display: grid; gap: 4px;
  padding: 12px 20px; border-radius: 12px; background: #17374f; color: white;
  box-shadow: 0 4px 20px #0003; max-width: calc(100vw - 32px);
}
.selection-preview span { font-size: 13px; }

.office-schedule, .modal-overlay {
  --sched-bg-0: #f4f7fb;
  --sched-bg-1: #eef3f9;
  --sched-surface: rgba(255, 255, 255, 0.7);
  --sched-surface-strong: rgba(255, 255, 255, 0.84);
  --sched-border: rgba(148, 163, 184, 0.34);
  --sched-border-strong: rgba(100, 116, 139, 0.42);
  --sched-text: #0f172a;
  --sched-text-muted: #475569;
  --sched-accent: #2563eb;
  --sched-shadow-soft: 0 10px 30px rgba(15, 23, 42, 0.08);
  --sched-shadow-strong: 0 22px 60px rgba(15, 23, 42, 0.16);
}
.office-schedule {
  background:
    radial-gradient(circle at 10% -10%, rgba(37, 99, 235, 0.08), transparent 38%),
    radial-gradient(circle at 90% -20%, rgba(20, 184, 166, 0.09), transparent 34%),
    linear-gradient(180deg, var(--sched-bg-0), var(--sched-bg-1));
  border-radius: 14px;
  padding: 14px;
}

.header {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 14px;
  margin-bottom: 12px;
  padding: 12px 14px;
  border: 1px solid var(--sched-border);
  border-radius: 12px;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.72), rgba(255, 255, 255, 0.54));
  backdrop-filter: blur(8px);
  box-shadow: var(--sched-shadow-soft);
}
.subtitle { color: var(--sched-text-muted); margin-top: 4px; font-size: 13px; }
.controls { display: flex; align-items: end; gap: 10px; flex-wrap: wrap; }
.btn-group {
  display: inline-flex;
  gap: 0;
  border-radius: 10px;
  overflow: hidden;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
}
.btn-group .btn {
  border-radius: 0;
  border-right-width: 0;
}
.btn-group .btn:last-child { border-right-width: 1px; border-radius: 0 10px 10px 0; }
.btn-group .btn:first-child { border-radius: 10px 0 0 10px; }
.field { display: flex; flex-direction: column; gap: 6px; }
input[type='date'] {
  padding: 10px 12px;
  border: 1px solid var(--sched-border);
  border-radius: 10px;
  background: var(--sched-surface-strong);
  color: var(--sched-text);
}
.muted { color: var(--sched-text-muted); }
.error-box {
  background: rgba(254, 226, 226, 0.82);
  border: 1px solid rgba(252, 165, 165, 0.65);
  padding: 10px 12px;
  border-radius: 8px;
  margin: 12px 0;
  color: #7f1d1d;
}
.loading { color: var(--sched-text-muted); }
.success-toast {
  position: fixed;
  top: 16px;
  right: 18px;
  z-index: 120;
  padding: 10px 14px;
  border-radius: 10px;
  color: #14532d;
  background: rgba(220, 252, 231, 0.95);
  border: 1px solid rgba(34, 197, 94, 0.42);
  box-shadow: 0 10px 20px rgba(21, 128, 61, 0.16);
  font-weight: 700;
  font-size: 13px;
}
.office-schedule-legend {
  flex-direction: row;
  justify-content: flex-start;
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
  margin: 10px 0 12px;
  color: var(--sched-text-muted);
  font-size: 12px;
}
.legend-item {
  display: inline-flex;
  gap: 7px;
  align-items: center;
  padding: 5px 9px;
  border: 1px solid var(--sched-border);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.7);
}
.dot { width: 9px; height: 9px; border-radius: 999px; display: inline-block; }
.dot.open { background: #94a3b8; box-shadow: 0 0 0 4px rgba(148, 163, 184, 0.16); }
.dot.requested { background: #f59e0b; box-shadow: 0 0 0 4px rgba(245, 158, 11, 0.22); }
.dot.company_hold { background: #6366f1; box-shadow: 0 0 0 4px rgba(99, 102, 241, 0.18); }
.dot.office_gap_blocked { background: #a16207; }
.dot.assigned_available { background: #22c55e; box-shadow: 0 0 0 4px rgba(34, 197, 94, 0.18); }
.dot.assigned_temporary { background: #2563eb; box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.16); }
.dot.assigned_booked { background: #ef4444; box-shadow: 0 0 0 4px rgba(239, 68, 68, 0.16); }
.dot.conflict { background: #991b1b; box-shadow: 0 0 0 4px rgba(153, 27, 27, 0.2); }
.dot.intake-ip { background: #f59e0b; box-shadow: 0 0 0 4px rgba(245, 158, 11, 0.24); }
.dot.intake-v { background: #10b981; box-shadow: 0 0 0 4px rgba(16, 185, 129, 0.2); }
.dot.own-slot { background: #7c3aed; box-shadow: 0 0 0 4px rgba(124, 58, 237, 0.2); }
.dot.ics-gap { background: #b45309; box-shadow: 0 0 0 4px rgba(180, 83, 9, 0.22); }
.schedule-conflict-banner {
  margin-bottom: 12px;
  border: 1px solid rgba(220, 38, 38, 0.35);
  border-left: 4px solid #dc2626;
  border-radius: 12px;
  padding: 10px 12px;
  background: rgba(254, 226, 226, 0.72);
  color: #991b1b;
}
.schedule-conflict-banner a {
  color: #7f1d1d;
  font-weight: 900;
  margin-left: 8px;
}
.cancelled-google-card {
  margin-bottom: 12px;
  border: 1px solid rgba(245, 158, 11, 0.42);
  border-radius: 12px;
  padding: 10px;
  background: rgba(255, 247, 237, 0.72);
}
.cancelled-google-title {
  font-weight: 900;
  color: #92400e;
  margin-bottom: 6px;
}
.cancelled-google-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cancelled-google-row {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  border: 1px solid rgba(245, 158, 11, 0.28);
  border-radius: 10px;
  padding: 8px 10px;
  background: rgba(255, 255, 255, 0.68);
}
.cancelled-google-meta {
  font-size: 12px;
  color: #7c2d12;
}

.room-card {
  background: linear-gradient(160deg, rgba(255, 255, 255, 0.87), rgba(255, 255, 255, 0.68));
  backdrop-filter: blur(10px);
  border: 1px solid var(--sched-border);
  border-radius: 12px;
  padding: 12px;
  margin-bottom: 12px;
  box-shadow: var(--sched-shadow-soft);
}
.room-nav {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
  margin: 10px 0 12px;
}
.room-nav .select {
  min-width: 220px;
}
.room-toggle {
  padding: 8px 14px;
  border: 1px solid var(--sched-border-strong);
  border-radius: 10px;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.95), rgba(241, 245, 249, 0.9));
  color: var(--sched-text);
  font-weight: 700;
  font-size: 13px;
  cursor: pointer;
  transition: background 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
}
.room-toggle:hover:not(:disabled) {
  background: linear-gradient(180deg, rgba(241, 245, 249, 0.98), rgba(226, 232, 240, 0.95));
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.1);
}
.room-toggle-active {
  background: linear-gradient(180deg, #2563eb, #1d4ed8) !important;
  border-color: #1d4ed8 !important;
  color: #fff !important;
}
.room-toggle-active:hover:not(:disabled) {
  background: linear-gradient(180deg, #3b82f6, #2563eb) !important;
  box-shadow: 0 4px 12px rgba(37, 99, 235, 0.25) !important;
}

.avail-search {
  margin-top: 12px;
  padding: 12px;
  border: 1px solid var(--sched-border);
  border-radius: 12px;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.78), rgba(255, 255, 255, 0.62));
  backdrop-filter: blur(8px);
  box-shadow: var(--sched-shadow-soft);
}
.avail-search-head {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  align-items: flex-start;
}
.avail-search-title {
  font-weight: 900;
  font-size: 14px;
}
.avail-search-form {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  align-items: end;
  margin-top: 10px;
}
@media (max-width: 900px) {
  .avail-search-form { grid-template-columns: 1fr; }
}
.avail-results {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.bulk-actions {
  position: fixed;
  right: 14px;
  bottom: 14px;
  width: min(620px, calc(100vw - 28px));
  max-height: 68vh;
  overflow: auto;
  z-index: 80;
  margin: 0;
  padding: 10px;
  border: 1px solid var(--sched-border);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.74);
  box-shadow: var(--sched-shadow-strong);
}
.bulk-actions-mini {
  position: fixed;
  right: 14px;
  bottom: 14px;
  z-index: 80;
  margin: 0;
  padding: 8px 10px;
  border: 1px solid var(--sched-border);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.78);
  box-shadow: var(--sched-shadow-strong);
  display: flex;
  align-items: center;
  gap: 10px;
}
.bulk-mini-title {
  font-size: 13px;
  font-weight: 800;
}
.bulk-mini-actions {
  display: inline-flex;
  gap: 8px;
}
.bulk-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
.bulk-head-actions {
  display: inline-flex;
  gap: 8px;
}
.bulk-title {
  font-size: 13px;
  font-weight: 800;
}
.bulk-grid {
  display: grid;
  gap: 10px;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.bulk-col {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.office-schedule :deep(.person-search-select) {
  min-width: 200px;
}
.office-schedule :deep(.person-search-select .input) {
  padding: 10px 12px;
  border: 1px solid var(--sched-border-strong);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.9);
}
@media (max-width: 900px) {
  .bulk-grid { grid-template-columns: 1fr; }
}
.avail-row {
  display: grid;
  grid-template-columns: 1fr 1.4fr auto;
  gap: 10px;
  align-items: center;
  padding: 10px;
  border: 1px solid var(--sched-border);
  border-radius: 12px;
  background: var(--sched-surface);
}
@media (max-width: 900px) {
  .avail-row { grid-template-columns: 1fr; }
}
.avail-room-title { line-height: 1.15; }
.pill {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  padding: 3px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 900;
  border: 1px solid rgba(15, 23, 42, 0.12);
}
.pill-open { background: rgba(16, 185, 129, 0.12); border-color: rgba(16, 185, 129, 0.25); }
.pill-assigned_available { background: rgba(59, 130, 246, 0.10); border-color: rgba(59, 130, 246, 0.22); }
.pill-assigned_temporary { background: rgba(245, 158, 11, 0.14); border-color: rgba(245, 158, 11, 0.28); }
.pill-assigned_booked { background: rgba(239, 68, 68, 0.12); border-color: rgba(239, 68, 68, 0.22); }
.room-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }

.week-table {
  display: grid;
  grid-template-columns: 48px repeat(7, minmax(34px, 1fr));
  gap: 5px;
}
.cell {
  border: 1px solid var(--sched-border);
  border-radius: 8px;
  padding: 6px;
  background: rgba(255, 255, 255, 0.74);
  font-size: 12px;
  color: var(--sched-text-muted);
}
.corner { background: transparent; border: none; }
.day-head {
  background: rgba(255, 255, 255, 0.94);
  font-weight: 800;
  color: var(--sched-text);
  text-align: center;
  box-shadow: inset 0 0 0 1px rgba(226, 232, 240, 0.6);
}
.day-head.today {
  box-shadow:
    inset 0 0 0 1px rgba(37, 99, 235, 0.32),
    0 0 0 2px rgba(37, 99, 235, 0.16);
}
.hour-head {
  background: rgba(255, 255, 255, 0.9);
  font-weight: 700;
  color: var(--sched-text);
  box-shadow: inset 0 0 0 1px rgba(226, 232, 240, 0.55);
}
.slot {
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
  overflow: hidden;
  backdrop-filter: blur(10px) saturate(135%);
  background: linear-gradient(160deg, rgba(255, 255, 255, 0.74), rgba(255, 255, 255, 0.5));
  border: 1px solid rgba(148, 163, 184, 0.42);
  border-radius: 10px;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.72),
    0 3px 10px rgba(15, 23, 42, 0.08);
  transition: background-color 120ms ease, border-color 120ms ease, box-shadow 120ms ease, transform 120ms ease;
}
.slot::before {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.48), rgba(255, 255, 255, 0.03));
  pointer-events: none;
}
.slot::after {
  content: '';
  position: absolute;
  left: 10%;
  top: -80%;
  width: 55%;
  height: 220%;
  transform: rotate(18deg);
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.24), rgba(255, 255, 255, 0));
  opacity: 0.55;
  pointer-events: none;
}
.slot:hover {
  box-shadow:
    inset 0 0 0 1px rgba(30, 64, 175, 0.18),
    0 10px 20px rgba(37, 99, 235, 0.16);
  transform: translateY(-1px);
}
.slot.open {
  background: linear-gradient(160deg, rgba(248, 250, 252, 0.88), rgba(241, 245, 249, 0.6));
  border-color: rgba(148, 163, 184, 0.4);
}
.slot.requested {
  background: linear-gradient(165deg, rgba(255, 247, 220, 0.95), rgba(253, 230, 138, 0.5));
  border-color: rgba(245, 158, 11, 0.55);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.76),
    0 4px 12px rgba(245, 158, 11, 0.2);
  color: #92400e;
}
.slot.company_hold {
  background: rgba(99, 102, 241, 0.16);
  border-color: rgba(99, 102, 241, 0.42);
  color: #312e81;
}
.slot.assigned_available.office_gap_blocked { background: color-mix(in srgb, #eab308 22%, var(--bg-card, #fff)); }
.slot.assigned_available {
  background: linear-gradient(165deg, rgba(255, 247, 220, 0.92), rgba(253, 230, 138, 0.44));
  border-color: rgba(245, 158, 11, 0.5);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.76),
    0 4px 12px rgba(245, 158, 11, 0.18);
}
.slot.assigned_temporary {
  background: linear-gradient(165deg, rgba(220, 234, 255, 0.9), rgba(147, 197, 253, 0.46));
  border-color: rgba(37, 99, 235, 0.5);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.72),
    0 4px 12px rgba(37, 99, 235, 0.2);
}
.slot.assigned_booked {
  background: linear-gradient(165deg, rgba(255, 226, 226, 0.9), rgba(252, 165, 165, 0.44));
  border-color: rgba(239, 68, 68, 0.5);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.72),
    0 4px 12px rgba(239, 68, 68, 0.18);
}
.slot.ics-gap {
  box-shadow:
    inset 0 0 0 2px rgba(180, 83, 9, 0.85),
    0 0 0 1px rgba(245, 158, 11, 0.35);
  background-image:
    repeating-linear-gradient(
      -45deg,
      rgba(245, 158, 11, 0.18),
      rgba(245, 158, 11, 0.18) 4px,
      rgba(255, 255, 255, 0.04) 4px,
      rgba(255, 255, 255, 0.04) 8px
    ),
    linear-gradient(165deg, rgba(255, 237, 213, 0.95), rgba(253, 186, 116, 0.5));
}
.ics-pill {
  position: absolute;
  right: 4px;
  bottom: 3px;
  z-index: 2;
  min-width: 22px;
  height: 14px;
  padding: 0 4px;
  border-radius: 999px;
  background: rgba(180, 83, 9, 0.9);
  color: #fff;
  font-size: 8px;
  line-height: 14px;
  font-weight: 900;
  text-align: center;
  border: 1px solid rgba(146, 64, 14, 0.7);
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.16);
  letter-spacing: 0.02em;
}
.btn-ics-on {
  background: #ffedd5 !important;
  color: #9a3412 !important;
  border: 1px solid #fdba74;
}
.slot.selected {
  outline: 2px solid rgba(37, 99, 235, 0.9);
  outline-offset: -2px;
  box-shadow:
    inset 0 0 0 1px rgba(37, 99, 235, 0.22),
    0 0 0 2px rgba(37, 99, 235, 0.15),
    0 8px 16px rgba(37, 99, 235, 0.18);
}
.slot.own-provider {
  border-color: rgba(124, 58, 237, 0.65);
  box-shadow:
    inset 0 0 0 1px rgba(124, 58, 237, 0.22),
    0 0 0 2px rgba(124, 58, 237, 0.18),
    0 8px 18px rgba(124, 58, 237, 0.2);
}
.slot.today {
  box-shadow:
    inset 0 0 0 1px rgba(37, 99, 235, 0.26),
    0 0 0 2px rgba(37, 99, 235, 0.12),
    0 8px 18px rgba(59, 130, 246, 0.16);
}
.slot-label {
  position: relative;
  z-index: 1;
  font-weight: 700;
  font-size: 11px;
  line-height: 1.1;
  color: #0b1220;
  letter-spacing: 0.01em;
  text-shadow: 0 1px 0 rgba(255, 255, 255, 0.45);
  display: block;
  width: 100%;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  padding: 0 22px;
}
.vi-pill {
  position: absolute;
  right: 4px;
  top: 3px;
  z-index: 2;
  min-width: 18px;
  height: 14px;
  padding: 0 4px;
  border-radius: 999px;
  background: rgba(16, 185, 129, 0.78);
  color: #fff;
  font-size: 9px;
  line-height: 14px;
  font-weight: 900;
  text-align: center;
  border: 1px solid rgba(5, 150, 105, 0.6);
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.16);
}
.lp-pill {
  position: absolute;
  left: 4px;
  top: 3px;
  z-index: 2;
  min-width: 18px;
  height: 14px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 9px;
  font-weight: 900;
  letter-spacing: 0.02em;
  color: #1d4ed8;
  background: rgba(219, 234, 254, 0.95);
  border: 1px solid rgba(147, 197, 253, 0.95);
}
.ip-pill {
  position: absolute;
  left: 4px;
  top: 3px;
  z-index: 2;
  min-width: 18px;
  height: 14px;
  padding: 0 4px;
  border-radius: 999px;
  background: rgba(245, 158, 11, 0.8);
  color: #111827;
  font-size: 9px;
  line-height: 14px;
  font-weight: 900;
  text-align: center;
  border: 1px solid rgba(217, 119, 6, 0.62);
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.16);
}

.assign-conflict {
  margin-top: 14px;
  padding: 12px 14px;
  border: 1px solid #fecaca;
  background: #fff7ed;
}
.assign-conflict-title {
  font-weight: 800;
  color: #9a3412;
  margin-bottom: 6px;
}
.assign-conflict-message {
  margin: 0 0 10px;
  color: #7c2d12;
}
.assign-conflict-details {
  display: grid;
  gap: 4px;
  margin-bottom: 12px;
  font-size: 13px;
}
.assign-conflict-reschedule {
  border-top: 1px solid #fed7aa;
  padding-top: 12px;
}

.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(9, 14, 25, 0.3);
  backdrop-filter: blur(10px) saturate(120%);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  z-index: 50;
}
.modal {
  width: 680px;
  max-width: 100%;
  max-height: 88vh;
  overflow: auto;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.95), rgba(255, 255, 255, 0.88));
  border: 1px solid var(--sched-border-strong);
  border-radius: 14px;
  padding: 16px;
  box-shadow: var(--sched-shadow-strong);
}
.section {
  border-top: 1px solid rgba(148, 163, 184, 0.3);
  padding-top: 10px;
  margin-top: 10px;
}
.section-title { font-weight: 800; margin-bottom: 8px; }
.weekday-picker {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  padding: 6px 8px;
  border: 1px solid var(--sched-border);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.6);
}
.weekday-label {
  font-size: 12px;
  color: var(--sched-text-muted);
  font-weight: 700;
  margin-right: 4px;
}
.weekday-check {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--sched-text-muted);
}
.recurrence-summary {
  margin-bottom: 8px;
  padding: 8px 10px;
  border: 1px solid var(--sched-border);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.65);
  color: var(--sched-text-muted);
  font-size: 12px;
  line-height: 1.35;
}
.slot-details {
  margin-bottom: 10px;
  padding: 10px;
  border: 1px solid var(--sched-border);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.72);
  color: var(--sched-text-muted);
  font-size: 12px;
  line-height: 1.35;
  display: grid;
  gap: 4px;
}
.status-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  margin-bottom: 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 800;
}
.status-assigned {
  background: rgba(245, 158, 11, 0.14);
  border: 1px solid rgba(245, 158, 11, 0.35);
  color: #7c2d12;
}
.status-booked {
  background: rgba(239, 68, 68, 0.12);
  border: 1px solid rgba(239, 68, 68, 0.3);
  color: #7f1d1d;
}
.actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 14px; }
select {
  padding: 10px 12px;
  border: 1px solid var(--sched-border-strong);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.9);
  color: var(--sched-text);
}
.office-slot-choice { display: inline-flex; gap: 10px; align-items: flex-start; width: auto; height: auto; min-width: 0; }
.office-slot-choice span { color: var(--sched-text-muted); font-size: 13px; line-height: 1.35; }
.office-slot-choice input, .weekday-check input { flex: 0 0 auto; width: auto; margin: 2px 0 0; }
.slot-assignment-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 16px; }
.slot-assignment-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.slot-assignment-field > label { font-weight: 700; }
.slot-assignment-field > .input, .slot-assignment-field > .select { width: 100%; min-width: 0; box-sizing: border-box; }
.slot-assignment-wide { grid-column: 1 / -1; min-width: 0; }
@media (max-width: 600px) {
  .slot-assignment-form { grid-template-columns: minmax(0, 1fr); }
}
.modal .row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.modal .btn {
  width: auto !important;
  min-width: 180px;
  border-radius: 10px;
  padding: 9px 15px;
}

.office-schedule :deep(.btn) {
  border-radius: 10px;
  font-weight: 700;
  transition: transform 140ms ease, box-shadow 140ms ease, background-color 140ms ease;
}
.office-schedule :deep(.btn:hover:not(:disabled)) {
  transform: translateY(-1px);
  box-shadow: 0 8px 16px rgba(15, 23, 42, 0.14);
}
.office-schedule :deep(.btn-primary) {
  background: linear-gradient(180deg, #2563eb, #1d4ed8);
  border-color: #1d4ed8;
}
.office-schedule :deep(.btn-secondary) {
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.95), rgba(241, 245, 249, 0.9));
  border-color: var(--sched-border-strong);
  color: #0f172a;
}
.office-schedule :deep(.btn-danger) {
  background: linear-gradient(180deg, #ef4444, #dc2626);
  border-color: #dc2626;
}
</style>
