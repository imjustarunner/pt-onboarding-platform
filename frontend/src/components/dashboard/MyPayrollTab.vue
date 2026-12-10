<template>
  <PayrollHubPanel
    v-if="!submitContext"
    title="FundThred · My Payroll"
    subtitle="Pay history, submissions, and balances for the selected organization."
    :loading="loading"
    :error="error"
    :stats="payrollHubStats"
    :sidebar="payrollHubSidebar"
    :action-items="payrollActionItems"
    @refresh="refreshPayrollHub"
    @action-item="onPayrollActionItem"
  >
    <template #after-filters>
      <FundthredBalances :agency-id="agencyId" :refresh-key="schoolSupportRefreshKey" @request="requestLeave" @submit="goToSubmit" @updated="refreshSchoolSupport(false)" />

      <MyBonusNotices :agency-id="agencyId" :refresh-key="schoolSupportRefreshKey" />
      <RecurringPayments :agency-id="agencyId" />
      <AccountabilityWorkspace v-if="canDiscoverAccountability(authStore.user?.id)" :agency-id="agencyId" />
      <div v-if="currentTierBanner" class="pay-tier-banner" :class="`pay-tier-banner--${currentTierBanner.kind}`">
        <strong>{{ currentTierBanner.label }}</strong>
        <span>{{ currentTierBanner.detail }}</span>
      </div>
      <PayCalculatorCard :agency-id="agencyId" :allow-what-if="true" />
    </template>

    <div v-if="submitSuccess" class="success" style="margin: 0 0 14px;">
      {{ submitSuccess }}
    </div>

    <PayrollHubSection section-id="pay_stubs" :open="true" :item-count="visiblePeriods.length" count-label="periods">
      <div v-if="!loading" class="pay-hub-filters">
        <label class="pay-hub-filters__field">
          <span>Sort pay periods</span>
          <select v-model="sortOrder" class="pay-hub-filters__select">
            <option value="desc">Newest → Oldest</option>
            <option value="asc">Oldest → Newest</option>
          </select>
        </label>
        <label class="pay-hub-filters__field pay-hub-filters__field--grow">
          <span>Search</span>
          <input v-model="periodSearch" type="search" placeholder="Search pay periods…" class="pay-hub-filters__input" />
        </label>
        <label class="pay-hub-filters__field">
          <span>Show</span>
          <select v-model="showCount" class="pay-hub-filters__select">
            <option :value="5">Last 5</option>
            <option :value="0">All periods</option>
            <option :value="50">Last 50</option>
            <option :value="100">Last 100</option>
          </select>
        </label>
      </div>



      <div v-if="!loading" class="periods">
        <div class="periods-head">
          <div>Pay Period</div>
          <div class="right">Tier</div>
          <div class="right">Credits</div>
          <div class="right">Pay</div>
        </div>
        <template v-for="(p, idx) in visiblePeriods" :key="p.payroll_period_id">
          <button
            type="button"
            class="period-row"
            :class="[{ active: Number(expandedId) === Number(p.payroll_period_id) }, periodShadeClass(idx)]"
            @click="toggle(p.payroll_period_id)"
          >
            <div class="period-main">
              <div class="period-title">
                <span class="title"><strong>{{ fmtDateRange(p.period_start, p.period_end) }}</strong></span>
                <span class="chev">{{ Number(expandedId) === Number(p.payroll_period_id) ? '▼' : '▶' }}</span>
              </div>
            </div>
            <div class="right tier-cell">
              {{ (p.breakdown && p.breakdown.__tier && p.breakdown.__tier.label) ? p.breakdown.__tier.label : '—' }}
              <span v-if="p.grace_active" class="badge">Grace</span>
            </div>
            <div class="right">{{ fmtNum(p.tier_credits_final ?? p.tier_credits_current ?? 0) }}</div>
            <div class="right">{{ fmtMoney(p.total_amount ?? 0) }}</div>
          </button>

          <!-- Breakdown drops directly under the selected pay period -->
          <div
            v-if="Number(expandedId) === Number(p.payroll_period_id) && expanded"
            class="details pay-stub-breakdown pay-stub-breakdown--inline"
            :ref="setBreakdownEl"
          >
        <PayrollStatementBrand :agency="agencyStore.currentAgency?.value || agencyStore.currentAgency" />
        <div class="pay-stub-breakdown__header">
          <strong class="pay-stub-breakdown__title">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:-3px;margin-right:6px;"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
            Pay Breakdown — {{ fmtDateRange(expanded.period_start, expanded.period_end) }}
          </strong>
          <button type="button" class="pay-stub-breakdown__close" @click.stop="expandedId = null" aria-label="Close breakdown">×</button>
        </div>
        <div>
        <div
          class="warn-box prior-notes-included"
          v-if="expanded.breakdown && expanded.breakdown.__carryover && ((expanded.breakdown.__carryover.carryoverNotesTotal || expanded.breakdown.__carryover.oldDoneNotesNotesTotal || 0) > 0)"
          style="margin-bottom: 10px;"
        >
          <div>
            <strong>Prior notes included in this payroll:</strong>
            {{ fmtNum(expanded.breakdown.__carryover.carryoverNotesTotal ?? expanded.breakdown.__carryover.oldDoneNotesNotesTotal ?? 0) }}
            notes
          </div>
          <div class="muted">Reminder: complete prior-period notes by Sunday 11:59pm after the pay period ends to avoid compensation delays.</div>
        </div>
        <div
          class="warn-box current-unpaid-notes"
          v-if="expanded.breakdown && expanded.breakdown.__priorStillUnpaid && (expanded.breakdown.__priorStillUnpaid.totalUnits || 0) > 0"
          style="margin-bottom: 10px; border: 1px solid #ffb5b5; background: #ffecec;"
        >
          <div>
            <strong>Unpaid when the prior payroll was posted (historical):</strong>
            {{ fmtNum(expanded.breakdown.__priorStillUnpaid.totalUnits) }} units
          </div>
          <div class="muted" style="margin-top: 4px;" v-if="expanded.breakdown.__priorStillUnpaid.periodStart">
            {{ expanded.breakdown.__priorStillUnpaid.periodStart }} → {{ expanded.breakdown.__priorStillUnpaid.periodEnd }}
          </div>
          <div class="muted" style="margin-top: 6px;" v-if="(expanded.breakdown.__priorStillUnpaid.lines || []).length">
            <div><strong>Details:</strong></div>
            <div v-for="(l, i) in (expanded.breakdown.__priorStillUnpaid.lines || [])" :key="`prior-unpaid:${l.serviceCode}:${i}`">
              - {{ l.serviceCode }}: {{ fmtNum(l.unpaidUnits) }} units
            </div>
          </div>
        </div>
        <div
          class="warn-box old-notes-alert"
          v-if="twoPeriodsAgoUnpaid.total > 0"
          style="margin-bottom: 10px;"
        >
          <div>
            <strong>Reminder: unpaid notes from 2 pay periods ago</strong>
          </div>
          <div style="margin-top: 4px;">
            <strong>{{ fmtDateRange(twoPeriodsAgo.period_start, twoPeriodsAgo.period_end) }}</strong>
          </div>
          <div style="margin-top: 6px;">
            <strong>No Note:</strong> {{ fmtNum(twoPeriodsAgoUnpaid.noNote) }} notes
            <span class="muted">•</span>
            <strong>Draft:</strong> {{ fmtNum(twoPeriodsAgoUnpaid.draft) }} notes
          </div>
          <div class="muted" style="margin-top: 6px;">
            Complete outstanding notes to be included in a future payroll.
          </div>
        </div>

        <div class="warn-box current-unpaid-notes" v-if="expandedUnpaid.total > 0" style="margin-bottom: 10px;">
          <div>
            <strong>Unpaid notes in this pay period</strong>
          </div>
          <div style="margin-top: 6px;">
            <strong>No Note:</strong> {{ fmtNum(expandedUnpaid.noNote) }} notes
            <span class="muted">•</span>
            <strong>Draft:</strong> {{ fmtNum(expandedUnpaid.draft) }} notes
          </div>
          <div class="muted" style="margin-top: 6px;">
            These notes were not paid this period. Complete outstanding notes to be included in a future payroll.
          </div>
          <div class="muted" style="margin-top: 6px;">
            Due to Therapy Notes, we are unable to differentiate a note that is incomplete for a session that did occur from a note that is incomplete for a session that did not occur.
          </div>
        </div>

        <div class="card" style="margin-top: 10px;">
          <h3 class="card-title" style="margin: 0 0 6px 0;">Pay Summary (Posted Payroll)</h3>
        <div class="muted" v-if="!payTypeSummary.rows.length">No pay-type summary available.</div>
        <div v-else class="paytype">
          <div class="paytype-head">
            <div>Pay Type</div>
            <div class="right">Hours</div>
            <div class="right">Rate</div>
            <div class="right">Pay</div>
          </div>
          <div v-for="r in payTypeSummary.rows" :key="r.key" class="paytype-row">
            <div class="code">{{ r.label }}</div>
            <div class="right">{{ fmtNum(r.hours) }}</div>
            <div class="right muted">{{ r.rateLabel }}</div>
            <div class="right">{{ fmtMoney(r.amount) }}</div>
            </div>
          </div>
        </div>

      <div class="card" style="margin-top: 10px;" v-if="sickLeaveSummary">
        <h3 class="card-title" style="margin: 0 0 6px 0;">Sick leave hours and payroll allocation</h3>
        <div class="row"><strong>Sick leave hours:</strong> {{ Number(sickLeaveSummary.sickLeaveHours || 0).toFixed(4) }}</div>
        <div class="row"><strong>Ordinary earnings:</strong> {{ fmtMoney(sickLeaveSummary.ordinaryEarnings) }}</div>
        <div class="row"><strong>ADP earnings allocation rate:</strong> {{ sickLeaveSummary.adpAllocationRate == null ? 'No ordinary hours' : fmtMoney(sickLeaveSummary.adpAllocationRate) }}</div>
        <div class="row" v-if="sickLeaveSummary.actualWorkedHours != null"><strong>Recorded actual hours:</strong> {{ Number(sickLeaveSummary.actualWorkedHours).toFixed(4) }}</div>
        <div class="muted" style="margin-top: 6px;">The allocation rate is ordinary earnings divided by sick leave hours. Your service detail stays here in the app. Bonuses, leave pay, salary and qualifying reimbursements remain separate. Sick leave hours are accrual equivalents; actual work time, overtime and the protected sick-leave payment rate are calculated separately.</div>
        <div class="muted" v-if="sickLeaveSummary.actualHoursReviewRequired" style="margin-top: 6px;">Actual work-time reconciliation is required; these equivalent hours do not replace your daily time records.</div>
        <div class="warn-box" v-if="sickLeaveSummary.reconciliationRequired" style="margin-top: 6px;">Payroll must reconcile {{ fmtMoney(sickLeaveSummary.unclassifiedPay) }} before using this allocation for processing.</div>
      </div>

      <div class="card" style="margin-top: 10px;" v-if="expanded.breakdown && expanded.breakdown.__tier">
          <h3 class="card-title" style="margin: 0 0 6px 0;">Benefit Tier</h3>
          <div class="row"><strong>{{ expanded.breakdown.__tier.label }}</strong></div>
          <div class="row"><strong>Status:</strong> {{ expanded.breakdown.__tier.status }}</div>
        </div>

        <div
          class="card"
          style="margin-top: 10px;"
          v-if="expanded.breakdown && expanded.breakdown.__practiceSupportMeeting && Number(expanded.breakdown.__practiceSupportMeeting.amount || 0) > 0"
        >
          <h3 class="card-title" style="margin: 0 0 6px 0;">Practice Support Meeting</h3>
          <div class="row">
            <strong>Hours:</strong> {{ fmtNum(expanded.breakdown.__practiceSupportMeeting.units || 0) }}
          </div>
          <div class="row">
            <strong>Pay:</strong> {{ fmtMoney(expanded.breakdown.__practiceSupportMeeting.amount || 0) }}
          </div>
          <div class="muted" style="margin-top: 6px;">
            Paid at your supervision meeting rate.
          </div>
        </div>

        <h3 class="card-title" style="margin-top: 12px;">Totals</h3>
        <div class="row"><strong>Total Pay:</strong> {{ fmtMoney(expanded.total_amount ?? 0) }}</div>
        <div class="row"><strong>Total Credits/Hours:</strong> {{ fmtNum(expanded.total_hours ?? 0) }}</div>
        <div class="row"><strong>Tier Credits (Final):</strong> {{ fmtNum(expanded.tier_credits_final ?? expanded.tier_credits_current ?? 0) }}</div>
        <div class="row" v-if="ytdTotals">
          <strong>Year to date ({{ ytdTotals.year }}):</strong>
          {{ fmtMoney(ytdTotals.totalPay) }} • {{ fmtNum(ytdTotals.totalHours) }} credits/hours
        </div>

        <div class="card" style="margin-top: 10px;">
          <h3 class="card-title" style="margin: 0 0 6px 0;">Direct / Indirect Totals</h3>
          <div class="di-grid">
            <div class="di-head">Type</div>
            <div class="di-head right">Hours</div>
            <div class="di-head right">Pay</div>
            <div class="di-head right">Rate</div>

            <div><strong>Direct</strong></div>
            <div class="right">{{ fmtNum(expanded.direct_hours ?? 0) }}</div>
            <div class="right">{{ fmtMoney(payTotalsFromBreakdown(expanded.breakdown).directAmount ?? 0) }}</div>
            <div class="right muted">
              {{
                (() => {
                  const h = Number(expanded.direct_hours || 0);
                  const amt = Number(payTotalsFromBreakdown(expanded.breakdown).directAmount || 0);
                  return h > 0 ? fmtMoney(amt / h) : '—';
                })()
              }}
          </div>

            <div><strong>Indirect</strong></div>
            <div class="right">{{ fmtNum(expanded.indirect_hours ?? 0) }}</div>
            <div class="right">{{ fmtMoney(payTotalsFromBreakdown(expanded.breakdown).indirectAmount ?? 0) }}</div>
            <div class="right muted">
              {{
                (() => {
                  const h = Number(expanded.indirect_hours || 0);
                  const amt = Number(payTotalsFromBreakdown(expanded.breakdown).indirectAmount || 0);
                  return h > 0 ? fmtMoney(amt / h) : '—';
                })()
              }}
            </div>
          </div>
        </div>

      <AuricwellPayStubServices :services="expanded.breakdown?.__auricwellServices" />
        <h3 class="card-title" style="margin-top: 12px;">Service Codes</h3>
        <div class="muted" v-if="!expanded.breakdown || !Object.keys(expanded.breakdown).length">No breakdown available.</div>
        <div v-else class="codes-wrap">
          <div class="codes">
            <div class="codes-head">
              <div>Code</div>
              <div class="right">No Note</div>
              <div class="right">Draft</div>
              <div class="right">Finalized</div>
              <div class="right">Credits/Hours</div>
              <div class="right">Rate</div>
              <div class="right">Amount</div>
            </div>
            <template v-for="l in expandedServiceLines" :key="l.code">
              <div class="code-row">
                <div class="code">{{ l.code }}</div>
                <div class="right muted">{{ fmtNum(l.noNoteUnits ?? 0) }}</div>
                <div class="right muted">{{ fmtNum(l.draftUnits ?? 0) }}</div>
                <div class="right">{{ fmtNum(l.finalizedUnits ?? l.units ?? 0) }}</div>
                <div class="right muted">{{ fmtNum(l.supervisionTrackingHours ?? l.hours ?? 0) }}</div>
                <div class="right muted">{{ fmtMoney(l.rateAmount ?? 0) }}</div>
                <div class="right">{{ fmtMoney(l.amount ?? 0) }}</div>
              </div>
              <div
                v-if="l.paySystemSplitNote || (String(l.code || '').toUpperCase() === 'AUTO INDIRECT' && l.note)"
                class="code-row-note muted"
              >
                {{ l.paySystemSplitNote || l.note }}
              </div>
            </template>
            <div
              v-if="expanded.breakdown && expanded.breakdown.__paySystemBonuses"
              class="card"
              style="margin-top: 10px;"
            >
              <h3 class="card-title" style="margin: 0 0 6px 0;">Tier additions & pay differentials</h3>
              <div class="row" v-if="Number(expanded.breakdown.__paySystemBonuses.tierBonusAmount || 0) > 0">
                <strong>Tier bonus:</strong> {{ fmtMoney(expanded.breakdown.__paySystemBonuses.tierBonusAmount) }}
              </div>
              <div class="row" v-if="Number(expanded.breakdown.__paySystemBonuses.spanishBonusAmount || 0) > 0">
                <strong>Spanish-language differential:</strong> {{ fmtMoney(expanded.breakdown.__paySystemBonuses.spanishBonusAmount) }}
              </div>
              <div class="row" v-if="Number(expanded.breakdown.__paySystemBonuses.locationBonusAmount || 0) > 0">
                <strong>Denver location differential:</strong> {{ fmtMoney(expanded.breakdown.__paySystemBonuses.locationBonusAmount) }}
              </div>
              <div class="row">
                <strong>Total bonuses:</strong> {{ fmtMoney(expanded.breakdown.__paySystemBonuses.totalBonusAmount || 0) }}
              </div>
            </div>
            <div v-if="expanded.breakdown && expanded.breakdown.__adjustments" class="adjustments">
              <h3 class="card-title" style="margin-top: 10px;">Additional Pay / Overrides</h3>

              <div v-if="(expanded.breakdown.__adjustments.lines || []).length">
                <div v-for="(l, i) in (expanded.breakdown.__adjustments.lines || [])" :key="`adj:${l.type}:${i}`" class="row">
                  <PayrollAdjustmentDetails v-if="['raw_audit_reduction','raw_audit_adjustment'].includes(l.meta?.kind)" :label="`${l.label}: ${fmtMoney(l.amount ?? 0)}`" :details="l.meta?.details || []" />
                  <template v-else><strong>{{ l.label }}:</strong> {{ fmtMoney(l.amount ?? 0) }}</template>
                  <span class="muted" v-if="l.meta && (l.meta.hours || l.meta.rate)">
                    • {{ fmtNum(l.meta.hours ?? 0) }} hrs @ {{ fmtMoney(l.meta.rate ?? 0) }}
                  </span>
                  <span class="muted" v-if="l.taxable === false"> • non-taxable</span>
                  <span class="muted" v-else> • taxable</span>
                  <details v-if="l.meta && !['raw_audit_reduction','raw_audit_adjustment'].includes(l.meta.kind) && Array.isArray(l.meta.details) && l.meta.details.length" style="margin-top: 6px; width: 100%;">
                    <summary class="muted" style="cursor: pointer;">View details</summary>
                    <div class="muted" style="margin-top: 6px;">
                      <div v-for="(d, j) in l.meta.details" :key="`adj-detail:${i}:${j}`">{{ d.label }}: {{ d.value }}</div>
                    </div>
                  </details>
                </div>
              </div>
              <div v-else>
                <!-- Backward-compatible fallback (older runs without lines[]) -->
                <div class="row"><strong>Mileage:</strong> {{ fmtMoney(expanded.breakdown.__adjustments.mileageAmount ?? 0) }}</div>
                <div class="row"><strong>Med Cancel:</strong> {{ fmtMoney(expanded.breakdown.__adjustments.medcancelAmount ?? 0) }}</div>
                <div class="row"><strong>Other taxable:</strong> {{ fmtMoney(expanded.breakdown.__adjustments.otherTaxableAmount ?? 0) }}</div>
                <div class="row"><strong>IMatter:</strong> {{ fmtMoney(expanded.breakdown.__adjustments.imatterAmount ?? 0) }}</div>
                <div class="row"><strong>Missed appointments:</strong> {{ fmtMoney(expanded.breakdown.__adjustments.missedAppointmentsAmount ?? 0) }}</div>
                <div class="row"><strong>Bonus:</strong> {{ fmtMoney(expanded.breakdown.__adjustments.bonusAmount ?? 0) }}</div>
                <div class="row"><strong>Reimbursement:</strong> {{ fmtMoney(expanded.breakdown.__adjustments.reimbursementAmount ?? 0) }}</div>
                <div class="row"><strong>Tuition reimbursement (tax-exempt):</strong> {{ fmtMoney(expanded.breakdown.__adjustments.tuitionReimbursementAmount ?? 0) }}</div>
                <div class="row"><strong>Time claims:</strong> {{ fmtMoney(expanded.breakdown.__adjustments.timeClaimsAmount ?? 0) }}</div>
                <div class="row"><strong>Manual pay lines:</strong> {{ fmtMoney(expanded.breakdown.__adjustments.manualPayLinesAmount ?? 0) }}</div>
                <div
                  v-if="(expanded.breakdown.__adjustments.manualPayLines || expanded.breakdown.__manualPayLines || []).length"
                  class="muted"
                  style="margin-top: 6px;"
                >
                  <div v-for="(ml, j) in (expanded.breakdown.__adjustments.manualPayLines || expanded.breakdown.__manualPayLines || [])" :key="`${ml.id || j}`">
                    - {{ ml.label }}: {{ fmtMoney(ml.amount ?? 0) }}
                  </div>
                </div>
                <div class="row"><strong>PTO:</strong> {{ fmtNum(expanded.breakdown.__adjustments.ptoHours ?? 0) }} hrs @ {{ fmtMoney(expanded.breakdown.__adjustments.ptoRate ?? 0) }} = {{ fmtMoney(expanded.breakdown.__adjustments.ptoPay ?? 0) }}</div>
                <div class="row"><strong>Salary override:</strong> {{ fmtMoney(expanded.breakdown.__adjustments.salaryAmount ?? 0) }}</div>
              </div>
            </div>
          </div>
        </div>
          </div>
          </div>
        </template>
        <div v-if="!visiblePeriods.length" class="muted" style="margin-top: 10px;">
          No finalized payroll periods yet for this organization.
        </div>
      </div>
    </PayrollHubSection>

    <div class="pay-hub__sections">
      <PayrollHubSection section-id="pto" :open="true" :item-count="(ptoRequests || []).length" count-label="requests">
        <template #actions>
          <button type="button" class="pay-hub__btn pay-hub__btn--primary pay-hub__btn--sm" @click.stop="openPtoChooserModal">Request earned hours</button>
        </template>

        <div v-if="ptoLoading" class="muted" style="margin-top: 10px;">Loading earned hours…</div>
        <div v-else>
          <div v-if="ptoError" class="warn-box" style="margin-top: 10px;">{{ ptoError }}</div>
          <div class="table-wrap" style="margin-top: 10px;">
            <table class="table">
              <thead>
                <tr>
                  <th>Bucket</th>
                  <th class="right">Balance (hours)</th>
                  <th class="right" v-if="ptoPendingSickHours + ptoPendingTrainingHours > 0">New balance (if pending approved)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Sick Leave</td>
                  <td class="right">{{ fmtNum(ptoBalances.sickHours || 0) }}</td>
                  <td class="right" v-if="ptoPendingSickHours + ptoPendingTrainingHours > 0">
                    {{ fmtNum(Math.max(0, (ptoBalances.sickHours || 0) - ptoPendingSickHours)) }}
                  </td>
                </tr>
                <tr>
                  <td>Training PTO</td>
                  <td class="right">
                    {{ (ptoPolicy?.trainingPtoEnabled === true && ptoAccount?.training_pto_eligible) ? fmtNum(ptoBalances.trainingHours || 0) : '—' }}
                  </td>
                  <td class="right" v-if="ptoPendingSickHours + ptoPendingTrainingHours > 0">
                    {{ (ptoPolicy?.trainingPtoEnabled === true && ptoAccount?.training_pto_eligible) ? fmtNum(Math.max(0, (ptoBalances.trainingHours || 0) - ptoPendingTrainingHours)) : '—' }}
                  </td>
                </tr>
            <tr v-if="ptoPolicy?.schoolSupportEnabled && (ptoAccount?.school_support_eligible || ptoBalances.schoolSupportHours > 0)"><td>School Support Hours</td><td class="right">{{ fmtNum(ptoBalances.schoolSupportHours || 0) }} / 20 hours</td><td v-if="ptoPendingSickHours + ptoPendingTrainingHours > 0" class="right">{{ fmtNum(Math.max(0,(ptoBalances.schoolSupportHours || 0)-(ptoBalances.schoolSupportPendingHours || 0))) }}</td></tr>
                <tr>
                  <td>PTO Pay Rate</td>
                  <td class="right" colspan="2">{{ fmtMoney(ptoEffectivePayRate) }}/hr</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="hint" style="margin-top: 10px;">
            <template v-if="ptoPolicy?.sickLeaveHoursEffectiveOn">Sick leave accrues at one hour per 30 sick leave hours for pay periods starting on or after {{ ptoPolicy.sickLeaveHoursEffectiveOn }}. Clinical credits use the 1.20 equivalent; other eligible time is counted once. Payroll reconciles actual compensable hours and preserves earned balances. Other PTO keeps its own eligibility and accrual rules.</template>
            <template v-else-if="ptoPolicy?.sharedLeaveAccrualEnabled">
              Eligible paid time uses the same accrual basis for sick leave, training, and (when school-assigned) missed-session hours. Training earns {{ fmtNum(ptoPolicy?.trainingAccrualPer30 ?? 0.25) }} hours per 30 eligible hours, up to 20 hours. School missed-session time earns 2 School Support Hours per 25 eligible hours, up to 20 hours. Clinical credits use the handbook’s equivalent-hours calculation; balances update after payroll is posted.
            </template>
            <template v-else-if="ptoAccount?.employment_type === 'fee_for_service'">
              Policy reminders: Sick Leave accrues at {{ fmtNum(ptoPolicy?.sickFfsMultiplier ?? 0.04) }} hours per 1 credit/hour of paid time after payroll is posted.
            </template>
            <template v-else-if="ptoAccount?.employment_type === 'salaried'">
              Policy reminders: Personal PTO is per your contract. Training PTO (if eligible) accrues at {{ fmtNum(ptoPolicy?.trainingAccrualPer30 ?? 0.25) }} hour per 30 credits after payroll is posted.
            </template>
            <template v-else>
              Policy reminders: Sick Leave accrues at {{ fmtNum(ptoPolicy?.sickHourlyMultiplier ?? 0.034) }} hours per 1 worked hour (direct + indirect + other paid time) after payroll is posted. Training PTO follows your current eligibility and handbook terms.
            </template>
            <span v-if="!ptoPolicy?.sharedLeaveAccrualEnabled && ptoPolicy?.trainingPtoEnabled === true && ptoAccount?.employment_type === 'fee_for_service'">
              Training PTO accrues at {{ fmtNum(ptoPolicy?.trainingAccrualPer30 ?? 0.25) }} hour per 30 credits (if eligible).
            </span>
            PTO over {{ fmtNum(ptoPolicy?.ptoConsecutiveUseLimitHours ?? 15) }} hours consecutively requires {{ fmtNum(ptoPolicy?.ptoConsecutiveUseNoticeDays ?? 30) }} days notice and management approval.
          </div>

          <div class="section-divider" style="margin-top: 12px;"></div>
          <div class="muted" style="margin-top: 10px;">Requests for earned hours</div>
          <div v-if="ptoRequestsError" class="warn-box" style="margin-top: 10px;">{{ ptoRequestsError }}</div>
          <div v-if="ptoRequestsLoading" class="muted" style="margin-top: 10px;">Loading requests…</div>
          <div v-else-if="(ptoRequests || []).length" class="table-wrap" style="margin-top: 10px;">
            <table class="table">
              <thead>
                <tr>
                  <th>Created</th>
                  <th>Submitted by</th>
                  <th>Type</th>
                  <th class="right">Hours</th>
                  <th>Status</th>
                  <th>Proof</th>
                  <th class="right"></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in ptoRequests" :key="r.id">
                  <td>{{ fmtShortDate(r.created_at) }}</td>
                  <td>{{ submitterLabel(r) }}</td>
                  <td>{{ r.request_type==='school_support' ? 'School Support Hours' : String(r.request_type || '').toLowerCase() === 'training' ? 'Training PTO' : 'Sick Leave' }}</td>
                  <td class="right">{{ fmtNum(Number(r.total_hours || 0)) }}</td>
                  <td>
                    <div>{{ String(r.status || '').toUpperCase() }}</div>
                    <div v-if="String(r.status||'').toLowerCase()==='deferred' && r.rejection_reason" class="muted" style="margin-top: 4px;">
                      Needs changes: {{ r.rejection_reason }}
                    </div>
                    <div v-if="String(r.status||'').toLowerCase()==='rejected' && r.rejection_reason" class="muted" style="margin-top: 4px;">
                      Rejected: {{ r.rejection_reason }}
                    </div>
                  </td>
                  <td>
                    <a v-if="r.proof_file_path" :href="receiptUrl({ receipt_file_path: r.proof_file_path })" target="_blank" rel="noopener noreferrer">View</a>
                    <span v-else class="muted">—</span>
                  </td>
                  <td class="right" style="min-width: 130px;">
                    <div style="display: flex; flex-direction: column; gap: 4px; align-items: flex-end;">
                      <button
                        v-if="['deferred','rejected'].includes(String(r.status||'').toLowerCase())"
                        class="btn btn-secondary btn-sm"
                        type="button"
                        @click="openEditPtoRequest(r)"
                      >
                        Edit &amp; resubmit
                      </button>
                      <button
                        v-if="['submitted','deferred','rejected'].includes(String(r.status||'').toLowerCase())"
                        class="btn btn-danger btn-sm"
                        type="button"
                        @click="withdrawPtoRequest(r)"
                      >
                        Withdraw
                      </button>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-else class="muted" style="margin-top: 10px;">No requests for earned hours yet.</div>
        </div>
      </PayrollHubSection>

      <PayrollHubSection section-id="mileage" :open="true" :item-count="(mileageClaims || []).length" count-label="claims">
        <template #actions>
          <button type="button" class="btn btn-primary btn-sm" @click.stop="openMileageModal()">Submit</button>
          <button type="button" class="pay-hub__btn pay-hub__btn--ghost pay-hub__btn--sm" @click.stop="loadMileageClaims" :disabled="mileageClaimsLoading">
            {{ mileageClaimsLoading ? 'Loading…' : 'Refresh' }}
          </button>
        </template>

      <div v-if="mileageClaimsError" class="warn-box" style="margin-top: 10px;">{{ mileageClaimsError }}</div>
      <div v-if="(mileageClaims || []).length" class="table-wrap" style="margin-top: 10px;">
        <table class="table">
          <thead>
            <tr>
              <th>Submitted</th>
              <th>Submitted by</th>
              <th>Date</th>
                <th>Type</th>
                <th class="right">Miles</th>
              <th>Status</th>
              <th class="right">Amount</th>
                <th class="right"></th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="c in mileageClaims"
              :key="c.id"
              :class="mileageClaimRowClass(c)"
            >
              <td>{{ fmtShortDate(c.created_at) }}</td>
              <td>{{ submitterLabel(c) }}</td>
              <td>{{ fmtShortDate(c.drive_date) }}</td>
                <td>{{ String(c.claim_type || '').toLowerCase() === 'school_travel' ? 'School' : c.event_travel_report_id ? 'Event travel' : 'Other' }}</td>
                <td
                  class="right"
                  :title="
                    String(c.claim_type || '').toLowerCase() === 'school_travel'
                      ? (
                          (c.home_school_roundtrip_miles !== null && c.home_school_roundtrip_miles !== undefined && c.home_office_roundtrip_miles !== null && c.home_office_roundtrip_miles !== undefined)
                            ? `Eligible miles = max(0, Home↔School RT (${fmtNum(c.home_school_roundtrip_miles)}) − Home↔Office RT (${fmtNum(c.home_office_roundtrip_miles)}))`
                            : 'Eligible miles = max(0, Home↔School RT − Home↔Office RT)'
                        )
                      : 'Miles as entered'
                  "
                >
                  {{
                    (() => {
                      const isSchool = String(c.claim_type || '').toLowerCase() === 'school_travel';
                      const miles = Number(isSchool ? (c.eligible_miles ?? c.miles ?? 0) : (c.miles ?? 0));
                      if (isSchool && miles <= 1e-9) return '0 (not eligible)';
                      return fmtNum(miles);
                    })()
                  }}
                </td>
                <td>
                  <div>{{ String(c.status || '').toUpperCase() }}</div>
                  <div v-if="String(c.status||'').toLowerCase()==='deferred' && c.rejection_reason" class="muted" style="margin-top: 4px;">
                    Needs changes: {{ c.rejection_reason }}
                  </div>
                  <div v-if="String(c.status||'').toLowerCase()==='rejected' && c.rejection_reason" class="muted" style="margin-top: 4px;">
                    Rejected: {{ c.rejection_reason }}
                  </div>
                </td>
                <td
                  class="right"
                  :title="
                    c.applied_amount
                      ? 'Approved amount'
                      : (
                          (() => {
                            const isSchool = String(c.claim_type || '').toLowerCase() === 'school_travel';
                            const miles = Number(isSchool ? (c.eligible_miles ?? c.miles ?? 0) : (c.miles ?? 0));
                            const rate = isSchool ? Number(mileageRateForTier(c.tier_level) || 0) : rateForOtherMileage();
                            const tier = Number(c.tier_level || 0);
                            if (rate > 0 && miles > 0) {
                              return isSchool
                                ? `Estimated = ${fmtNum(miles)} mi × ${fmtMoney(rate)}/mi (Tier ${tier || '—'})`
                                : `Estimated = ${fmtNum(miles)} mi × ${fmtMoney(rate)}/mi (${otherMileageRateLabel()})`;
                            }
                            if (isSchool && tier > 0 && rate <= 0) return `Tier ${tier} mileage rate is not configured`;
                            return isSchool ? 'Estimated amount will appear once approved' : `Estimated = miles × rate (${otherMileageRateLabel()})`;
                          })()
                        )
                  "
                >
                  {{
                    (() => {
                      if (c.applied_amount) return fmtMoney(c.applied_amount);
                      const isSchool = String(c.claim_type || '').toLowerCase() === 'school_travel';
                      const miles = Number(isSchool ? (c.eligible_miles ?? c.miles ?? 0) : (c.miles ?? 0));
                      const rate = isSchool ? Number(mileageRateForTier(c.tier_level) || 0) : rateForOtherMileage();
                      const est = miles > 0 && rate > 0 ? (miles * rate) : 0;
                      return est > 0 ? `${fmtMoney(est)} (est.)` : '—';
                    })()
                  }}
                </td>
                <td class="right">
                  <span v-if="c.event_travel_report_id" class="muted">Manage in Submit → Event travel reimbursement</span>
                  <button
                    v-if="!c.event_travel_report_id && ['deferred','rejected'].includes(String(c.status||'').toLowerCase())"
                    class="btn btn-secondary btn-sm"
                    type="button"
                    @click="openEditMileageClaim(c)"
                    style="margin-right: 8px;"
                  >
                    {{ c.claim_type === 'childcare_shift' ? 'Review / correct shift' : 'Edit & resubmit' }}
                  </button>
                  <button
                    v-if="c.claim_type !== 'childcare_shift' && !c.event_travel_report_id && ['submitted','deferred','rejected'].includes(String(c.status||'').toLowerCase())"
                    class="btn btn-danger btn-sm"
                    type="button"
                    @click="withdrawMileageClaim(c)"
                  >
                    Withdraw
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else class="muted" style="margin-top: 10px;">No mileage submissions yet.</div>
      </PayrollHubSection>

      <PayrollHubSection
        v-if="submitUser?.medcancelEnabled && medcancelEnabledForAgency"
        section-id="medcancel"
        :open="true"
        :item-count="(medcancelClaims || []).length"
        count-label="claims"
      >
        <template #actions>
          <button type="button" class="pay-hub__btn pay-hub__btn--ghost pay-hub__btn--sm" @click.stop="loadMedcancelClaims" :disabled="medcancelClaimsLoading">
            {{ medcancelClaimsLoading ? 'Loading…' : 'Refresh' }}
          </button>
        </template>

        <div v-if="medcancelClaimsError" class="warn-box" style="margin-top: 10px;">{{ medcancelClaimsError }}</div>
        <div v-if="(medcancelClaims || []).length" class="table-wrap" style="margin-top: 10px;">
          <table class="table">
            <thead>
              <tr>
                <th>Submitted</th>
                <th>Submitted by</th>
                <th>Date</th>
                <th class="right">Services</th>
                <th>Status</th>
                <th class="right">Amount</th>
                <th class="right"></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in medcancelClaims" :key="c.id">
                <td>{{ fmtShortDate(c.created_at) }}</td>
                <td>{{ submitterLabel(c) }}</td>
                <td>{{ fmtShortDate(c.claim_date) }}</td>
                <td class="right">{{ fmtNum(Number((c.items || []).length || c.units || 0)) }}</td>
                <td>
                  <div>{{ String(c.status || '').toUpperCase() }}</div>
                  <div v-if="String(c.status||'').toLowerCase()==='deferred' && c.rejection_reason" class="muted" style="margin-top: 4px;">
                    Needs changes: {{ c.rejection_reason }}
                  </div>
                  <div v-if="String(c.status||'').toLowerCase()==='rejected' && c.rejection_reason" class="muted" style="margin-top: 4px;">
                    Rejected: {{ c.rejection_reason }}
                  </div>
                </td>
                <td class="right">{{ medcancelAmountLabel(c) }}</td>
                <td class="right">
                  <button
                    v-if="['deferred','rejected'].includes(String(c.status||'').toLowerCase())"
                    class="btn btn-secondary btn-sm"
                    type="button"
                    @click="openEditMedcancelClaim(c)"
                    style="margin-right: 8px;"
                  >
                    {{ c.claim_type === 'childcare_shift' ? 'Review / correct shift' : 'Edit & resubmit' }}
                  </button>
                  <button
                    v-if="['submitted','deferred','rejected'].includes(String(c.status||'').toLowerCase())"
                    class="btn btn-danger btn-sm"
                    type="button"
                    @click="withdrawMedcancelClaim(c)"
                  >
                    Withdraw
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else class="muted" style="margin-top: 10px;">No Med Cancel submissions yet.</div>
      </PayrollHubSection>

      <PayrollHubSection section-id="reimbursements" :open="true" :item-count="(reimbursementClaims || []).length" count-label="claims">
        <template #actions>
          <button type="button" class="btn btn-primary btn-sm" @click.stop="openReimbursementModal()">Submit</button>
          <button type="button" class="pay-hub__btn pay-hub__btn--ghost pay-hub__btn--sm" @click.stop="loadReimbursementClaims" :disabled="reimbursementClaimsLoading">
            {{ reimbursementClaimsLoading ? 'Loading…' : 'Refresh' }}
          </button>
        </template>

        <div v-if="reimbursementClaimsError" class="warn-box" style="margin-top: 10px;">{{ reimbursementClaimsError }}</div>
        <div v-if="(reimbursementClaims || []).length" class="table-wrap" style="margin-top: 10px;">
          <table class="table">
            <thead>
              <tr>
                <th>Submitted</th>
                <th>Submitted by</th>
                <th>Date</th>
                <th class="right">Amount</th>
                <th>Status</th>
                <th>Receipt</th>
                <th class="right"></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in reimbursementClaims" :key="c.id">
                <td>{{ fmtShortDate(c.created_at) }}</td>
                <td>{{ submitterLabel(c) }}</td>
                <td>{{ fmtShortDate(c.expense_date) }}</td>
                <td class="right">{{ fmtMoney(Number(c.amount || 0)) }}</td>
                <td>
                  <div>{{ String(c.status || '').toUpperCase() }}</div>
                  <div v-if="String(c.status||'').toLowerCase()==='deferred' && c.rejection_reason" class="muted" style="margin-top: 4px;">
                    Needs changes: {{ c.rejection_reason }}
                  </div>
                  <div v-if="String(c.status||'').toLowerCase()==='rejected' && c.rejection_reason" class="muted" style="margin-top: 4px;">
                    Rejected: {{ c.rejection_reason }}
                  </div>
                </td>
                <td>
                  <a v-if="c.receipt_file_path" :href="receiptUrl(c)" target="_blank" rel="noopener noreferrer">View</a>
                  <span v-else class="muted">—</span>
                </td>
                <td class="right">
                  <button
                    v-if="['deferred','rejected'].includes(String(c.status||'').toLowerCase())"
                    class="btn btn-secondary btn-sm"
                    type="button"
                    @click="openEditReimbursementModal(c)"
                    style="margin-right: 8px;"
                  >
                    {{ c.claim_type === 'childcare_shift' ? 'Review / correct shift' : 'Edit & resubmit' }}
                  </button>
                  <button
                    v-if="['submitted','deferred','rejected'].includes(String(c.status||'').toLowerCase())"
                    class="btn btn-danger btn-sm"
                    type="button"
                    @click="withdrawReimbursementClaim(c)"
                  >
                    Withdraw
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else class="muted" style="margin-top: 10px;">No reimbursements yet.</div>
      </PayrollHubSection>

      <PayrollHubSection
        v-if="submitUser?.companyCardEnabled"
        section-id="company_card"
        :open="true"
        :item-count="(companyCardExpenses || []).length"
        count-label="claims"
      >
        <template #actions>
          <button type="button" class="pay-hub__btn pay-hub__btn--ghost pay-hub__btn--sm" @click.stop="loadCompanyCardExpenses" :disabled="companyCardExpensesLoading">
            {{ companyCardExpensesLoading ? 'Loading…' : 'Refresh' }}
          </button>
        </template>

        <div v-if="companyCardExpensesError" class="warn-box" style="margin-top: 10px;">{{ companyCardExpensesError }}</div>
        <div v-if="(companyCardExpenses || []).length" class="table-wrap" style="margin-top: 10px;">
          <table class="table">
            <thead>
              <tr>
                <th>Submitted</th>
                <th>Submitted by</th>
                <th>Date</th>
                <th class="right">Amount</th>
                <th>Status</th>
                <th>Receipt</th>
                <th class="right"></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in companyCardExpenses" :key="c.id">
                <td>{{ fmtShortDate(c.created_at) }}</td>
                <td>{{ submitterLabel(c) }}</td>
                <td>{{ fmtShortDate(c.expense_date) }}</td>
                <td class="right">{{ fmtMoney(Number(c.amount || 0)) }}</td>
                <td>
                  <div>{{ String(c.status || '').toUpperCase() }}</div>
                  <div v-if="String(c.status||'').toLowerCase()==='deferred' && c.rejection_reason" class="muted" style="margin-top: 4px;">
                    Needs changes: {{ c.rejection_reason }}
                  </div>
                  <div v-if="String(c.status||'').toLowerCase()==='rejected' && c.rejection_reason" class="muted" style="margin-top: 4px;">
                    Rejected: {{ c.rejection_reason }}
                  </div>
                </td>
                <td>
                  <a v-if="c.receipt_file_path" :href="receiptUrl(c)" target="_blank" rel="noopener noreferrer">View</a>
                  <span v-else class="muted">—</span>
                </td>
                <td class="right">
                  <button
                    v-if="['deferred','rejected'].includes(String(c.status||'').toLowerCase())"
                    class="btn btn-secondary btn-sm"
                    type="button"
                    @click="openEditCompanyCardExpenseModal(c)"
                    style="margin-right: 8px;"
                  >
                    {{ c.claim_type === 'childcare_shift' ? 'Review / correct shift' : 'Edit & resubmit' }}
                  </button>
                  <button
                    v-if="['submitted','deferred','rejected'].includes(String(c.status||'').toLowerCase())"
                    class="btn btn-danger btn-sm"
                    type="button"
                    @click="withdrawCompanyCardExpense(c)"
                  >
                    Withdraw
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else class="muted" style="margin-top: 10px;">No company card expenses yet.</div>
      </PayrollHubSection>

      <PayrollHubSection section-id="time_claims" :open="true" :item-count="visibleTimeClaims.length" count-label="claims">
        <template #actions><button type="button" class="btn btn-secondary btn-sm" @click.stop="showArchivedClaims=!showArchivedClaims">{{ showArchivedClaims ? 'Show current records' : 'Show archived records' }}</button>
          <button type="button" class="btn btn-primary btn-sm" @click.stop="goToSubmit()">Submit</button>
          <button type="button" class="pay-hub__btn pay-hub__btn--ghost pay-hub__btn--sm" @click.stop="openJuryDutyModal">+ Jury Duty</button>
          <button type="button" class="pay-hub__btn pay-hub__btn--ghost pay-hub__btn--sm" @click.stop="loadTimeClaims" :disabled="timeClaimsLoading">
            {{ timeClaimsLoading ? 'Loading…' : 'Refresh' }}
          </button>
        </template>

        <div v-if="timeClaimsError" class="warn-box" style="margin-top: 10px;">{{ timeClaimsError }}</div>
        <div v-if="visibleTimeClaims.length" class="table-wrap" style="margin-top: 10px;">
          <table class="table">
            <thead>
              <tr>
                <th>Recorded</th>
                <th>Recorded by</th>
                <th>Date</th>
                <th>Type</th>
                <th>Status</th>
                <th class="right">Amount</th>
                <th class="right"></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in visibleTimeClaims" :key="c.id">
                <td>{{ fmtShortDate(c.created_at) }}</td>
                <td>{{ submitterLabel(c) }}</td>
                <td>{{ fmtShortDate(c.claim_date) }}</td>
                <td>{{ timeClaimTypeLabel(c) }}<div v-if="c.payload?.totalMinutes != null"><strong>{{ Number(c.payload.totalMinutes).toFixed(2) }} minutes</strong></div><details><summary>View details</summary><ChildcareClaimDetails v-if="c.claim_type === 'childcare_shift'" :claim="c" :employee-name="submitterLabel(c)" /><p v-else>{{ c.payload?.description || c.payload?.summary || c.payload?.eventSummary }}</p><p>{{ c.payload?.purpose }}</p><p v-for="(a,index) in c.payload?.allocations || []" :key="index">{{ a.serviceTypeLabel }}: {{ a.minutes }} minutes. {{ a.note }}</p><p v-if="c.rejection_reason"><strong>Payroll note:</strong> {{ c.rejection_reason }}</p></details></td>
                <td>
                  <div>{{ employeeTimeStatusLabel(c) }}</div>
                  <div
                    v-if="isMeetingTimeClaim(c) && String(c?.payload?.googleMeetLink || '').trim()"
                    class="muted"
                    style="margin-top: 4px;"
                  >
                    <a :href="c.payload.googleMeetLink" target="_blank" rel="noreferrer">Open Meet link</a>
                  </div>
                  <div
                    v-if="isMeetingTimeClaim(c) && String(c?.payload?.transcriptUrl || '').trim()"
                    class="muted"
                    style="margin-top: 2px;"
                  >
                    <a :href="c.payload.transcriptUrl" target="_blank" rel="noreferrer">Open transcript</a>
                  </div>
                  <div
                    v-else-if="isMeetingTimeClaim(c) && String(c?.payload?.googleMeetLink || '').trim() && isNoTranscriptAvailableYet(c)"
                    class="muted"
                    style="margin-top: 2px;"
                  >
                    No transcript available yet. If Meet transcription was off, add it manually.
                  </div>
                  <div
                    v-else-if="isMeetingTimeClaim(c) && String(c?.payload?.googleMeetLink || '').trim()"
                    class="muted"
                    style="margin-top: 2px;"
                  >
                    Transcript is processing from Google Meet...
                  </div>
                  <div v-if="String(c.status||'').toLowerCase()==='deferred' && c.rejection_reason" class="muted" style="margin-top: 4px;">
                    Needs changes: {{ c.rejection_reason }}
                  </div>
                  <div v-if="String(c.status||'').toLowerCase()==='rejected' && c.rejection_reason" class="muted" style="margin-top: 4px;">
                    Rejected: {{ c.rejection_reason }}
                  </div>
                  <div v-if="String(c.status||'').toLowerCase()==='withdrawn'" class="muted" style="margin-top: 4px;">
                    Withdrawn — edit and resubmit when ready. Not in payroll review until resubmitted.
                  </div>
                </td>
              <td class="right"><template v-if="isTimeAppliedToPayroll(c)">{{ fmtMoney(c.applied_amount) }}</template><template v-else-if="c.compensation"><strong>{{ c.compensation.estimatedAmount == null ? 'Review required' : fmtMoney(c.compensation.estimatedAmount) }}</strong><div class="muted">Estimate · {{ c.compensation.rateLabel }}<br /><span v-if="c.compensation.reviewRequired">{{ (c.compensation.reasons || []).join('; ') }}</span><span v-else>Pending payroll review</span></div></template><template v-else>—</template></td>
                <td class="right">
                  <button type="button" class="btn btn-secondary btn-sm" @click="archiveTimeClaim(c)">{{ c.employee_archived_at?'Restore':'Archive' }}</button>
                  <button
                    v-if="canEditTimeClaim(c)"
                    class="btn btn-secondary btn-sm"
                    type="button"
                    @click="openEditTimeClaim(c)"
                    style="margin-right: 8px;"
                  >
                    {{ c.claim_type === 'childcare_shift' ? 'Review / correct shift' : 'Edit & resubmit' }}
                  </button>
                  <button
                    v-if="c.claim_type !== 'childcare_shift' && !c.event_travel_report_id && ['submitted','deferred','rejected'].includes(String(c.status||'').toLowerCase())"
                    class="btn btn-secondary btn-sm"
                    type="button"
                    @click="withdrawTimeClaim(c)"
                    style="margin-right: 8px;"
                  >
                    Withdraw
                  </button>
                  <button
                    v-if="canHardDeleteTimeClaim(c)"
                    class="btn btn-danger btn-sm"
                    type="button"
                    @click="hardDeleteTimeClaim(c)"
                  >
                    Delete
                  </button>
                </td>
            </tr>
          </tbody>
        </table>
      </div>
        <div v-else class="muted" style="margin-top: 10px;">{{ showArchivedClaims ? 'No archived time claims.' : 'No active time claims.' }}</div>
      </PayrollHubSection>

      <PayrollHubSection section-id="event_time" :open="false" :item-count="visibleEventTimeSessions.length" count-label="sessions">
        <template #actions>
          <label
            v-if="eventTimeRejectedCount > 0"
            class="pay-hub__inline-check"
            style="margin-right: 8px;"
            @click.stop
          >
            <input v-model="hideRejectedEventTimes" type="checkbox">
            Hide rejected ({{ eventTimeRejectedCount }})
          </label>
          <button type="button" class="pay-hub__btn pay-hub__btn--ghost pay-hub__btn--sm" @click.stop="loadEventTimeSessions" :disabled="eventTimeLoading">
            {{ eventTimeLoading ? 'Loading…' : 'Refresh' }}
          </button>
        </template>
        <div v-if="eventTimeError" class="warn-box" style="margin-top: 10px;">{{ eventTimeError }}</div>
        <div v-if="visibleEventTimeSessions.length" class="table-wrap" style="margin-top: 10px;">
          <table class="table">
            <thead>
              <tr>
                <th>Event</th>
                <th>Clock in</th>
                <th>Clock out</th>
                <th class="right">Worked</th>
                <th class="right">Direct</th>
                <th class="right">Indirect</th>
                <th>Status</th>
                <th class="right">Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(s, idx) in visibleEventTimeSessions" :key="`et-${idx}`">
                <td>{{ s.eventTitle || '—' }}</td>
                <td>{{ fmtShortDateTime(s.clockInAt, s.eventTimezone) }}</td>
                <td>
                  {{ s.clockOutAt ? fmtShortDateTime(s.clockOutAt, s.eventTimezone) : '—' }}
                  <span
                    v-if="s.needsVerification || s.autoClockOut || s.source === 'auto_all_clients_out'"
                    title="System filled this checkout because no kiosk clock-out was recorded. Please edit if the time is wrong."
                    style="margin-left:4px;background:#fee2e2;color:#991b1b;font-size:0.7rem;font-weight:700;padding:1px 5px;border-radius:4px;white-space:nowrap;"
                  >Auto — verify</span>
                  <span
                    v-if="s.adminAdded"
                    title="An administrator added these times — please verify and update if needed."
                    style="margin-left:4px;background:#fef3c7;color:#92400e;font-size:0.7rem;font-weight:700;padding:1px 5px;border-radius:4px;white-space:nowrap;"
                  >Added by Admin</span>
                  <span
                    v-if="s.wasEdited"
                    :title="s.lastEditedByRole ? `Edited by ${s.lastEditedByRole}` + (s.lastEditedAt ? ' on ' + new Date(s.lastEditedAt).toLocaleString() : '') : 'Times were manually adjusted'"
                    style="margin-left:4px;background:#ede9fe;color:#5b21b6;font-size:0.7rem;font-weight:700;padding:1px 5px;border-radius:4px;white-space:nowrap;"
                  >✎ {{
                    (s.editedFields || []).includes('clockIn') && (s.editedFields || []).includes('clockOut')
                      ? 'Both times edited'
                      : (s.editedFields || []).includes('clockIn')
                        ? 'Start edited'
                        : (s.editedFields || []).includes('clockOut')
                          ? 'End edited'
                          : 'Edited'
                  }}</span>
                </td>
                <td class="right">{{ s.workedHours ?? '—' }}</td>
                <td class="right">{{ s.directHours ?? '—' }}</td>
                <td class="right">{{ s.indirectHours ?? '—' }}</td>
                <td>
                  <div>
                    <span v-if="s.directClaimStatus">D: {{ s.directClaimStatus }}</span>
                    <span v-if="s.indirectClaimStatus"> · I: {{ s.indirectClaimStatus }}</span>
                    <span v-if="!s.directClaimStatus && !s.indirectClaimStatus" class="muted">Open</span>
                  </div>
                  <!-- Send-back note from payroll — show when any claim is deferred -->
                  <div
                    v-if="s.rejectionReason && eventTimeSessionDeferred(s)"
                    style="font-size:0.75rem;color:#92400e;background:#fef3c7;border-radius:4px;padding:3px 6px;margin-top:3px;max-width:220px;word-break:break-word;"
                  >
                    💬 <strong>Payroll note:</strong> {{ s.rejectionReason }}
                  </div>
                  <div
                    v-else-if="s.rejectionReason && eventTimeSessionRejected(s)"
                    style="font-size:0.75rem;color:#991b1b;background:#fee2e2;border-radius:4px;padding:3px 6px;margin-top:3px;max-width:220px;word-break:break-word;"
                  >
                    <strong>Rejected:</strong> {{ s.rejectionReason }}
                  </div>
                </td>
                <td class="right">
                  <button
                    v-if="eventTimeSessionEditable(s)"
                    type="button"
                    class="pay-hub__btn pay-hub__btn--ghost pay-hub__btn--sm"
                    @click="openEventTimeEdit(s)"
                  >
                    {{ eventTimeSessionDeferred(s) ? 'Adjust & resubmit' : 'Edit time' }}
                  </button>
                  <span v-else-if="eventTimeSessionRejected(s)" class="muted small">Rejected</span>
                  <span v-else class="muted small">Locked</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else-if="eventTimeSessions.length && hideRejectedEventTimes" class="muted" style="margin-top: 10px;">
          All visible event times are hidden. Uncheck “Hide rejected” to view rejected items.
        </div>
        <div v-else class="muted" style="margin-top: 10px;">No event time recorded yet.</div>
      </PayrollHubSection>
    </div>

  </PayrollHubPanel>

  <!-- Employee event-time edit modal -->
  <Teleport to="body">
    <div v-if="showEventTimeEditModal" class="modal-backdrop fundthred-modal-backdrop" @click.self="closeEventTimeEdit">
      <div class="modal fundthred-dialog" style="width: min(520px, 100%);">
        <p v-if="submitContext" class="hint"><strong>Submitting for {{ submitUser.firstName }} {{ submitUser.lastName }}</strong> · You are recorded as the submitter.</p>
      <div class="modal-header">
          <div>
            <div class="modal-title">Edit event time</div>
            <div class="hint" v-if="eventTimeEditTarget">{{ eventTimeEditTarget.eventTitle || 'Event' }}</div>
          </div>
          <button class="btn btn-secondary btn-sm" type="button" @click="closeEventTimeEdit">Close</button>
        </div>
        <div style="padding: 16px; display: flex; flex-direction: column; gap: 12px;">
          <!-- Deferred (sent back by payroll): show the payroll note prominently -->
          <div
            v-if="eventTimeEditTarget && eventTimeSessionDeferred(eventTimeEditTarget) && eventTimeEditTarget.rejectionReason"
            style="background:#fef3c7;border:1px solid #fcd34d;border-radius:6px;padding:10px 14px;font-size:0.875rem;color:#78350f;"
          >
            <strong>💬 Payroll sent this back:</strong> {{ eventTimeEditTarget.rejectionReason }}<br>
            <span style="font-size:0.8rem;color:#92400e;">Please correct the times below and save to resubmit.</span>
          </div>
          <!-- Auto clock-out warning: only show when not deferred and time was auto-filled -->
          <div
            v-else-if="eventTimeEditTarget && (eventTimeEditTarget.autoClockOut || eventTimeEditTarget.needsVerification)"
            class="warn-box"
          >
            Heads up: this time was filled in automatically when you clocked out. Any change you
            make here is recorded and reviewed by payroll, who can see the original times.
          </div>
          <!-- Show original values if they exist (first edit snapshot) -->
          <div
            v-if="eventTimeEditTarget?.originalValues"
            style="font-size:0.8rem;color:#64748b;background:#f8fafc;border-radius:4px;padding:6px 10px;"
          >
            <strong>Original times:</strong>
            In {{ eventTimeEditTarget.originalValues.clockInAt ? new Date(eventTimeEditTarget.originalValues.clockInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—' }}
            · Out {{ eventTimeEditTarget.originalValues.clockOutAt ? new Date(eventTimeEditTarget.originalValues.clockOutAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—' }}
          </div>
          <div v-if="eventTimeEditError" class="warn-box">{{ eventTimeEditError }}</div>
          <label class="field">
            <span>Clock in</span>
            <input v-model="eventTimeEditClockIn" class="input" type="datetime-local" :disabled="eventTimeEditSaving">
          </label>
          <label class="field">
            <span>Clock out</span>
            <input v-model="eventTimeEditClockOut" class="input" type="datetime-local" :disabled="eventTimeEditSaving">
          </label>
          <div v-if="eventTimeEditPreview" class="hint">
            Worked {{ eventTimeEditPreview.workedHours }} h · Direct {{ eventTimeEditPreview.directHours }} h (set by the event) · Indirect {{ eventTimeEditPreview.indirectHours }} h
          </div>
          <div class="actions" style="justify-content: flex-end; margin: 0;">
            <button class="btn btn-secondary" type="button" :disabled="eventTimeEditSaving" @click="closeEventTimeEdit">Cancel</button>
            <button class="btn btn-primary" type="button" :disabled="eventTimeEditSaving || !eventTimeEditPreview" @click="saveEventTimeEdit">
              {{ eventTimeEditSaving ? 'Saving…' : 'Save & resubmit' }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>

  <!-- Mileage submission modal (Teleport to body so it's always visible) -->
  <Teleport to="body">
    <div v-if="showMileageModal" class="modal-backdrop fundthred-modal-backdrop" @click.self="closeMileageModal">
    <div class="modal fundthred-dialog" style="width: min(720px, 100%);">
      <p v-if="submitContext" class="hint"><strong>Submitting for {{ submitUser.firstName }} {{ submitUser.lastName }}</strong> · You are recorded as the submitter.</p>
      <div class="modal-header">
        <div>
          <div class="modal-title">{{ mileageForm.claimType === 'school_travel' ? 'Submit Mileage' : 'Submit Mileage Claim' }}</div>
          <div class="hint">
            <template v-if="mileageForm.claimType === 'school_travel'">
              Your submission will be reviewed by payroll before it is added to a pay period.
            </template>
            <template v-else>
              Review and complete all details before submitting.
            </template>
          </div>
        </div>
        <button class="btn btn-secondary btn-sm" @click="closeMileageModal">Close</button>
      </div>

      <div v-if="submitMileageError" class="warn-box" style="margin-top: 10px;">{{ submitMileageError }}</div>

      <div class="hint" style="margin-top: 10px;">
        <template v-if="mileageForm.claimType === 'school_travel'">
          School Mileage (auto): eligible miles are calculated as (Home↔School RT − Home↔Office RT).
        </template>
        <template v-else>
          Other Mileage (manual): enter miles and include who approved the trip + what it was for.
        </template>
      </div>

      <div
        v-if="mileageForm.claimType !== 'school_travel' && (mileageSchools || []).length"
        class="card"
        style="margin-top: 10px; border-left: 4px solid var(--brand, #4f46e5);"
      >
        <div class="row" style="display: flex; justify-content: space-between; gap: 12px; align-items: center;">
          <div>
            <strong>Did you mean to submit In‑School Mileage?</strong>
            <div class="muted" style="margin-top: 4px;">
              If this was travel to your assigned school, use School Mileage so the eligible miles are calculated correctly.
            </div>
          </div>
          <button class="btn btn-secondary btn-sm" type="button" @click="switchToSchoolMileage">
            Go to School Mileage
          </button>
        </div>
      </div>

      <div v-if="mileageForm.claimType === 'school_travel'" class="card" style="margin-top: 10px;">
        <div class="section-header" style="margin: 0;">
          <h3 class="card-title" style="margin: 0;">Home address</h3>
          <div class="actions" style="margin: 0; justify-content: flex-end;">
            <button
              v-if="!editingHomeAddress"
              class="btn btn-secondary btn-sm"
              type="button"
              @click="editingHomeAddress = true"
            >
              {{ hasHomeAddress ? 'Update home address' : 'Enter home address' }}
            </button>
            <template v-else>
              <button
                class="btn btn-secondary btn-sm"
                type="button"
                @click="cancelHomeAddressEdit"
                :disabled="savingHomeAddress"
              >
                Cancel
              </button>
              <button class="btn btn-primary btn-sm" type="button" @click="saveHomeAddress" :disabled="savingHomeAddress">
                {{ savingHomeAddress ? 'Saving…' : 'Save' }}
              </button>
            </template>
          </div>
        </div>
        <div class="hint" style="margin-top: 6px;">
          Required for School Mileage auto-calculation.
        </div>

        <div v-if="!editingHomeAddress" style="margin-top: 10px;">
          <div v-if="hasHomeAddress" class="row">
            <strong>Using:</strong>
            {{ mileageForm.homeStreetAddress }}, {{ mileageForm.homeCity }}, {{ mileageForm.homeState }} {{ mileageForm.homePostalCode }}
          </div>
          <div v-else class="warn-box">
            No home address on file. Click <strong>Enter home address</strong> to save it.
          </div>
        </div>

        <div v-else>
        <div class="field-row" style="grid-template-columns: 1fr 1fr; margin-top: 10px;">
          <div class="field">
            <label>Street</label>
            <input v-model="mileageForm.homeStreetAddress" type="text" placeholder="123 Main St" />
          </div>
          <div class="field">
            <label>City</label>
            <input v-model="mileageForm.homeCity" type="text" placeholder="City" />
          </div>
        </div>
        <div class="field-row" style="grid-template-columns: 1fr 1fr; margin-top: 10px;">
          <div class="field">
            <label>State</label>
            <input v-model="mileageForm.homeState" type="text" placeholder="State" />
          </div>
          <div class="field">
            <label>Postal code</label>
            <input v-model="mileageForm.homePostalCode" type="text" placeholder="ZIP" />
          </div>
        </div>
        </div>
      </div>

      <div
        v-if="mileageForm.claimType === 'school_travel'"
        class="field-row"
        style="margin-top: 10px; grid-template-columns: 1fr 1fr;"
      >
        <div class="field">
          <label>Date of drive</label>
          <input v-model="mileageForm.driveDate" type="date" />
        </div>
        <div class="field">
          <label>Assigned school</label>
          <select v-model="mileageForm.schoolOrganizationId">
            <option :value="null" disabled>Select a school…</option>
            <option v-for="s in mileageSchools" :key="s.schoolOrganizationId" :value="s.schoolOrganizationId">
              {{ s.name }}
            </option>
          </select>
        </div>
      </div>

      <div v-if="mileageForm.claimType === 'school_travel'" class="field" style="margin-top:10px"><label>Trip details</label><select v-model="mileageForm.tripStructure"><option value="" disabled>Choose the trip type…</option><option value="single_school_round_trip">One round trip to this school</option><option value="multiple_stops">Multiple stops or more than one trip — payroll review</option></select></div>
      <div
        v-if="mileageForm.claimType === 'school_travel'"
        class="field-row"
        style="margin-top: 10px; grid-template-columns: 1fr 1fr;"
      >
        <div class="field">
          <label>Assigned building office</label>
          <select v-model="mileageForm.officeLocationId">
            <option :value="null" disabled>Select an assigned office…</option>
            <option v-for="o in mileageOfficeOptions" :key="o.id" :value="o.id">
              {{ o.name }}{{ o.isPrimary ? ' (Primary)' : '' }}{{ o.addressLine ? ` — ${o.addressLine}` : '' }}
            </option>
          </select>
          <div class="hint" style="margin-top: 6px;">
            {{ (mileageAssignedOffices || []).length
              ? 'Mileage mapping uses this assigned building address.'
              : 'No explicit building assignment found yet; office selection uses agency offices.' }}
          </div>
          <div v-if="selectedMileageOffice?.addressLine" class="muted" style="margin-top: 4px;">
            Using address: {{ selectedMileageOffice.addressLine }}
          </div>
        </div>
        <div class="field">
          <label>Tier (for rate)</label>
          <select v-model="mileageForm.tierLevel">
            <option :value="null">Unknown / Other</option>
            <option :value="1">Tier 1</option>
            <option :value="2">Tier 2</option>
            <option :value="3">Tier 3</option>
          </select>
        </div>
      </div>

      <div v-if="mileageForm.claimType === 'school_travel'" class="warn-box" style="margin-top: 10px;">
        Eligible miles will be calculated automatically when you submit (Home↔School RT − Home↔Office RT).
      </div>

      <div v-if="mileageForm.claimType !== 'school_travel'" class="mileage-other-form" style="margin-top: 10px;">
        <div class="field" style="margin-bottom: 12px;">
          <label>Date of drive *</label>
          <input v-model="mileageForm.driveDate" type="date" />
        </div>

        <div class="card" style="margin-bottom: 12px;">
          <h3 class="card-title" style="margin: 0 0 6px 0;">Approval details</h3>
          <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr;">
            <div class="field">
              <label>Approved by *</label>
              <input v-model="mileageForm.tripApprovedBy" type="text" placeholder="Name or email" />
            </div>
            <div class="field">
              <label>Was trip pre-approved? *</label>
              <select v-model="mileageForm.tripPreapproved">
                <option :value="null" disabled>Select…</option>
                <option :value="true">Yes</option>
                <option :value="false">No</option>
              </select>
            </div>
          </div>
          <div class="field" style="margin-top: 10px;">
            <label>Trip purpose *</label>
            <textarea v-model="mileageForm.tripPurpose" rows="3" placeholder="Describe the purpose of your trip, e.g., 'Client meeting at Foster Brook school'"></textarea>
          </div>
        </div>

        <div class="card" style="margin-bottom: 12px;">
          <h3 class="card-title" style="margin: 0 0 6px 0;">Route &amp; mileage</h3>
          <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr;">
            <div class="field">
              <label>Start location</label>
              <input v-model="mileageForm.startLocation" type="text" placeholder="Address or description…" />
            </div>
            <div class="field">
              <label>End location</label>
              <input v-model="mileageForm.endLocation" type="text" placeholder="Address or description…" />
            </div>
          </div>
          <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr; align-items: end;">
            <div class="field">
              <label>Miles traveled *</label>
              <input v-model="mileageForm.miles" type="number" min="0" step="0.01" placeholder="0" />
            </div>
            <div class="field">
              <label class="control" style="display: flex; gap: 10px; align-items: center; margin-top: 22px;">
                <input v-model="mileageForm.roundTrip" type="checkbox" />
                <span>Round trip</span>
              </label>
            </div>
          </div>
        </div>

        <div class="card" style="margin-bottom: 12px;">
          <h3 class="card-title" style="margin: 0 0 6px 0;">Additional information (optional)</h3>
          <div class="field" style="margin-top: 10px;">
            <label>Cost center / client / school</label>
            <input v-model="mileageForm.costCenter" type="text" placeholder="Select or search…" />
          </div>
          <div class="field" style="margin-top: 10px;">
            <label>Notes for payroll</label>
            <textarea v-model="mileageForm.notes" rows="2" placeholder="Add any context…"></textarea>
          </div>
          <div class="field" style="margin-top: 10px;">
            <label>Supporting document (optional)</label>
            <input type="file" accept=".pdf,image/*" @change="onMileageAttachmentChange" />
            <div v-if="mileageAttachmentFile" class="hint" style="margin-top: 4px;">
              {{ mileageAttachmentFile.name }}
              <button type="button" class="btn btn-secondary btn-sm" style="margin-left: 8px;" @click="clearMileageAttachment">Remove</button>
            </div>
          </div>
        </div>
      </div>

      <div
        v-if="mileageForm.claimType === 'school_travel' && schoolTravelManualMilesMode"
        class="card"
        style="margin-top: 10px;"
      >
        <h3 class="card-title" style="margin: 0 0 6px 0;">Manual miles (temporary fallback)</h3>
        <div class="hint">
          Auto-calculation is unavailable. Enter the <strong>eligible miles</strong> you want reimbursed.
          <span v-if="schoolTravelManualMilesReason" class="muted" style="display:block; margin-top: 6px;">
            Details: {{ schoolTravelManualMilesReason }}
          </span>
        </div>
        <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr;">
          <div class="field">
            <label>Eligible miles</label>
            <input v-model="mileageForm.miles" type="number" min="0" step="0.01" placeholder="0" />
          </div>
        </div>
      </div>

      <template v-if="mileageForm.claimType === 'school_travel'">
      <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr;">
        <div class="field">
          <label>Start location (optional)</label>
          <input v-model="mileageForm.startLocation" type="text" placeholder="Address or description…" />
        </div>
        <div class="field">
          <label>End location (optional)</label>
          <input v-model="mileageForm.endLocation" type="text" placeholder="Address or description…" />
        </div>
      </div>

      <div class="field" style="margin-top: 10px;">
        <label>Notes (optional)</label>
        <textarea v-model="mileageForm.notes" rows="3" placeholder="Add any context for payroll review…"></textarea>
      </div>
      </template>

      <label class="control" style="margin-top: 10px; display: flex; gap: 10px; align-items: center;">
        <input v-model="mileageForm.attestation" type="checkbox" />
        <span>I certify this mileage claim is accurate and has not been submitted elsewhere.</span>
      </label>

      <div v-if="mileageForm.claimType === 'school_travel'" class="hint" style="margin-top: 10px;">
        To be paid in the pay period that ends Friday, submit by Sunday 11:59 PM. After that, it will be considered for the next pay period.
        After the next pay period’s Sunday 11:59 PM deadline, you can’t submit it in-app.
        If you are requesting an extension or consideration of an extension to submit a past claim, please reach out directly to your administrative team.
      </div>
      <div v-else class="hint" style="margin-top: 10px;">
        To be paid in the pay period that ends Friday, submit by Sunday 11:59 PM. After that, it will be considered for the next pay period.
        If you submit more than 60 days after the drive date, you can’t submit it in-app.
        If you are requesting an extension or consideration of an extension to submit a past claim, please reach out directly to your administrative team.
      </div>

      <div class="actions" style="margin-top: 12px; justify-content: flex-end;">
        <button class="btn btn-primary" @click="submitMileage" :disabled="submittingMileage">
          {{ submittingMileage ? 'Submitting…' : 'Submit for approval' }}
        </button>
      </div>
    </div>
  </div>
  </Teleport>

  <!-- MedCancel submission modal (Teleport to body so it's visible when opened from hidden Submit-panel tab) -->
  <Teleport to="body">
  <div v-if="showMedcancelModal" class="modal-backdrop fundthred-modal-backdrop" @click.self="closeMedcancelModal">
    <div class="modal fundthred-dialog" style="width: min(720px, 100%);">
      <p v-if="submitContext" class="hint"><strong>Submitting for {{ submitUser.firstName }} {{ submitUser.lastName }}</strong> · You are recorded as the submitter.</p>
      <div class="modal-header">
        <div>
          <div class="modal-title">Submit Med Cancel</div>
          <div class="hint">Your submission will be reviewed by payroll before it is added to a pay period.</div>
        </div>
        <button class="btn btn-secondary btn-sm" @click="closeMedcancelModal">Close</button>
      </div>

      <div v-if="submitMedcancelError" class="warn-box" style="margin-top: 10px;">{{ submitMedcancelError }}</div>

      <div class="warn-box" style="margin-top: 10px;">
        <strong>Reminder:</strong> Med Cancel submissions may be denied if the reason is not aligned with the workplace handbook.
        Include why the client missed and what you did to attempt the session.
      </div>

      <div class="hint" style="margin-top: 10px;">
        To be paid in the pay period that ends Friday, submit by Sunday 11:59 PM. After that, it will be considered for the next pay period.
        If you submit more than 60 days after the reference date, you can’t submit it in-app.
        If you are requesting an extension or consideration of an extension to submit a past claim, please reach out directly to your administrative team.
      </div>

      <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr;">
        <div class="field">
          <label>Date</label>
          <input v-model="medcancelForm.claimDate" type="date" />
        </div>
        <div class="field">
          <label>Assigned school</label>
          <select v-model="medcancelForm.schoolOrganizationId">
            <option :value="null" disabled>Select a school…</option>
            <option v-for="s in mileageSchools" :key="s.schoolOrganizationId" :value="s.schoolOrganizationId">
              {{ s.name }}
            </option>
          </select>
        </div>
      </div>

      <div class="card" style="margin-top: 10px;">
        <h3 class="card-title" style="margin: 0 0 6px 0;">Missed services (one date)</h3>
        <div class="muted">Add one entry per missed encounter (90832, 90834, 90837). Each requires a note + certification.</div>

        <div class="hint" style="margin-top: 8px;">
          Estimated amount (if approved): <strong>{{ fmtMoney(medcancelEstimatedAmount) }}</strong>
        </div>

        <div v-for="(it, idx) in medcancelForm.items" :key="idx" class="card" style="margin-top: 10px;">
          <div class="field-row" style="grid-template-columns: 200px 1fr; align-items: end;">
            <div class="field">
              <label>Missed service code</label>
              <select v-model="it.missedServiceCode">
                <option value="90832">90832</option>
                <option value="90834">90834</option>
                <option value="90837">90837</option>
              </select>
            </div>
            <div class="field">
              <label>Note (required)</label>
              <textarea v-model="it.note" rows="2" placeholder="Why was the client missing? What did you do to attempt the session?"></textarea>
            </div>
          </div>
          <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr;">
            <div class="field">
              <label>Client initials (required)</label>
              <input v-model="it.clientInitials" type="text" placeholder="e.g., AB" />
            </div>
            <div class="field">
              <label>Session time (required)</label>
              <input v-model="it.sessionTime" type="time" />
            </div>
          </div>
          <label class="control" style="margin-top: 8px; display: flex; gap: 10px; align-items: center;">
            <input v-model="it.attestation" type="checkbox" />
            <span>I certify I attempted this session and it was missed.</span>
          </label>
          <div class="actions" style="margin-top: 8px; justify-content: flex-end;">
            <button class="btn btn-secondary btn-sm" type="button" @click="removeMedcancelItem(idx)" :disabled="submittingMedcancel">
              Remove
            </button>
          </div>
        </div>

        <div class="actions" style="margin-top: 10px; justify-content: flex-start;">
          <button class="btn btn-secondary btn-sm" type="button" @click="addMedcancelItem" :disabled="submittingMedcancel">
            + Add another missed service (same date)
          </button>
        </div>
      </div>

      <div class="actions" style="margin-top: 12px; justify-content: flex-end;">
        <button class="btn btn-primary" @click="submitMedcancel" :disabled="submittingMedcancel">
          {{ submittingMedcancel ? 'Submitting…' : 'Submit for approval' }}
        </button>
      </div>
    </div>
  </div>
  </Teleport>

  <!-- PTO modals (Teleport to body so visible when opened from hidden Submit-panel tab) -->
  <Teleport to="body">
  <div v-if="showSchoolSupportSubmit" class="modal-backdrop fundthred-modal-backdrop" @click.self="closeSchoolSupportSubmit">
    <div class="modal fundthred-dialog" role="dialog" aria-modal="true" aria-label="School Support Hours — Temporary">
      <button class="btn btn-secondary" type="button" @click="closeSchoolSupportSubmit">Close</button>
      <SchoolSupportSubmit :agency-id="agencyId" @submitted="refreshSchoolSupport" />
    </div>
  </div>
  <div v-if="showPtoChooser" class="modal-backdrop fundthred-modal-backdrop" @click.self="closePtoChooserModal">
    <div class="modal fundthred-dialog" style="width: min(720px, 100%);">
      <p v-if="submitContext" class="hint"><strong>Submitting for {{ submitUser.firstName }} {{ submitUser.lastName }}</strong> · You are recorded as the submitter.</p>
      <div class="modal-header">
        <div>
          <div class="modal-title">Request earned hours</div>
          <div class="hint">Choose Sick Leave, Training PTO or School Support Hours (if eligible).</div>
        </div>
        <button class="btn btn-secondary btn-sm" @click="closePtoChooserModal">Close</button>
      </div>

      <div v-if="submitPtoError" class="warn-box" style="margin-top: 10px;">{{ submitPtoError }}</div>

      <div class="table-wrap" style="margin-top: 10px;">
        <table class="table">
          <thead>
            <tr>
              <th>Bucket</th>
              <th class="right">Balance (hours)</th>
              <th class="right" v-if="ptoPendingSickHours + ptoPendingTrainingHours > 0">Available if pending approved</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Sick Leave</td>
              <td class="right">{{ fmtNum(ptoBalances.sickHours || 0) }}</td>
              <td class="right" v-if="ptoPendingSickHours + ptoPendingTrainingHours > 0">
                <span style="color: #c05600;">{{ fmtNum(Math.max(0, (ptoBalances.sickHours || 0) - ptoPendingSickHours)) }}</span>
                <span v-if="ptoPendingSickHours > 0" class="muted" style="font-size: 0.85em;"> ({{ fmtNum(ptoPendingSickHours) }} h pending)</span>
              </td>
            </tr>
            <tr>
              <td>Training PTO</td>
              <td class="right">{{ (ptoPolicy?.trainingPtoEnabled === true && ptoAccount?.training_pto_eligible) ? fmtNum(ptoBalances.trainingHours || 0) : '—' }}</td>
              <td class="right" v-if="ptoPendingSickHours + ptoPendingTrainingHours > 0">
                <template v-if="ptoPolicy?.trainingPtoEnabled === true && ptoAccount?.training_pto_eligible">
                  <span style="color: #c05600;">{{ fmtNum(Math.max(0, (ptoBalances.trainingHours || 0) - ptoPendingTrainingHours)) }}</span>
                  <span v-if="ptoPendingTrainingHours > 0" class="muted" style="font-size: 0.85em;"> ({{ fmtNum(ptoPendingTrainingHours) }} h pending)</span>
                </template>
                <template v-else>—</template>
              </td>
            </tr>
            <tr v-if="ptoPolicy?.schoolSupportEnabled && (ptoAccount?.school_support_eligible || ptoBalances.schoolSupportHours > 0)"><td>School Support Hours</td><td class="right">{{ fmtNum(ptoBalances.schoolSupportHours || 0) }} / 20 hours</td><td v-if="ptoPendingSickHours + ptoPendingTrainingHours > 0" class="right">{{ fmtNum(Math.max(0,(ptoBalances.schoolSupportHours || 0)-(ptoBalances.schoolSupportPendingHours || 0))) }}</td></tr>
          </tbody>
        </table>
      </div>

      <div class="hint" style="margin-top: 10px;">
        PTO over {{ fmtNum(ptoPolicy?.ptoConsecutiveUseLimitHours ?? 15) }} hours consecutively requires
        {{ fmtNum(ptoPolicy?.ptoConsecutiveUseNoticeDays ?? 30) }} days notice and management approval.
        Training PTO requires a description and proof of participation.
        <span v-if="ptoPolicy?.sharedLeaveAccrualEnabled && !ptoAccount?.training_adp_confirmed_at">People Operations must confirm your ADP opening balance before new training hours are added. Your existing balance remains available.</span>
      </div>

      <div class="actions" style="margin-top: 12px; justify-content: flex-end;">
        <button class="btn btn-secondary" type="button" @click="openPtoSick">Sick Leave Request</button>
        <button class="btn btn-secondary" type="button" @click="openPtoTraining" :disabled="ptoPolicy?.trainingPtoEnabled !== true || !ptoAccount?.training_pto_eligible">
          Training PTO Request
        </button>
        <button v-if="ptoPolicy?.schoolSupportEnabled && (ptoAccount?.school_support_eligible || ptoBalances.schoolSupportHours > 0)" class="btn btn-secondary" type="button" @click="openPtoSick('school_support')">School Support Hours — Temporary</button>
      </div>
    </div>
  </div>

  <!-- PTO: Sick Leave request modal -->
  <div v-if="showPtoSickModal" class="modal-backdrop fundthred-modal-backdrop" @click.self="closePtoSick">
    <div class="modal fundthred-dialog" style="width: min(720px, 100%);">
      <p v-if="submitContext" class="hint"><strong>Submitting for {{ submitUser.firstName }} {{ submitUser.lastName }}</strong> · You are recorded as the submitter.</p>
      <div class="modal-header">
        <div>
          <div class="modal-title">{{ ptoDateRequestType === 'school_support' ? 'School Support Hours — Temporary' : 'PTO Request — Sick Leave' }}</div>
          <div class="hint">Select the date and number of hours you want to use. Your balance is deducted only after payroll approves and applies the payment.</div>
        </div>
        <button class="btn btn-secondary btn-sm" @click="closePtoSick">Close</button>
      </div>

      <div v-if="submitPtoError" class="warn-box" style="margin-top: 10px;">{{ submitPtoError }}</div>

      <div v-if="ptoDateRequestType !== 'school_support'" class="hint" style="margin-top: 10px;">
        Policy reminders: PTO over {{ fmtNum(ptoPolicy?.ptoConsecutiveUseLimitHours ?? 15) }} hours consecutively requires
        {{ fmtNum(ptoPolicy?.ptoConsecutiveUseNoticeDays ?? 30) }} days notice and management approval.
      </div>

      <div class="hint" style="margin-top: 8px; padding: 8px 12px; background: #e8f5e9; border-left: 3px solid #43a047; border-radius: 4px; color: #1b5e20;">
        Requests can be submitted at any time, including for past dates. Pending requests are shown separately; your balance is deducted only when payroll approves and applies the payment. Payroll will process your request and may take 24–48 hours to approve. These hours cannot be applied to a pay period that has already been finalized, so if your request covers past dates, it will be applied to the next available period.
      </div>

      <div class="card" style="margin-top: 12px;">
        <div class="muted"><strong>Entries</strong></div>
        <div v-for="(it, idx) in (ptoSickForm.items || [])" :key="idx" class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr;">
          <div class="field">
            <label>Date</label>
            <input v-model="it.date" type="date" />
          </div>
          <div class="field">
            <label>Hours</label>
            <input v-model="it.hours" type="number" step="0.25" min="0" placeholder="0" />
          </div>
          <div class="actions" style="grid-column: 1 / -1; justify-content: flex-end; margin-top: 6px;">
            <button class="btn btn-secondary btn-sm" type="button" @click="removePtoItem(ptoSickForm, idx)" :disabled="(ptoSickForm.items || []).length <= 1 || submittingPtoRequest">
              Remove
            </button>
          </div>
        </div>
        <div class="actions" style="margin-top: 10px; justify-content: flex-start;">
          <button class="btn btn-secondary btn-sm" type="button" @click="addPtoItem(ptoSickForm)" :disabled="submittingPtoRequest">
            + Add date
          </button>
        </div>
      </div>

      <div class="field" style="margin-top: 10px;">
        <label>Notes (optional)</label>
        <textarea v-model="ptoSickForm.notes" rows="3" placeholder="Any context for payroll review…"></textarea>
      </div>

      <label class="control" style="margin-top: 10px; display: flex; gap: 10px; align-items: center;">
        <input v-model="ptoSickForm.attestation" type="checkbox" />
        <span>I certify this request is accurate and complies with the {{ ptoDateRequestType === 'school_support' ? 'School Support Hours' : 'PTO' }} policy.</span>
      </label>

      <div class="hint" style="margin-top: 10px;">
        To be paid in the pay period that ends Friday, submit by Sunday 11:59 PM. After that, it will be considered for the next pay period.
      </div>

      <div class="actions" style="margin-top: 12px; justify-content: flex-end;">
        <button class="btn btn-primary" @click="submitPtoSick" :disabled="submittingPtoRequest">
          {{ submittingPtoRequest ? 'Submitting…' : ptoDateRequestType === 'school_support' ? 'Submit School Support Hours' : 'Submit for approval' }}
        </button>
      </div>
    </div>
  </div>

  <!-- PTO: Training PTO request modal -->
  <div v-if="showPtoTrainingModal" class="modal-backdrop fundthred-modal-backdrop" @click.self="closePtoTraining">
    <div class="modal fundthred-dialog" style="width: min(720px, 100%);">
      <p v-if="submitContext" class="hint"><strong>Submitting for {{ submitUser.firstName }} {{ submitUser.lastName }}</strong> · You are recorded as the submitter.</p>
      <div class="modal-header">
        <div>
          <div class="modal-title">PTO Request — Training PTO</div>
          <div class="hint">Training PTO requires a description and proof of participation.</div>
        </div>
        <button class="btn btn-secondary btn-sm" @click="closePtoTraining">Close</button>
      </div>

      <div v-if="submitPtoError" class="warn-box" style="margin-top: 10px;">{{ submitPtoError }}</div>

      <div class="hint" style="margin-top: 8px; padding: 8px 12px; background: #e8f5e9; border-left: 3px solid #43a047; border-radius: 4px; color: #1b5e20;">
        Training PTO is paid at your sick-leave rate. Upload your signup, receipt or proof of participation and enter the cost. Payroll reviews the documentation before approval. Your balance changes only when approved hours are applied to payroll. Unused training hours carry forward; accrual pauses at 20 hours.
      </div>

      <div class="card" style="margin-top: 12px;">
        <div class="muted"><strong>Entries</strong></div>
        <div v-for="(it, idx) in (ptoTrainingForm.items || [])" :key="idx" class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr;">
          <div class="field">
            <label>Date</label>
            <input v-model="it.date" type="date" />
          </div>
          <div class="field">
            <label>Hours</label>
            <input v-model="it.hours" type="number" step="0.25" min="0" placeholder="0" />
          </div>
          <div class="actions" style="grid-column: 1 / -1; justify-content: flex-end; margin-top: 6px;">
            <button class="btn btn-secondary btn-sm" type="button" @click="removePtoItem(ptoTrainingForm, idx)" :disabled="(ptoTrainingForm.items || []).length <= 1 || submittingPtoRequest">
              Remove
            </button>
          </div>
        </div>
        <div class="actions" style="margin-top: 10px; justify-content: flex-start;">
          <button class="btn btn-secondary btn-sm" type="button" @click="addPtoItem(ptoTrainingForm)" :disabled="submittingPtoRequest">
            + Add date
          </button>
        </div>
      </div>

      <div class="field" style="margin-top: 10px;">
        <label>Training cost ($)</label>
        <input v-model="ptoTrainingForm.cost" type="number" min="0" step="0.01" placeholder="0.00" />
        <p class="hint">Training PTO pays for approved time. Any separate expense reimbursement requires its own approval.</p>
        <label>Description (required)</label>
        <textarea v-model="ptoTrainingForm.description" rows="3" placeholder="Brief description of the training…"></textarea>
      </div>

      <div class="field" style="margin-top: 10px;">
        <label>Proof of participation {{ editingPtoExistingProofPath ? '(optional — existing proof on file)' : '(required)' }}</label>
        <input type="file" accept="application/pdf,image/png,image/jpeg,image/jpg,image/gif,image/webp" @change="onPtoProofPick" />
        <div class="hint" v-if="ptoTrainingForm.proofName">New file selected: <strong>{{ ptoTrainingForm.proofName }}</strong></div>
        <div class="hint" v-else-if="editingPtoExistingProofPath" style="color: #2e7d32;">
          Existing proof on file will be kept. Upload a new file above only if you need to replace it.
        </div>
      </div>

      <div class="field" style="margin-top: 10px;">
        <label>Notes (optional)</label>
        <textarea v-model="ptoTrainingForm.notes" rows="3" placeholder="Any additional context…"></textarea>
      </div>

      <label class="control" style="margin-top: 10px; display: flex; gap: 10px; align-items: center;">
        <input v-model="ptoTrainingForm.attestation" type="checkbox" />
        <span>I certify this request is accurate and I have provided required documentation.</span>
      </label>

      <div class="hint" style="margin-top: 10px;">
        To be paid in the pay period that ends Friday, submit by Sunday 11:59 PM. After that, it will be considered for the next pay period.
      </div>

      <div class="actions" style="margin-top: 12px; justify-content: flex-end;">
        <button class="btn btn-primary" @click="submitPtoTraining" :disabled="submittingPtoRequest">
          {{ submittingPtoRequest ? 'Submitting…' : 'Submit for approval' }}
        </button>
      </div>
    </div>
  </div>
  </Teleport>

  <!-- Reimbursement submission modal (Teleport to body so it's visible when opened from hidden Submit-panel tab) -->
  <Teleport to="body">
  <div v-if="showReimbursementModal" class="modal-backdrop fundthred-modal-backdrop" @click.self="closeReimbursementModal">
    <div class="modal fundthred-dialog" style="width: min(720px, 100%);">
      <p v-if="submitContext" class="hint"><strong>Submitting for {{ submitUser.firstName }} {{ submitUser.lastName }}</strong> · You are recorded as the submitter.</p>
      <div class="modal-header">
        <div>
          <div class="modal-title">{{ editingReimbursementClaimId ? 'Edit + Resubmit Reimbursement' : 'Submit Reimbursement' }}</div>
          <div class="hint">Upload a receipt and submit for payroll approval.</div>
        </div>
        <button class="btn btn-secondary btn-sm" @click="closeReimbursementModal">Close</button>
      </div>

      <div v-if="submitReimbursementError" class="warn-box" style="margin-top: 10px;">{{ submitReimbursementError }}</div>

      <div class="reimb-section" style="margin-top: 12px;">
        <h3 class="card-title" style="margin: 0 0 8px 0;">1. Basic expense details</h3>
        <div class="field-row" style="grid-template-columns: 1fr 1fr 1fr;">
          <div class="field">
            <label>Expense date *</label>
            <input v-model="reimbursementForm.expenseDate" type="date" />
          </div>
          <div class="field">
            <label>Amount *</label>
            <input v-model="reimbursementForm.amount" type="number" step="0.01" min="0" placeholder="0.00" />
          </div>
          <div class="field">
            <label>Vendor *</label>
            <input v-model="reimbursementForm.vendor" type="text" placeholder="Vendor name" />
          </div>
        </div>
        <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr;">
          <div class="field">
            <label>Payment method *</label>
            <select v-model="reimbursementForm.paymentMethod">
              <option :value="null" disabled>Select…</option>
              <option value="personal_card">Personal card</option>
              <option value="cash">Cash</option>
              <option value="check">Check</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div class="field">
            <label>Project / school / client initials (optional)</label>
            <input v-model="reimbursementForm.projectRef" type="text" placeholder="Initials" />
          </div>
        </div>
      </div>

      <div class="reimb-section" style="margin-top: 14px;">
        <h3 class="card-title" style="margin: 0 0 8px 0;">2. Expense purpose &amp; notes</h3>
        <div class="field">
          <label>Expense reason *</label>
          <input v-model="reimbursementForm.reason" type="text" placeholder="What is this for?" />
        </div>
        <div class="field" style="margin-top: 10px;">
          <label>Notes for payroll review *</label>
          <textarea v-model="reimbursementForm.notes" rows="3" placeholder="Add detailed notes or context…"></textarea>
        </div>
      </div>

      <div class="reimb-section card" style="margin-top: 14px;">
        <h3 class="card-title" style="margin: 0 0 6px 0;">3. Budget allocation (optional)</h3>
        <div class="hint">If you split the amount across categories, the split total must match the amount.</div>
        <div
          v-for="(s, idx) in (reimbursementForm.splits || [])"
          :key="idx"
          class="field-row"
          style="margin-top: 10px; grid-template-columns: 1fr 180px;"
        >
          <div class="field">
            <label>Category</label>
            <input v-model="s.category" type="text" placeholder="e.g., Supplies" />
          </div>
          <div class="field">
            <label>Amount</label>
            <input v-model="s.amount" type="number" step="0.01" min="0" placeholder="0.00" />
          </div>
          <div class="actions" style="grid-column: 1 / -1; justify-content: flex-end; margin-top: 6px;">
            <button class="btn btn-secondary btn-sm" type="button" @click="(reimbursementForm.splits || []).splice(idx, 1)" :disabled="(reimbursementForm.splits || []).length <= 1 || submittingReimbursement">
              Remove
            </button>
          </div>
        </div>
        <div class="actions" style="margin-top: 10px; justify-content: flex-start;">
          <button class="btn btn-secondary btn-sm" type="button" @click="(reimbursementForm.splits || []).push({ category: '', amount: '' })" :disabled="submittingReimbursement">
            + Add split
          </button>
        </div>
      </div>

      <div class="reimb-section" style="margin-top: 14px;">
        <h3 class="card-title" style="margin: 0 0 8px 0;">4. Approval details</h3>
        <div class="field-row" style="grid-template-columns: 1fr 1fr;">
          <div class="field">
            <label>Was it pre-approved? *</label>
            <select v-model="reimbursementForm.purchasePreapproved">
              <option :value="null" disabled>Select…</option>
              <option :value="true">Yes</option>
              <option :value="false">No</option>
            </select>
          </div>
          <div class="field">
            <label>Supervisor / approver *</label>
            <input v-model="reimbursementForm.purchaseApprovedBy" type="text" placeholder="Name or email…" />
            <div class="hint">Enter the person who authorized this purchase before it was made.</div>
          </div>
        </div>
      </div>

      <div class="reimb-section" style="margin-top: 14px;">
        <h3 class="card-title" style="margin: 0 0 8px 0;">5. Documentation</h3>
        <div class="field">
          <label>Receipt {{ editingReimbursementClaimId ? '(optional if unchanged)' : '*' }}</label>
          <div v-if="editingReimbursementClaimId && editingReimbursementExistingReceiptPath" class="hint" style="margin-bottom: 6px;">
            Current receipt:
            <a :href="receiptUrl({ receipt_file_path: editingReimbursementExistingReceiptPath })" target="_blank" rel="noopener noreferrer">View</a>
          </div>
          <input type="file" accept="application/pdf,image/png,image/jpeg,image/jpg,image/gif,image/webp" @change="onReceiptPick" />
          <div class="hint" v-if="reimbursementForm.receiptName">Selected: <strong>{{ reimbursementForm.receiptName }}</strong></div>
        </div>
      </div>

      <div class="reimb-section" style="margin-top: 14px;">
        <h3 class="card-title" style="margin: 0 0 8px 0;">6. Certification &amp; submission</h3>
        <label class="control" style="display: flex; gap: 10px; align-items: center;">
          <input v-model="reimbursementForm.attestation" type="checkbox" />
          <span>I certify this reimbursement is accurate and I have not submitted it elsewhere.</span>
        </label>
        <div class="hint" style="margin-top: 10px;">
          To be paid in the current pay period (ending Friday), submit by Sunday 11:59 PM. Submissions after this will be processed in the next pay period.
          Background check and other reimbursements are not limited to 60 days from the expense date.
        </div>
      </div>

      <div class="actions" style="margin-top: 12px; justify-content: flex-end;">
        <button class="btn btn-primary" @click="submitReimbursement" :disabled="submittingReimbursement">
          {{ submittingReimbursement ? 'Submitting…' : (editingReimbursementClaimId ? 'Resubmit for approval' : 'Submit for approval') }}
        </button>
      </div>
    </div>
  </div>
  </Teleport>

  <!-- Company card expense submission modal (Teleport to body so it's visible when opened from Submit panel) -->
  <Teleport to="body">
  <div v-if="showCompanyCardExpenseModal" class="modal-backdrop fundthred-modal-backdrop" @click.self="closeCompanyCardExpenseModal">
    <div class="modal fundthred-dialog" style="width: min(720px, 100%);">
      <p v-if="submitContext" class="hint"><strong>Submitting for {{ submitUser.firstName }} {{ submitUser.lastName }}</strong> · You are recorded as the submitter.</p>
      <div class="modal-header">
        <div>
          <div class="modal-title">{{ editingCompanyCardExpenseId ? 'Edit + Resubmit Expense (Company Card)' : 'Submit Expense (Company Card)' }}</div>
          <div class="hint">Submit a company card purchase for tracking/review.</div>
        </div>
        <button class="btn btn-secondary btn-sm" @click="closeCompanyCardExpenseModal">Close</button>
      </div>

      <div v-if="submitCompanyCardExpenseError" class="warn-box" style="margin-top: 10px;">{{ submitCompanyCardExpenseError }}</div>

      <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr;">
        <div class="field">
          <label>Expense date</label>
          <input v-model="companyCardExpenseForm.expenseDate" type="date" />
        </div>
        <div class="field">
          <label>Amount</label>
          <input v-model="companyCardExpenseForm.amount" type="number" step="0.01" min="0" placeholder="0.00" />
        </div>
      </div>

      <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr;">
        <div class="field">
          <label>Payment method</label>
          <input :value="'Company card'" type="text" disabled />
        </div>
        <div class="field">
          <label>Project / school / client initials (optional)</label>
          <input v-model="companyCardExpenseForm.projectRef" type="text" placeholder="Optional" />
        </div>
      </div>

      <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr;">
        <div class="field">
          <label>Supervisor / approver (required)</label>
          <input v-model="companyCardExpenseForm.supervisorName" type="text" placeholder="Name (or name + email)" />
        </div>
        <div class="field">
          <label>Reason / purpose (required)</label>
          <input v-model="companyCardExpenseForm.purpose" type="text" placeholder="What was this for?" />
        </div>
      </div>

      <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr;">
        <div class="field">
          <label>Vendor (optional)</label>
          <input v-model="companyCardExpenseForm.vendor" type="text" placeholder="Vendor" />
        </div>
        <div class="field">
          <label>&nbsp;</label>
          <div class="hint">Tip: use project/client initials so payroll can allocate correctly.</div>
        </div>
      </div>

      <div class="card" style="margin-top: 10px;">
        <h3 class="card-title" style="margin: 0 0 6px 0;">Category split (optional)</h3>
        <div class="hint">If you split the amount across categories, the split total must match the amount.</div>
        <div
          v-for="(s, idx) in (companyCardExpenseForm.splits || [])"
          :key="idx"
          class="field-row"
          style="margin-top: 10px; grid-template-columns: 1fr 180px;"
        >
          <div class="field">
            <label>Category</label>
            <input v-model="s.category" type="text" placeholder="e.g., Training" />
          </div>
          <div class="field">
            <label>Amount</label>
            <input v-model="s.amount" type="number" step="0.01" min="0" placeholder="0.00" />
          </div>
          <div class="actions" style="grid-column: 1 / -1; justify-content: flex-end; margin-top: 6px;">
            <button class="btn btn-secondary btn-sm" type="button" @click="(companyCardExpenseForm.splits || []).splice(idx, 1)" :disabled="(companyCardExpenseForm.splits || []).length <= 1 || submittingCompanyCardExpense">
              Remove
            </button>
          </div>
        </div>
        <div class="actions" style="margin-top: 10px; justify-content: flex-start;">
          <button class="btn btn-secondary btn-sm" type="button" @click="(companyCardExpenseForm.splits || []).push({ category: '', amount: '' })" :disabled="submittingCompanyCardExpense">
            + Add split
          </button>
        </div>
      </div>

      <div class="field" style="margin-top: 10px;">
        <label>Notes (required)</label>
        <textarea v-model="companyCardExpenseForm.notes" rows="3" placeholder="Describe the purchase and business purpose…"></textarea>
      </div>

      <div class="field" style="margin-top: 10px;">
        <label>Receipt {{ editingCompanyCardExpenseId ? '(optional if unchanged)' : '(required)' }}</label>
        <div v-if="editingCompanyCardExpenseId && editingCompanyCardExistingReceiptPath" class="hint" style="margin-bottom: 6px;">
          Current receipt:
          <a :href="receiptUrl({ receipt_file_path: editingCompanyCardExistingReceiptPath })" target="_blank" rel="noopener noreferrer">View</a>
        </div>
        <input type="file" accept="application/pdf,image/png,image/jpeg,image/jpg,image/gif,image/webp" @change="onCompanyCardReceiptPick" />
        <div class="hint" v-if="companyCardExpenseForm.receiptName">Selected: <strong>{{ companyCardExpenseForm.receiptName }}</strong></div>
      </div>

      <label class="control" style="margin-top: 10px; display: flex; gap: 10px; align-items: center;">
        <input v-model="companyCardExpenseForm.attestation" type="checkbox" />
        <span>I certify this purchase was for business use and the details above are accurate.</span>
      </label>

      <div class="hint" style="margin-top: 10px;">
        To be paid in the pay period that ends Friday, submit by Sunday 11:59 PM. After that, it will be considered for the next pay period.
        If you submit more than 60 days after the expense date, you can’t submit it in-app.
        If you are requesting an extension or consideration of an extension to submit a past claim, please reach out directly to your administrative team.
      </div>

      <div class="actions" style="margin-top: 12px; justify-content: flex-end;">
        <button class="btn btn-primary" @click="submitCompanyCardExpense" :disabled="submittingCompanyCardExpense">
          {{ submittingCompanyCardExpense ? 'Submitting…' : (editingCompanyCardExpenseId ? 'Resubmit for review' : 'Submit for review') }}
        </button>
      </div>
    </div>
  </div>
  </Teleport>

  <!-- Time Claim modals (Teleport to body so visible when opened from Submit panel) -->
  <Teleport to="body">
  <div v-if="showTimeMeetingModal" class="modal-backdrop fundthred-modal-backdrop" @click.self="closeTimeMeetingModal">
    <div class="modal fundthred-dialog" style="width: min(720px, 100%);">
      <p v-if="submitContext" class="hint"><strong>Submitting for {{ submitUser.firstName }} {{ submitUser.lastName }}</strong> · You are recorded as the submitter.</p>
      <div class="modal-header">
        <div>
          <div class="modal-title">Time Claim — Meeting / Training / Outreach</div>
          <div class="hint">Log attendance for meeting, training, or outreach.</div>
        </div>
        <button class="btn btn-secondary btn-sm" @click="closeTimeMeetingModal">Close</button>
      </div>

      <div v-if="submitTimeClaimError" class="warn-box" style="margin-top: 10px;">{{ submitTimeClaimError }}</div>

      <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr;">
        <div class="field">
          <label>Date</label>
          <input v-model="timeMeetingForm.claimDate" type="date" />
        </div>
        <div class="field">
          <label>Meeting type</label>
          <select v-model="timeMeetingForm.meetingType">
            <option>Admin Update Meeting</option>
            <option>Admin Meeting</option>
            <option>Town Hall</option>
            <option>Huddle</option>
            <option>Leadership Circle Meeting</option>
            <option>Training</option>
            <option>Outreach</option>
            <option>Evaluation</option>
            <option>Mentor/CPA Individual Meeting</option>
            <option>Not listed</option>
          </select>
        </div>
      </div>

      <div class="field" v-if="timeMeetingForm.meetingType === 'Mentor/CPA Individual Meeting'" style="margin-top: 10px;">
        <label>Meeting with</label>
        <select v-model="timeMeetingForm.mentorRole">
          <option value="intern_mentor">Intern Mentor</option>
          <option value="clinical_practice_assistant">Clinical Practice Assistant (CPA)</option>
        </select>
      </div>

      <div class="field" v-if="timeMeetingForm.meetingType === 'Not listed'" style="margin-top: 10px;">
        <label>Other meeting not listed</label>
        <input v-model="timeMeetingForm.otherMeeting" type="text" placeholder="Describe the meeting" />
      </div>

      <div v-if="timeMeetingForm.meetingType === 'Outreach'" class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr;">
        <div class="field">
          <label>Approved by</label>
          <input v-model="timeMeetingForm.approvedBy" type="text" placeholder="Name or email" />
        </div>
        <div class="field">
          <label>Locations visited</label>
          <textarea v-model="timeMeetingForm.outreachLocations" rows="2" placeholder="List each outreach location visited"></textarea>
        </div>
      </div>

      <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr 1fr;">
        <div class="field">
          <label>Start time</label>
          <input v-model="timeMeetingForm.startTime" type="time" />
        </div>
        <div class="field">
          <label>End time</label>
          <input v-model="timeMeetingForm.endTime" type="time" />
        </div>
        <div class="field">
          <label>Total minutes</label>
          <input v-model="timeMeetingForm.totalMinutes" type="number" step="1" min="0" placeholder="0" />
        </div>
      </div>

      <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr;">
        <div class="field">
          <label>Platform</label>
          <select v-model="timeMeetingForm.platform">
            <option>Google Meet</option>
            <option>In-Person</option>
            <option>Other</option>
          </select>
        </div>
        <div class="field">
          <label>&nbsp;</label>
          <div class="hint">Tip: enter Total Minutes directly if you don’t want to track start/end times.</div>
        </div>
      </div>

      <div class="field" style="margin-top: 10px;">
        <label>Event summary</label>
        <textarea v-model="timeMeetingForm.summary" rows="3" placeholder="Include purpose…"></textarea>
      </div>

      <label class="control" style="margin-top: 10px; display: flex; gap: 10px; align-items: center;">
        <input v-model="timeMeetingForm.attestation" type="checkbox" />
        <span>I certify that the information is accurate, complete, and in compliance with the workplace handbook.</span>
      </label>

      <div class="hint" style="margin-top: 10px;">
        To be paid in the pay period that ends Friday, submit by Sunday 11:59 PM. After that, it will be considered for the next pay period.
        If you submit more than 60 days after the date of service, you can’t submit it in-app.
        If you are requesting an extension or consideration of an extension to submit a past claim, please reach out directly to your administrative team.
      </div>

      <div class="actions" style="margin-top: 12px; justify-content: flex-end;">
        <button
          class="btn btn-primary"
          @click="submitTimeMeeting"
          :disabled="submittingTimeClaim"
        >
          {{ submittingTimeClaim ? 'Submitting…' : 'Submit for approval' }}
        </button>
      </div>
    </div>
  </div>
  <div v-if="showTimeExcessModal" class="modal-backdrop fundthred-modal-backdrop" @click.self="closeTimeExcessModal">
    <div class="modal fundthred-dialog" style="width: min(800px, 100%);">
      <p v-if="submitContext" class="hint"><strong>Submitting for {{ submitUser.firstName }} {{ submitUser.lastName }}</strong> · You are recorded as the submitter.</p>
      <div class="modal-header">
        <div>
          <div class="modal-title">Time Claim — Excess Time</div>
          <div class="hint">Per pay period: select code, enter units, see expected totals, enter your actual direct/indirect. Excess is paid at your rates.</div>
        </div>
        <button class="btn btn-secondary btn-sm" @click="closeTimeExcessModal">Close</button>
      </div>

      <div v-if="submitTimeClaimError" class="warn-box" style="margin-top: 10px;">{{ submitTimeClaimError }}</div>

      <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr;">
        <div class="field">
          <label>Pay period end date</label>
          <input v-model="timeExcessForm.claimDate" type="date" />
        </div>
      </div>

      <div class="card" style="margin-top: 12px;">
        <div v-if="excessRulesLoading" class="muted">Loading rules…</div>
        <div v-else-if="!excessRules.length" class="muted">
          No excess compensation rules configured. Ask your admin to add service codes in Payroll Settings → Excess Time Rules.
        </div>
        <template v-else>
          <div class="field-row" style="grid-template-columns: 1fr 1fr; gap: 10px;">
            <div class="field">
              <label>CPT Code</label>
              <select v-model="timeExcessForm.serviceCode">
                <option value="">Select…</option>
                <option v-for="r in excessRules" :key="r.service_code" :value="r.service_code">{{ r.service_code }}</option>
              </select>
            </div>
            <div class="field">
              <label>Units (this pay period)</label>
              <input v-model.number="timeExcessForm.units" type="number" min="1" step="1" placeholder="1" />
            </div>
          </div>
          <div v-if="timeExcessForm.serviceCode && excessRuleByCode[timeExcessForm.serviceCode]" class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr; gap: 10px;">
            <div class="field">
              <label>Expected direct (mins)</label>
              <div class="readonly-value">{{ excessExpectedDirect }} mins</div>
            </div>
            <div class="field">
              <label>Expected indirect (mins)</label>
              <div class="readonly-value">{{ excessExpectedIndirect }} mins</div>
            </div>
          </div>
          <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr; gap: 10px;">
            <div class="field">
              <label>Actual direct (mins)</label>
              <input v-model.number="timeExcessForm.actualDirectMinutes" type="number" min="0" step="1" placeholder="0" />
            </div>
            <div class="field">
              <label>Actual indirect (mins)</label>
              <input v-model.number="timeExcessForm.actualIndirectMinutes" type="number" min="0" step="1" placeholder="0" />
            </div>
          </div>
          <div v-if="excessComputedDirect > 0 || excessComputedIndirect > 0" class="hint" style="margin-top: 8px;">
            Excess: {{ excessComputedDirect }} direct mins, {{ excessComputedIndirect }} indirect mins (will be paid at your rates)
          </div>
        </template>
      </div>

      <div class="field" style="margin-top: 10px;">
        <label>Reason for extended time (optional)</label>
        <textarea v-model="timeExcessForm.reason" rows="2" placeholder="e.g., Documentation, care coordination…"></textarea>
      </div>

      <label class="control" style="margin-top: 10px; display: flex; gap: 10px; align-items: center;">
        <input v-model="timeExcessForm.attestation" type="checkbox" />
        <span>I certify the information is accurate and complete.</span>
      </label>

      <div class="hint" style="margin-top: 10px;">
        To be paid in the pay period that ends Friday, submit by Sunday 11:59 PM. After that, it will be considered for the next pay period.
        If you submit more than 60 days after the date of service, you can’t submit it in-app.
        If you are requesting an extension or consideration of an extension to submit a past claim, please reach out directly to your administrative team.
      </div>

      <div class="actions" style="margin-top: 12px; justify-content: flex-end;">
        <button
          class="btn btn-primary"
          @click="submitTimeExcess"
          :disabled="submittingTimeClaim || !hasValidExcessItems || !timeExcessForm.attestation"
        >
          {{ submittingTimeClaim ? 'Submitting…' : 'Submit for approval' }}
        </button>
      </div>
    </div>
  </div>
  <div v-if="showTimeCorrectionModal" class="modal-backdrop fundthred-modal-backdrop" @click.self="closeTimeCorrectionModal">
    <div class="modal fundthred-dialog" style="width: min(720px, 100%);">
      <p v-if="submitContext" class="hint"><strong>Submitting for {{ submitUser.firstName }} {{ submitUser.lastName }}</strong> · You are recorded as the submitter.</p>
      <div class="modal-header">
        <div>
          <div class="modal-title">Time Claim — Service Correction</div>
          <div class="hint">Module 3C: Submit a service correction request.</div>
        </div>
        <button class="btn btn-secondary btn-sm" @click="closeTimeCorrectionModal">Close</button>
      </div>

      <div v-if="submitTimeClaimError" class="warn-box" style="margin-top: 10px;">{{ submitTimeClaimError }}</div>

      <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr;">
        <div class="field">
          <label>Date of service</label>
          <input v-model="timeCorrectionForm.claimDate" type="date" />
        </div>
        <div class="field">
          <label>Client initials</label>
          <input v-model="timeCorrectionForm.clientInitials" type="text" placeholder="First 3 of first/last name" />
        </div>
      </div>

      <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr;">
        <div class="field">
          <label>Original service submitted</label>
          <input v-model="timeCorrectionForm.originalService" type="text" placeholder="e.g., 90837" />
        </div>
        <div class="field">
          <label>Corrected service</label>
          <input v-model="timeCorrectionForm.correctedService" type="text" placeholder="e.g., 90834" />
        </div>
      </div>

      <div class="field" style="margin-top: 10px;">
        <label>Duration for corrected service</label>
        <input v-model="timeCorrectionForm.duration" type="text" placeholder="e.g., 53 minutes" />
      </div>

      <div class="field" style="margin-top: 10px;">
        <label>Reason for correction</label>
        <textarea v-model="timeCorrectionForm.reason" rows="3"></textarea>
      </div>

      <label class="control" style="margin-top: 10px; display: flex; gap: 10px; align-items: center;">
        <input v-model="timeCorrectionForm.attestation" type="checkbox" />
        <span>I certify the information is accurate and complete.</span>
      </label>

      <div class="hint" style="margin-top: 10px;">
        To be paid in the pay period that ends Friday, submit by Sunday 11:59 PM. After that, it will be considered for the next pay period.
        If you submit more than 60 days after the date of service, you can’t submit it in-app.
        If you are requesting an extension or consideration of an extension to submit a past claim, please reach out directly to your administrative team.
      </div>

      <div class="actions" style="margin-top: 12px; justify-content: flex-end;">
        <button
          class="btn btn-primary"
          @click="submitTimeCorrection"
          :disabled="submittingTimeClaim"
        >
          {{ submittingTimeClaim ? 'Submitting…' : 'Submit for approval' }}
        </button>
      </div>
    </div>
  </div>
  <div v-if="showTimeOvertimeModal" class="modal-backdrop fundthred-modal-backdrop" @click.self="closeTimeOvertimeModal">
    <div class="modal fundthred-dialog" style="width: min(720px, 100%);">
      <p v-if="submitContext" class="hint"><strong>Submitting for {{ submitUser.firstName }} {{ submitUser.lastName }}</strong> · You are recorded as the submitter.</p>
      <div class="modal-header">
        <div>
          <div class="modal-title">Time Claim — Overtime Evaluation</div>
          <div class="hint">Module 3D: Overtime evaluation.</div>
        </div>
        <button class="btn btn-secondary btn-sm" @click="closeTimeOvertimeModal">Close</button>
      </div>

      <div v-if="submitTimeClaimError" class="warn-box" style="margin-top: 10px;">{{ submitTimeClaimError }}</div>

      <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr;">
        <div class="field">
          <label>Reference date</label>
          <input v-model="timeOvertimeForm.claimDate" type="date" />
        </div>
        <div class="field">
          <label>Estimated total work hours this workweek</label>
          <input v-model="timeOvertimeForm.estimatedWorkweekHours" type="number" step="0.1" min="0" placeholder="0" />
        </div>
      </div>

      <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr;">
        <div class="field">
          <label>Did you work over 12 hours in a day?</label>
          <select v-model="timeOvertimeForm.workedOver12Hours">
            <option :value="true">Yes</option>
            <option :value="false">No</option>
          </select>
        </div>
        <div v-if="overtimeTherapyNotesAttestationEnabled" class="field">
          <label>All direct service recorded in Therapy Notes?</label>
          <select v-model="timeOvertimeForm.allDirectServiceRecorded">
            <option :value="true">Yes</option>
            <option :value="false">No</option>
          </select>
        </div>
      </div>

      <div class="field" style="margin-top: 10px;">
        <label>Hours worked each day (workweek containing reference date)</label>
        <div class="hint" style="margin-bottom: 8px;">Enter hours for Mon–Sun. Overtime = over 12 hrs/day or over 40 hrs/week.</div>
        <div class="overtime-days-grid">
          <div v-for="d in overtimeDayLabels" :key="d.key" class="overtime-day-cell">
            <label class="overtime-day-label">{{ d.label }}</label>
            <input v-model.number="timeOvertimeForm.daysHours[d.key]" type="number" step="0.25" min="0" max="24" placeholder="0" />
          </div>
        </div>
        <div class="hint" style="margin-top: 6px;">Week total: <strong>{{ overtimeWeekTotal }} hrs</strong></div>
      </div>

      <div class="field-row" style="margin-top: 10px; grid-template-columns: 1fr 1fr;">
        <div class="field">
          <label>Was this overtime approved?</label>
          <select v-model="timeOvertimeForm.overtimeApproved">
            <option :value="true">Yes</option>
            <option :value="false">No</option>
          </select>
        </div>
        <div class="field">
          <label>Who approved this overtime?</label>
          <input v-model="timeOvertimeForm.approvedBy" type="text" placeholder="Name or email" />
        </div>
      </div>

      <div class="field" style="margin-top: 10px;">
        <label>Notes for payroll</label>
        <textarea v-model="timeOvertimeForm.notesForPayroll" rows="3"></textarea>
      </div>

      <div v-if="isOfficeStaff" class="card" style="margin-top: 12px;">
        <h4 style="margin: 0 0 8px 0;">Holiday pay (office staff only)</h4>
        <div class="hint" style="margin-bottom: 8px;">Request pay for working on an approved agency holiday.</div>
        <label class="control" style="display: flex; gap: 10px; align-items: center; margin-bottom: 10px;">
          <input v-model="timeOvertimeForm.requestHolidayPay" type="checkbox" />
          <span>I worked on an approved holiday and request holiday pay</span>
        </label>
        <div v-if="timeOvertimeForm.requestHolidayPay" class="field-row" style="grid-template-columns: 1fr 1fr; gap: 10px;">
          <div class="field">
            <label>Holiday date</label>
            <select v-model="timeOvertimeForm.holidayDate">
              <option value="">Select approved holiday…</option>
              <option v-for="h in agencyHolidays" :key="h.holiday_date" :value="String(h.holiday_date || '').slice(0, 10)">
                {{ String(h.holiday_date || '').slice(0, 10) }} — {{ h.name || 'Holiday' }}
              </option>
            </select>
          </div>
          <div class="field">
            <label>Hours worked</label>
            <input v-model.number="timeOvertimeForm.holidayHoursWorked" type="number" step="0.25" min="0" placeholder="e.g., 4" />
          </div>
        </div>
      </div>

      <label class="control" style="margin-top: 10px; display: flex; gap: 10px; align-items: center;">
        <input v-model="timeOvertimeForm.attestation" type="checkbox" />
        <span>I certify the information is accurate and complete.</span>
      </label>

      <div class="hint" style="margin-top: 10px;">
        To be paid in the pay period that ends Friday, submit by Sunday 11:59 PM. After that, it will be considered for the next pay period.
        If you submit more than 60 days after the date of service, you can’t submit it in-app.
        If you are requesting an extension or consideration of an extension to submit a past claim, please reach out directly to your administrative team.
      </div>

      <div class="actions" style="margin-top: 12px; justify-content: flex-end;">
        <button
          class="btn btn-primary"
          @click="submitTimeOvertime"
          :disabled="submittingTimeClaim || overtimeWeekTotal <= 0"
        >
          {{ submittingTimeClaim ? 'Submitting…' : 'Submit for approval' }}
        </button>
      </div>
    </div>
  </div>

  <!-- Jury Duty Modal -->
  <div v-if="showJuryDutyModal" class="modal-backdrop fundthred-modal-backdrop" @click.self="closeJuryDutyModal">
    <div class="modal fundthred-dialog" style="width: min(560px, 100%);">
      <p v-if="submitContext" class="hint"><strong>Submitting for {{ submitUser.firstName }} {{ submitUser.lastName }}</strong> · You are recorded as the submitter.</p>
      <div class="modal-header">
        <div>
          <div class="modal-title">Time Claim — Jury Duty</div>
          <div class="hint">Submit your jury duty service for payroll review.</div>
        </div>
        <button class="btn btn-secondary btn-sm" @click="closeJuryDutyModal">Close</button>
      </div>

      <div v-if="submitTimeClaimError" class="warn-box" style="margin-top: 10px;">{{ submitTimeClaimError }}</div>

      <div
        class="warn-box"
        style="margin-top: 10px; background: #fffbe6; border-color: #f0b429; color: #7a4f00;"
      >
        You will be compensated at a rate of up to <strong>$50 per day</strong> for jury duty, or as outlined in the current Workplace Handbook. Please upload a copy of your official court summons below.
      </div>

      <div class="field" style="margin-top: 12px;">
        <label>Start date of jury duty</label>
        <input v-model="juryDutyForm.claimDate" type="date" />
      </div>

      <div class="field" style="margin-top: 10px;">
        <label>Description <span style="color:#888; font-size:0.9em;">(include dates served, court name, case info if applicable)</span></label>
        <textarea v-model="juryDutyForm.description" rows="3" placeholder="e.g., Served jury duty at County Court from April 7–9, 2026. Case #12345."></textarea>
      </div>

      <div class="field" style="margin-top: 10px;">
        <label>Court summons / documentation <span style="color: #e53e3e;">*</span></label>
        <input
          type="file"
          accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,application/pdf,image/*"
          @change="onJuryDutyFileChange"
          style="margin-top: 4px;"
        />
        <div class="hint" style="margin-top: 4px;">PDF or image (photo of summons). Max 10 MB.</div>
        <div v-if="juryDutyForm.fileName" class="hint" style="margin-top: 4px; color: #2d7a2d;">
          Selected: {{ juryDutyForm.fileName }}
        </div>
      </div>

      <label class="control" style="margin-top: 10px; display: flex; gap: 10px; align-items: center;">
        <input v-model="juryDutyForm.attestation" type="checkbox" />
        <span>I certify this information is accurate. I served on official jury duty during the stated dates.</span>
      </label>

      <div class="actions" style="margin-top: 12px; justify-content: flex-end;">
        <button
          class="btn btn-primary"
          @click="submitJuryDuty"
          :disabled="submittingTimeClaim || !juryDutyForm.claimDate || !juryDutyForm.description || !juryDutyForm.file || !juryDutyForm.attestation"
        >
          {{ submittingTimeClaim ? 'Submitting…' : 'Submit for approval' }}
        </button>
      </div>
    </div>
  </div>
  </Teleport>

  <IndirectTimeClaimEditModal
    :open="showIndirectTimeEditModal"
    :claim="editingIndirectTimeClaim"
    :agency-id="agencyId"
    @close="closeIndirectTimeEditModal"
    @saved="onIndirectTimeClaimSaved"
  />
</template>

<script setup>
import AuricwellPayStubServices from '../payroll/AuricwellPayStubServices.vue';
import MyBonusNotices from '../payroll/MyBonusNotices.vue';
import {canDiscoverAccountability} from '../../utils/accountabilityDiscovery';
import PayrollAdjustmentDetails from '../payroll/PayrollAdjustmentDetails.vue';
const api = useSubmitApi();
const submitContext = useSubmitContext();
const submitUser = useSubmitUser();
import { automaticClaimLabel } from '../../utils/payrollClaimDisplay';
import RecurringPayments from '../payroll/RecurringPayments.vue';
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import ChildcareClaimDetails from '../payroll/ChildcareClaimDetails.vue';
import { useSubmitApi, useSubmitContext, useSubmitUser } from '../../composables/useSubmitContext';
import { useAgencyStore } from '../../store/agency';
import { useAuthStore } from '../../store/auth';
import PayrollStatementBrand from '../payroll/PayrollStatementBrand.vue';
import PayrollHubPanel from './PayrollHubPanel.vue';
import AccountabilityWorkspace from './AccountabilityWorkspace.vue';
import PayrollHubSection from './PayrollHubSection.vue';
import FundthredBalances from './FundthredBalances.vue';
import SchoolSupportSubmit from '../payroll/SchoolSupportSubmit.vue';
import IndirectTimeClaimEditModal from './IndirectTimeClaimEditModal.vue';
import PayCalculatorCard from './PayCalculatorCard.vue';
import { employeeTimeStatusLabel, isTimeAppliedToPayroll } from '../../utils/employeeTimeStatus';
import { computePayrollHubStats, getPayrollActionRequired } from '../../utils/payrollUiHelpers';
import {
  formatBusinessDateTime,
  isoToZonedDatetimeLocal,
  zonedDatetimeLocalToIso,
  SCHOOL_EVENT_FALLBACK_TIMEZONE
} from '../../utils/timezones';

const props = defineProps({
  /** When set, open mileage modal immediately on mount (e.g. from Submit panel). */
  openMileageOnMount: { type: String, default: null },
  /** When true, open reimbursement modal immediately on mount (e.g. from Submit panel). */
  openReimbursementOnMount: { type: Boolean, default: false },
  /** When true, open medcancel modal immediately on mount (e.g. from Submit panel). */
  openMedcancelOnMount: { type: Boolean, default: false },
  /** When true, open PTO chooser modal immediately on mount (e.g. from Submit panel). */
  openPtoOnMount: { type: Boolean, default: false },
  /** When true, open company card expense modal immediately on mount (e.g. from Submit panel). */
  openCompanyCardOnMount: { type: Boolean, default: false },
  /** When set, open the corresponding time claim modal on mount (e.g. from Submit panel): 'meeting' | 'excess' | 'correction' | 'overtime'. */
  openTimeOnMount: { type: String, default: null },
  /** Deep-link: open this time claim for edit (e.g. from Log Time). */
  openTimeClaimId: { type: [Number, String], default: null }
});
const emit = defineEmits(['mileage-modal-closed', 'mileage-submitted', 'reimbursement-modal-closed', 'reimbursement-submitted', 'medcancel-modal-closed', 'medcancel-submitted', 'pto-modal-closed', 'pto-submitted', 'company-card-modal-closed', 'company-card-submitted', 'time-modal-closed', 'time-submitted']);

const agencyStore = useAgencyStore();
const authStore = useAuthStore();
const route = useRoute();
const router = useRouter();
const goToSubmit = () => router.push({ query: { ...route.query, tab: 'submit' } });
const showSchoolSupportSubmit = ref(false), schoolSupportRefreshKey = ref(0);
const refreshSchoolSupport = async (refreshCards=true) => { if(refreshCards)schoolSupportRefreshKey.value++; await Promise.all([loadPto(),loadPtoRequests(),load()]); };
const closeSchoolSupportSubmit = () => { showSchoolSupportSubmit.value=false; emit('pto-modal-closed'); };
const requestLeave = async (type) => { await loadPto(); type === 'training' ? openPtoTraining() : openPtoSick(type); };


const parseFeatureFlags = (raw) => {
  if (!raw) return {};
  if (typeof raw === 'object') return raw || {};
  if (typeof raw === 'string') {
    try { return JSON.parse(raw) || {}; } catch { return {}; }
  }
  return {};
};
const agencyFlags = computed(() => {
  const a = agencyStore.currentAgency?.value || agencyStore.currentAgency;
  return parseFeatureFlags(a?.feature_flags);
});
const inSchoolEnabled = computed(() => agencyFlags.value?.inSchoolSubmissionsEnabled !== false);
const medcancelEnabledForAgency = computed(() => inSchoolEnabled.value && agencyFlags.value?.medcancelEnabled !== false);
/** When false, hide excess time entry and reject API (Payroll Settings → Time claims). Default: enabled. */
const timeClaimExcessEnabled = computed(() => agencyFlags.value?.timeClaimExcessEnabled !== false);
/** When false, hide service correction entry. Default: enabled. */
const timeClaimServiceCorrectionEnabled = computed(() => agencyFlags.value?.timeClaimServiceCorrectionEnabled !== false);
/** When false, omit Therapy Notes attestation on overtime evaluation. Default: enabled (ask). */
const overtimeTherapyNotesAttestationEnabled = computed(() => agencyFlags.value?.overtimeTherapyNotesAttestationEnabled !== false);

const userId = computed(() => submitUser.value?.id || null);

const submitterLabel = (row) => {
  if (automaticClaimLabel(row)) return automaticClaimLabel(row);
  const currentUid = userId.value ? Number(userId.value) : null;
  const submittedById = row?.submitted_by_user_id === null || row?.submitted_by_user_id === undefined ? null : Number(row.submitted_by_user_id);
  if (currentUid && submittedById && submittedById === currentUid) return 'You';

  const fn = String(row?.submitted_by_first_name || '').trim();
  const ln = String(row?.submitted_by_last_name || '').trim();
  const email = String(row?.submitted_by_email || '').trim();

  if (ln || fn) return `${ln}${ln && fn ? ', ' : ''}${fn}`;
  if (email) return email;
  if (submittedById) return `User #${submittedById}`;
  return '—';
};

const mileageClaimRowClass = (c) => {
  const s = String(c?.status || '').toLowerCase();
  if (s === 'approved' || s === 'paid') return 'mileage-row-approved';
  if (s === 'deferred' || s === 'rejected' || s === 'returned') return 'mileage-row-returned';
  return 'mileage-row-submitted';
};

const agencyId = computed(() => {
  if (submitContext) return Number(submitContext.agencyId);
  const a = agencyStore.currentAgency?.value || agencyStore.currentAgency;
  // `currentAgency` is persisted to localStorage and can be hydrated; ensure we always return a plain number id.
  // Some call sites depend on this for query params (backend requires `agencyId`).
  const raw = a?.id?.value ?? a?.id ?? null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
});

const OFFICE_STAFF_ROLES = ['staff', 'admin', 'support', 'clinical_practice_assistant', 'supervisor'];
const isOfficeStaff = computed(() => {
  const r = String(submitUser.value?.role || '').trim().toLowerCase();
  return OFFICE_STAFF_ROLES.includes(r);
});

const periods = ref([]);
const loading = ref(false);
const error = ref('');
const currentTierInfo = ref(null);

const currentTierBanner = computed(() => {
  const info = currentTierInfo.value;
  if (!info) return null;
  const level = Number(info.tierLevel || info.tier?.tierLevel || 0);
  const grace = info.graceActive === true || info.statusKind === 'grace';
  const label = info.label || (level ? `Tier ${level}` : '');
  if (!label && !grace) return null;
  if (grace) {
    return {
      kind: 'grace',
      label: label || `Tier ${level}`,
      detail: 'You are in a grace period — last pay period’s higher tier still applies for benefits.'
    };
  }
  if (info.statusKind === 'probation' || info.paySystem?.inProbation) {
    const until = info.paySystem?.probationEnd;
    return {
      kind: 'ooc',
      label: 'Probation',
      detail: until
        ? `Probation rates apply through the day before ${until}. Services on that date and later use current rates, including the 10-minute auto-indirect add-on.`
        : 'Probation rates apply until 90 days after your start date.'
    };
  }
  if (info.statusKind === 'ooc' || (!level && label)) {
    return {
      kind: 'ooc',
      label: label || 'Out of Compliance',
      detail: 'Current tier is below Tier 1 for the latest posted pay period.'
    };
  }
  return {
    kind: 'current',
    label,
    detail: 'This is your current tier from the latest posted pay period.'
  };
});

const payrollHubStats = computed(() =>
  computePayrollHubStats({
    periods: periods.value,
    ptoBalances: ptoBalances.value,
    ptoRequests: ptoRequests.value,
    mileageClaims: mileageClaims.value,
    reimbursementClaims: reimbursementClaims.value,
    companyCardExpenses: companyCardExpenses.value,
    timeClaims: timeClaims.value,
    eventTimeSessions: eventTimeSessions.value,
    medcancelClaims: medcancelClaims.value,
  })
);

const payrollHubSidebar = computed(() => ({
  ptoSickHours: ptoBalances.value.sickHours || 0,
  ptoTrainingHours: ptoBalances.value.trainingHours || 0,
  ptoTrainingEligible:
    ptoPolicy.value?.trainingPtoEnabled === true && Boolean(ptoAccount.value?.training_pto_eligible),
}));

const payrollActionItems = computed(() =>
  getPayrollActionRequired({
    ptoRequests: ptoRequests.value,
    mileageClaims: mileageClaims.value,
    reimbursementClaims: reimbursementClaims.value,
    companyCardExpenses: companyCardExpenses.value,
    timeClaims: timeClaims.value,
    eventTimeSessions: eventTimeSessions.value,
    medcancelClaims: medcancelClaims.value,
  })
);

const refreshPayrollHub = async () => {
  await load();
  await loadCurrentTier();
  await loadMileageClaims();
  await loadMileageSchools();
  await loadMileageAssignedOffices();
  if (submitUser.value?.medcancelEnabled && medcancelEnabledForAgency.value) {
    await loadMedcancelPolicy();
    await loadMedcancelClaims();
  }
  await loadPto();
  await loadPtoRequests();
  await loadReimbursementClaims();
  await loadCompanyCardExpenses();
  await loadTimeClaims();
  await loadEventTimeSessions();
};

const onPayrollActionItem = (item) => {
  if (!item?.type) return;
  document.getElementById(`payroll-section-${item.type}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const id = Number(String(item.key || '').split(':')[1]);
  if (!id) return;
  if (item.type === 'pto') {
    const row = (ptoRequests.value || []).find((r) => Number(r.id) === id);
    if (row) openEditPtoRequest(row);
    return;
  }
  if (item.type === 'mileage') {
    const row = (mileageClaims.value || []).find((r) => Number(r.id) === id);
    if (row) openEditMileageClaim(row);
    return;
  }
  if (item.type === 'reimbursement') {
    const row = (reimbursementClaims.value || []).find((r) => Number(r.id) === id);
    if (row) openEditReimbursementModal(row);
    return;
  }
  if (item.type === 'company_card') {
    const row = (companyCardExpenses.value || []).find((r) => Number(r.id) === id);
    if (row) openEditCompanyCardExpenseModal(row);
    return;
  }
  if (item.type === 'time_claims') {
    const row = (timeClaims.value || []).find((r) => Number(r.id) === id);
    if (row) openEditTimeClaim(row);
    return;
  }
  if (item.type === 'event_time') {
    const punchId = Number(String(item.key || '').split(':')[1]);
    const row = (eventTimeSessions.value || []).find((s) => Number(s.punchInId) === punchId);
    if (row) openEventTimeEdit(row);
    return;
  }
  if (item.type === 'medcancel') {
    const row = (medcancelClaims.value || []).find((r) => Number(r.id) === id);
    if (row) openEditMedcancelClaim(row);
  }
};

const showMileageModal = ref(false);
const submittingMileage = ref(false);
const submitMileageError = ref('');
const mileageAttachmentFile = ref(null);

const onMileageAttachmentChange = (e) => {
  const f = e?.target?.files?.[0] || null;
  mileageAttachmentFile.value = f || null;
};
const clearMileageAttachment = () => {
  mileageAttachmentFile.value = null;
};
const submitSuccess = ref('');
const mileageClaims = ref([]);
const mileageClaimsLoading = ref(false);
const mileageClaimsError = ref('');
const mileageSchools = ref([]);
const mileageOffices = ref([]);
const mileageAssignedOffices = ref([]);
const savingHomeAddress = ref(false);
const editingHomeAddress = ref(false);
const schoolTravelManualMilesMode = ref(false);
const schoolTravelManualMilesReason = ref('');
const lastLoadedHomeAddress = ref({
  homeStreetAddress: '',
  homeCity: '',
  homeState: '',
  homePostalCode: ''
});
const showMedcancelModal = ref(false);
const submittingMedcancel = ref(false);
const submitMedcancelError = ref('');
const medcancelClaims = ref([]);
const medcancelClaimsLoading = ref(false);
const medcancelClaimsError = ref('');
const medcancelPolicyLoading = ref(false);
const medcancelPolicyError = ref('');
const medcancelPolicy = ref(null);

const ptoLoading = ref(false);
const ptoError = ref('');
const ptoPolicy = ref(null);
const ptoDefaultPayRate = ref(0);
const ptoEffectivePayRate = ref(0);
const ptoAccount = ref(null);
const ptoBalances = ref({ sickHours: 0, trainingHours: 0 });
const ptoRequests = ref([]);
const ptoRequestsLoading = ref(false);
const ptoRequestsError = ref('');
const showPtoChooser = ref(false);
const showPtoSickModal = ref(false);
const ptoDateRequestType=ref('sick');
const showPtoTrainingModal = ref(false);
const submittingPtoRequest = ref(false);
const submitPtoError = ref('');

const ptoPendingSickHours = computed(() => {
  const list = Array.isArray(ptoRequests.value) ? ptoRequests.value : [];
  return list
    .filter((r) => String(r.status || '').toLowerCase() === 'submitted' && String(r.request_type || '').toLowerCase() === 'sick')
    .reduce((sum, r) => sum + Number(r.total_hours || 0), 0);
});
const ptoPendingTrainingHours = computed(() => {
  const list = Array.isArray(ptoRequests.value) ? ptoRequests.value : [];
  return list
    .filter((r) => String(r.status || '').toLowerCase() === 'submitted' && String(r.request_type || '').toLowerCase() === 'training')
    .reduce((sum, r) => sum + Number(r.total_hours || 0), 0);
});

const ptoSickForm = ref({
  items: [{ date: '', hours: '' }],
  notes: '',
  attestation: false
});
const ptoTrainingForm = ref({
  items: [{ date: '', hours: '' }],
  description: '',
  notes: '',
  proofFile: null,
  proofName: '',
  attestation: false
});
const showReimbursementModal = ref(false);
const submittingReimbursement = ref(false);
const submitReimbursementError = ref('');
const reimbursementClaims = ref([]);
const reimbursementClaimsLoading = ref(false);
const reimbursementClaimsError = ref('');
const editingReimbursementClaimId = ref(null);
const editingReimbursementExistingReceiptPath = ref('');
const showCompanyCardExpenseModal = ref(false);
const submittingCompanyCardExpense = ref(false);
const submitCompanyCardExpenseError = ref('');
const companyCardExpenses = ref([]);
const companyCardExpensesLoading = ref(false);
const companyCardExpensesError = ref('');
const editingCompanyCardExpenseId = ref(null);
const editingCompanyCardExistingReceiptPath = ref('');
const showTimeMeetingModal = ref(false);
const showTimeExcessModal = ref(false);
const showTimeCorrectionModal = ref(false);
const showTimeOvertimeModal = ref(false);
const showJuryDutyModal = ref(false);
const juryDutyForm = ref({ claimDate: '', description: '', file: null, fileName: '', attestation: false });
const editingTimeClaimId = ref(null); // tracks which deferred time claim is being resubmitted
const editingPtoRequestId = ref(null); // tracks which deferred PTO request is being resubmitted
const editingPtoExistingProofPath = ref(''); // keeps existing proof for training PTO re-edit
const submittingTimeClaim = ref(false);
const submitTimeClaimError = ref('');
const timeClaims = ref([]);
const showArchivedClaims=ref(false);
const visibleTimeClaims=computed(()=>timeClaims.value.filter(c=>showArchivedClaims.value?!!c.employee_archived_at:!c.employee_archived_at));
async function archiveTimeClaim(c){try{await api.patch(`/payroll/me/time-claims/${c.id}`,{archived:!c.employee_archived_at});await loadTimeClaims();}catch(e){timeClaimsError.value=e.response?.data?.error?.message||'Could not archive record';}}

const timeClaimsLoading = ref(false);
const timeClaimsError = ref('');
const eventTimeSessions = ref([]);
const eventTimeLoading = ref(false);
const eventTimeError = ref('');

// Employee event-time edit modal
const showEventTimeEditModal = ref(false);
const eventTimeEditTarget = ref(null);
const eventTimeEditClockIn = ref('');
const eventTimeEditClockOut = ref('');
const eventTimeEditCap = ref(0);
const eventTimeEditSaving = ref(false);
const eventTimeEditError = ref('');

const etSessionTz = (session) =>
  session?.eventTimezone || eventTimeEditTarget.value?.eventTimezone || SCHOOL_EVENT_FALLBACK_TIMEZONE;

const etIsoToLocalInput = (iso, timezone) =>
  isoToZonedDatetimeLocal(iso, timezone || etSessionTz());

const etLocalInputToIso = (value, timezone) =>
  zonedDatetimeLocalToIso(value, timezone || etSessionTz());

const EVENT_TIME_LOCKED_STATUSES = new Set(['approved', 'posted', 'paid', 'finalized']);
const HIDE_REJECTED_EVENT_TIME_KEY = 'payroll.eventTime.hideRejected';

const eventTimeClaimStatuses = (s) =>
  [s?.directClaimStatus, s?.indirectClaimStatus]
    .map((st) => String(st || '').toLowerCase())
    .filter(Boolean);

const eventTimeSessionRejected = (s) => eventTimeClaimStatuses(s).includes('rejected');
const eventTimeSessionDeferred = (s) => eventTimeClaimStatuses(s).includes('deferred');

const eventTimeSessionEditable = (s) => {
  if (!s?.punchInId || !s.clockOutAt) return false;
  const statuses = eventTimeClaimStatuses(s);
  if (!statuses.length) return false;
  if (statuses.some((st) => EVENT_TIME_LOCKED_STATUSES.has(st))) return false;
  if (eventTimeSessionRejected(s)) return false;
  return statuses.some((st) => st === 'submitted' || st === 'deferred');
};

const eventTimeEditBlockedMessage = (s) => {
  if (eventTimeSessionRejected(s)) {
    return 'This event time was rejected by payroll and cannot be edited. Contact payroll if you need it reopened.';
  }
  if (eventTimeClaimStatuses(s).some((st) => EVENT_TIME_LOCKED_STATUSES.has(st))) {
    return 'This event time has already been approved by payroll and can no longer be edited.';
  }
  return 'This event time cannot be edited.';
};

const hideRejectedEventTimes = ref(false);

const visibleEventTimeSessions = computed(() => {
  const list = Array.isArray(eventTimeSessions.value) ? eventTimeSessions.value : [];
  if (!hideRejectedEventTimes.value) return list;
  return list.filter((s) => !eventTimeSessionRejected(s));
});

const eventTimeRejectedCount = computed(() =>
  (eventTimeSessions.value || []).filter((s) => eventTimeSessionRejected(s)).length
);

const loadHideRejectedEventTimesPref = () => {
  if (!userId.value) return;
  try {
    hideRejectedEventTimes.value = localStorage.getItem(`${HIDE_REJECTED_EVENT_TIME_KEY}:${userId.value}`) === '1';
  } catch {
    // ignore storage errors
  }
};

watch(userId, () => {
  loadHideRejectedEventTimesPref();
}, { immediate: true });

watch(hideRejectedEventTimes, (value) => {
  if (!userId.value) return;
  try {
    localStorage.setItem(`${HIDE_REJECTED_EVENT_TIME_KEY}:${userId.value}`, value ? '1' : '0');
  } catch {
    // ignore storage errors
  }
});

const eventTimeEditPreview = computed(() => {
  const clockInAt = etLocalInputToIso(eventTimeEditClockIn.value);
  const clockOutAt = etLocalInputToIso(eventTimeEditClockOut.value);
  if (!clockInAt || !clockOutAt) return null;
  const tIn = new Date(clockInAt);
  const tOut = new Date(clockOutAt);
  if (!Number.isFinite(tIn.getTime()) || !Number.isFinite(tOut.getTime()) || tOut <= tIn) return null;
  const cap = Number(eventTimeEditCap.value);
  const capH = Number.isFinite(cap) && cap > 0 ? cap : 0;
  const worked = Math.max(0, (tOut.getTime() - tIn.getTime()) / 3600000);
  const direct = Math.min(capH, worked);
  const indirect = Math.max(0, worked - direct);
  const round2 = (n) => Math.round(n * 100) / 100;
  return { workedHours: round2(worked), directHours: round2(direct), indirectHours: round2(indirect) };
});

const openEventTimeEdit = (session) => {
  if (!session?.punchInId) return;
  if (!eventTimeSessionEditable(session)) {
    eventTimeError.value = eventTimeEditBlockedMessage(session);
    return;
  }
  eventTimeEditTarget.value = session;
  eventTimeEditClockIn.value = etIsoToLocalInput(session.clockInAt, session.eventTimezone);
  eventTimeEditClockOut.value = etIsoToLocalInput(session.clockOutAt, session.eventTimezone);
  eventTimeEditCap.value = session.directHoursCap != null ? Number(session.directHoursCap) : 0;
  eventTimeEditError.value = '';
  showEventTimeEditModal.value = true;
};

const closeEventTimeEdit = () => {
  showEventTimeEditModal.value = false;
  eventTimeEditTarget.value = null;
  eventTimeEditClockIn.value = '';
  eventTimeEditClockOut.value = '';
  eventTimeEditError.value = '';
};

const saveEventTimeEdit = async () => {
  const session = eventTimeEditTarget.value;
  if (!session?.punchInId || !agencyId.value) return;
  const clockInAt = etLocalInputToIso(eventTimeEditClockIn.value);
  const clockOutAt = etLocalInputToIso(eventTimeEditClockOut.value);
  if (!clockInAt || !clockOutAt) {
    eventTimeEditError.value = 'Enter valid clock in and clock out times.';
    return;
  }
  eventTimeEditSaving.value = true;
  eventTimeEditError.value = '';
  try {
    await api.patch(`/payroll/me/event-time/${session.punchInId}`, {
      agencyId: agencyId.value,
      clockInAt,
      clockOutAt
    });
    closeEventTimeEdit();
    submitSuccess.value = 'Event time updated. Payroll has been notified and can review your change.';
    window.setTimeout(() => { submitSuccess.value = ''; }, 5000);
    await loadEventTimeSessions();
    await loadTimeClaims();
  } catch (e) {
    eventTimeEditError.value = e.response?.data?.error?.message || e.message || 'Failed to update event time';
  } finally {
    eventTimeEditSaving.value = false;
  }
};
const mileageForm = ref({
  claimType: 'school_travel',
  driveDate: '',
  schoolOrganizationId: null,
  tripStructure:'',
  officeLocationId: null,
  tierLevel: null,
  miles: '',
  roundTrip: false,
  startLocation: '',
  endLocation: '',
  notes: '',
  attestation: false,
  homeStreetAddress: '',
  homeCity: '',
  homeState: '',
  homePostalCode: ''
});
const mileageOfficeOptions = computed(() => {
  const assigned = Array.isArray(mileageAssignedOffices.value) ? mileageAssignedOffices.value : [];
  if (assigned.length) return assigned;
  return Array.isArray(mileageOffices.value) ? mileageOffices.value : [];
});
const selectedMileageOffice = computed(() => {
  const id = Number(mileageForm.value.officeLocationId || 0);
  if (!id) return null;
  return mileageOfficeOptions.value.find((o) => Number(o?.id) === id) || null;
});
const medcancelForm = ref({
  claimDate: '',
  schoolOrganizationId: null,
  items: []
});
const reimbursementForm = ref({
  expenseDate: '',
  amount: '',
  vendor: '',
  purchaseApprovedBy: '',
  purchasePreapproved: null,
  category: '',
  notes: '',
  attestation: false,
  receiptFile: null,
  receiptName: ''
});

const companyCardExpenseForm = ref({
  expenseDate: '',
  amount: '',
  vendor: '',
  purpose: '',
  notes: '',
  attestation: false,
  receiptFile: null,
  receiptName: ''
});

const timeMeetingForm = ref({
  claimDate: '',
  meetingType: 'Training',
  mentorRole: 'intern_mentor',
  otherMeeting: '',
  approvedBy: '',
  outreachLocations: '',
  startTime: '',
  endTime: '',
  totalMinutes: '',
  platform: 'Google Meet',
  summary: '',
  attestation: false
});

const timeExcessForm = ref({
  claimDate: '',
  serviceCode: '',
  units: 1,
  actualDirectMinutes: 0,
  actualIndirectMinutes: 0,
  reason: '',
  attestation: false
});

const excessRules = ref([]);
const excessRulesLoading = ref(false);
const excessRuleByCode = computed(() => {
  const map = {};
  for (const r of excessRules.value) {
    map[r.service_code] = r;
  }
  return map;
});
const hasValidExcessItems = computed(() => {
  const f = timeExcessForm.value;
  if (excessRulesLoading.value) return false;
  if (!excessRules.value.length) return false;
  return !!(f.serviceCode && (Number(f.actualDirectMinutes || 0) > 0 || Number(f.actualIndirectMinutes || 0) > 0));
});

const excessExpectedDirect = computed(() => {
  const code = timeExcessForm.value.serviceCode;
  const rule = code ? excessRuleByCode.value[code] : null;
  const units = Math.max(1, Number(timeExcessForm.value.units || 1));
  return rule ? units * Number(rule.expected_direct_total || 0) : 0;
});
const excessExpectedIndirect = computed(() => {
  const code = timeExcessForm.value.serviceCode;
  const rule = code ? excessRuleByCode.value[code] : null;
  const units = Math.max(1, Number(timeExcessForm.value.units || 1));
  return rule ? units * Number(rule.expected_indirect_total || 0) : 0;
});
const excessComputedDirect = computed(() => Math.max(0, Number(timeExcessForm.value.actualDirectMinutes || 0) - excessExpectedDirect.value));
const excessComputedIndirect = computed(() => Math.max(0, Number(timeExcessForm.value.actualIndirectMinutes || 0) - excessExpectedIndirect.value));

const loadExcessRules = async () => {
  if (!agencyId.value) return;
  excessRulesLoading.value = true;
  try {
    const resp = await api.get('/payroll/me/excess-compensation-rules', { params: { agencyId: agencyId.value } });
    excessRules.value = Array.isArray(resp?.data) ? resp.data : [];
  } catch {
    excessRules.value = [];
  } finally {
    excessRulesLoading.value = false;
  }
};

const timeCorrectionForm = ref({
  claimDate: '',
  clientInitials: '',
  originalService: '',
  correctedService: '',
  duration: '',
  reason: '',
  attestation: false
});

const overtimeDayLabels = [
  { key: 'mon', label: 'Mon' },
  { key: 'tue', label: 'Tue' },
  { key: 'wed', label: 'Wed' },
  { key: 'thu', label: 'Thu' },
  { key: 'fri', label: 'Fri' },
  { key: 'sat', label: 'Sat' },
  { key: 'sun', label: 'Sun' }
];

const timeOvertimeForm = ref({
  claimDate: '',
  workedOver12Hours: false,
  daysHours: { mon: 0, tue: 0, wed: 0, thu: 0, fri: 0, sat: 0, sun: 0 },
  estimatedWorkweekHours: '',
  allDirectServiceRecorded: true,
  overtimeApproved: false,
  approvedBy: '',
  notesForPayroll: '',
  requestHolidayPay: false,
  holidayDate: '',
  holidayHoursWorked: 0,
  attestation: false
});

const overtimeWeekTotal = computed(() => {
  const h = timeOvertimeForm.value.daysHours || {};
  return overtimeDayLabels.reduce((sum, d) => sum + (Number(h[d.key]) || 0), 0);
});

function serializeDaysHoursToDatesAndHours(claimDate, daysHours) {
  if (!claimDate || !daysHours) return '';
  const d = new Date(claimDate + 'T12:00:00');
  if (Number.isNaN(d.getTime())) return '';
  const dayOfWeek = d.getDay();
  const monOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const mon = new Date(d);
  mon.setDate(d.getDate() + monOffset);
  const parts = [];
  const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const keys = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  for (let i = 0; i < 7; i++) {
    const date = new Date(mon);
    date.setDate(mon.getDate() + i);
    const m = date.getMonth() + 1;
    const day = date.getDate();
    const hrs = Number(daysHours[keys[i]]) || 0;
    parts.push(`${m}/${day} (${labels[i]}): ${hrs}`);
  }
  return parts.join(', ');
}

function parseDatesAndHoursToDaysHours(str) {
  const out = { mon: 0, tue: 0, wed: 0, thu: 0, fri: 0, sat: 0, sun: 0 };
  const keys = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const s = String(str || '').trim();
  if (!s) return out;
  for (let i = 0; i < 7; i++) {
    const re = new RegExp(`\\(${labels[i]}\\):\\s*([\\d.]+)`, 'i');
    const m = s.match(re);
    if (m) out[keys[i]] = Number(m[1]) || 0;
  }
  return out;
}

const agencyHolidays = ref([]);

const dateYmd = (v) => {
  if (!v) return '';
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
};

const medcancelEstimatedAmount = computed(() => {
  const schedule = String(submitUser.value?.medcancelRateSchedule || '').toLowerCase();
  const items = Array.isArray(medcancelForm.value.items) ? medcancelForm.value.items : [];
  const pol = medcancelPolicy.value?.policy || medcancelPolicy.value || null;
  const scheduleRates =
    schedule === 'high'
      ? (pol?.schedules?.high || {})
      : (pol?.schedules?.low || {});
  let sum = 0;
  for (const it of items) {
    const code = String(it?.missedServiceCode || '').trim();
    sum += Number(scheduleRates?.[code] || 0);
  }
  sum = Math.round(sum * 100) / 100;
  return Number.isFinite(sum) ? sum : 0;
});

const medcancelEstimatedAmountForClaim = (c) => {
  const schedule = String(submitUser.value?.medcancelRateSchedule || '').toLowerCase();
  const pol = medcancelPolicy.value?.policy || medcancelPolicy.value || null;
  const scheduleRates =
    schedule === 'high'
      ? (pol?.schedules?.high || {})
      : (pol?.schedules?.low || {});
  const items = Array.isArray(c?.items) ? c.items : [];
  let sum = 0;
  for (const it of items) {
    const code = String(it?.missed_service_code || it?.missedServiceCode || it?.missedServiceCodeRaw || '').trim();
    sum += Number(scheduleRates?.[code] || 0);
  }
  sum = Math.round(sum * 100) / 100;
  return Number.isFinite(sum) ? sum : 0;
};

const medcancelAmountLabel = (c) => {
  const applied = Number(c?.applied_amount || 0);
  if (Number.isFinite(applied) && applied > 0) return fmtMoney(applied);
  const est = medcancelEstimatedAmountForClaim(c);
  return est > 0 ? `${fmtMoney(est)} (est.)` : '—';
};

const expandedId = ref(null);
const expanded = computed(() => periods.value.find((p) => Number(p.payroll_period_id) === Number(expandedId.value)) || null);
const expandedUnpaid = computed(() => {
  const p = expanded.value;
  const c = p?.unpaidNotesCounts || null;
  if (c && typeof c === 'object') {
    const noNote = Number(c.noNote || 0);
    const draft = Number(c.draft || 0);
    return { noNote, draft, total: noNote + draft };
  }
  return { noNote: 0, draft: 0, total: 0 };
});

const chronologicalPeriods = computed(() => {
  const copy = [...(periods.value || [])];
  copy.sort((a, b) => {
    const da = new Date(a.period_start || a.period_end || 0).getTime();
    const db = new Date(b.period_start || b.period_end || 0).getTime();
    return da - db;
  });
  return copy;
});

const twoPeriodsAgo = computed(() => {
  if (!expandedId.value) return null;
  const list = chronologicalPeriods.value || [];
  const idx = list.findIndex((p) => p.payroll_period_id === expandedId.value);
  if (idx < 0) return null;
  return list[idx - 2] || null;
});

const twoPeriodsAgoUnpaid = computed(() => {
  const p = twoPeriodsAgo.value;
  const c = p?.unpaidNotesCounts || null;
  if (c && typeof c === 'object') {
    const noNote = Number(c.noNote || 0);
    const draft = Number(c.draft || 0);
    return { noNote, draft, total: noNote + draft };
  }
  return { noNote: 0, draft: 0, total: 0 };
});
const payTypeSummary = computed(() => {
  const b = expanded.value?.breakdown || null;
  const out = {
    rows: []
  };
  if (!b || typeof b !== 'object') return out;

  const lines = Object.entries(b)
    .filter(([code]) => !String(code).startsWith('__'))
    .map(([code, v]) => ({ code, ...(v || {}) }));

  const byKey = new Map();
  for (const l of lines) {
    const category = String(l.category || 'direct');
    const slot = category === 'other' ? Number(l.otherSlot || 1) : null;
    const key = category === 'other' ? `other_${slot || 1}` : category;
    if (!byKey.has(key)) byKey.set(key, { key, category, slot, hours: 0, amount: 0, rateAmounts: [] });
    const agg = byKey.get(key);
    agg.hours += Number(l.hours || 0);
    agg.amount += Number(l.amount || 0);
    if (Number.isFinite(Number(l.rateAmount))) agg.rateAmounts.push(Number(l.rateAmount));
  }

  const labelFor = (key) => {
    if (key === 'direct') return 'Direct';
    if (key === 'indirect') return 'Indirect';
    if (key.startsWith('other_')) return `Other ${key.split('_')[1]}`;
    return key;
  };

  out.rows = Array.from(byKey.values())
    .filter((x) => x.hours > 0 || x.amount > 0)
    .sort((a, b) => (b.amount || 0) - (a.amount || 0))
    .map((x) => {
      const distinctRates = Array.from(new Set((x.rateAmounts || []).map((n) => Number(n.toFixed(4)))));
      let rateLabel = '—';
      if (distinctRates.length === 1) {
        // If rate-card hourly, this will be $/hr; if per-unit, it's still informative alongside service-code details.
        rateLabel = fmtMoney(distinctRates[0]);
      } else if (distinctRates.length > 1) {
        rateLabel = 'Mixed';
      }
      return {
        key: x.key,
        label: labelFor(x.key),
        hours: x.hours,
        amount: x.amount,
        rateLabel
      };
    });

  return out;
});

const payBucketForCategory = (category) => {
  const c = String(category || '').trim().toLowerCase();
  if (c === 'indirect' || c === 'admin' || c === 'meeting') return 'indirect';
  if (c === 'other' || c === 'tutoring') return 'other';
  if (c === 'mileage' || c === 'bonus' || c === 'reimbursement' || c === 'other_pay') return 'flat';
  return 'direct';
};

const splitBreakdownForDisplay = (breakdown) => {
  const out = [];
  if (!breakdown || typeof breakdown !== 'object') return out;
  for (const [code, vRaw] of Object.entries(breakdown)) {
    if (String(code).startsWith('_')) continue;
    const v = vRaw || {};
    const finalizedUnits = Number(v.finalizedUnits ?? v.units ?? 0);
    const oldUnits = Number(v.oldDoneNotesUnits || 0);
    const rateAmount = Number(v.rateAmount || 0);
    const payDivisor = Number(v.payDivisor || 1);
    const safeDiv = Number.isFinite(payDivisor) && payDivisor > 0 ? payDivisor : 1;
    const creditValue = Number(v.creditValue || 0);
    const safeCv = Number.isFinite(creditValue) ? creditValue : 0;
    const bucket = v.bucket ? String(v.bucket).trim().toLowerCase() : payBucketForCategory(v.category);
    const rateUnit = String(v.rateUnit || '');

    if (!(oldUnits > 1e-9) || rateUnit === 'flat') {
      out.push({ code, ...v });
      continue;
    }

    const baseUnits = Math.max(0, finalizedUnits - oldUnits);
    const oldPayHours = bucket !== 'flat' ? (oldUnits / safeDiv) : 0;
    const oldCredits = oldUnits * safeCv;
    const computedOldAmount = bucket !== 'flat' ? (oldPayHours * rateAmount) : (oldUnits * rateAmount);
    const totalAmount = Number(v.amount || 0);
    const oldAmount = Math.max(0, Math.min(totalAmount, computedOldAmount));
    const baseAmount = Math.max(0, totalAmount - oldAmount);

    if (baseUnits > 1e-9 && baseAmount > 1e-9) {
      out.push({
        code,
        ...v,
        finalizedUnits: baseUnits,
        units: baseUnits,
        hours: baseUnits * safeCv,
        creditsHours: baseUnits * safeCv,
        amount: baseAmount
      });
    }

    if (oldUnits > 1e-9 && oldAmount > 1e-9) {
      out.push({
        code: `${code} (Old Note)`,
        ...v,
        noNoteUnits: 0,
        draftUnits: 0,
        finalizedUnits: oldUnits,
        units: oldUnits,
        hours: oldCredits,
        creditsHours: oldCredits,
        amount: oldAmount
      });
    }
  }
  return out;
};

const payTotalsFromBreakdown = (breakdown) => {
  const out = { directAmount: 0, indirectAmount: 0, otherAmount: 0, flatAmount: 0 };
  if (!breakdown || typeof breakdown !== 'object') return out;
  for (const [code, v] of Object.entries(breakdown)) {
    if (String(code).startsWith('_')) continue;
    const amt = Number(v?.amount || 0);
    const bucket = v?.bucket ? String(v.bucket).trim().toLowerCase() : payBucketForCategory(v?.category);
    if (bucket === 'indirect') out.indirectAmount += amt;
    else if (bucket === 'other') out.otherAmount += amt;
    else if (bucket === 'flat') out.flatAmount += amt;
    else out.directAmount += amt;
  }
  const adjLines = breakdown?.__adjustments?.lines;
  if (Array.isArray(adjLines)) {
    for (const line of adjLines) {
      const amt = Number(line?.amount || 0);
      if (Math.abs(amt) <= 1e-9) continue;
      const bucket = line?.bucket ? String(line.bucket).trim().toLowerCase() : 'direct';
      if (bucket === 'indirect') out.indirectAmount += amt;
      else if (bucket === 'other') out.otherAmount += amt;
      else if (bucket === 'flat') out.flatAmount += amt;
      else out.directAmount += amt;
    }
  }
  return out;
};

const expandedServiceLines = computed(() =>
  splitBreakdownForDisplay(expanded.value?.breakdown || null)
);

const sickLeaveSummary = computed(() => expanded.value?.sick_leave_summary || expanded.value?.breakdown?.__sickLeaveHours || null);

const periodShadeClass = (idx) => (Number(idx || 0) % 2 === 0 ? 'shade-a' : 'shade-b');
const sortOrder = ref('desc');
const showCount = ref(5);
const periodSearch = ref('');

const sortedPeriods = computed(() => {
  const copy = [...(periods.value || [])];
  const dir = sortOrder.value === 'asc' ? 1 : -1;
  copy.sort((a, b) => {
    const da = new Date(a.period_start || a.period_end || 0).getTime();
    const db = new Date(b.period_start || b.period_end || 0).getTime();
    return (da - db) * dir;
  });
  return copy;
});

const todayYmd = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const isFuturePeriod = (p) => {
  const start = String(p?.period_start || '').slice(0, 10);
  return start && start > todayYmd();
};

const historyPeriods = computed(() => {
  const all = sortedPeriods.value || [];
  const pastOrCurrent = all.filter((p) => !isFuturePeriod(p));

  // Optionally show *one* upcoming (nearest future) period for context.
  const nextFuture = all
    .filter((p) => isFuturePeriod(p))
    .sort((a, b) => String(a.period_start || '').localeCompare(String(b.period_start || '')))
    .slice(0, 1);

  return [...pastOrCurrent, ...nextFuture];
});

const filteredHistoryPeriods = computed(() => {
  const all = historyPeriods.value || [];
  const q = String(periodSearch.value || '').trim().toLowerCase();
  if (!q) return all;
  return all.filter((p) => {
    const title = String(fmtPeriodTitle(p) || '').toLowerCase();
    const range = String(fmtDateRange(p?.period_start, p?.period_end) || '').toLowerCase();
    const status = String(p?.status || '').toLowerCase();
    const tier = String(p?.breakdown?.__tier?.label || '').toLowerCase();
    const amount = String(p?.total_amount ?? '').toLowerCase();
    const credits = String(p?.tier_credits_final ?? p?.tier_credits_current ?? '').toLowerCase();
    return (
      title.includes(q) ||
      range.includes(q) ||
      status.includes(q) ||
      tier.includes(q) ||
      amount.includes(q) ||
      credits.includes(q)
    );
  });
});

const visiblePeriods = computed(() => Number(showCount.value) === 0 ? filteredHistoryPeriods.value : filteredHistoryPeriods.value.slice(0, Number(showCount.value) || 5));

const fmtMoney = (v) => Number(v || 0).toLocaleString(undefined, { style: 'currency', currency: 'USD' });
const fmtNum = (v) => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });

const parseYmd = (d) => {
  if (!d) return null;
  // Accept 'YYYY-MM-DD' or ISO strings. Use local noon so UTC-midnight
  // parsing does not shift calendar dates west of UTC (e.g. Jul 4 → Jul 3).
  const s = String(d);
  const ymd = s.slice(0, 10);
  const dt = new Date(`${ymd}T12:00:00`);
  return Number.isNaN(dt.getTime()) ? null : dt;
};
const fmtShortDate = (d) => {
  const dt = parseYmd(d);
  if (!dt) return String(d || '');
  return dt.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};
const fmtDateRange = (start, end) => {
  const s = fmtShortDate(start);
  const e = fmtShortDate(end);
  return s && e ? `${s} → ${e}` : (s || e || '');
};
const fmtPeriodTitle = (p) => {
  // Prefer label if it looks human; otherwise format from dates.
  const raw = String(p?.label || '').trim();
  if (raw && !raw.includes('T00:00:00')) return raw;
  return fmtDateRange(p?.period_start, p?.period_end) || 'Pay Period';
};

const mileageRates = ref({
  byTier: new Map(),
  standardMileageRatePerMile: 0,
  standardMileageUsesTierRates: false
});
const mileageRateForTier = (tierLevel) => {
  const t = Number(tierLevel || 0);
  if (!t) return 0;
  return Number(mileageRates.value.byTier.get(t) || 0);
};

const rateForOtherMileage = () => {
  if (mileageRates.value.standardMileageUsesTierRates) {
    return Number(mileageRates.value.byTier.get(3) || 0);
  }
  return Number(mileageRates.value.standardMileageRatePerMile || 0);
};

const otherMileageRateLabel = () => {
  return mileageRates.value.standardMileageUsesTierRates ? 'Tier 3 rate' : 'Other Mileage agency rate';
};

const loadMyMileageRates = async () => {
  if (!agencyId.value) return;
  try {
    const resp = await api.get('/payroll/me/mileage-rates', { params: { agencyId: agencyId.value } });
    const rows = resp.data?.rates || [];
    const settings = resp.data?.settings || {};
    const m = new Map();
    for (const r of rows) m.set(Number(r.tierLevel), Number(r.ratePerMile || 0));
    mileageRates.value = {
      byTier: m,
      standardMileageRatePerMile: Number(settings.standardMileageRatePerMile || 0),
      standardMileageUsesTierRates: !!settings.standardMileageUsesTierRates
    };
  } catch {
    mileageRates.value = { byTier: new Map(), standardMileageRatePerMile: 0, standardMileageUsesTierRates: false };
  }
};

const ytdTotals = computed(() => {
  const exp = expanded.value;
  if (!exp) return null;
  const end = String(exp.period_end || '').slice(0, 10);
  const year = String(end || exp.period_start || '').slice(0, 4);
  if (!year || year.length !== 4) return null;

  const rows = (periods.value || []).filter((p) => {
    const pe = String(p.period_end || '').slice(0, 10);
    return pe && pe.slice(0, 4) === year && (!end || pe <= end);
  });
  const totalPay = rows.reduce((a, p) => a + Number(p.total_amount || 0), 0);
  const totalHours = rows.reduce((a, p) => a + Number(p.total_hours || 0), 0);
  return { year, totalPay, totalHours };
});

const pickDefaultMileageOfficeId = () => {
  const assigned = Array.isArray(mileageAssignedOffices.value) ? mileageAssignedOffices.value : [];
  if (assigned.length) {
    const primary = assigned.find((o) => Boolean(o?.isPrimary || o?.is_primary || o?.isPrimaryAssigned));
    return Number(primary?.id || assigned[0]?.id || 0) || null;
  }
  const all = Array.isArray(mileageOffices.value) ? mileageOffices.value : [];
  if (!all.length) return null;
  const preferred = all.find((o) => Boolean(o?.isPrimaryAssigned));
  return Number(preferred?.id || all[0]?.id || 0) || null;
};

const openMileageModal = async (claimType = 'school_travel') => {
  submitMileageError.value = '';
  schoolTravelManualMilesMode.value = false;
  schoolTravelManualMilesReason.value = '';
  const today = new Date();
  const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  mileageForm.value = {
    claimType: String(claimType || 'school_travel'),
    driveDate: ymd,
    schoolOrganizationId: null,
    tripStructure:'',
    officeLocationId: null,
    tierLevel: null,
    miles: mileageForm.value?.miles || '',
    roundTrip: false,
    startLocation: '',
    endLocation: '',
    notes: '',
    tripApprovedBy: '',
    tripPreapproved: null,
    tripPurpose: '',
    costCenter: '',
    attestation: false,
    homeStreetAddress: mileageForm.value?.homeStreetAddress || '',
    homeCity: mileageForm.value?.homeCity || '',
    homeState: mileageForm.value?.homeState || '',
    homePostalCode: mileageForm.value?.homePostalCode || ''
  };
  // Show modal immediately so user sees it; load data in background.
  showMileageModal.value = true;
  try {
    if (agencyId.value) {
      await Promise.all([loadMileageSchools(), loadMileageOffices(), loadMileageAssignedOffices(), loadMyHomeAddress()]);
    } else {
      await loadMyHomeAddress();
    }
    if (mileageForm.value.claimType === 'school_travel') {
      mileageForm.value.officeLocationId = pickDefaultMileageOfficeId();
      const schools = mileageSchools.value || [];
      if (schools.length === 1 && !mileageForm.value.schoolOrganizationId) {
        mileageForm.value.schoolOrganizationId = Number(schools[0]?.schoolOrganizationId) || null;
      }
    }
    editingHomeAddress.value = mileageForm.value.claimType === 'school_travel' ? !hasHomeAddress.value : false;
  } catch (e) {
    submitMileageError.value = e?.response?.data?.error?.message || e?.message || 'Failed to load form data.';
  }
};

const openEditMileageClaim = async (c) => {
  if (!c?.id) return;
  submitMileageError.value = '';
  // Ensure dropdown data is loaded so the modal can render selected values.
  await loadMileageSchools();
  await loadMileageOffices();
  await loadMyHomeAddress();

  const claimType = String(c.claim_type || '').toLowerCase() === 'school_travel' ? 'school_travel' : 'standard';
  await openMileageModal(claimType);

  // Default to manual miles for edits (avoids hard-blocks if auto distance is unavailable).
  if (claimType === 'school_travel') {
    schoolTravelManualMilesMode.value = true;
    schoolTravelManualMilesReason.value = 'Editing an existing submission uses manual miles.';
  }

  mileageForm.value = {
    ...mileageForm.value,
    claimType,
    driveDate: String(c.drive_date || '').slice(0, 10),
    schoolOrganizationId: c.school_organization_id ? Number(c.school_organization_id) : null,
    tripStructure:c.trip_structure==='unknown'?'':c.trip_structure||'',
    officeLocationId: c.office_location_id ? Number(c.office_location_id) : null,
    tierLevel: c.tier_level === null || c.tier_level === undefined ? null : Number(c.tier_level),
    miles: String((c.miles ?? c.eligible_miles ?? '') || ''),
    roundTrip: !!c.round_trip,
    startLocation: String(c.start_location || ''),
    endLocation: String(c.end_location || ''),
    notes: String(c.notes || ''),
    tripApprovedBy: String(c.trip_approved_by || ''),
    tripPreapproved:
      c.trip_preapproved === null || c.trip_preapproved === undefined
        ? null
        : (Number(c.trip_preapproved) === 1 || c.trip_preapproved === true),
    tripPurpose: String(c.trip_purpose || ''),
    costCenter: String(c.cost_center || ''),
    attestation: false
  };
};

const switchToSchoolMileage = async () => {
  const keepDate = mileageForm.value.driveDate;
  await openMileageModal('school_travel');
  if (keepDate) mileageForm.value.driveDate = keepDate;
};

const closeMileageModal = () => {
  showMileageModal.value = false;
  editingHomeAddress.value = false;
  schoolTravelManualMilesMode.value = false;
  schoolTravelManualMilesReason.value = '';
  mileageAttachmentFile.value = null;
  emit('mileage-modal-closed');
};

const loadMileageClaims = async () => {
  if (!agencyId.value) return;
  try {
    mileageClaimsLoading.value = true;
    mileageClaimsError.value = '';
    await loadMyMileageRates();
    const resp = await api.get('/payroll/me/mileage-claims', { params: { agencyId: agencyId.value } });
    mileageClaims.value = resp.data || [];
  } catch (e) {
    mileageClaimsError.value = e.response?.data?.error?.message || e.message || 'Failed to load mileage submissions';
    mileageClaims.value = [];
  } finally {
    mileageClaimsLoading.value = false;
  }
};

const loadMileageSchools = async () => {
  if (!agencyId.value) return;
  try {
    const resp = await api.get('/payroll/me/assigned-schools', { params: { agencyId: agencyId.value } });
    mileageSchools.value = resp.data || [];
  } catch {
    mileageSchools.value = [];
  }
};

const loadMileageOffices = async () => {
  if (!agencyId.value) return;
  try {
    const resp = await api.get('/payroll/office-locations', { params: { agencyId: agencyId.value } });
    mileageOffices.value = resp.data || [];
  } catch {
    mileageOffices.value = [];
  }
};

const loadMileageAssignedOffices = async () => {
  if (!agencyId.value) return;
  try {
    const resp = await api.get('/payroll/me/assigned-offices', { params: { agencyId: agencyId.value } });
    mileageAssignedOffices.value = resp.data || [];
  } catch {
    mileageAssignedOffices.value = [];
  }
};

const loadMyHomeAddress = async () => {
  try {
    const resp = await api.get('/payroll/me/home-address');
    const d = resp.data || {};
    mileageForm.value.homeStreetAddress = d.homeStreetAddress || '';
    mileageForm.value.homeCity = d.homeCity || '';
    mileageForm.value.homeState = d.homeState || '';
    mileageForm.value.homePostalCode = d.homePostalCode || '';

    lastLoadedHomeAddress.value = {
      homeStreetAddress: mileageForm.value.homeStreetAddress || '',
      homeCity: mileageForm.value.homeCity || '',
      homeState: mileageForm.value.homeState || '',
      homePostalCode: mileageForm.value.homePostalCode || ''
    };

    // If none on file, default to editing so user can enter+save immediately.
    if (mileageForm.value.claimType === 'school_travel') {
      editingHomeAddress.value = !hasHomeAddress.value;
    }
  } catch {
    // Best-effort.
  }
};

const hasHomeAddress = computed(() => {
  const s = String(mileageForm.value.homeStreetAddress || '').trim();
  const c = String(mileageForm.value.homeCity || '').trim();
  const st = String(mileageForm.value.homeState || '').trim();
  const z = String(mileageForm.value.homePostalCode || '').trim();
  return Boolean(s && c && st && z);
});

const cancelHomeAddressEdit = () => {
  mileageForm.value.homeStreetAddress = lastLoadedHomeAddress.value.homeStreetAddress || '';
  mileageForm.value.homeCity = lastLoadedHomeAddress.value.homeCity || '';
  mileageForm.value.homeState = lastLoadedHomeAddress.value.homeState || '';
  mileageForm.value.homePostalCode = lastLoadedHomeAddress.value.homePostalCode || '';
  editingHomeAddress.value = false;
};

const saveHomeAddress = async () => {
  try {
    savingHomeAddress.value = true;
    await api.put('/payroll/me/home-address', {
      homeStreetAddress: mileageForm.value.homeStreetAddress,
      homeCity: mileageForm.value.homeCity,
      homeState: mileageForm.value.homeState,
      homePostalCode: mileageForm.value.homePostalCode
    });

    lastLoadedHomeAddress.value = {
      homeStreetAddress: mileageForm.value.homeStreetAddress || '',
      homeCity: mileageForm.value.homeCity || '',
      homeState: mileageForm.value.homeState || '',
      homePostalCode: mileageForm.value.homePostalCode || ''
    };
    editingHomeAddress.value = false;
  } catch (e) {
    submitMileageError.value = e.response?.data?.error?.message || e.message || 'Failed to save home address';
  } finally {
    savingHomeAddress.value = false;
  }
};

const submitMileage = async () => {
  if (!agencyId.value) return;
  try {
    submittingMileage.value = true;
    submitMileageError.value = '';
    if (mileageForm.value.claimType !== 'school_travel') {
      if (!String(mileageForm.value.tripApprovedBy || '').trim()) {
        submitMileageError.value = 'Trip approver is required for Other Mileage.';
        return;
      }
      if (mileageForm.value.tripPreapproved !== true && mileageForm.value.tripPreapproved !== false) {
        submitMileageError.value = 'Please select whether the trip was pre-approved.';
        return;
      }
      if (!String(mileageForm.value.tripPurpose || '').trim()) {
        submitMileageError.value = 'Trip purpose is required for Other Mileage.';
        return;
      }
    }
    if (mileageForm.value.claimType === 'school_travel') {
      if(!['single_school_round_trip','multiple_stops'].includes(mileageForm.value.tripStructure)){submitMileageError.value='Choose whether this was one school round trip or multiple stops.';return;}
      if (!mileageForm.value.schoolOrganizationId) {
        submitMileageError.value = 'Choose a school.';
        return;
      }
      if (!schoolTravelManualMilesMode.value && !hasHomeAddress.value) {
        submitMileageError.value = 'Home address is required for School Mileage. Click “Enter home address” and save it first.';
        return;
      }
      if (schoolTravelManualMilesMode.value) {
        const n = Number(mileageForm.value.miles);
        if (!Number.isFinite(n) || n < 0) {
          submitMileageError.value = 'Enter a non-negative number of miles.';
          return;
        }
      }
    }
    const payload = {
      agencyId: agencyId.value,
      claimType: mileageForm.value.claimType || 'school_travel',
      driveDate: mileageForm.value.driveDate,
      schoolOrganizationId: mileageForm.value.schoolOrganizationId,
      tripStructure:mileageForm.value.tripStructure,
      officeLocationId: mileageForm.value.officeLocationId,
      tierLevel: mileageForm.value.tierLevel,
      miles: mileageForm.value.miles,
      roundTrip: !!mileageForm.value.roundTrip,
      startLocation: mileageForm.value.startLocation,
      endLocation: mileageForm.value.endLocation,
      notes: mileageForm.value.notes,
      tripApprovedBy: mileageForm.value.tripApprovedBy,
      tripPreapproved: mileageForm.value.tripPreapproved,
      tripPurpose: mileageForm.value.tripPurpose,
      costCenter: mileageForm.value.costCenter,
      attestation: !!mileageForm.value.attestation
    };

    let resp;
    if (payload.claimType !== 'school_travel') {
      const fd = new FormData();
      Object.entries(payload).forEach(([k, v]) => {
        if (v === null || v === undefined) return;
        if (typeof v === 'boolean') fd.append(k, v ? '1' : '0');
        else fd.append(k, String(v));
      });
      if (mileageAttachmentFile.value) {
        fd.append('attachment', mileageAttachmentFile.value);
      }
      resp = await api.post('/payroll/me/mileage-claims', fd);
    } else {
      resp = await api.post('/payroll/me/mileage-claims', payload);
    }
    emit('mileage-submitted');
    closeMileageModal();
    mileageAttachmentFile.value = null;
    const warn = resp?.data?.submissionWarning ? String(resp.data.submissionWarning) : '';
    submitSuccess.value = warn
      ? `Mileage submission sent. Note: ${warn}`
      : 'Mileage submission sent successfully. Payroll will review and approve it before it is added to a pay period.';
    window.setTimeout(() => { submitSuccess.value = ''; }, 5000);
    await loadMileageClaims();
  } catch (e) {
    let msg = e.response?.data?.error?.message;
    // Some proxies mislabel error bodies, leaving axios with a raw string instead of JSON.
    if (!msg && typeof e.response?.data === 'string') {
      const raw = String(e.response.data || '').trim();
      try {
        msg = JSON.parse(raw)?.error?.message || null;
      } catch {
        msg = raw ? raw.slice(0, 400) : null;
      }
    }
    msg = msg || e.message || 'Failed to submit mileage';
    const s = String(msg || '');
    // If auto mileage isn't available, switch into manual miles mode without closing the modal.
    // Backend uses 409s for business-rule blocks like missing addresses or missing Maps key.
    if (
      s.includes('GOOGLE_MAPS_API_KEY') ||
      s.includes('School address is not configured') ||
      s.includes('Office address is not configured') ||
      s.includes('Home address is required') ||
      s.includes('Failed to compute distance') ||
      s.includes('Distance lookup failed')
    ) {
      schoolTravelManualMilesMode.value = true;
      schoolTravelManualMilesReason.value = s;
      submitMileageError.value = 'Automatic mileage is unavailable. Enter eligible miles manually below and resubmit.';
      return;
    }
    submitMileageError.value = msg;
  } finally {
    submittingMileage.value = false;
  }
};

const openMedcancelModal = () => {
  submitMedcancelError.value = '';
  const today = new Date();
  const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  medcancelForm.value = {
    claimDate: ymd,
    schoolOrganizationId: null,
    items: [{ missedServiceCode: '90832', clientInitials: '', sessionTime: '', note: '', attestation: false }]
  };
  showMedcancelModal.value = true;
};

const openEditMedcancelClaim = async (c) => {
  if (!c?.id) return;
  submitMedcancelError.value = '';
  await loadMileageSchools();
  const items = Array.isArray(c.items) ? c.items : [];
  medcancelForm.value = {
    claimDate: dateYmd(c.claim_date),
    schoolOrganizationId: c.school_organization_id ? Number(c.school_organization_id) : null,
    items: (items.length ? items : [{}]).map((it) => ({
      missedServiceCode: String(it?.missed_service_code || it?.missedServiceCode || '90832'),
      clientInitials: String(it?.client_initials || it?.clientInitials || ''),
      sessionTime: String(it?.session_time || it?.sessionTime || ''),
      note: String(it?.note || ''),
      attestation: false
    }))
  };
  showMedcancelModal.value = true;
};

const closeMedcancelModal = () => {
  showMedcancelModal.value = false;
  emit('medcancel-modal-closed');
};

const receiptUrl = (c) => {
  const raw = String(c?.receipt_file_path || '').trim();
  if (!raw) return '';
  if (raw.startsWith('/uploads/')) return raw;
  if (raw.startsWith('uploads/')) return `/uploads/${raw.substring('uploads/'.length)}`;
  return `/uploads/${raw}`;
};

const openReimbursementModal = () => {
  submitReimbursementError.value = '';
  editingReimbursementClaimId.value = null;
  editingReimbursementExistingReceiptPath.value = '';
  const today = new Date();
  const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  reimbursementForm.value = {
    expenseDate: ymd,
    amount: '',
    paymentMethod: null,
    vendor: '',
    purchaseApprovedBy: '',
    purchasePreapproved: null,
    projectRef: '',
    reason: '',
    splits: [{ category: '', amount: '' }],
    notes: '',
    attestation: false,
    receiptFile: null,
    receiptName: ''
  };
  showReimbursementModal.value = true;
};

const openEditReimbursementModal = (c) => {
  if (!c?.id) return;
  submitReimbursementError.value = '';
  editingReimbursementClaimId.value = Number(c.id);
  editingReimbursementExistingReceiptPath.value = String(c.receipt_file_path || '').trim();
  let splits = [{ category: '', amount: '' }];
  try {
    const raw = c.splits_json || c.splitsJson || c.splits || null;
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : (Array.isArray(raw) ? raw : null);
    if (Array.isArray(parsed) && parsed.length) {
      splits = parsed.map((s) => ({ category: String(s?.category || ''), amount: String(s?.amount ?? '') }));
    }
  } catch {
    splits = [{ category: '', amount: '' }];
  }
  reimbursementForm.value = {
    expenseDate: String(c.expense_date || '').slice(0, 10),
    amount: String(c.amount ?? ''),
    paymentMethod: c.payment_method || null,
    vendor: c.vendor || '',
    purchaseApprovedBy: c.purchase_approved_by || '',
    purchasePreapproved:
      c.purchase_preapproved === null || c.purchase_preapproved === undefined
        ? null
        : (Number(c.purchase_preapproved) === 1 || c.purchase_preapproved === true),
    projectRef: c.project_ref || '',
    reason: c.reason || '',
    splits,
    notes: c.notes || '',
    attestation: false,
    receiptFile: null,
    receiptName: ''
  };
  showReimbursementModal.value = true;
};

const closeReimbursementModal = () => {
  showReimbursementModal.value = false;
  editingReimbursementClaimId.value = null;
  editingReimbursementExistingReceiptPath.value = '';
  emit('reimbursement-modal-closed');
};

const onReceiptPick = (e) => {
  const file = e?.target?.files?.[0] || null;
  reimbursementForm.value.receiptFile = file;
  reimbursementForm.value.receiptName = file?.name || '';
};

const openCompanyCardExpenseModal = () => {
  submitCompanyCardExpenseError.value = '';
  editingCompanyCardExpenseId.value = null;
  editingCompanyCardExistingReceiptPath.value = '';
  const today = new Date();
  const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  companyCardExpenseForm.value = {
    expenseDate: ymd,
    amount: '',
    paymentMethod: 'company_card',
    vendor: '',
    supervisorName: '',
    projectRef: '',
    splits: [{ category: '', amount: '' }],
    purpose: '',
    notes: '',
    attestation: false,
    receiptFile: null,
    receiptName: ''
  };
  showCompanyCardExpenseModal.value = true;
};

const openEditCompanyCardExpenseModal = (c) => {
  if (!c?.id) return;
  submitCompanyCardExpenseError.value = '';
  editingCompanyCardExpenseId.value = Number(c.id);
  editingCompanyCardExistingReceiptPath.value = String(c.receipt_file_path || '').trim();
  let splits = [{ category: '', amount: '' }];
  try {
    const raw = c.splits_json || c.splitsJson || c.splits || null;
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : (Array.isArray(raw) ? raw : null);
    if (Array.isArray(parsed) && parsed.length) {
      splits = parsed.map((s) => ({ category: String(s?.category || ''), amount: String(s?.amount ?? '') }));
    }
  } catch {
    splits = [{ category: '', amount: '' }];
  }
  companyCardExpenseForm.value = {
    expenseDate: String(c.expense_date || '').slice(0, 10),
    amount: String(c.amount ?? ''),
    paymentMethod: 'company_card',
    vendor: c.vendor || '',
    supervisorName: c.supervisor_name || '',
    projectRef: c.project_ref || '',
    splits,
    purpose: c.purpose || '',
    notes: c.notes || '',
    attestation: false,
    receiptFile: null,
    receiptName: ''
  };
  showCompanyCardExpenseModal.value = true;
};

const closeCompanyCardExpenseModal = () => {
  showCompanyCardExpenseModal.value = false;
  editingCompanyCardExpenseId.value = null;
  editingCompanyCardExistingReceiptPath.value = '';
  emit('company-card-modal-closed');
};

const onCompanyCardReceiptPick = (e) => {
  const file = e?.target?.files?.[0] || null;
  companyCardExpenseForm.value.receiptFile = file;
  companyCardExpenseForm.value.receiptName = file?.name || '';
};

const loadReimbursementClaims = async () => {
  if (!agencyId.value) return;
  try {
    reimbursementClaimsLoading.value = true;
    reimbursementClaimsError.value = '';
    const resp = await api.get('/payroll/me/reimbursement-claims', { params: { agencyId: agencyId.value } });
    reimbursementClaims.value = resp.data || [];
  } catch (e) {
    reimbursementClaimsError.value = e.response?.data?.error?.message || e.message || 'Failed to load reimbursements';
    reimbursementClaims.value = [];
  } finally {
    reimbursementClaimsLoading.value = false;
  }
};

const loadCompanyCardExpenses = async () => {
  if (!agencyId.value) return;
  if (!submitUser.value?.companyCardEnabled) return;
  try {
    companyCardExpensesLoading.value = true;
    companyCardExpensesError.value = '';
    const resp = await api.get('/payroll/me/company-card-expenses', { params: { agencyId: agencyId.value } });
    companyCardExpenses.value = resp.data || [];
  } catch (e) {
    companyCardExpensesError.value = e.response?.data?.error?.message || e.message || 'Failed to load company card expenses';
    companyCardExpenses.value = [];
  } finally {
    companyCardExpensesLoading.value = false;
  }
};

const submitReimbursement = async () => {
  if (!agencyId.value) return;
  try {
    submittingReimbursement.value = true;
    submitReimbursementError.value = '';

    const expenseDate = String(reimbursementForm.value.expenseDate || '').slice(0, 10);
    const amount = Number(reimbursementForm.value.amount || 0);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) {
      submitReimbursementError.value = 'Expense date is required.';
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      submitReimbursementError.value = 'Amount must be greater than 0.';
      return;
    }
    if (!String(reimbursementForm.value.paymentMethod || '').trim()) {
      submitReimbursementError.value = 'Payment method is required.';
      return;
    }
      if (!String(reimbursementForm.value.purchaseApprovedBy || '').trim()) {
        submitReimbursementError.value = 'Who approved this purchase is required.';
        return;
      }
      if (reimbursementForm.value.purchasePreapproved !== true && reimbursementForm.value.purchasePreapproved !== false) {
        submitReimbursementError.value = 'Please select whether the purchase was pre-approved.';
        return;
      }
      if (!String(reimbursementForm.value.vendor || '').trim()) {
        submitReimbursementError.value = 'Vendor is required.';
        return;
      }
      if (!String(reimbursementForm.value.reason || '').trim()) {
        submitReimbursementError.value = 'Reason is required.';
        return;
      }
    if (!String(reimbursementForm.value.notes || '').trim()) {
      submitReimbursementError.value = 'Notes are required.';
      return;
    }
    const hasExistingReceipt = !!String(editingReimbursementExistingReceiptPath.value || '').trim();
    if (!reimbursementForm.value.receiptFile && !(editingReimbursementClaimId.value && hasExistingReceipt)) {
      submitReimbursementError.value = 'Receipt file is required.';
      return;
    }
    if (!reimbursementForm.value.attestation) {
      submitReimbursementError.value = 'Attestation is required.';
      return;
    }

    const rawSplits = Array.isArray(reimbursementForm.value.splits) ? reimbursementForm.value.splits : [];
    const splits = rawSplits
      .map((s) => ({ category: String(s?.category || '').trim(), amount: Number(s?.amount || 0) }))
      .filter((s) => s.category && Number.isFinite(s.amount) && s.amount > 0);
    if (splits.length) {
      const sum = Math.round(splits.reduce((a, s) => a + Number(s.amount || 0), 0) * 100) / 100;
      const amt = Math.round(amount * 100) / 100;
      if (Math.abs(sum - amt) > 0.009) {
        submitReimbursementError.value = `Category splits must add up to ${amt.toFixed(2)}.`;
        return;
      }
    }

    const fd = new FormData();
    fd.append('agencyId', String(agencyId.value));
    fd.append('expenseDate', expenseDate);
    fd.append('amount', String(amount));
    fd.append('paymentMethod', String(reimbursementForm.value.paymentMethod || '').trim());
    if (String(reimbursementForm.value.vendor || '').trim()) {
      fd.append('vendor', String(reimbursementForm.value.vendor || '').trim());
    } else {
      fd.append('vendor', '');
    }
    fd.append('purchaseApprovedBy', String(reimbursementForm.value.purchaseApprovedBy || '').trim());
    fd.append('purchasePreapproved', reimbursementForm.value.purchasePreapproved ? '1' : '0');
    if (String(reimbursementForm.value.projectRef || '').trim()) fd.append('projectRef', String(reimbursementForm.value.projectRef || '').trim());
    fd.append('reason', String(reimbursementForm.value.reason || '').trim());
    if (splits.length) fd.append('splits', JSON.stringify(splits));
    fd.append('notes', String(reimbursementForm.value.notes || '').trim());
    fd.append('attestation', reimbursementForm.value.attestation ? '1' : '0');
    if (reimbursementForm.value.receiptFile) fd.append('receipt', reimbursementForm.value.receiptFile);

    if (editingReimbursementClaimId.value) {
      await api.put(`/payroll/me/reimbursement-claims/${editingReimbursementClaimId.value}`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
    } else {
      await api.post('/payroll/me/reimbursement-claims', fd, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
    }

    emit('reimbursement-submitted');
    showReimbursementModal.value = false;
    editingReimbursementClaimId.value = null;
    editingReimbursementExistingReceiptPath.value = '';
    submitSuccess.value = 'Reimbursement submitted successfully. Payroll will review and approve it before it is added to a pay period.';
    window.setTimeout(() => { submitSuccess.value = ''; }, 5000);
    await loadReimbursementClaims();
  } catch (e) {
    submitReimbursementError.value = e.response?.data?.error?.message || e.message || 'Failed to submit reimbursement';
  } finally {
    submittingReimbursement.value = false;
  }
};

const submitCompanyCardExpense = async () => {
  if (!agencyId.value) return;
  try {
    submittingCompanyCardExpense.value = true;
    submitCompanyCardExpenseError.value = '';

    const expenseDate = String(companyCardExpenseForm.value.expenseDate || '').slice(0, 10);
    const amount = Number(companyCardExpenseForm.value.amount || 0);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) {
      submitCompanyCardExpenseError.value = 'Expense date is required.';
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      submitCompanyCardExpenseError.value = 'Amount must be greater than 0.';
      return;
    }
    if (!String(companyCardExpenseForm.value.supervisorName || '').trim()) {
      submitCompanyCardExpenseError.value = 'Supervisor / approver is required.';
      return;
    }
    if (!String(companyCardExpenseForm.value.purpose || '').trim()) {
      submitCompanyCardExpenseError.value = 'Reason / purpose is required.';
      return;
    }
    if (!String(companyCardExpenseForm.value.notes || '').trim()) {
      submitCompanyCardExpenseError.value = 'Notes are required.';
      return;
    }
    const hasExistingReceipt = !!String(editingCompanyCardExistingReceiptPath.value || '').trim();
    if (!companyCardExpenseForm.value.receiptFile && !(editingCompanyCardExpenseId.value && hasExistingReceipt)) {
      submitCompanyCardExpenseError.value = 'Receipt file is required.';
      return;
    }
    if (!companyCardExpenseForm.value.attestation) {
      submitCompanyCardExpenseError.value = 'Attestation is required.';
      return;
    }

    const rawSplits = Array.isArray(companyCardExpenseForm.value.splits) ? companyCardExpenseForm.value.splits : [];
    const splits = rawSplits
      .map((s) => ({ category: String(s?.category || '').trim(), amount: Number(s?.amount || 0) }))
      .filter((s) => s.category && Number.isFinite(s.amount) && s.amount > 0);
    if (splits.length) {
      const sum = Math.round(splits.reduce((a, s) => a + Number(s.amount || 0), 0) * 100) / 100;
      const amt = Math.round(amount * 100) / 100;
      if (Math.abs(sum - amt) > 0.009) {
        submitCompanyCardExpenseError.value = `Category splits must add up to ${amt.toFixed(2)}.`;
        return;
      }
    }

    const fd = new FormData();
    fd.append('agencyId', String(agencyId.value));
    fd.append('expenseDate', expenseDate);
    fd.append('amount', String(amount));
    if (String(companyCardExpenseForm.value.vendor || '').trim()) fd.append('vendor', String(companyCardExpenseForm.value.vendor || '').trim());
    fd.append('paymentMethod', 'company_card');
    fd.append('supervisorName', String(companyCardExpenseForm.value.supervisorName || '').trim());
    if (String(companyCardExpenseForm.value.projectRef || '').trim()) fd.append('projectRef', String(companyCardExpenseForm.value.projectRef || '').trim());
    if (splits.length) fd.append('splits', JSON.stringify(splits));
    fd.append('purpose', String(companyCardExpenseForm.value.purpose || '').trim());
    fd.append('notes', String(companyCardExpenseForm.value.notes || '').trim());
    fd.append('attestation', companyCardExpenseForm.value.attestation ? '1' : '0');
    if (companyCardExpenseForm.value.receiptFile) fd.append('receipt', companyCardExpenseForm.value.receiptFile);

    if (editingCompanyCardExpenseId.value) {
      await api.put(`/payroll/me/company-card-expenses/${editingCompanyCardExpenseId.value}`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
    } else {
      await api.post('/payroll/me/company-card-expenses', fd, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
    }

    showCompanyCardExpenseModal.value = false;
    editingCompanyCardExpenseId.value = null;
    editingCompanyCardExistingReceiptPath.value = '';
    emit('company-card-submitted');
    submitSuccess.value = 'Company card expense submitted successfully. Admins can review it in payroll submissions.';
    window.setTimeout(() => { submitSuccess.value = ''; }, 5000);
    await loadCompanyCardExpenses();
  } catch (e) {
    submitCompanyCardExpenseError.value = e.response?.data?.error?.message || e.message || 'Failed to submit company card expense';
  } finally {
    submittingCompanyCardExpense.value = false;
  }
};

const withdrawCompanyCardExpense = async (c) => {
  if (!agencyId.value || !c?.id) return;
  const ok = window.confirm('Withdraw this company card expense submission? You can submit a new one if needed.');
  if (!ok) return;
  try {
    submitCompanyCardExpenseError.value = '';
    await api.delete(`/payroll/me/company-card-expenses/${c.id}`, { params: { agencyId: agencyId.value } });
    await loadCompanyCardExpenses();
  } catch (e) {
    submitCompanyCardExpenseError.value = e.response?.data?.error?.message || e.message || 'Failed to withdraw company card expense';
  }
};

const withdrawReimbursementClaim = async (c) => {
  if (!agencyId.value || !c?.id) return;
  const ok = window.confirm('Withdraw this reimbursement submission? You can submit a new one if needed.');
  if (!ok) return;
  try {
    submitReimbursementError.value = '';
    await api.delete(`/payroll/me/reimbursement-claims/${c.id}`, { params: { agencyId: agencyId.value } });
    await loadReimbursementClaims();
  } catch (e) {
    submitReimbursementError.value = e.response?.data?.error?.message || e.message || 'Failed to withdraw reimbursement';
  }
};

const loadTimeClaims = async () => {
  if (!agencyId.value) return;
  try {
    timeClaimsLoading.value = true;
    timeClaimsError.value = '';
    const resp = await api.get('/payroll/me/time-claims', { params: { agencyId: agencyId.value } });
    timeClaims.value = resp.data || [];
  } catch (e) {
    timeClaimsError.value = e.response?.data?.error?.message || e.message || 'Failed to load time claims';
    timeClaims.value = [];
  } finally {
    timeClaimsLoading.value = false;
  }
};

const loadEventTimeSessions = async () => {
  if (!agencyId.value) return;
  try {
    eventTimeLoading.value = true;
    eventTimeError.value = '';
    const resp = await api.get('/payroll/me/event-time', { params: { agencyId: agencyId.value } });
    eventTimeSessions.value = Array.isArray(resp.data?.sessions) ? resp.data.sessions : [];
  } catch (e) {
    eventTimeError.value = e.response?.data?.error?.message || e.message || 'Failed to load event time';
    eventTimeSessions.value = [];
  } finally {
    eventTimeLoading.value = false;
  }
};

const fmtShortDateTime = (iso, timezone) => {
  if (!iso) return '—';
  const full = formatBusinessDateTime(iso, timezone || SCHOOL_EVENT_FALLBACK_TIMEZONE);
  if (full === '—') return full;
  try {
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return full;
    return d.toLocaleString('en-US', {
      timeZone: timezone || SCHOOL_EVENT_FALLBACK_TIMEZONE,
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
  } catch {
    return full;
  }
};

const timeClaimTypeLabel = (c) => {
  const t = String(c?.claim_type || '').toLowerCase();
  if (t === 'meeting_training') {
    const code = String(c?.payload?.serviceCode || '').trim();
    const cat = String(c?.payload?.categoryLabel || '').trim();
    if (cat) return cat;
    if (code === 'Admin Time') return c.payload?.meetingType === 'Training' ? 'Training · Administrative time' : 'Administrative meeting';
    if (String(c?.payload?.source || '') === 'meeting_compensation_auto') return 'Auto meeting';
    return 'Meeting (auto)';
  }
  if (t === 'mentor_cpa_meeting') return 'Mentor/CPA Meeting';
  if (t === 'excess_holiday') return 'Excess time';
  if (t === 'service_correction') return 'Service correction';
  if (t === 'overtime_evaluation') return 'Overtime eval';
  if (t === 'holiday_pay') return 'Holiday pay';
  if (t === 'jury_duty') return 'Jury Duty';
  if (t === 'skill_builder_event') return 'Event time';
  if (t === 'indirect_time') {
    const cat = String(c?.payload?.categoryLabel || c?.payload?.categoryGroup || '').trim();
    if (cat === 'support_activity' || cat === 'Support Activity') return 'Support Activity';
    if (cat === 'supervision_note' || cat === 'Supervision Note Time') return 'Supervision Note Time';
    if (cat === 'indirect_service' || cat === 'Indirect Service') return 'Indirect Service';
    if (cat) return cat;
    const first = c?.payload?.allocations?.[0]?.serviceTypeLabel;
    return first ? `Log Time — ${first}` : 'Log Time';
  }
  return t ? t.replace(/_/g, ' ') : 'Time';
};

const isMeetingTimeClaim = (c) => {
  const t = String(c?.claim_type || '').toLowerCase();
  return t === 'meeting_training' || t === 'mentor_cpa_meeting';
};

const isNoTranscriptAvailableYet = (c) => {
  if (!isMeetingTimeClaim(c)) return false;
  const claimDate = String(c?.claim_date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(claimDate)) return false;
  const ageMs = Date.now() - new Date(`${claimDate}T00:00:00`).getTime();
  const oneDayMs = 24 * 60 * 60 * 1000;
  return Number.isFinite(ageMs) && ageMs >= oneDayMs;
};

const submitTimeClaim = async ({ claimType, claimDate, payload }) => {
  if (!agencyId.value) return;
  const replacingId = editingTimeClaimId.value;
  try {
    submittingTimeClaim.value = true;
    submitTimeClaimError.value = '';
    await api.post('/payroll/me/time-claims', {
      agencyId: agencyId.value,
      claimType,
      claimDate,
      payload
    });
    // If this was a resubmit, silently withdraw the old deferred/rejected claim.
    if (replacingId) {
      try {
        await api.delete(`/payroll/me/time-claims/${replacingId}`, {
          params: { agencyId: agencyId.value, hard: 1, confirmDelete: 'DELETE' }
        });
      } catch { /* ignore — old claim may already be gone */ }
      editingTimeClaimId.value = null;
    }
    submitSuccess.value = 'Time claim submitted successfully. Payroll will review and approve it before it is added to a pay period.';
    window.setTimeout(() => { submitSuccess.value = ''; }, 5000);
    await loadTimeClaims();
  } catch (e) {
    submitTimeClaimError.value = e.response?.data?.error?.message || e.message || 'Failed to submit time claim';
  } finally {
    submittingTimeClaim.value = false;
  }
};

const showIndirectTimeEditModal = ref(false);
const editingIndirectTimeClaim = ref(null);

const canEditTimeClaim = (c) => {
  if (c?.event_travel_report_id) return false;
  const s = String(c?.status || '').toLowerCase();
  return ['submitted', 'deferred', 'rejected', 'withdrawn'].includes(s);
};

const canHardDeleteTimeClaim = (c) => {
  if (c?.claim_type === 'childcare_shift') return false;
  if (c?.event_travel_report_id) return false;
  const s = String(c?.status || '').toLowerCase();
  return ['withdrawn', 'deferred', 'rejected'].includes(s);
};

const closeIndirectTimeEditModal = () => {
  showIndirectTimeEditModal.value = false;
  editingIndirectTimeClaim.value = null;
};

const onIndirectTimeClaimSaved = async () => {
  submitSuccess.value = 'Indirect time updated. Awaiting payroll review before it is applied.';
  window.setTimeout(() => { submitSuccess.value = ''; }, 5000);
  await loadTimeClaims();
};

const withdrawTimeClaim = async (c) => {
  if (!agencyId.value || !c?.id) return;
  const ok = window.confirm(
    'Withdraw this time claim from payroll review?\n\nIt will stay in your submissions as “Needs resubmit” so you can edit and send it again. It will not be paid until you resubmit.'
  );
  if (!ok) return;
  try {
    submitTimeClaimError.value = '';
    await api.delete(`/payroll/me/time-claims/${c.id}`, { params: { agencyId: agencyId.value } });
    await loadTimeClaims();
  } catch (e) {
    submitTimeClaimError.value = e.response?.data?.error?.message || e.message || 'Failed to withdraw time claim';
  }
};

const hardDeleteTimeClaim = async (c) => {
  if (!agencyId.value || !c?.id) return;
  const first = window.confirm(
    'DELETE this time claim permanently?\n\nIf you delete it, this time cannot be paid. Prefer Withdraw + Edit & resubmit if you still want to be paid for this work.'
  );
  if (!first) return;
  const typed = window.prompt(
    'Type DELETE to permanently remove this claim. This cannot be undone and you will not be paid for this time.'
  );
  if (String(typed || '').trim().toUpperCase() !== 'DELETE') {
    window.alert('Delete cancelled. You must type DELETE to confirm.');
    return;
  }
  try {
    submitTimeClaimError.value = '';
    await api.delete(`/payroll/me/time-claims/${c.id}`, {
      params: { agencyId: agencyId.value, hard: 1, confirmDelete: 'DELETE' }
    });
    await loadTimeClaims();
  } catch (e) {
    submitTimeClaimError.value = e.response?.data?.error?.message || e.message || 'Failed to delete time claim';
  }
};

const minutesFromStartEnd = (startTime, endTime) => {
  const s = String(startTime || '').trim();
  const e = String(endTime || '').trim();
  if (!s || !e || !/^\d{1,2}:\d{2}$/.test(s) || !/^\d{1,2}:\d{2}$/.test(e)) return null;
  const [sh, sm] = s.split(':').map(Number);
  const [eh, em] = e.split(':').map(Number);
  const startMins = sh * 60 + sm;
  let endMins = eh * 60 + em;
  if (endMins <= startMins) endMins += 24 * 60; // span past midnight
  return endMins - startMins;
};

watch(
  () => [timeMeetingForm.value.startTime, timeMeetingForm.value.endTime],
  ([start, end]) => {
    if (start && end) {
      const mins = minutesFromStartEnd(start, end);
      if (mins != null && mins >= 1) {
        timeMeetingForm.value.totalMinutes = String(mins);
      }
    }
  },
  { deep: true }
);

const openTimeMeetingModal = () => {
  submitTimeClaimError.value = '';
  const today = new Date();
  const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  timeMeetingForm.value = {
    claimDate: ymd,
    meetingType: 'Training',
    mentorRole: 'intern_mentor',
    otherMeeting: '',
    approvedBy: '',
    outreachLocations: '',
    startTime: '',
    endTime: '',
    totalMinutes: '',
    platform: 'Google Meet',
    summary: '',
    attestation: false
  };
  showTimeMeetingModal.value = true;
};
const closeTimeMeetingModal = () => {
  showTimeMeetingModal.value = false;
  editingTimeClaimId.value = null;
  emit('time-modal-closed');
};

const openTimeExcessModal = (opts = {}) => {
  if (!opts.bypassDisabled && !timeClaimExcessEnabled.value) {
    submitTimeClaimError.value = 'Excess time claims are turned off for this organization.';
    emit('time-modal-closed');
    return;
  }
  submitTimeClaimError.value = '';
  const today = new Date();
  const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  timeExcessForm.value = {
    claimDate: ymd,
    serviceCode: '',
    units: 1,
    actualDirectMinutes: 0,
    actualIndirectMinutes: 0,
    reason: '',
    attestation: false
  };
  showTimeExcessModal.value = true;
  loadExcessRules();
};
const closeTimeExcessModal = () => {
  showTimeExcessModal.value = false;
  editingTimeClaimId.value = null;
  emit('time-modal-closed');
};

const openTimeCorrectionModal = (opts = {}) => {
  if (!opts.bypassDisabled && !timeClaimServiceCorrectionEnabled.value) {
    submitTimeClaimError.value = 'Service correction claims are turned off for this organization.';
    emit('time-modal-closed');
    return;
  }
  submitTimeClaimError.value = '';
  const today = new Date();
  const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  timeCorrectionForm.value = { ...timeCorrectionForm.value, claimDate: ymd, attestation: false };
  showTimeCorrectionModal.value = true;
};
const closeTimeCorrectionModal = () => {
  showTimeCorrectionModal.value = false;
  editingTimeClaimId.value = null;
  emit('time-modal-closed');
};

const loadAgencyHolidays = async () => {
  if (!agencyId.value) return;
  try {
    const resp = await api.get('/payroll/me/holidays', { params: { agencyId: agencyId.value } });
    agencyHolidays.value = resp?.data?.holidays || [];
  } catch {
    agencyHolidays.value = [];
  }
};

const openTimeOvertimeModal = () => {
  submitTimeClaimError.value = '';
  const today = new Date();
  const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  timeOvertimeForm.value = {
    claimDate: ymd,
    workedOver12Hours: false,
    daysHours: { mon: 0, tue: 0, wed: 0, thu: 0, fri: 0, sat: 0, sun: 0 },
    estimatedWorkweekHours: '',
    allDirectServiceRecorded: true,
    overtimeApproved: false,
    approvedBy: '',
    notesForPayroll: '',
    requestHolidayPay: false,
    holidayDate: '',
    holidayHoursWorked: 0,
    attestation: false
  };
  showTimeOvertimeModal.value = true;
  if (isOfficeStaff.value) loadAgencyHolidays();
};
const closeTimeOvertimeModal = () => {
  showTimeOvertimeModal.value = false;
  editingTimeClaimId.value = null;
  emit('time-modal-closed');
};

const openJuryDutyModal = () => {
  submitTimeClaimError.value = '';
  if (!editingTimeClaimId.value) {
    juryDutyForm.value = { claimDate: '', description: '', file: null, fileName: '', attestation: false };
  }
  showJuryDutyModal.value = true;
};
const closeJuryDutyModal = () => {
  showJuryDutyModal.value = false;
  editingTimeClaimId.value = null;
  emit('time-modal-closed');
};
const onJuryDutyFileChange = (e) => {
  const file = e?.target?.files?.[0] || null;
  juryDutyForm.value.file = file;
  juryDutyForm.value.fileName = file?.name || '';
};
const submitJuryDuty = async () => {
  if (!agencyId.value) return;
  submitTimeClaimError.value = '';
  const f = juryDutyForm.value;
  if (!f.claimDate || !f.description || !f.file || !f.attestation) {
    submitTimeClaimError.value = 'Please fill in all required fields and upload your court summons.';
    return;
  }
  try {
    submittingTimeClaim.value = true;
    const fd = new FormData();
    fd.append('agencyId', agencyId.value);
    fd.append('claimType', 'jury_duty');
    fd.append('claimDate', f.claimDate);
    fd.append('payload', JSON.stringify({ courtDate: f.claimDate, description: f.description, attestation: true }));
    fd.append('proof', f.file);
    const replacingId = editingTimeClaimId.value;
    await api.post('/payroll/me/time-claims', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
    if (replacingId) {
      try {
        await api.delete(`/payroll/me/time-claims/${replacingId}`, {
          params: { agencyId: agencyId.value, hard: 1, confirmDelete: 'DELETE' }
        });
      } catch { /* ignore */ }
      editingTimeClaimId.value = null;
    }
    submitSuccess.value = 'Jury duty claim submitted successfully. Payroll will review and approve it.';
    window.setTimeout(() => { submitSuccess.value = ''; }, 5000);
    await loadTimeClaims();
    emit('time-submitted');
    closeJuryDutyModal();
  } catch (e) {
    submitTimeClaimError.value = e.response?.data?.error?.message || e.message || 'Failed to submit jury duty claim';
  } finally {
    submittingTimeClaim.value = false;
  }
};

const openEditTimeClaim = (c) => {
  if (!c?.id) return;
  submitTimeClaimError.value = '';
  if (c.claim_type === 'childcare_shift') {
    editingTimeClaimId.value = null;
    const shiftId = Number(c.payload?.childcareShiftId);
    const slug = route.params.organizationSlug || agencyStore.currentAgency?.slug;
    if (!shiftId || !slug) { timeClaimsError.value = 'Choose this claim’s organization and open its childcare shift to request a correction.'; return; }
    router.push({path:`/${slug}/childcare`,query:{shiftId:String(shiftId),focus:'time-correction',claimId:String(c.id)}});
    return;
  }
  editingTimeClaimId.value = c.id; // track so we can auto-withdraw on successful resubmit
  const type = String(c.claim_type || '').toLowerCase();
  const payload = c.payload || {};
  if (type === 'indirect_time') {
    editingTimeClaimId.value = null;
    editingIndirectTimeClaim.value = c;
    showIndirectTimeEditModal.value = true;
    return;
  }
  if (type === 'skill_builder_event') {
    // Event time is auto-completed from the kiosk — never edited as a manual
    // time claim. Open the dedicated event-time editor instead so we don't
    // create a duplicate claim.
    editingTimeClaimId.value = null;
    const punchInId = Number(payload.kioskPunchInId);
    const session = (eventTimeSessions.value || []).find((s) => Number(s.punchInId) === punchInId);
    if (session) {
      openEventTimeEdit(session);
    } else {
      // Fall back to a session-like object built from the claim payload.
      openEventTimeEdit({
        punchInId,
        eventTitle: payload.eventTitle || 'Event',
        clockInAt: payload.clockInAt,
        clockOutAt: payload.clockOutAt,
        directHoursCap: payload.directHoursCap,
        directHours: payload.directHours,
        indirectHours: payload.indirectHours,
        directClaimStatus: c.status,
        indirectClaimStatus: c.status
      });
    }
    return;
  }
  if (type === 'meeting_training' || type === 'mentor_cpa_meeting') {
    openTimeMeetingModal();
    timeMeetingForm.value = {
      ...timeMeetingForm.value,
      claimDate: String(c.claim_date || '').slice(0, 10),
      meetingType: (type === 'mentor_cpa_meeting') ? 'Mentor/CPA Individual Meeting' : (payload.meetingType || 'Training'),
      mentorRole: payload.mentorRole || 'intern_mentor',
      otherMeeting: payload.otherMeeting || '',
      approvedBy: payload.approvedBy || '',
      outreachLocations: payload.outreachLocations || '',
      startTime: payload.startTime || '',
      endTime: payload.endTime || '',
      totalMinutes: String(payload.totalMinutes ?? ''),
      platform: payload.platform || 'Google Meet',
      summary: payload.summary || '',
      attestation: false
    };
    return;
  }
  if (type === 'excess_holiday') {
    openTimeExcessModal({ bypassDisabled: true });
    let items = Array.isArray(payload.items) ? payload.items : [];
    if (!items.length && (Number((payload.actualDirectMinutes ?? payload.directMinutes) ?? 0) > 0 || Number((payload.actualIndirectMinutes ?? payload.indirectMinutes) ?? 0) > 0)) {
      items = [{
        serviceCode: payload.serviceCode || '',
        units: (payload.units ?? 1),
        actualDirectMinutes: Number((payload.actualDirectMinutes ?? payload.directMinutes) ?? 0),
        actualIndirectMinutes: Number((payload.actualIndirectMinutes ?? payload.indirectMinutes) ?? 0)
      }];
    }
    const it = items[0] || {};
    timeExcessForm.value = {
      claimDate: String(c.claim_date || '').slice(0, 10),
      serviceCode: it.serviceCode || '',
      units: Math.max(1, Number(it.units || 1)),
      actualDirectMinutes: Number((it.actualDirectMinutes ?? it.directMinutes) ?? 0),
      actualIndirectMinutes: Number((it.actualIndirectMinutes ?? it.indirectMinutes) ?? 0),
      reason: payload.reason || '',
      attestation: false
    };
    return;
  }
  if (type === 'service_correction') {
    openTimeCorrectionModal({ bypassDisabled: true });
    timeCorrectionForm.value = {
      ...timeCorrectionForm.value,
      claimDate: String(c.claim_date || '').slice(0, 10),
      clientInitials: payload.clientInitials || '',
      originalService: payload.originalService || '',
      correctedService: payload.correctedService || '',
      duration: payload.duration || '',
      reason: payload.reason || '',
      attestation: false
    };
    return;
  }
  if (type === 'overtime_evaluation') {
    openTimeOvertimeModal();
    let dh = payload.daysHours || {};
    if (Object.keys(dh).length === 0 && payload.datesAndHours) {
      dh = parseDatesAndHoursToDaysHours(payload.datesAndHours);
    }
    timeOvertimeForm.value = {
      ...timeOvertimeForm.value,
      claimDate: String(c.claim_date || '').slice(0, 10),
      workedOver12Hours: !!payload.workedOver12Hours,
      daysHours: {
        mon: Number(dh.mon) || 0,
        tue: Number(dh.tue) || 0,
        wed: Number(dh.wed) || 0,
        thu: Number(dh.thu) || 0,
        fri: Number(dh.fri) || 0,
        sat: Number(dh.sat) || 0,
        sun: Number(dh.sun) || 0
      },
      estimatedWorkweekHours: String(payload.estimatedWorkweekHours ?? ''),
      allDirectServiceRecorded: payload.allDirectServiceRecorded === undefined ? true : !!payload.allDirectServiceRecorded,
      overtimeApproved: !!payload.overtimeApproved,
      approvedBy: payload.approvedBy || '',
      notesForPayroll: payload.notesForPayroll || '',
      requestHolidayPay: false,
      holidayDate: '',
      holidayHoursWorked: 0,
      attestation: false
    };
    return;
  }
  if (type === 'holiday_pay') {
    openTimeOvertimeModal();
    const hd = String(payload.holidayDate || c.claim_date || '').slice(0, 10);
    timeOvertimeForm.value = {
      ...timeOvertimeForm.value,
      claimDate: hd,
      workedOver12Hours: false,
      daysHours: { mon: 0, tue: 0, wed: 0, thu: 0, fri: 0, sat: 0, sun: 0 },
      estimatedWorkweekHours: '',
      allDirectServiceRecorded: true,
      overtimeApproved: false,
      approvedBy: '',
      notesForPayroll: '',
      requestHolidayPay: true,
      holidayDate: hd,
      holidayHoursWorked: Number(payload.hoursWorked || 0),
      attestation: false
    };
    return;
  }
  if (type === 'jury_duty') {
    juryDutyForm.value = {
      claimDate: String(c.claim_date || '').slice(0, 10),
      description: payload.description || '',
      file: null,
      fileName: payload.proofOriginalName || '',
      attestation: false
    };
    showJuryDutyModal.value = true;
    return;
  }
  // Fallback: open meeting modal
  editingTimeClaimId.value = null; // can't edit unknown types, clear tracking
  openTimeMeetingModal();
};

const submitTimeMeeting = async () => {
  submitTimeClaimError.value = '';
  const f = timeMeetingForm.value;
  let totalMinutes = Number(f.totalMinutes || 0);
  if (totalMinutes < 1 && f.startTime && f.endTime) {
    const computed = minutesFromStartEnd(f.startTime, f.endTime);
    if (computed != null && computed >= 1) totalMinutes = computed;
  }
  const isMentorCpaMeeting = String(f.meetingType || '').trim() === 'Mentor/CPA Individual Meeting';
  const isOutreach = String(f.meetingType || '').trim() === 'Outreach';
  if (isOutreach && (!String(f.approvedBy || '').trim() || !String(f.outreachLocations || '').trim() || !String(f.startTime || '').trim() || !String(f.endTime || '').trim())) {
    submitTimeClaimError.value = 'Outreach claims require approver, locations visited, start time, and end time.';
    return;
  }
  await submitTimeClaim({
    claimType: isMentorCpaMeeting ? 'mentor_cpa_meeting' : 'meeting_training',
    claimDate: f.claimDate,
    payload: {
      meetingType: f.meetingType,
      mentorRole: isMentorCpaMeeting ? f.mentorRole : null,
      otherMeeting: f.otherMeeting,
      approvedBy: isOutreach ? f.approvedBy : null,
      outreachLocations: isOutreach ? f.outreachLocations : null,
      startTime: f.startTime,
      endTime: f.endTime,
      totalMinutes,
      platform: f.platform,
      summary: f.summary,
      attestation: !!f.attestation
    }
  });
  if (!submitTimeClaimError.value) {
    emit('time-submitted');
    closeTimeMeetingModal();
  }
};

const submitTimeExcess = async () => {
  submitTimeClaimError.value = '';
  const f = timeExcessForm.value;
  await submitTimeClaim({
    claimType: 'excess_holiday',
    claimDate: f.claimDate,
    payload: {
      items: [{
        serviceCode: f.serviceCode,
        units: Math.max(1, Number(f.units || 1)),
        actualDirectMinutes: Number(f.actualDirectMinutes || 0),
        actualIndirectMinutes: Number(f.actualIndirectMinutes || 0)
      }],
      reason: f.reason,
      attestation: !!f.attestation
    }
  });
  if (!submitTimeClaimError.value) {
    emit('time-submitted');
    closeTimeExcessModal();
  }
};

const submitTimeCorrection = async () => {
  submitTimeClaimError.value = '';
  await submitTimeClaim({
    claimType: 'service_correction',
    claimDate: timeCorrectionForm.value.claimDate,
    payload: {
      clientInitials: timeCorrectionForm.value.clientInitials,
      originalService: timeCorrectionForm.value.originalService,
      correctedService: timeCorrectionForm.value.correctedService,
      duration: timeCorrectionForm.value.duration,
      reason: timeCorrectionForm.value.reason,
      attestation: !!timeCorrectionForm.value.attestation
    }
  });
  if (!submitTimeClaimError.value) {
    emit('time-submitted');
    closeTimeCorrectionModal();
  }
};

const submitTimeOvertime = async () => {
  submitTimeClaimError.value = '';
  const f = timeOvertimeForm.value;
  const datesAndHoursStr = serializeDaysHoursToDatesAndHours(f.claimDate, f.daysHours);
  if (!datesAndHoursStr.trim()) {
    submitTimeClaimError.value = 'Please enter a valid reference date and hours for each day.';
    return;
  }
  const payloadOvertime = {
    workedOver12Hours: !!f.workedOver12Hours,
    datesAndHours: datesAndHoursStr,
    daysHours: f.daysHours,
    estimatedWorkweekHours: Number(f.estimatedWorkweekHours || 0),
    overtimeApproved: !!f.overtimeApproved,
    approvedBy: f.approvedBy,
    notesForPayroll: f.notesForPayroll,
    attestation: !!f.attestation
  };
  if (overtimeTherapyNotesAttestationEnabled.value) {
    payloadOvertime.allDirectServiceRecorded = !!f.allDirectServiceRecorded;
  } else {
    payloadOvertime.allDirectServiceRecorded = null;
  }
  await submitTimeClaim({
    claimType: 'overtime_evaluation',
    claimDate: f.claimDate,
    payload: payloadOvertime
  });
  if (submitTimeClaimError.value) return;

  if (f.requestHolidayPay && f.holidayDate && Number(f.holidayHoursWorked || 0) > 0) {
    await submitTimeClaim({
      claimType: 'holiday_pay',
      claimDate: String(f.holidayDate).slice(0, 10),
      payload: {
        holidayDate: String(f.holidayDate).slice(0, 10),
        hoursWorked: Number(f.holidayHoursWorked || 0),
        attestation: !!f.attestation
      }
    });
  }

  if (!submitTimeClaimError.value) {
    emit('time-submitted');
    closeTimeOvertimeModal();
  }
};

const loadMedcancelClaims = async () => {
  if (!agencyId.value) return;
  try {
    medcancelClaimsLoading.value = true;
    medcancelClaimsError.value = '';
    const resp = await api.get('/payroll/me/medcancel-claims', { params: { agencyId: agencyId.value } });
    medcancelClaims.value = resp.data || [];
  } catch (e) {
    medcancelClaimsError.value = e.response?.data?.error?.message || e.message || 'Failed to load MedCancel submissions';
    medcancelClaims.value = [];
  } finally {
    medcancelClaimsLoading.value = false;
  }
};

const loadMedcancelPolicy = async () => {
  if (!agencyId.value) return;
  try {
    medcancelPolicyLoading.value = true;
    medcancelPolicyError.value = '';
    const resp = await api.get('/payroll/me/medcancel-policy', { params: { agencyId: agencyId.value } });
    medcancelPolicy.value = resp.data || null;
  } catch (e) {
    medcancelPolicyError.value = e.response?.data?.error?.message || e.message || 'Failed to load MedCancel policy';
    medcancelPolicy.value = null;
  } finally {
    medcancelPolicyLoading.value = false;
  }
};

const loadPto = async () => {
  if (!agencyId.value) return;
  try {
    ptoLoading.value = true;
    ptoError.value = '';
    const resp = await api.get('/payroll/me/pto-balances', { params: { agencyId: agencyId.value } });
    ptoPolicy.value = resp.data?.policy || null;
    ptoDefaultPayRate.value = Number(resp.data?.defaultPayRate || 0);
    ptoEffectivePayRate.value = Number(resp.data?.effectivePtoPayRate ?? resp.data?.defaultPayRate ?? 0);
    ptoAccount.value = resp.data?.account || null;
    ptoBalances.value = {
      sickHours: Number(resp.data?.balances?.sickHours || 0),
      trainingHours: Number(resp.data?.balances?.trainingHours || 0),
      schoolSupportHours:Number(resp.data?.balances?.schoolSupportHours||0),
      schoolSupportPendingHours:Number(resp.data?.balances?.schoolSupportPendingHours||0)
    };
  } catch (e) {
    ptoError.value = e.response?.data?.error?.message || e.message || 'Failed to load PTO';
    ptoPolicy.value = null;
    ptoDefaultPayRate.value = 0;
    ptoEffectivePayRate.value = 0;
    ptoAccount.value = null;
    ptoBalances.value = { sickHours: 0, trainingHours: 0 };
  } finally {
    ptoLoading.value = false;
  }
};

const loadPtoRequests = async () => {
  if (!agencyId.value) return;
  try {
    ptoRequestsLoading.value = true;
    ptoRequestsError.value = '';
    const resp = await api.get('/payroll/me/pto-requests', { params: { agencyId: agencyId.value } });
    ptoRequests.value = resp.data || [];
  } catch (e) {
    ptoRequestsError.value = e.response?.data?.error?.message || e.message || 'Failed to load PTO requests';
    ptoRequests.value = [];
  } finally {
    ptoRequestsLoading.value = false;
  }
};

const withdrawPtoRequest = async (r) => {
  if (!agencyId.value || !r?.id) return;
  const ok = window.confirm('Withdraw this PTO request? You can submit a new one if needed.');
  if (!ok) return;
  try {
    ptoRequestsError.value = '';
    await api.delete(`/payroll/me/pto-requests/${r.id}`, { params: { agencyId: agencyId.value } });
    await loadPtoRequests();
  } catch (e) {
    ptoRequestsError.value = e.response?.data?.error?.message || e.message || 'Failed to withdraw PTO request';
  }
};

const openEditPtoRequest = (r) => {
  if (!r?.id) return;
  submitPtoError.value = '';
  const rtype = String(r.request_type || '').toLowerCase();
  const existingItems = Array.isArray(r.items) ? r.items : [];
  editingPtoRequestId.value = r.id;

  if (rtype === 'training') {
    editingPtoExistingProofPath.value = r.proof_file_path || '';
    ptoTrainingForm.value = {
      items: existingItems.length
        ? existingItems.map((it) => ({ date: String(it?.request_date || it?.date || '').slice(0, 10), hours: Number(it?.hours || 0) }))
        : [{ date: '', hours: '' }],
      description: r.training_description || '',
      cost:r.training_cost??'',
      notes: r.notes || '',
      proofFile: null,
      proofName: r.proof_original_name || '',
      attestation: false
    };
    showPtoChooser.value = false;
    showPtoTrainingModal.value = true;
  } else {
    editingPtoExistingProofPath.value = '';
    ptoDateRequestType.value=r.request_type==='school_support'?'school_support':'sick';
    ptoSickForm.value = {
      items: existingItems.length
        ? existingItems.map((it) => ({ date: String(it?.request_date || it?.date || '').slice(0, 10), hours: Number(it?.hours || 0) }))
        : [{ date: '', hours: '' }],
      notes: r.notes || '',
      attestation: false
    };
    showPtoChooser.value = false;
    showPtoSickModal.value = true;
  }
};

const openPtoChooserModal = async () => {
  submitPtoError.value = '';
  await loadPto();
  showPtoChooser.value = true;
};
const closePtoChooserModal = () => {
  showPtoChooser.value = false;
  emit('pto-modal-closed');
};

const addPtoItem = (formRef) => {
  const form = formRef?.value ?? formRef;
  const next = Array.isArray(form?.items) ? form.items.slice() : [];
  next.push({ date: '', hours: '' });
  form.items = next;
};
const removePtoItem = (formRef, idx) => {
  const form = formRef?.value ?? formRef;
  const next = Array.isArray(form?.items) ? form.items.slice() : [];
  next.splice(idx, 1);
  form.items = next;
};

const openPtoSick = (type='sick') => {
  if(type==='school_support'){showPtoChooser.value=false;showSchoolSupportSubmit.value=true;return;}
  ptoDateRequestType.value=typeof type==='string'?type:'sick';
  submitPtoError.value = '';
  const today = new Date();
  const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  ptoSickForm.value = { items: [{ date: ymd, hours: '' }], notes: '', attestation: false };
  showPtoChooser.value = false;
  showPtoSickModal.value = true;
};
const closePtoSick = () => {
  showPtoSickModal.value = false;
  editingPtoRequestId.value = null;
  editingPtoExistingProofPath.value = '';
  emit('pto-modal-closed');
};

const openPtoTraining = () => {
  submitPtoError.value = '';
  if (ptoPolicy.value?.trainingPtoEnabled !== true) {
    submitPtoError.value = 'Training PTO is disabled for this organization.';
    showPtoChooser.value = false;
    return;
  }
  if (!ptoAccount.value?.training_pto_eligible) {
    submitPtoError.value = 'Training PTO is not enabled for your account.';
    showPtoChooser.value = false;
    return;
  }
  const today = new Date();
  const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  ptoTrainingForm.value = { items: [{ date: ymd, hours: '' }], description: '', notes: '', proofFile: null, proofName: '', attestation: false };
  showPtoChooser.value = false;
  showPtoTrainingModal.value = true;
};
const closePtoTraining = () => {
  showPtoTrainingModal.value = false;
  editingPtoRequestId.value = null;
  editingPtoExistingProofPath.value = '';
  emit('pto-modal-closed');
};

const onPtoProofPick = (e) => {
  const file = e?.target?.files?.[0] || null;
  ptoTrainingForm.value.proofFile = file;
  ptoTrainingForm.value.proofName = file?.name || '';
};

const submitPto = async ({ requestType, form }) => {
  if (!agencyId.value) return;
  const replacingPtoId = editingPtoRequestId.value;
  const existingProofPath = editingPtoExistingProofPath.value;
  try {
    submittingPtoRequest.value = true;
    submitPtoError.value = '';

    if (requestType === 'training' && ptoPolicy.value?.trainingPtoEnabled !== true) {
      submitPtoError.value = 'Training PTO is disabled for this organization.';
      return;
    }
    const items = (form.value.items || [])
      .map((it) => ({ date: String(it?.date || '').slice(0, 10), hours: Number(it?.hours || 0) }))
      .filter((it) => /^\d{4}-\d{2}-\d{2}$/.test(it.date) && Number.isFinite(it.hours) && it.hours > 0);

    if (!items.length) {
      submitPtoError.value = 'Add at least one PTO entry (date + hours).';
      return;
    }
    if (!form.value.attestation) {
      submitPtoError.value = 'Attestation is required.';
      return;
    }

    // Balance check — compare requested total against current available balance
    const totalRequested = items.reduce((s, it) => s + it.hours, 0);
    const currentBalance = Number(ptoBalances.value[requestType==='school_support'?'schoolSupportHours':requestType==='training'?'trainingHours':'sickHours']||0);
    const pendingHours = requestType === 'school_support' ? ptoRequests.value.filter(r=>['submitted','deferred'].includes(r.status)&&r.request_type==='school_support').reduce((n,r)=>n+Number(r.total_hours||0),0) : requestType === 'training' ? ptoPendingTrainingHours.value : ptoPendingSickHours.value;
    // When re-editing, the old request's hours are already counted in pending — subtract them so we don't double-count
    const replacingHours = replacingPtoId ? (() => {
      const old = (ptoRequests.value || []).find((r) => r.id === replacingPtoId);
      return Number(old?.total_hours || 0);
    })() : 0;
    const effectivePending = Math.max(0, pendingHours - replacingHours);
    const availableBalance = currentBalance - effectivePending;
    if (totalRequested > currentBalance) {
      const typeLabel = requestType === 'school_support' ? 'School Support Hours' : requestType === 'training' ? 'Training PTO' : 'Sick Leave';
      submitPtoError.value = `Insufficient ${typeLabel} balance. You have ${fmtNum(currentBalance)} hours available${effectivePending > 0 ? ` (${fmtNum(availableBalance)} after other pending requests)` : ''}. You requested ${fmtNum(totalRequested)} hours.`;
      return;
    }

    if (requestType === 'training') {
      if (!String(form.value.description || '').trim()) {
        submitPtoError.value = 'Training description is required.';
        return;
      }
      // Allow re-edit without re-uploading proof if one already exists
      if (!form.value.proofFile && !existingProofPath) {
        submitPtoError.value = 'Proof upload is required for Training PTO.';
        return;
      }
    }

    const fd = new FormData();
    fd.append('agencyId', String(agencyId.value));
    fd.append('requestType', requestType);
    if(requestType==='school_support'){form.value.submissionKey ||= crypto.randomUUID();fd.append('submissionKey',form.value.submissionKey);}
    fd.append('items', JSON.stringify(items));
    if (String(form.value.notes || '').trim()) fd.append('notes', String(form.value.notes || '').trim());
    if (requestType === 'training') {
      fd.append('trainingDescription', String(form.value.description || '').trim());
      if(form.value.cost!==undefined&&form.value.cost!=='')fd.append('trainingCost',String(form.value.cost));
      if (form.value.proofFile) {
        fd.append('proof', form.value.proofFile);
      } else if (existingProofPath) {
        fd.append('existingProofFilePath', existingProofPath);
      }
    }
    fd.append('policyAck', JSON.stringify({ attested: true }));

    await api.post('/payroll/me/pto-requests', fd, { headers: { 'Content-Type': 'multipart/form-data' } });

    // Auto-withdraw old deferred/rejected request on successful resubmit
    if (replacingPtoId) {
      try {
        await api.delete(`/payroll/me/pto-requests/${replacingPtoId}`, { params: { agencyId: agencyId.value } });
      } catch { /* ignore — old request may already be gone */ }
      editingPtoRequestId.value = null;
      editingPtoExistingProofPath.value = '';
    }

    emit('pto-submitted');
    showPtoSickModal.value = false;
    showPtoTrainingModal.value = false;
    submitSuccess.value = requestType==='school_support' ? 'School Support Hours added to payroll. Your bank has been updated.' : 'PTO request submitted successfully. Payroll will review and approve it.';
    window.setTimeout(() => { submitSuccess.value = ''; }, 5000);
    await Promise.all([loadPto(), loadPtoRequests()]);
  } catch (e) {
    submitPtoError.value = e.response?.data?.error?.message || e.message || 'Failed to submit PTO request';
  } finally {
    submittingPtoRequest.value = false;
  }
};

const submitPtoSick = async () => submitPto({ requestType: ptoDateRequestType.value, form: ptoSickForm });
const submitPtoTraining = async () => submitPto({ requestType: 'training', form: ptoTrainingForm });

const addMedcancelItem = () => {
  const next = Array.isArray(medcancelForm.value.items) ? medcancelForm.value.items.slice() : [];
  next.push({ missedServiceCode: '90832', clientInitials: '', sessionTime: '', note: '', attestation: false });
  medcancelForm.value.items = next;
};

const removeMedcancelItem = (idx) => {
  const next = Array.isArray(medcancelForm.value.items) ? medcancelForm.value.items.slice() : [];
  next.splice(idx, 1);
  medcancelForm.value.items = next;
};

const submitMedcancel = async () => {
  if (!agencyId.value) return;
  try {
    submittingMedcancel.value = true;
    submitMedcancelError.value = '';
    const items = Array.isArray(medcancelForm.value.items) ? medcancelForm.value.items : [];
    if (!items.length) {
      submitMedcancelError.value = 'Add at least one missed service.';
      return;
    }
    for (const it of items) {
      if (!String(it.missedServiceCode || '').trim()) {
        submitMedcancelError.value = 'Each missed service requires a code.';
        return;
      }
      if (!String(it.clientInitials || '').trim()) {
        submitMedcancelError.value = 'Each missed service requires client initials.';
        return;
      }
      if (!String(it.sessionTime || '').trim()) {
        submitMedcancelError.value = 'Each missed service requires the session time.';
        return;
      }
      if (!String(it.note || '').trim()) {
        submitMedcancelError.value = 'Each missed service requires a note.';
        return;
      }
      if (!it.attestation) {
        submitMedcancelError.value = 'Each missed service requires attestation.';
        return;
      }
    }
    await api.post('/payroll/me/medcancel-claims', {
      agencyId: agencyId.value,
      claimDate: medcancelForm.value.claimDate,
      schoolOrganizationId: medcancelForm.value.schoolOrganizationId,
      items: items.map((it) => ({
        missedServiceCode: String(it.missedServiceCode || '').trim(),
        clientInitials: String(it.clientInitials || '').trim(),
        sessionTime: String(it.sessionTime || '').trim(),
        note: String(it.note || '').trim(),
        attestation: !!it.attestation
      }))
    });
    emit('medcancel-submitted');
    showMedcancelModal.value = false;
    submitSuccess.value = 'Med Cancel submission sent successfully. Payroll will review and approve it before it is added to a pay period.';
    window.setTimeout(() => { submitSuccess.value = ''; }, 5000);
    await loadMedcancelClaims();
  } catch (e) {
    const msg = e.response?.data?.error?.message || e.message || 'Failed to submit MedCancel';
    submitMedcancelError.value = msg;
    const meta = e.response?.data?.error?.meta || null;
    if (meta) {
      // Helpful for debugging pay-period window issues in dev without spamming the UI.
      // eslint-disable-next-line no-console
      console.warn('MedCancel submission window meta:', meta);
    }
  } finally {
    submittingMedcancel.value = false;
  }
};

const withdrawMileageClaim = async (c) => {
  if (!agencyId.value || !c?.id) return;
  const ok = window.confirm('Withdraw this mileage submission? You can submit a new one if needed.');
  if (!ok) return;
  try {
    submitMileageError.value = '';
    await api.delete(`/payroll/me/mileage-claims/${c.id}`, { params: { agencyId: agencyId.value } });
    await loadMileageClaims();
  } catch (e) {
    submitMileageError.value = e.response?.data?.error?.message || e.message || 'Failed to withdraw mileage claim';
  }
};

const withdrawMedcancelClaim = async (c) => {
  if (!agencyId.value || !c?.id) return;
  const ok = window.confirm('Withdraw this Med Cancel submission? You can submit a new one if needed.');
  if (!ok) return;
  try {
    submitMedcancelError.value = '';
    await api.delete(`/payroll/me/medcancel-claims/${c.id}`, { params: { agencyId: agencyId.value } });
    await loadMedcancelClaims();
  } catch (e) {
    submitMedcancelError.value = e.response?.data?.error?.message || e.message || 'Failed to withdraw Med Cancel claim';
  }
};

const load = async () => {
  if (!agencyId.value) return;
  try {
    loading.value = true;
    error.value = '';
    const resp = await api.get('/payroll/me/periods', { params: { agencyId: agencyId.value } });
    periods.value = (resp.data || []).map((p) => {
      if (typeof p.breakdown === 'string') {
        try { p.breakdown = JSON.parse(p.breakdown); } catch { /* ignore */ }
      }
      return p;
    });
  } catch (e) {
    error.value = e.response?.data?.error?.message || e.message || 'Failed to load payroll';
  } finally {
    loading.value = false;
  }
};

const loadCurrentTier = async () => {
  if (!agencyId.value) return;
  try {
    const resp = await api.get('/payroll/me/current-tier', {
      params: { agencyId: agencyId.value },
      skipGlobalLoading: true
    });
    currentTierInfo.value = resp.data || null;
  } catch {
    currentTierInfo.value = null;
  }
};

const breakdownEl = ref(null);
const setBreakdownEl = (el) => {
  breakdownEl.value = el || null;
};

const toggle = async (id) => {
  const nid = Number(id);
  const cur = Number(expandedId.value);
  const next = (Number.isFinite(cur) && cur === nid) ? null : nid;
  expandedId.value = next;
  if (next != null) {
    await nextTick();
    breakdownEl.value?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  }
};

watch(agencyId, async () => {
  expandedId.value = null;
  await load();
  await loadCurrentTier();
  await loadMileageClaims();
  await loadMileageSchools();
  await loadMileageOffices();
  await loadMileageAssignedOffices();
  if (submitUser.value?.medcancelEnabled && medcancelEnabledForAgency.value) {
    await loadMedcancelPolicy();
    await loadMedcancelClaims();
  } else {
    medcancelClaims.value = [];
    medcancelClaimsError.value = '';
    medcancelPolicy.value = null;
    medcancelPolicyError.value = '';
  }
  await loadPto();
  await loadPtoRequests();
  await loadReimbursementClaims();
  await loadCompanyCardExpenses();
  await loadTimeClaims();
  await loadEventTimeSessions();
});

watch(
  () => route.query?.submission,
  async (v) => {
    if (!v || submitContext) return;
    await nextTick();
    const key = String(v || '');
    let opened = false;
    try {
      if (key === 'school_mileage') {
        if (!inSchoolEnabled.value) {
          submitMileageError.value = 'In-School submissions are disabled for this organization.';
          await openMileageModal('school_travel');
          opened = true;
        } else {
          await openMileageModal('school_travel');
          opened = true;
        }
      } else if (key === 'mileage') {
        await openMileageModal('standard');
        opened = true;
      } else if (key === 'medcancel') {
        if (!submitUser.value?.medcancelEnabled || !medcancelEnabledForAgency.value) {
          submitMedcancelError.value = 'Med Cancel is disabled for this organization.';
          return;
        }
        openMedcancelModal();
        opened = true;
      } else if (key === 'reimbursement') {
        openReimbursementModal();
        opened = true;
      } else if (key === 'company_card_expense') {
        openCompanyCardExpenseModal();
        opened = true;
      } else if (key === 'time_meeting_training') {
        openTimeMeetingModal();
        opened = true;
      } else if (key === 'time_excess_holiday') {
        if (!timeClaimExcessEnabled.value) {
          submitTimeClaimError.value = 'Excess time claims are turned off for this organization.';
          return;
        }
        openTimeExcessModal();
        opened = true;
      } else if (key === 'time_service_correction') {
        if (!timeClaimServiceCorrectionEnabled.value) {
          submitTimeClaimError.value = 'Service correction claims are turned off for this organization.';
          return;
        }
        openTimeCorrectionModal();
        opened = true;
      } else if (key === 'time_overtime_evaluation') {
        openTimeOvertimeModal();
        opened = true;
      } else if (key === 'time_jury_duty') {
        openJuryDutyModal();
        opened = true;
      } else if (key === 'pto') {
        await openPtoChooserModal();
        opened = true;
      }
    } catch (e) {
      console.error('[MyPayrollTab] submission modal error:', e);
      submitMileageError.value = submitMileageError.value || (e?.message || 'Failed to open form.');
      if (key === 'school_mileage' || key === 'mileage') opened = true;
    } finally {
      if (opened) {
        const next = { ...route.query };
        delete next.submission;
        router.replace({ query: next });
      }
    }
  },
  { immediate: true }
);

onMounted(async () => {
  await loadMyHomeAddress();
  await load();
  await loadCurrentTier();
  await loadMileageSchools();
  await loadMileageClaims();
  await loadMileageAssignedOffices();
  if (submitUser.value?.medcancelEnabled && medcancelEnabledForAgency.value) {
    await loadMedcancelPolicy();
    await loadMedcancelClaims();
  }
  await loadPto();
  await loadPtoRequests();
  await loadReimbursementClaims();
  await loadCompanyCardExpenses();
  await loadTimeClaims();

  // Open mileage modal immediately when mounted from Submit panel (no navigation).
  if (props.openMileageOnMount) {
    await nextTick();
    const claimType = props.openMileageOnMount === 'standard' ? 'standard' : 'school_travel';
    if (claimType === 'school_travel' && !inSchoolEnabled.value) {
      submitMileageError.value = 'In-School submissions are disabled for this organization.';
    }
    await openMileageModal(claimType);
  }
  // Open reimbursement modal immediately when mounted from Submit panel (no navigation).
  if (props.openReimbursementOnMount) {
    await nextTick();
    openReimbursementModal();
  }
  // Open medcancel modal immediately when mounted from Submit panel (no navigation).
  if (props.openMedcancelOnMount) {
    await nextTick();
    openMedcancelModal();
  }
  // Open PTO chooser modal immediately when mounted from Submit panel (no navigation).
  if (props.openPtoOnMount) {
    await nextTick();
    await openPtoChooserModal();
  }
  // Open company card expense modal immediately when mounted from Submit panel (no navigation).
  if (props.openCompanyCardOnMount) {
    await nextTick();
    openCompanyCardExpenseModal();
  }
  // Open time claim modal immediately when mounted from Submit panel (no navigation).
  if (props.openTimeOnMount) {
    await nextTick();
    const t = String(props.openTimeOnMount || '').toLowerCase();
    if (t === 'meeting') openTimeMeetingModal();
    else if (t === 'excess') openTimeExcessModal();
    else if (t === 'correction') openTimeCorrectionModal();
    else if (t === 'overtime') openTimeOvertimeModal();
    else if (t === 'jury_duty') openJuryDutyModal();
  }

  if (submitContext) return;

  // Fallback: if submission param is in URL but modal didn't open (e.g. route timing), open it now.
  const sub = String(route.query?.submission || '').trim();
  if (sub && !showMileageModal.value && !showMedcancelModal.value && !showReimbursementModal.value) {
    if (sub === 'school_mileage' && inSchoolEnabled.value) {
      await openMileageModal('school_travel');
      const next = { ...route.query };
      delete next.submission;
      router.replace({ query: next });
    } else if (sub === 'mileage') {
      await openMileageModal('standard');
      const next = { ...route.query };
      delete next.submission;
      router.replace({ query: next });
    }
  }

  // If we arrived here from the dashboard "View last paycheck" action, auto-expand once.
  const qp = route.query?.expandPayrollPeriodId;
  const pid = qp ? parseInt(String(qp), 10) : null;
  if (pid) {
    expandedId.value = pid;
    const next = { ...route.query };
    delete next.expandPayrollPeriodId;
    router.replace({ query: next });
  }

  // Deep-link from Log Time → edit this claim in My Payroll.
  const focusClaimId = Number(props.openTimeClaimId || route.query?.timeClaimId || 0);
  if (Number.isFinite(focusClaimId) && focusClaimId > 0) {
    await loadTimeClaims();
    await nextTick();
    const el = document.getElementById('payroll-section-time_claims');
    if (el?.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const row = (timeClaims.value || []).find((r) => Number(r.id) === focusClaimId);
    if (row) openEditTimeClaim(row);
    if (route.query?.timeClaimId) {
      const next = { ...route.query };
      delete next.timeClaimId;
      router.replace({ query: next }).catch(() => {});
    }
  }
});

async function focusTimeClaimById(rawId) {
  const id = Number(rawId || 0);
  if (!Number.isFinite(id) || id <= 0) return;
  await loadTimeClaims();
  await nextTick();
  const el = document.getElementById('payroll-section-time_claims');
  if (el?.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const row = (timeClaims.value || []).find((r) => Number(r.id) === id);
  if (row) openEditTimeClaim(row);
}

watch(
  () => props.openTimeClaimId,
  (raw) => { focusTimeClaimById(raw); }
);

watch(
  () => route.query?.timeClaimId,
  async (raw) => {
    if (!raw) return;
    await focusTimeClaimById(raw);
    const next = { ...route.query };
    delete next.timeClaimId;
    router.replace({ query: next }).catch(() => {});
  }
);
</script>

<style scoped>
.fundthred-dialog { border: 1px solid #cddde5; border-radius: 22px; padding: clamp(18px, 3vw, 32px); color: #0d203d; box-shadow: 0 24px 70px #0d203d35; max-height: 90dvh; overflow-y: auto; }
.fundthred-dialog::before { content: 'FundThred · Submit'; display: block; color: #087d76; font-size: 13px; font-weight: 750; letter-spacing: .07em; margin-bottom: 14px; }
.fundthred-dialog input:not([type=checkbox]):not([type=radio]), .fundthred-dialog select, .fundthred-dialog textarea { box-sizing: border-box; width: 100%; min-width: 0; min-height: 44px; border: 1px solid #c9d7e1; border-radius: 10px; padding: 10px 12px; font: inherit; background: #f8fbfd; color: #0d203d; }
.fundthred-dialog .btn-primary { background: #087d76; color: white; border-radius: 10px; min-height: 44px; }
@media (max-width: 640px) { .fundthred-modal-backdrop { padding: 10px; } .fundthred-dialog .field-row, .fundthred-dialog .grid2, .fundthred-dialog .grid3 { grid-template-columns: minmax(0, 1fr) !important; } .fundthred-dialog .btn { white-space: normal; } }

.my-payroll .header .subtitle {
  margin: 6px 0 0;
  color: var(--text-secondary);
}
.pay-tier-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px 14px;
  margin-bottom: 12px;
  padding: 10px 14px;
  border-radius: 10px;
  border: 1px solid var(--app-line, #bbf7d0);
  background: var(--app-surface-muted, #f0fdf4);
  font-size: 13px;
  color: var(--app-text-green, #166534);
}
.pay-tier-banner strong { font-size: 14px; }
.pay-tier-banner--grace {
  border-color: var(--app-line, #fde68a);
  background: var(--app-surface-muted, #fffbeb);
  color: var(--app-text-red, #92400e);
}
.pay-tier-banner--ooc {
  border-color: var(--app-line, #fecaca);
  background: var(--app-surface-muted, #fef2f2);
  color: var(--app-text-red, #991b1b);
}
.table-wrap {
  overflow: auto;
}
.table {
  width: 100%;
  min-width: 640px;
  border-collapse: collapse;
}
.table th {
  white-space: nowrap;
  font-weight: 600;
}
.table th,
.table td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
}
.mileage-row-submitted {
  background: var(--app-surface-muted, #e8f4fc);
}
.mileage-row-approved {
  background: var(--app-tint-green, #d4edda);
}
.mileage-row-returned {
  background: var(--app-tint-red, #ffe4cc);
}
.right {
  text-align: right;
}
.muted {
  color: var(--text-secondary);
}
.readonly-value {
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg-secondary, #f5f5f5);
  font-weight: 500;
}
.overtime-days-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 8px;
}
.overtime-day-cell {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.overtime-day-cell input {
  width: 100%;
  padding: 6px 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  font-size: 14px;
}
.overtime-day-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
}
.warn-box {
  border: 1px solid var(--app-line, #ffe58f);
  background: var(--app-tint-amber, #fffbe6);
  border-radius: 10px;
  padding: 10px 12px;
}
.current-unpaid-notes {
  border: 1px solid var(--app-line, #ffd8a8);
  background: var(--app-tint-amber, #fff4e6);
}
.current-unpaid-notes strong {
  color: var(--app-text-red, #b45309);
}
.old-notes-alert {
  border: 1px solid var(--app-line, #ffb5b5);
  background: var(--app-surface-muted, #ffecec);
}
.old-notes-alert strong {
  color: var(--app-text-red, #b42318);
  font-weight: 800;
}
.clickable {
  cursor: pointer;
}
.clickable:hover td {
  background: var(--app-surface-muted, #f9fafb);
}
.period-title {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}
.period-title .chev {
  color: var(--text-secondary);
  font-size: 12px;
}
.controls {
  display: flex;
  gap: 12px;
  margin: 10px 0;
  flex-wrap: wrap;
}
.control {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.control .label {
  font-size: 12px;
  color: var(--text-secondary);
}
select {
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--app-surface, #fff);
}
.badge {
  display: inline-block;
  margin-left: 6px;
  font-size: 11px;
  padding: 2px 6px;
  border-radius: 999px;
  border: 1px solid var(--border);
  color: var(--text-secondary);
}
.claims-grid {
  display: grid;
  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
  gap: 12px;
}
@media (max-width: 900px) {
  .claims-grid {
    grid-template-columns: 1fr;
  }
}
.claim-summary {
  list-style: none;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  cursor: pointer;
}
.claim-summary::-webkit-details-marker {
  display: none;
}
.claim-title {
  font-weight: 700;
  margin-bottom: 2px;
}
.claim-card[open] .claim-summary {
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border);
}
.claim-card {
  padding: 12px 14px;
}
.claim-card .muted {
  font-size: 12px;
}
.periods {
  margin-top: 10px;
  max-width: 980px;
  overflow-x: auto;
  min-width: 0;
}
.periods-head {
  display: grid;
  grid-template-columns: 1fr 240px 90px 140px;
  gap: 10px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
  font-size: 12px;
  color: var(--text-secondary);
}
.period-row {
  width: 100%;
  text-align: left;
  display: grid;
  grid-template-columns: 1fr 240px 90px 140px;
  gap: 10px;
  padding: 10px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--app-surface, white);
  margin-top: 10px;
  cursor: pointer;
}
.period-row.shade-a {
  background: var(--app-surface, #ffffff);
}
.period-row.shade-b {
  background: var(--app-surface-muted, #f8fafc);
}
.period-row:hover {
  background: var(--app-surface-muted, #f9fafb);
}
.period-row.active {
  border-color: #166534;
  background: var(--app-surface-muted, #f0fdf4);
  border-bottom-left-radius: 0;
  border-bottom-right-radius: 0;
}
.tier-cell {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.period-title .title strong {
  font-weight: 800;
}
@media (max-width: 860px) {
  .periods-head {
    display: none;
  }
  .period-row {
    grid-template-columns: 1fr;
  }
}
.paytype {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 8px;
}
.paytype-head,
.paytype-row {
  display: grid;
  grid-template-columns: 1fr 110px 140px 140px;
  gap: 10px;
  align-items: baseline;
}
.paytype-head {
  padding-bottom: 6px;
  border-bottom: 1px solid var(--border);
  font-size: 12px;
  color: var(--text-secondary);
}
.paytype-row .code {
  font-weight: 600;
}
.card {
  margin-top: 12px;
  background: var(--app-surface, white);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 14px;
}
.card-title {
  margin: 0 0 10px 0;
}
.row {
  margin: 6px 0;
}
.di-grid {
  display: grid;
  grid-template-columns: 1fr 110px 110px 110px;
  gap: 6px 10px;
  align-items: baseline;
}
.di-head {
  font-size: 12px;
  color: var(--text-secondary);
  padding-bottom: 4px;
  border-bottom: 1px solid var(--border);
}
.codes-wrap {
  width: 100%;
  max-width: 100%;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
}
.codes {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 680px;
}
.codes-head {
  display: grid;
  grid-template-columns: minmax(88px, 1fr) repeat(6, minmax(72px, 92px));
  gap: 6px;
  padding: 8px 0;
  border-bottom: 1px solid var(--border);
  font-size: 12px;
  color: var(--text-secondary);
}
.code-row {
  display: grid;
  grid-template-columns: minmax(88px, 1fr) repeat(6, minmax(72px, 92px));
  gap: 6px;
  align-items: baseline;
}
.code-row-note {
  grid-column: 1 / -1;
  font-size: 11px;
  padding: 0 0 8px 0;
  margin-top: -2px;
}
.code {
  font-weight: 600;
}
.adjustments {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--border);
}
.error-box {
  background: var(--app-surface-muted, #ffecec);
  border: 1px solid var(--app-line, #ffb5b5);
  padding: 10px 12px;
  border-radius: 10px;
  margin: 10px 0;
}

.pay-hub-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: flex-end;
  padding: 14px 16px;
  background: var(--app-surface, #fff);
  border: 1px solid var(--app-line, #e5e7eb);
  border-radius: 10px;
  margin-bottom: 14px;
}

.pay-hub-filters__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--app-muted, #6b7280);
}

.pay-hub-filters__field--grow {
  flex: 1;
  min-width: 200px;
}

.pay-hub-filters__select,
.pay-hub-filters__input {
  padding: 10px 12px;
  border: 1px solid var(--app-line, #e5e7eb);
  border-radius: 8px;
  font-size: 14px;
  background: var(--app-surface, #fff);
}

.pay-stub-breakdown {
  margin-top: 16px;
}

.pay-stub-breakdown--inline {
  margin: -1px 0 6px;
  border: 1px solid #166534;
  border-top: none;
  border-radius: 0 0 12px 12px;
  background: var(--app-surface-muted, #f0fdf4);
  padding: 14px 16px 16px;
  min-width: 0;
  max-width: 100%;
  overflow-x: auto;
}

.pay-stub-breakdown__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
  gap: 10px;
}

.pay-stub-breakdown__title {
  font-size: 14px;
  font-weight: 700;
  color: var(--app-text-green, #166534);
}

.pay-stub-breakdown__close {
  flex-shrink: 0;
  background: none;
  border: 1px solid var(--app-line, #bbf7d0);
  border-radius: 6px;
  color: var(--app-text-green, #166534);
  font-size: 18px;
  line-height: 1;
  padding: 2px 8px;
  cursor: pointer;
  transition: background 0.15s;
}
.pay-stub-breakdown__close:hover {
  background: var(--app-tint-green, #dcfce7);
}

:deep(.pay-hub__btn--primary) {
  background: #166534;
  color: #fff;
  border: none;
}
:deep(.pay-hub__btn--primary:hover) {
  background: #14532d;
}
:deep(.pay-hub__btn--ghost) {
  background: var(--app-surface, #fff);
  color: var(--app-ink, #374151);
  border: 1px solid var(--app-line, #e5e7eb);
}

:deep(.pay-hub__inline-check) {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-secondary);
  cursor: pointer;
  user-select: none;
}

.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.3);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  z-index: 50;
}
.modal {
  background: var(--app-surface, white);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 14px;
  width: min(900px, 100%);
  max-height: 90vh;
  overflow: auto;
}
.modal-header {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  align-items: flex-start;
}
.modal-title {
  font-weight: 700;
}
.hint {
  color: var(--text-secondary);
  font-size: 12px;
  margin-top: 4px;
}
.field-row {
  display: grid;
  gap: 10px;
}
.field label {
  display: block;
  font-size: 12px;
  color: var(--text-secondary);
  margin-bottom: 6px;
}
textarea {
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--app-surface, white);
  color: var(--text-primary);
}
.btn {
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--app-surface, white);
  color: var(--text-primary);
  cursor: pointer;
}
.btn.btn-primary {
  background: #111827;
  color: white;
  border-color: #111827;
}
.btn.btn-secondary {
  background: var(--app-surface-muted, #f9fafb);
}
.btn.btn-sm {
  padding: 6px 8px;
  font-size: 12px;
}
.actions {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
</style>
