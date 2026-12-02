<template>
  <p v-if="latestNotice" class="bonus-delivery" role="status">{{ deliveryLabel }}</p>
  <div v-if="changed" class="bonus-fields">
    <label>
      Bonus from <span aria-hidden="true">*</span>
      <input :value="awardedBy" maxlength="200" required :disabled="disabled"
        placeholder="e.g., Michael and Rachel, or your leadership team" @input="$emit('update:awardedBy', $event.target.value)" />
    </label>
    <label>
      Reason for the bonus <span aria-hidden="true">*</span>
      <textarea :value="reason" maxlength="2000" rows="4" required :disabled="disabled"
        placeholder="Write the thank-you message they will receive."
        @input="$emit('update:reason', $event.target.value)" />
    </label>
    <p class="hint">Saving applies the bonus to this pay period and queues its email from this company’s Payroll address, with Payroll copied and Founders blind-copied.</p>
  </div>
</template>
<script setup>
import { computed } from 'vue';
const props = defineProps({ amount: Number, previousAmount: Number, reason: String, awardedBy: String, disabled: Boolean, latestNotice: Object });
defineEmits(['update:reason', 'update:awardedBy']);
const changed = computed(() => Math.round(Number(props.amount || 0) * 100) !== Math.round(Number(props.previousAmount || 0) * 100));
const deliveryLabel = computed(() => {
  const notice = props.latestNotice;
  if (!notice) return '';
  if (notice.status === 'sent') return 'Latest bonus email sent.';
  if (notice.status === 'pending_approval') return 'Bonus applied. Its email is waiting for approval in Communications.';
  const setup = {
    BONUS_PAYROLL_SENDER_UNAVAILABLE: 'Configure this company’s Payroll email sender.',
    BONUS_FOUNDERS_MAILBOX_UNAVAILABLE: 'Configure this company’s Founders email group.',
    BONUS_RECIPIENT_UNAVAILABLE: 'Add a valid email address for this provider.'
  }[notice.error_code];
  if (setup) return `Bonus applied. Email waiting: ${setup}`;
  if (notice.status === 'pending' && !notice.error_code) return 'Bonus applied. Its email is queued.';
  if (notice.status === 'redirected') return 'Bonus applied. Its email went to the testing inbox.';
  if (notice.status === 'sending') return 'Bonus applied. Waiting for email delivery confirmation.';
  return 'Bonus applied. Email needs attention in Communications; do not add the bonus again.';
});
</script>
<style scoped>
.bonus-fields { display:grid; gap:10px; margin-top:12px; }
.bonus-fields label { display:grid; gap:5px; }
.bonus-fields input,.bonus-fields textarea { width:100%; font:inherit; }
.bonus-fields .hint { margin:0; }
.bonus-delivery { margin:10px 0; font-size:13px; }
</style>
