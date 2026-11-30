<template>
  <div class="aes" data-testid="appointment-editor-shell">
    <header v-if="!hideChrome" class="aes-head">
      <div class="aes-head-copy">
        <h2 class="aes-title">{{ title }}</h2>
        <p v-if="subtitle" class="aes-sub">{{ subtitle }}</p>
      </div>
      <div class="aes-head-actions">
        <slot name="head-actions" />
      </div>
    </header>

    <AppointmentHeaderFields
      v-bind="headerProps"
      :participant-tray-open="participantTrayOpen"
      @update:dateYmd="emit('update:dateYmd', $event)"
      @update:startTime="emit('update:startTime', $event)"
      @update:endTime="emit('update:endTime', $event)"
      @update:agencyId="emit('update:agencyId', $event)"
      @update:appointmentType="emit('update:appointmentType', $event)"
      @update:status="emit('update:status', $event)"
      @update:locationAddress="emit('update:locationAddress', $event)"
      @update:serviceLocationId="emit('update:serviceLocationId', $event)"
      @update:roomId="emit('update:roomId', $event)"
      @update:bookedUntil="emit('update:bookedUntil', $event)"
      @update:officeLocationId="emit('update:officeLocationId', $event)"
      @update:preferredRoomId="emit('update:preferredRoomId', $event)"
      @update:preferredRoomIds="emit('update:preferredRoomIds', $event)"
      @update:roomPreferenceAcknowledged="emit('update:roomPreferenceAcknowledged', $event)"
      @update:tenantServiceId="emit('update:tenantServiceId', $event)"
      @update:primaryServiceCode="emit('update:primaryServiceCode', $event)"
      @update:addonServiceCodes="emit('update:addonServiceCodes', $event)"
      @update:modality="emit('update:modality', $event)"
      @update:audioOnly="emit('update:audioOnly', $event)"
      @update:selectedClientIds="emit('update:selectedClientIds', $event)"
      @update:recurrenceFrequency="emit('update:recurrenceFrequency', $event)"
      @update:videoRoomMode="emit('update:videoRoomMode', $event)"
      @update:externalMeetingUrl="emit('update:externalMeetingUrl',$event)"
      @update:includeGoogleDialIn="emit('update:includeGoogleDialIn',$event)"
      @update:bookingNotice="emit('update:bookingNotice', $event)"
      @update:notificationMode="emit('update:notificationMode', $event)"
      @update:customReminders="emit('update:customReminders', $event)"
      @update:schedulingNotes="emit('update:schedulingNotes', $event)"
      @update:othersPresentNames="emit('update:othersPresentNames', $event)"
      @request-office="emit('request-office')"
      @cancel-office-request="emit('cancel-office-request')"
      @scroll-to-group-clients="emit('scroll-to-group-clients')"
      @open-room-photos="emit('open-room-photos', $event)"
    >
      <template #provider>
        <slot name="provider" />
      </template>
      <template #participant>
        <slot name="participant" />
      </template>
      <template #attendance>
        <slot name="attendance" />
      </template>
      <template #other-attendees><slot name="other-attendees" /></template>
      <template #participant-tray>
        <slot name="participant-tray" />
      </template>
      <template #saved-recurrence><slot name="saved-recurrence" /></template>
      <template #recurrence-extra>
        <RecurrenceControls
          v-if="bookSessionLayout && showRecurrence && recurrenceFrequency !== 'ONCE'"
          :frequency="recurrenceFrequency"
          :end-mode="recurrenceEndMode"
          :end-modes="recurrenceEndModes"
          :occurrence-count="recurrenceOccurrenceCount"
          :until-date="recurrenceUntilDate"
          :weekdays="recurrenceWeekdays"
          :occurrence-label="recurrenceOccurrenceLabel"
          :open-slot-hint="openSlotRecurrenceHint"
          :disabled="disabled"
          @update:frequency="emit('update:recurrenceFrequency', $event)"
          @update:endMode="emit('update:recurrenceEndMode', $event)"
          @update:occurrenceCount="emit('update:recurrenceOccurrenceCount', $event)"
          @update:untilDate="emit('update:recurrenceUntilDate', $event)"
          @update:weekdays="emit('update:recurrenceWeekdays', $event)"
        />
      </template>
    </AppointmentHeaderFields>

    <VirtualLinkControls
      v-if="(showVirtual || showVirtualOptions) && !hideVirtualControls && !bookSessionLayout"
      :is-virtual="virtualIsVirtual"
      :link="virtualLink"
      :allow-sharing="virtualAllowSharing"
      :meet-link="meetLink"
      :platform-link="platformLink"
      :hint="virtualHint"
      :dismissible="virtualDismissible"
      :compact="!!String(virtualLink || platformLink || meetLink || '').trim()"
      :show-options="showVirtualOptions"
      :use-platform-video="virtualUsePlatformVideo"
      :waiting-room-enabled="virtualWaitingRoomEnabled"
      :create-meet-link="virtualCreateMeetLink"
      :video-configured="virtualVideoConfigured"
      :disabled="disabled"
      @dismiss="emit('dismiss-virtual')"
      @update:isVirtual="emit('update:virtualIsVirtual', $event)"
      @update:usePlatformVideo="emit('update:virtualUsePlatformVideo', $event)"
      @update:waitingRoomEnabled="emit('update:virtualWaitingRoomEnabled', $event)"
      @update:createMeetLink="emit('update:virtualCreateMeetLink', $event)"
    />

    <slot name="before-recurrence" />

    <RecurrenceControls
      v-if="showRecurrence && !bookSessionLayout"
      :frequency="recurrenceFrequency"
      :end-mode="recurrenceEndMode"
      :end-modes="recurrenceEndModes"
      :occurrence-count="recurrenceOccurrenceCount"
      :until-date="recurrenceUntilDate"
      :weekdays="recurrenceWeekdays"
      :occurrence-label="recurrenceOccurrenceLabel"
      :open-slot-hint="openSlotRecurrenceHint"
      :disabled="disabled"
      @update:frequency="emit('update:recurrenceFrequency', $event)"
      @update:endMode="emit('update:recurrenceEndMode', $event)"
      @update:occurrenceCount="emit('update:recurrenceOccurrenceCount', $event)"
      @update:untilDate="emit('update:recurrenceUntilDate', $event)"
      @update:weekdays="emit('update:recurrenceWeekdays', $event)"
    />

    <div class="aes-body">
      <slot />
    </div>

    <footer v-if="$slots.footer" class="aes-foot">
      <slot name="footer" />
    </footer>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import AppointmentHeaderFields from './AppointmentHeaderFields.vue';
