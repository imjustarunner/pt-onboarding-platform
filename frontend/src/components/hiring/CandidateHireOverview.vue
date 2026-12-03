<template>
  <section class="hire-overview" aria-label="Hiring progress">
    <header>
      <div>
        <h2>{{ stage.label }}</h2>
        <p v-if="stage.internalReview">The employee submitted onboarding. Complete the internal review to activate their account.</p>
        <p v-else-if="stage.prehireCompletedAt && stage.phase === 'pre_hire'">The candidate submitted pre-hire. Review the package before moving them to onboarding.</p>
      </div>
      <div class="overview-actions">
      <router-link v-if="checklistLocation" class="package-link" :to="checklistLocation">Open pre-hire checklist</router-link>
      <router-link class="package-link" :to="packageLocation">{{ stage.internalReview ? 'Review internal onboarding' : 'Open hire package' }}</router-link>
      </div>
    </header>

    <div v-if="stage.progress" class="progress-detail">
      <label :for="progressId">{{ phaseLabel }} requirements</label>
      <strong>{{ stage.progress.percent }}%</strong>
      <progress :id="progressId" :value="stage.progress.percent" max="100" />
      <p>{{ stage.progress.completed }} of {{ stage.progress.total }} required items completed<span v-if="stage.progress.awaitingSupervisor"> · {{ stage.progress.awaitingSupervisor }} awaiting supervisor signature</span></p>
    </div>

    <dl class="details">
      <div v-for="field in fields" :key="field.label">
        <dt>{{ field.label }}</dt>
        <dd>{{ field.value || '—' }}</dd>
        <dd v-if="field.note" class="field-note">{{ field.note }}</dd>
      </div>
    </dl>
  </section>
</template>

<script setup>
import { computed } from 'vue';

const props = defineProps({
  stage: { type: Object, required: true },
  packageLocation: { type: Object, required: true },
  checklistLocation: { type: Object, default: null },
  candidateId: { type: [Number, String], required: true },
  role: { type: String, default: '' },
  email: { type: String, default: '' },
  workEmail: { type: String, default: '' },
  phone: { type: String, default: '' }
});

const progressId = computed(() => `candidate-progress-${props.candidateId}`);
const phaseLabel = computed(() => props.stage.phase === 'pre_hire' ? 'Pre-hire' : 'Onboarding');

function timestamp(value) {
  if (!value) return '';
  const iso = String(value).replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/, '$1T$2Z');
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function dateOnly(value) {
  if (!value) return '';
  const iso = String(value).match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  if (!iso) return value;
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
}

function invitation(label, invite) {
  const sent = timestamp(invite?.sentAt);
  const status = invite?.status;
  const pending = ['pending', 'flagged'].includes(status);
  const failed = ['failed', 'bounced', 'undelivered', 'skipped', 'cancelled'].includes(status);
  return {
    label,
    value: sent ? `Sent ${sent}` : pending ? 'Awaiting delivery' : failed ? 'Delivery failed' : 'No send recorded',
    note: sent && failed ? 'The latest attempt failed.' : sent && pending ? 'A new attempt is awaiting delivery.' : ''
  };
}

const fields = computed(() => {
  const { offer, invitations, prehireCompletedAt, onboardingStartedAt, onboardingCompletedAt, phase } = props.stage;
  const fields = [
    { label: 'Role', value: props.role },
    { label: 'Start date', value: dateOnly(offer.startDate) },
    { label: 'Supervisor', value: offer.supervisor },
    { label: 'Assigned office', value: offer.office },
    { label: 'Credential', value: offer.credential },
    { label: 'Employment type', value: offer.employmentType },
    { label: 'Department', value: offer.department },
    { label: 'Offer expiration', value: dateOnly(offer.expiresOn) },
    { label: 'Days per week', value: offer.daysPerWeek },
    { label: 'Minimum hours per week', value: offer.hoursPerWeek },
    { label: 'Employment agreement', value: offer.agreementStatus === 'completed' ? 'Employee signed' : offer.agreementStatus ? 'Awaiting employee signature' : '' },
    { label: 'Personal email', value: props.email },
    { label: 'Work email', value: props.workEmail },
    { label: 'Phone', value: props.phone },
    invitation('Pre-hire invitation', invitations.prehire),
    { label: 'Pre-hire submitted', value: timestamp(prehireCompletedAt) }
  ];
  if (phase === 'onboarding') fields.push(
    invitation('Onboarding invitation', invitations.onboarding),
    { label: 'Onboarding started', value: timestamp(onboardingStartedAt) },
    { label: 'Onboarding submitted', value: timestamp(onboardingCompletedAt) }
  );
  return fields;
});
</script>

<style scoped>
.hire-overview { display: grid; gap: 20px; padding: 20px; border: 1px solid #dbe5de; border-radius: 14px; }
header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: start; gap: 12px; }
header h2 { margin: 0; color: #143e33; font-size: 1.35rem; }
header p, .progress-detail p { margin: 6px 0 0; font-size: .9rem; }
.overview-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.package-link { padding: 8px 12px; border: 1px solid #a5bfb2; border-radius: 8px; color: #174e3f; font-weight: 600; }
.progress-detail { display: grid; grid-template-columns: 1fr auto; gap: 5px 12px; }
progress { grid-column: 1 / -1; width: 100%; accent-color: #176b53; }
.details { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 16px; margin: 0; }
.details > div { border-top: 1px solid #dbe5de; padding-top: 11px; min-width: 0; }
dt, .field-note { font-size: .82rem; color: #526459; }
dd { margin: 4px 0 0; overflow-wrap: anywhere; font-weight: 600; }
</style>
