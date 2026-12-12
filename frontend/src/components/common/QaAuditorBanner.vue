<template>
  <aside
    v-if="visible"
    class="qa-auditor-banner"
    role="status"
    aria-live="polite"
    data-testid="qa-auditor-banner"
  >
    <div class="qa-auditor-banner__inner">
      <div class="qa-auditor-banner__left">
        <span class="qa-auditor-banner__badge">QA Auditor · Read Only</span>
        <span class="qa-auditor-banner__agency">{{ agencyLabel }}</span>
        <span class="qa-auditor-banner__note">
          Synthetic QA workspace only. Record changes, claim transmissions, payroll runs, exports, and outbound messages are disabled.
        </span>
      </div>
      <div v-if="expiresLabel" class="qa-auditor-banner__expiry">
        Access review: {{ expiresLabel }}
      </div>
    </div>
  </aside>
</template>

<script setup>
import { computed } from 'vue';
import { isQaAuditorUser, qaAuditorAgencyLabel } from '../../utils/qaAuditor.js';

const props = defineProps({
  user: { type: Object, default: null }
});

const visible = computed(() => isQaAuditorUser(props.user));
const agencyLabel = computed(() => qaAuditorAgencyLabel(props.user));
const expiresLabel = computed(() => {
  const raw = props.user?.qaAuditor?.expiresAt;
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
});
</script>

<style scoped>
.qa-auditor-banner {
  position: sticky;
  top: 0;
  z-index: 1200;
  background: linear-gradient(90deg, #16324f 0%, #1d4467 100%);
  color: #f4f7fb;
  border-bottom: 2px solid #c9a227;
  font-size: 13px;
  line-height: 1.4;
}
.qa-auditor-banner__inner {
  max-width: 1440px;
  margin: 0 auto;
  padding: 8px 18px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 18px;
}
.qa-auditor-banner__left {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 14px;
}
.qa-auditor-banner__badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border-radius: 999px;
  background: #f5d76e;
  color: #162638;
  font-weight: 700;
  letter-spacing: 0.02em;
  white-space: nowrap;
}
.qa-auditor-banner__agency {
  font-weight: 600;
  color: #ffffff;
  white-space: nowrap;
}
.qa-auditor-banner__note {
  color: #d6e4f0;
}
.qa-auditor-banner__expiry {
  font-size: 12px;
  color: #f0dfa0;
  white-space: nowrap;
}
</style>