import VirtualLinkControls from './VirtualLinkControls.vue';
import RecurrenceControls from './RecurrenceControls.vue';

const props = defineProps({
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
  /** When embedded in Schedule modal that already has a title bar */
  hideChrome: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  showVirtual: { type: Boolean, default: false },
  hideVirtualControls: { type: Boolean, default: false },
  virtualLink: { type: String, default: '' },
  virtualAllowSharing: { type: Boolean, default: true },
  meetLink: { type: String, default: '' },
  platformLink: { type: String, default: '' },
  virtualHint: { type: String, default: '' },
  virtualDismissible: { type: Boolean, default: false },
  /** Boolean switches for Virtual / platform / waiting room next to the link controls. */
  showVirtualOptions: { type: Boolean, default: false },
  virtualIsVirtual: { type: Boolean, default: true },
  virtualUsePlatformVideo: { type: Boolean, default: true },
  virtualWaitingRoomEnabled: { type: Boolean, default: true },
  virtualCreateMeetLink: { type: Boolean, default: false },
  virtualVideoConfigured: { type: Boolean, default: false },
  showRecurrence: { type: Boolean, default: true },
  recurrenceFrequency: { type: String, default: 'ONCE' },
  recurrenceEndMode: { type: String, default: 'count' },
  recurrenceEndModes: { type: Array, default: () => ['count', 'until', 'indefinite'] },
  recurrenceOccurrenceCount: { type: Number, default: 4 },
  recurrenceUntilDate: { type: String, default: '' },
  recurrenceWeekdays: { type: Array, default: () => [] },
  recurrenceOccurrenceLabel: { type: String, default: '' },
  openSlotRecurrenceHint: { type: String, default: '' },
  showType: { type: Boolean, default: true },
  showStatus: { type: Boolean, default: true },
  // header field passthrough
  dateYmd: { type: String, default: '' },
  startTime: { type: String, default: '' },
  endTime: { type: String, default: '' },
  timezoneLabel: { type: String, default: '' },
  agencyId: { type: Number, default: 0 },
  tenantOptions: { type: Array, default: () => [] },
  tenantLabel: { type: String, default: '' },
  canEditTenant: { type: Boolean, default: true },
  providerLabel: { type: String, default: 'Provider' },
  providerName: { type: String, default: '' },
  appointmentType: { type: String, default: '' },
  appointmentTypeLabel: { type: String, default: '' },
  typeOptions: { type: Array, default: () => [] },
  canEditType: { type: Boolean, default: false },
  showParticipant: { type: Boolean, default: true },
  participantLabel: { type: String, default: 'Participant' },
  participantSummary: { type: String, default: '' },
  participantTrayOpen: { type: Boolean, default: false },
  status: { type: String, default: 'confirmed' },
  statusOptions: { type: Array, default: () => [] },
  canEditStatus: { type: Boolean, default: true },
  showOccurrenceCount: { type: Boolean, default: false },
  occurrenceCountLabel: { type: String, default: '1 time' },
  showLocation: { type: Boolean, default: true },
  locationAddress: { type: String, default: '' },
  locationOptions: { type: Array, default: () => [] },
  locationOptionsLoading: { type: Boolean, default: false },
  locationOptionsError: { type: String, default: '' },
  serviceLocationId: { type: Number, default: 0 },
  canEditLocation: { type: Boolean, default: true },
  showRoom: { type: Boolean, default: true },
  roomId: { type: Number, default: 0 },
  roomLabel: { type: String, default: '' },
  roomOptions: { type: Array, default: () => [] },
  canEditRoom: { type: Boolean, default: false },
  showBookedUntil: { type: Boolean, default: false },
  bookedUntil: { type: String, default: '' },
  bookedUntilLabel: { type: String, default: '' },
  canEditBookedUntil: { type: Boolean, default: true },
  showOfficeRequestCta: { type: Boolean, default: false },
  officeRequestActive: { type: Boolean, default: false },
  officeLocations: { type: Array, default: () => [] },
  officeLocationsLoading: { type: Boolean, default: false },
  officeLocationId: { type: Number, default: 0 },
  preferredRoomId: { type: Number, default: 0 },
  preferredRoomIds: { type: Array, default: () => [] },
  multipleRoomPreferences: { type: Boolean, default: false },
  roomPreferenceAcknowledged: { type: Boolean, default: false },
  preferredRoomOptions: { type: Array, default: () => [] },
  preferredRoomsHint: { type: String, default: '' },
  tenantIconUrl: { type: String, default: '' },
  showService: { type: Boolean, default: false },
  tenantServiceId: { type: Number, default: 0 },
  serviceOptions: { type: Array, default: () => [] },
  servicesLoading: { type: Boolean, default: false },
  showGroupClientsButton: { type: Boolean, default: false },
  modalityPosWarning: { type: String, default: '' },
  showPrimaryServiceCode: { type: Boolean, default: false },
  primaryServiceCode: { type: String, default: '' },
  primaryServiceCodeOptions: { type: Array, default: () => [] },
  showAddonServiceCodes: { type: Boolean, default: false },
  addonServiceCodes: { type: Array, default: () => [] },
  addonServiceCodeOptions: { type: Array, default: () => [] },
  showModality: { type: Boolean, default: false },
  audioOnly: { type: Boolean, default: false },
  modality: { type: String, default: 'TELEHEALTH' },
  showGroupClients: { type: Boolean, default: false },
  groupClientOptions: { type: Array, default: () => [] },
  selectedClientIds: { type: Array, default: () => [] },
  primaryClientId: { type: Number, default: 0 },
  groupClientsLoading: { type: Boolean, default: false },
  forceExpandGroupClients: { type: Boolean, default: false },
  learning: { type: Boolean, default: false },
  bookSessionLayout: { type: Boolean, default: false },
  videoRoomMode: { type: String, default: 'unique_session' },
  nluVideoChoice:Boolean,externalMeetingsEnabled:Boolean,externalMeetingUrl:{type:String,default:''},serviceCodeMessage:{type:String,default:''},
  includeGoogleDialIn:Boolean,googleDialInStatus:{type:String,default:''},
  historicalBooking: Boolean,
  bookedAppointment: Boolean,
  videoLinkReady: Boolean,
  seriesStarted: Boolean,
  bookingNotice: { type: Boolean, default: true },
  showBookingNotice: Boolean,
  appointmentStartMs: Number,
  appointmentTimeZone: String,
  showNotifications: { type: Boolean, default: false },
  notificationMode: { type: String, default: 'default' },
  customReminders: { type: Array, default: () => [] },
  showSchedulingNotes: { type: Boolean, default: false },
  schedulingNotes: { type: String, default: '' },
  showOthersPresent: { type: Boolean, default: false },
  othersPresentNames: { type: String, default: '' },
  adminCatalogLinks: { type: Object, default: null },
  recurrenceFrequencyOptions: { type: Array, default: () => [] }
});

const emit = defineEmits([
  'update:dateYmd',
  'update:startTime',
  'update:endTime',
  'update:agencyId',
  'update:appointmentType',
  'update:status',
  'update:locationAddress',
  'update:serviceLocationId',
  'update:roomId',
  'update:bookedUntil',
  'update:officeLocationId',
  'update:preferredRoomId',
  'update:preferredRoomIds',
  'update:roomPreferenceAcknowledged',
  'update:tenantServiceId',
  'update:primaryServiceCode',
  'update:addonServiceCodes',
  'update:modality',
  'update:audioOnly',
  'update:selectedClientIds',
  'update:recurrenceFrequency',
  'update:recurrenceEndMode',
  'update:recurrenceOccurrenceCount',
  'update:recurrenceUntilDate',
  'update:recurrenceWeekdays',
  'request-office',
  'cancel-office-request',
  'scroll-to-group-clients',
  'open-room-photos',
  'dismiss-virtual',
  'update:virtualIsVirtual',
  'update:virtualUsePlatformVideo',
  'update:virtualWaitingRoomEnabled',
  'update:virtualCreateMeetLink',
  'update:videoRoomMode',
  'update:externalMeetingUrl',
  'update:includeGoogleDialIn',
  'update:notificationMode',
  'update:bookingNotice',
  'update:customReminders',
  'update:schedulingNotes',
  'update:othersPresentNames'
]);

const headerProps = computed(() => ({
  learning: props.learning,
  dateYmd: props.dateYmd,
  startTime: props.startTime,
  endTime: props.endTime,
  timezoneLabel: props.timezoneLabel,
  agencyId: props.agencyId,
  tenantOptions: props.tenantOptions,
  tenantLabel: props.tenantLabel,
  canEditTenant: props.canEditTenant,
  providerLabel: props.providerLabel,
  providerName: props.providerName,
  appointmentType: props.appointmentType,
  appointmentTypeLabel: props.appointmentTypeLabel,
  typeOptions: props.typeOptions,
  canEditType: props.canEditType,
  showType: props.showType,
  showParticipant: props.showParticipant,
  showVirtualOptions: props.showVirtualOptions,
  participantLabel: props.participantLabel,
  participantSummary: props.participantSummary,
  status: props.status,
  statusOptions: props.statusOptions,
  canEditStatus: props.canEditStatus,
  showStatus: props.showStatus,
  showOccurrenceCount: props.showOccurrenceCount,
  occurrenceCountLabel: props.occurrenceCountLabel,
  showLocation: props.showLocation,
  locationAddress: props.locationAddress,
  locationOptions: props.locationOptions,
  locationOptionsLoading: props.locationOptionsLoading,
  locationOptionsError: props.locationOptionsError,
  serviceLocationId: props.serviceLocationId,
  canEditLocation: props.canEditLocation,
  showRoom: props.showRoom,
  roomId: props.roomId,
  roomLabel: props.roomLabel,
  roomOptions: props.roomOptions,
  canEditRoom: props.canEditRoom,
  showBookedUntil: props.showBookedUntil,
  bookedUntil: props.bookedUntil,
  bookedUntilLabel: props.bookedUntilLabel,
  canEditBookedUntil: props.canEditBookedUntil,
  showOfficeRequestCta: props.showOfficeRequestCta,
  officeRequestActive: props.officeRequestActive,
  officeLocations: props.officeLocations,
  officeLocationsLoading: props.officeLocationsLoading,
  officeLocationId: props.officeLocationId,
  preferredRoomId: props.preferredRoomId,
  preferredRoomIds: props.preferredRoomIds,
  multipleRoomPreferences: props.multipleRoomPreferences,
  roomPreferenceAcknowledged: props.roomPreferenceAcknowledged,
  preferredRoomOptions: props.preferredRoomOptions,
  preferredRoomsHint: props.preferredRoomsHint,
  tenantIconUrl: props.tenantIconUrl,
  disabled: props.disabled,
  showService: props.showService,
  tenantServiceId: props.tenantServiceId,
  serviceOptions: props.serviceOptions,
  servicesLoading: props.servicesLoading,
  showGroupClientsButton: props.showGroupClientsButton,
  modalityPosWarning: props.modalityPosWarning,
  showPrimaryServiceCode: props.showPrimaryServiceCode,
  primaryServiceCode: props.primaryServiceCode,
  primaryServiceCodeOptions: props.primaryServiceCodeOptions,
  showAddonServiceCodes: props.showAddonServiceCodes,
  addonServiceCodes: props.addonServiceCodes,
  addonServiceCodeOptions: props.addonServiceCodeOptions,
  showModality: props.showModality,
  modality: props.modality,
  audioOnly: props.audioOnly,
  showGroupClients: props.showGroupClients,
  groupClientOptions: props.groupClientOptions,
  selectedClientIds: props.selectedClientIds,
  primaryClientId: props.primaryClientId,
  groupClientsLoading: props.groupClientsLoading,
  forceExpandGroupClients: props.forceExpandGroupClients,
  bookSessionLayout: props.bookSessionLayout,
  showInlineRecurrence: props.bookSessionLayout && props.showRecurrence,
  recurrenceFrequency: props.recurrenceFrequency,
  recurrenceFrequencyOptions: props.recurrenceFrequencyOptions?.length
    ? props.recurrenceFrequencyOptions
    : undefined,
  videoRoomMode: props.videoRoomMode,
  nluVideoChoice:props.nluVideoChoice,externalMeetingsEnabled:props.externalMeetingsEnabled,externalMeetingUrl:props.externalMeetingUrl,serviceCodeMessage:props.serviceCodeMessage,
  includeGoogleDialIn:props.includeGoogleDialIn,googleDialInStatus:props.googleDialInStatus,
  historicalBooking: props.historicalBooking,
  bookedAppointment: props.bookedAppointment,
  videoLinkReady: props.videoLinkReady,
  seriesStarted: props.seriesStarted,
  bookingNotice: props.bookingNotice,
  showBookingNotice: props.showBookingNotice,
  appointmentStartMs: props.appointmentStartMs,
  appointmentTimeZone: props.appointmentTimeZone,
  showNotifications: props.showNotifications,
  notificationMode: props.notificationMode,
  customReminders: props.customReminders,
  showSchedulingNotes: props.showSchedulingNotes,
  schedulingNotes: props.schedulingNotes,
  showOthersPresent: props.showOthersPresent,
  othersPresentNames: props.othersPresentNames,
  adminCatalogLinks: props.adminCatalogLinks
}));
</script>

<style scoped>
.aes {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 0;
}
.aes-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
}
.aes-title {
  margin: 0;
  font-size: 1.35rem;
  font-weight: 800;
  color: #0f172a;
  letter-spacing: -0.02em;
}
.aes-sub {
  margin: 4px 0 0;
  color: #64748b;
  font-size: 0.86rem;
}
.aes-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.aes-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid #e8eef5;
}
</style>
