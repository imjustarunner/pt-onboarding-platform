<template>
  <div class="tab-panel">
    <h2>Payroll</h2>
    <p class="section-description">Pay-period totals and service-code breakdown (admin/support only).</p>

    <div v-if="error" class="error-box">{{ error }}</div>
    <div v-if="loading" class="loading">Loading payroll...</div>

    <div v-else>
      <div class="field">
        <label>Agency</label>
        <select v-model="selectedAgencyId">
          <option v-for="a in payrollAgencyOptions" :key="a.id" :value="a.id">{{ a.name }}</option>
        </select>
      </div>

      <RecurringPayments :agency-id="selectedAgencyId" :user-id="userId" editable />
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Pay Period</th>
              <th>Status</th>
              <th class="right">Units</th>
              <th class="right">Total</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="p in periods" :key="p.id">
              <tr class="clickable" @click="toggleOpen(p)">
                <td>
                  <button class="period-toggle" type="button" :aria-expanded="openPeriodId === p.id"
                    :aria-controls="openPeriodId === p.id ? 'pay-detail-' + userId + '-' + p.id : undefined"
                    @click.stop="toggleOpen(p)">
                    <span aria-hidden="true">{{ openPeriodId === p.id ? '▾' : '▸' }}</span>
                    {{ periodTitle(p) }}
                  </button>
                  <div v-if="customPeriodLabel(p) && (p.period_start || p.period_end)" class="meta">{{ formatDateRange(p.period_start, p.period_end) }}</div>
                </td>
                <td>{{ p.status }}</td>
                <td class="right">{{ fmtNum(p.total_units) }}</td>
                <td class="right">{{ fmtMoney(p.total_amount) }}</td>
              </tr>
              <tr v-if="openPeriod && openPeriodId === p.id" :id="'pay-detail-' + userId + '-' + p.id" class="pay-period-detail">
                <td colspan="4">
                  <div class="breakdown-card">
                    <h3 class="breakdown-title">Pay breakdown · {{ periodTitle(openPeriod) }}</h3>
                    <div>
                      <div class="row"><strong>Total Pay:</strong> {{ fmtMoney(openPeriod.total_amount ?? 0) }}</div>
                      <div class="row"><strong>Total Credits/Hours:</strong> {{ fmtNum(openPeriod.total_hours ?? 0) }}</div>
                      <div class="row"><strong>Tier Credits (Final):</strong> {{ fmtNum(openPeriod.tier_credits_final ?? openPeriod.tier_credits_current ?? 0) }}</div>

                      <div
                        class="warn-box"
                        v-if="openPeriod.breakdown && openPeriod.breakdown.__priorStillUnpaid && (openPeriod.breakdown.__priorStillUnpaid.totalUnits || 0) > 0"
                        style="margin-top: 10px; border: 1px solid #ffb5b5; background: #ffecec;"
                      >
                        <div>
                          <strong>Unpaid when the prior payroll was posted (historical):</strong>
                          {{ fmtNum(openPeriod.breakdown.__priorStillUnpaid.totalUnits) }} units
                        </div>
                        <div class="muted" style="margin-top: 4px;" v-if="openPeriod.breakdown.__priorStillUnpaid.periodStart">
                          {{ formatDateRange(openPeriod.breakdown.__priorStillUnpaid.periodStart, openPeriod.breakdown.__priorStillUnpaid.periodEnd) }}
                        </div>
                        <div class="muted" style="margin-top: 6px;" v-if="(openPeriod.breakdown.__priorStillUnpaid.lines || []).length">
                          <div><strong>Details:</strong></div>
                          <div v-for="(l, i) in (openPeriod.breakdown.__priorStillUnpaid.lines || [])" :key="`prior-unpaid:${l.serviceCode}:${i}`">
                            - {{ l.serviceCode }}: {{ fmtNum(l.unpaidUnits) }} units
                          </div>
                        </div>
                      </div>

                      <div class="breakdown-grid" v-if="openPeriod.breakdown && openPeriod.breakdown.__tier" style="margin-top: 10px;">
                        <div class="breakdown-row" style="grid-template-columns: 1fr;">
                          <div class="code">Benefit Tier</div>
                          <div class="muted"><strong>{{ openPeriod.breakdown.__tier.label }}</strong></div>
                          <div class="muted"><strong>Status:</strong> {{ openPeriod.breakdown.__tier.status }}</div>
                        </div>
                      </div>

                      <AuricwellPayStubServices :services="openPeriod.breakdown?.__auricwellServices" />
                      <h4 class="breakdown-title" style="margin-top: 12px;">Service Codes</h4>
                      <div class="table-wrap" v-if="openPeriodServiceLines.length">
                        <table class="table">
                          <thead>
                            <tr>
                              <th>Code</th>
                              <th class="right">No Note</th>
                              <th class="right">Draft</th>
                              <th class="right">Finalized</th>
                              <th class="right">Credits/Hours</th>
                              <th class="right">Rate</th>
                              <th class="right">Amount</th>
                            </tr>
                          </thead>
                          <tbody>
                            <tr v-for="l in openPeriodServiceLines" :key="l.code">
                              <td class="code">{{ l.code }}</td>
                              <td class="right muted">{{ fmtNum(l.noNoteUnits ?? 0) }}</td>
                              <td class="right muted">{{ fmtNum(l.draftUnits ?? 0) }}</td>
                              <td class="right">{{ fmtNum(l.finalizedUnits ?? l.units ?? 0) }}</td>
                              <td class="right muted">{{ fmtNum(l.hours ?? 0) }}</td>
                              <td class="right muted">{{ fmtMoney(l.rateAmount ?? 0) }}</td>
                              <td class="right">{{ fmtMoney(l.amount ?? 0) }}</td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                      <div v-else class="muted">No breakdown available.</div>

                      <div v-if="hasAdjustments" class="adjustments-section" style="margin-top: 16px;">
                        <h4 class="breakdown-title">Additional Pay / Overrides</h4>
                        <div v-if="visibleAdjustmentLines.length">
                          <div v-for="(l, i) in visibleAdjustmentLines" :key="`adj:${l.type}:${i}`" class="row">
                            <strong>{{ l.label }}:</strong>
                            {{ fmtMoney(l.amount ?? 0) }}
                            <span class="muted" v-if="l.meta && (l.meta.hours || l.meta.rate)">
                              • {{ fmtNum(l.meta.hours ?? 0) }} hrs @ {{ fmtMoney(l.meta.rate ?? 0) }}
                            </span>
                            <span class="muted" v-if="l.taxable === false"> • non-taxable</span>
                            <span class="muted" v-else> • taxable</span>
                          </div>
                        </div>
                        <div v-else>
                          <div class="row" v-if="showOverrideRow('mileageAmount')">
                            <strong>Mileage:</strong> {{ fmtMoney(openPeriodAdjustments.mileageAmount ?? 0) }}
                          </div>
                          <div class="row" v-if="showOverrideRow('medcancelAmount')">
                            <strong>Med Cancel:</strong> {{ fmtMoney(openPeriodAdjustments.medcancelAmount ?? 0) }}
                          </div>
                          <div class="row" v-if="showOverrideRow('otherTaxableAmount')">
                            <strong>Other taxable:</strong> {{ fmtMoney(openPeriodAdjustments.otherTaxableAmount ?? 0) }}
                          </div>
                          <div class="row" v-if="showOverrideRow('imatterAmount')">
                            <strong>IMatter:</strong> {{ fmtMoney(openPeriodAdjustments.imatterAmount ?? 0) }}
                          </div>
                          <div class="row" v-if="showOverrideRow('missedAppointmentsAmount')">
                            <strong>Missed appointments:</strong> {{ fmtMoney(openPeriodAdjustments.missedAppointmentsAmount ?? 0) }}
                          </div>
                          <div class="row" v-if="showOverrideRow('bonusAmount')">
                            <strong>Bonus:</strong> {{ fmtMoney(openPeriodAdjustments.bonusAmount ?? 0) }}
                          </div>
                          <div class="row" v-if="showOverrideRow('reimbursementAmount')">
                            <strong>Reimbursement:</strong> {{ fmtMoney(openPeriodAdjustments.reimbursementAmount ?? 0) }}
                          </div>
                          <div class="row" v-if="showOverrideRow('tuitionReimbursementAmount')">
                            <strong>Tuition reimbursement (tax-exempt):</strong> {{ fmtMoney(openPeriodAdjustments.tuitionReimbursementAmount ?? 0) }}
                          </div>
                          <div class="row" v-if="showOverrideRow('timeClaimsAmount')">
                            <strong>Time claims:</strong> {{ fmtMoney(openPeriodAdjustments.timeClaimsAmount ?? 0) }}
                          </div>
                          <div class="row" v-if="showManualPayLinesRow">
                            <strong>Manual pay lines:</strong> {{ fmtMoney(openPeriodAdjustments.manualPayLinesAmount ?? 0) }}
                          </div>
                          <div v-if="manualPayLines.length" class="muted" style="margin-top: 6px;">
                            <div v-for="(ml, j) in manualPayLines" :key="`${ml.id || j}`">
                              - {{ ml.label }}: {{ fmtMoney(ml.amount ?? 0) }}
                            </div>
                          </div>
                          <div class="row" v-if="showPtoRow">
                            <strong>PTO:</strong>
                            {{ fmtNum(openPeriodAdjustments.ptoHours ?? 0) }} hrs @ {{ fmtMoney(openPeriodAdjustments.ptoRate ?? 0) }} =
                            {{ fmtMoney(openPeriodAdjustments.ptoPay ?? 0) }}
                          </div>
                          <div class="row" v-if="showOverrideRow('salaryAmount')">
                            <strong>Salary override:</strong> {{ fmtMoney(openPeriodAdjustments.salaryAmount ?? 0) }}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </td>
              </tr>
            </template>
            <tr v-if="!periods.length">
              <td colspan="4" class="muted">No payroll records yet.</td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Compensation Level Assignment -->
      <div v-if="selectedAgencyId" class="comp-card" style="margin-bottom: 16px;">
        <div class="comp-header">
          <div>
            <h3 class="comp-title">Compensation Level</h3>
            <div class="muted">Assign this provider to a category and level. Rates are defined in Agency → Edit Organization → Payroll.</div>
          </div>
          <div class="actions">
            <button class="btn btn-secondary btn-sm" @click="fetchCompLevel" :disabled="compLevelLoading">Refresh</button>
          </div>
        </div>

        <div v-if="compLevelError" class="error-box" style="margin-top: 8px;">{{ compLevelError }}</div>
        <div v-if="compLevelSaveSuccess" class="save-success" style="margin-top: 8px;">Rates applied from compensation level.</div>

        <div v-if="compLevelLoading" class="muted" style="margin-top: 10px;">Loading…</div>
        <div v-else style="margin-top: 12px;">
          <!-- Current assignment display -->
          <div v-if="currentCompLevel" class="comp-level-badge-row">
            <div class="comp-level-badge">
              <span class="comp-level-cat">{{ COMP_CATEGORIES[currentCompLevel.category]?.label || `Category ${currentCompLevel.category}` }}</span>
              <span class="comp-level-sep">/</span>
              <span v-if="currentCompLevel.bypass" class="comp-level-bypass-badge">Bypass</span>
              <template v-else>
                <span class="comp-level-lbl">Compensation Level {{ currentCompLevel.level }}</span>
                <span v-if="currentCompLevel.label" class="comp-level-name">{{ currentCompLevel.label }}</span>
              </template>
            </div>
            <div class="comp-level-rates" v-if="!compensationSchedule?.effective && !currentCompLevel.bypass && (currentCompLevel.direct_rate != null || currentCompLevel.indirect_rate != null)">
              <span v-if="currentCompLevel.direct_rate != null">Direct: <strong>${{ Number(currentCompLevel.direct_rate).toFixed(2) }}/hr</strong></span>
              <span v-if="currentCompLevel.indirect_rate != null">Indirect: <strong>${{ Number(currentCompLevel.indirect_rate).toFixed(2) }}/hr</strong></span>
              <span v-if="currentCompLevel.has_ffs && currentCompLevel.ffs_rate != null">FFS: <strong>${{ Number(currentCompLevel.ffs_rate).toFixed(2) }}/unit</strong></span>
            </div>
            <button class="btn btn-ghost btn-sm comp-level-remove" @click="removeCompLevel" :disabled="compLevelSaving" title="Remove level assignment">✕</button>
          </div>
          <div v-else class="muted" style="font-size: 13px; margin-bottom: 12px;">No category assigned — set in the Account tab.</div>

          <!-- Bypass notice -->
          <div v-if="currentCompLevel?.bypass" class="comp-bypass-notice">
            <strong>Bypass active</strong> — This provider's existing rates are preserved. To apply level rates, update their level in the Account tab, then use Apply Rates below.
          </div>

          <!-- Apply Rates form (shown when a non-bypass level is assigned) -->
          <div v-if="currentCompLevel && !currentCompLevel.bypass && !compensationSchedule?.effective" class="comp-level-assign-row">
            <div class="field-inline comp-level-preview" v-if="previewCompLevel">
              <label>Rates at Level {{ currentCompLevel.level }}</label>
              <div class="comp-level-preview-rates">
                <span v-if="previewCompLevel.direct_rate != null">Direct: <strong>${{ Number(previewCompLevel.direct_rate).toFixed(2) }}/hr</strong></span>
                <span v-if="previewCompLevel.indirect_rate != null">Indirect: <strong>${{ Number(previewCompLevel.indirect_rate).toFixed(2) }}/hr</strong></span>
                <span v-if="previewCompLevel.has_ffs && previewCompLevel.ffs_rate != null">FFS: <strong>${{ Number(previewCompLevel.ffs_rate).toFixed(2) }}/unit</strong></span>
                <span v-if="previewCompLevel.direct_rate == null && previewCompLevel.indirect_rate == null" class="muted">Not configured yet</span>
              </div>
            </div>
            <button
              class="btn btn-primary btn-sm"
              :disabled="compLevelSaving"
              @click="assignCompLevel"
            >
              {{ compLevelSaving ? 'Applying…' : 'Apply Rates Now' }}
            </button>
          </div>
          <div v-else-if="!currentCompLevel" class="muted" style="font-size: 13px;">
            Assign a category and level in the Account tab first.
          </div>

          <!-- New pay system flags -->
          <div v-if="currentCompLevel" class="pay-sys-flags">
            <div class="pay-sys-flags-title">New Pay System</div>
            <div class="pay-sys-flags-grid">
              <label class="pay-sys-flag">
                <input type="checkbox" v-model="paySysFlags.paySystemEnabled" :disabled="paySysFlagsSaving" />
                Enrolled in new pay system
              </label>
              <label class="pay-sys-flag">
                <input type="checkbox" v-model="inProbationaryPeriod" :disabled="paySysFlagsSaving" />
                In 90-day probationary period
                <span class="pay-sys-flag-hint">New hires stay on probation rates until 90 days after start, or until you uncheck this. Unchecking ends probation as of today — later services pay current rates.</span>
              </label>
              <label class="pay-sys-flag">
                <input type="checkbox" v-model="paySysFlags.waiveMinimumWorkload" :disabled="paySysFlagsSaving" />
                Waive minimum workload rate
              </label>
              <label class="pay-sys-flag">
                <input type="checkbox" v-model="paySysFlags.spanishBonusEligible" :disabled="paySysFlagsSaving" />
                Spanish-language differential eligible
              </label>
              <label class="pay-sys-flag">
                <input type="checkbox" v-model="paySysFlags.locationBonusEligible" :disabled="paySysFlagsSaving" />
                Denver location differential eligible
                <span class="pay-sys-flag-hint">(e.g. Denver office)</span>
              </label>
              <label class="pay-sys-flag pay-sys-flag--date">
                <span>Probation start override</span>
                <input type="date" v-model="paySysFlags.probationStartOverride" :disabled="paySysFlagsSaving" />
              </label>
              <label class="pay-sys-flag pay-sys-flag--date">
                <span>Pay-system effective start</span>
                <input type="date" v-model="paySysFlags.paySystemEffectiveStart" :disabled="paySysFlagsSaving" />
                <span class="pay-sys-flag-hint">(rates apply to periods ending on/after this date)</span>
              </label>
            </div>
            <div v-if="paySysTimelineHint" class="pay-sys-flag-hint" style="margin-top:8px;">{{ paySysTimelineHint }}</div>
            <div class="pay-sys-flags-actions">
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                :disabled="paySysFlagsSaving"
                @click="savePaySysFlags"
              >
                {{ paySysFlagsSaving ? 'Saving…' : 'Save pay-system flags' }}
              </button>
              <span v-if="paySysFlagsSuccess" class="save-success" style="margin:0;">Saved.</span>
              <span v-if="paySysFlagsError" class="error-box" style="margin:0;">{{ paySysFlagsError }}</span>
            </div>
          </div>
        </div>
      </div>

      <div v-if="selectedAgencyId && compensationSchedule?.effective" class="comp-card">
        <h3>Active compensation schedule · {{ compensationSchedule.startsOn }}</h3>
        <p>Clinical FFS: <strong>${{ Number(compensationSchedule.schedule.creditRate).toFixed(2) }}/credit</strong>
          · Minimum: ${{ Number(compensationSchedule.schedule.creditRateProbation).toFixed(2) }}/credit</p>
        <p>Hourly / H-code: <strong>${{ Number(compensationSchedule.schedule.hcodeRate).toFixed(2) }}/hour</strong>
          · Minimum: ${{ Number(compensationSchedule.schedule.hcodeRateProbation).toFixed(2) }}/hour</p>
        <p>Indirect: <strong>${{ Number(compensationSchedule.schedule.indirectRate).toFixed(2) }}/hour</strong>
          · Support Activity: <strong>${{ Number(compensationSchedule.schedule.supportRate).toFixed(2) }}/hour</strong></p>
        <p>These rates apply to current services. Period-specific salary overrides are shown in payroll adjustments.</p>
        <label><input type="checkbox" v-model="showLegacyRates" /> Show historical per-code rates</label>
      </div>
      <div v-if="selectedAgencyId && (!compensationSchedule?.effective || showLegacyRates)" class="comp-card">
        <div class="comp-header">
          <div>
            <h3 class="comp-title">{{ compensationSchedule?.effective ? 'Historical rate sheet' : 'Compensation (Rate Sheet)' }}</h3>
            <div class="muted">Per-code rates only. Category/unit math is edited in Agency → Edit Organization → Payroll.</div>
          </div>
          <div class="actions comp-toolbar">
            <select v-model="selectedTemplateId">
              <option :value="null">Select template…</option>
              <option v-for="t in templates" :key="t.id" :value="t.id">{{ t.name }}</option>
            </select>
            <button class="btn btn-secondary" @click="loadTemplate" :disabled="!selectedTemplateId">View</button>
            <button class="btn btn-primary" @click="applyTemplate" :disabled="!selectedTemplateId || applyingTemplate">Apply to this user</button>
            <button v-if="canEditRates && !editingRates" class="btn btn-secondary" @click="beginEditRates">Edit rates</button>
            <button v-if="canEditRates && editingRates" class="btn btn-secondary" @click="cancelEditRates" :disabled="savingRates">Cancel</button>
            <button v-if="canEditRates && editingRates" class="btn btn-primary" @click="saveRates" :disabled="savingRates">Save</button>
          </div>
        </div>

        <div class="comp-subtoolbar" style="margin-top: 10px;">
          <div class="comp-subgroup">
            <input v-model="newTemplateName" type="text" placeholder="New template name…" />
            <button class="btn btn-secondary" @click="createTemplateFromUser" :disabled="creatingTemplate || !newTemplateName">
              Create template
            </button>
          </div>
          <div class="comp-subgroup">
            <input v-model="renameTemplateName" type="text" placeholder="Rename selected template…" />
            <button class="btn btn-secondary" @click="renameTemplate" :disabled="renamingTemplate || !selectedTemplateId || !renameTemplateName">
              Rename
            </button>
              <button class="btn btn-danger" @click="deleteTemplate" :disabled="deletingTemplate || !selectedTemplateId">
                {{ deletingTemplate ? 'Deleting…' : 'Delete' }}
              </button>
          </div>
        </div>

        <CollectedRevenueRates :agency-id="selectedAgencyId" :user-id="userId" :rules="serviceCodeRules" :rates="perCodeRates" :can-edit="canEditRates" @saved="loadComp" />
        <div v-if="percentOfChargePayEnabled" class="pct-toggle-row">
          <label class="pct-toggle-label">
            <input
              type="checkbox"
              :checked="userPercentPayEnabled"
              :disabled="savingUserPercentToggle"
              @change="saveUserPercentPayToggle($event.target.checked)"
            />
            Enable percent-of-charge pay for this employee
          </label>
          <span class="muted" style="font-size:12px;">When on, % fields appear on the rate card and percent pay is used where configured.</span>
        </div>

        <div class="missed-appt-comp-row">
          <label>
            <span class="comp-subtitle">Missed appointment compensation</span>
            <select
              v-model="missedApptCompMode"
              class="input"
              :disabled="!canEditRates || savingMissedApptComp"
              @change="saveMissedApptCompensation"
            >
              <option value="none">No compensation</option>
              <option value="hourly">Hourly rate</option>
              <option value="percent_of_fee">Percentage of collected missed-appointment fee</option>
            </select>
          </label>
          <label v-if="missedApptCompMode === 'percent_of_fee'">
            <span class="comp-subtitle">Percentage</span>
            <input
              v-model.number="missedApptCompPercent"
              class="input"
              type="number"
              min="0"
              max="100"
              step="0.01"
              :disabled="!canEditRates || savingMissedApptComp"
              @change="saveMissedApptCompensation"
            />
          </label>
          <span v-if="savingMissedApptComp" class="muted">Saving…</span>
        </div>

        <div v-if="editingRates" class="muted" style="margin-top: 8px;">
          Tip: set a <strong>$</strong> rate, a <strong>%</strong> rate, or both per code — leave blank to not override.
          <span v-if="percentOfChargePayEnabled && userPercentPayEnabled"> Which value is used at pay time depends on the pay method set for that code in Settings → Payroll Settings → Percent-of-charge pay.</span>
        </div>
        <div v-if="editError" class="error-box" style="margin-top: 10px;">{{ editError }}</div>

        <div class="template-card" style="margin-top: 10px;">
          <div class="template-title">Hourly rate card (fallback)</div>
          <div class="muted" style="margin-top: 6px;">Used when no per-code rate override exists.</div>
          <div class="table-wrap" style="margin-top: 10px;">
            <table class="table rate-card-table">
              <thead>
                <tr>
                  <th>Direct</th>
                  <th>Indirect</th>
              <th>{{ otherRateTitles.title1 }}</th>
              <th>{{ otherRateTitles.title2 }}</th>
              <th>{{ otherRateTitles.title3 }}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td v-if="!editingRates">{{ fmtMoney(rateCard?.direct_rate || 0) }}/hr</td>
                  <td v-else><input v-model="rateCardDraft.directRate" type="number" step="0.01" min="0" /></td>

                  <td v-if="!editingRates">{{ fmtMoney(rateCard?.indirect_rate || 0) }}/hr</td>
                  <td v-else><input v-model="rateCardDraft.indirectRate" type="number" step="0.01" min="0" /></td>

                  <td v-if="!editingRates">{{ fmtMoney(rateCard?.other_rate_1 || 0) }}/hr</td>
                  <td v-else><input v-model="rateCardDraft.otherRate1" type="number" step="0.01" min="0" /></td>

                  <td v-if="!editingRates">{{ fmtMoney(rateCard?.other_rate_2 || 0) }}/hr</td>
                  <td v-else><input v-model="rateCardDraft.otherRate2" type="number" step="0.01" min="0" /></td>

                  <td v-if="!editingRates">{{ fmtMoney(rateCard?.other_rate_3 || 0) }}/hr</td>
                  <td v-else><input v-model="rateCardDraft.otherRate3" type="number" step="0.01" min="0" /></td>
                </tr>

                <tr v-if="editingRates">
                  <td class="muted" style="font-size: 12px;">Counts as</td>
                  <td class="muted" style="font-size: 12px;">Counts as</td>
                  <td>
                    <select v-model="rateCardDraft.otherBucket1">
                      <option value="direct">Direct</option>
                      <option value="indirect">Indirect</option>
                      <option value="other">Other</option>
                    </select>
                  </td>
                  <td>
                    <select v-model="rateCardDraft.otherBucket2">
                      <option value="direct">Direct</option>
                      <option value="indirect">Indirect</option>
                      <option value="other">Other</option>
                    </select>
                  </td>
                  <td>
                    <select v-model="rateCardDraft.otherBucket3">
                      <option value="direct">Direct</option>
                      <option value="indirect">Indirect</option>
                      <option value="other">Other</option>
                    </select>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <UserLogTimeDutiesPanel
          v-if="selectedAgencyId && userId"
          :agency-id="selectedAgencyId"
          :user-id="userId"
        />

        <div v-if="templateDetails?.template" class="template-card" style="margin-top: 10px;">
          <div class="template-title-row">
            <div class="template-title">Template: {{ templateDetails.template.name }}</div>
            <button class="btn btn-secondary" @click="templateDetails = null">Close</button>
          </div>
          <div class="muted" style="margin-top: 6px;">
            Type: {{ templateDetails.template.is_variable ? 'Fee-for-service (variable)' : 'Hourly (direct/indirect)' }}
            <span v-if="!templateDetails.template.is_variable">
              · Direct: {{ fmtMoney(templateDetails.template.direct_rate || 0) }}
              · Indirect: {{ fmtMoney(templateDetails.template.indirect_rate || 0) }}
            </span>
          </div>
          <div class="table-wrap" style="margin-top: 10px;">
            <table class="table">
              <thead>
                <tr>
                  <th>Service code</th>
                  <th>Unit</th>
                  <th class="right">Rate</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in (templateDetails.rates || [])" :key="r.service_code">
                  <td>{{ r.service_code }}</td>
                  <td class="muted">Agency rule</td>
                  <td class="right">{{ fmtMoney(r.rate_amount) }}</td>
                </tr>
                <tr v-if="!(templateDetails.rates || []).length">
                  <td colspan="3" class="muted">This template has no per-code rates.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div v-if="compError" class="error-box" style="margin-top: 10px;">{{ compError }}</div>

        <div v-if="compLoading" class="loading">Loading compensation…</div>
        <div v-else style="margin-top: 10px;">
          <div v-if="!(editingRates ? fullRateRows.length : visibleRateRows.length)" class="muted">
            No rates configured yet.
          </div>
          <div v-else class="rate-grid" :class="{ 'rate-grid--edit': editingRates }">
            <div
              v-for="r in (editingRates ? fullRateRows : visibleRateRows)"
              :key="r.serviceCode"
              class="rate-item"
              :class="{ 'rate-item--edit': editingRates, 'rate-item--hidden': editingRates && !r.visible }"
            >
              <div class="rate-code">
                <span class="code-badge">{{ r.serviceCode }}</span>
              </div>

              <div class="rate-value" v-if="!editingRates">
                <span v-if="r.rateAmount !== null && !r.collectedPay" class="rate-val-dollar">{{ fmtMoney(r.rateAmount) }}</span>
                <span v-if="r.isPercentPay && (userPercentPayEnabled || r.collectedPay)" class="rate-val-pct">{{ ratePercentDisplay(r) }}</span>
                <span v-if="r.rateAmount === null && !(r.isPercentPay && (userPercentPayEnabled || r.collectedPay))" class="muted">—</span>
              </div>

              <div class="rate-edit" v-else>
                <button
                  type="button"
                  class="icon-btn"
                  @click="toggleRuleVisibility(r.serviceCode)"
                  :title="r.visible ? 'Visible in rate sheet' : 'Hidden in rate sheet'"
                  aria-label="Toggle rate visibility"
                >
                  <svg v-if="r.visible" viewBox="0 0 24 24" class="icon" aria-hidden="true">
                    <path
                      d="M12 5C6.5 5 2 10.2 2 12s4.5 7 10 7 10-5.2 10-7-4.5-7-10-7Zm0 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm0-2.2a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6Z"
                    />
                  </svg>
                  <svg v-else viewBox="0 0 24 24" class="icon" aria-hidden="true">
                    <path
                      d="M2.3 3.7 3.7 2.3 21.7 20.3l-1.4 1.4-2.3-2.3c-1.7.9-3.7 1.6-6 1.6-5.5 0-10-5.2-10-7 0-1.1 1.7-3.4 4.4-5.1L2.3 3.7Zm6.1 6.1A3.9 3.9 0 0 0 8 12a4 4 0 0 0 4 4c.8 0 1.6-.2 2.2-.5l-1.1-1.1c-.3.1-.7.2-1.1.2a1.8 1.8 0 0 1-1.8-1.8c0-.4.1-.8.2-1.1L8.4 9.8Zm3.6-3.7c5.5 0 10 5.2 10 7 0 .9-1.2 2.6-3.2 4.1l-2.2-2.2c.9-.9 1.4-2 1.4-3.0a4 4 0 0 0-4-4c-1 0-2.1.4-3 1.4L9 6.8c1-.4 2-.7 3-.7Z"
                    />
                  </svg>
                </button>

                <p v-if="r.collectedPay" class="muted">Edit this dated percentage in “Percentage pay” above.</p>
                <div v-else class="rate-inputs-wrap">
                  <div class="rate-input-row">
                    <span class="rate-input-prefix">$</span>
                    <input
                      v-model="rateDraftByCode[r.serviceCode]"
                      type="number"
                      step="0.01"
                      min="0"
                      class="mini-input"
                      placeholder="rate"
                    />
                  </div>
                  <div v-if="percentOfChargePayEnabled && userPercentPayEnabled" class="rate-input-row">
                    <input
                      v-model="percentDraftByCode[r.serviceCode]"
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      class="mini-input"
                      :placeholder="percentPlaceholder(r)"
                    />
                    <span class="percent-suffix">%</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div v-if="selectedAgencyId" class="settings-grid">
        <!-- Other rate titles -->
        <div v-if="canEditRates" class="settings-card">
          <div class="settings-head">
            <div>
              <h3 class="card-title" style="margin: 0;">Other rate titles</h3>
              <div class="muted" style="margin-top: 4px;">Make changes safely: Edit → Save.</div>
            </div>
            <div class="actions">
              <button v-if="!editingOtherRateTitles" class="btn btn-secondary" type="button" @click="beginEditOtherRateTitles">
                Edit
              </button>
              <template v-else>
                <button class="btn btn-secondary" type="button" @click="cancelEditOtherRateTitles" :disabled="savingOtherRateTitles">
                  Cancel
                </button>
                <button class="btn btn-primary" type="button" @click="saveOtherRateTitlesOverride" :disabled="savingOtherRateTitles">
                  {{ savingOtherRateTitles ? 'Saving…' : 'Save' }}
                </button>
              </template>
            </div>
          </div>

          <div class="muted" style="margin-top: 8px;">
            Current titles: <strong>{{ otherRateTitles.title1 }}</strong>, <strong>{{ otherRateTitles.title2 }}</strong>, <strong>{{ otherRateTitles.title3 }}</strong>
          </div>

          <div class="field" style="margin-top: 10px;">
            <label>Other 1 title</label>
            <input v-model="otherRateTitlesDraft.title1" type="text" placeholder="Leave blank to use agency default" :disabled="!editingOtherRateTitles || savingOtherRateTitles" />
          </div>
          <div class="field">
            <label>Other 2 title</label>
            <input v-model="otherRateTitlesDraft.title2" type="text" placeholder="Leave blank to use agency default" :disabled="!editingOtherRateTitles || savingOtherRateTitles" />
          </div>
          <div class="field">
            <label>Other 3 title</label>
            <input v-model="otherRateTitlesDraft.title3" type="text" placeholder="Leave blank to use agency default" :disabled="!editingOtherRateTitles || savingOtherRateTitles" />
          </div>

          <div class="actions" style="margin-top: 10px; justify-content: flex-end;">
            <button class="btn btn-secondary" type="button" @click="clearOtherRateTitlesOverride" :disabled="!editingOtherRateTitles || savingOtherRateTitles">
              Use agency defaults
            </button>
          </div>
        </div>

        <!-- Time Submission Categories -->
        <div class="settings-card" style="padding: 0; border: none; background: transparent;">
          <UserTimeCategoriesPanel
            v-if="selectedAgencyId && userId"
            :agency-id="selectedAgencyId"
            :user-id="userId"
          />
        </div>

        <!-- PTO -->
        <div class="settings-card">
          <div class="settings-head">
            <div>
              <h3 class="card-title" style="margin: 0;">PTO (Sick + Training)</h3>
              <div class="muted" style="margin-top: 4px;">Balances, eligibility, and PTO pay rate.</div>
            </div>
            <div class="actions">
              <button class="btn btn-secondary" type="button" @click="loadPtoAccount" :disabled="ptoLoading || !selectedAgencyId">Refresh</button>
              <button v-if="!editingPto" class="btn btn-secondary" type="button" @click="beginEditPto" :disabled="ptoLoading">Edit</button>
              <template v-else>
                <button class="btn btn-secondary" type="button" @click="cancelEditPto" :disabled="savingPto">Cancel</button>
                <button class="btn btn-primary" type="button" @click="savePtoAccount" :disabled="savingPto || !selectedAgencyId">
                  {{ savingPto ? 'Saving…' : 'Save' }}
                </button>
              </template>
            </div>
          </div>

          <div v-if="ptoError" class="error-box" style="margin-top: 10px;">{{ ptoError }}</div>
          <div v-if="ptoLoading" class="loading" style="margin-top: 10px;">Loading PTO…</div>
          <div v-else style="margin-top: 10px;">
            <div class="field">
              <label>Employment type</label>
              <select v-model="ptoForm.employmentType" :disabled="!editingPto">
                <option value="hourly">Hourly</option>
                <option value="fee_for_service">Fee-for-service (credits)</option>
                <option value="salaried">Salaried</option>
              </select>
            </div>

            <div class="field">
              <label class="toggle-label" style="display: flex; justify-content: space-between; align-items: center;">
                <span>Training PTO eligible</span>
                <input type="checkbox" v-model="ptoForm.trainingEligible" :disabled="!editingPto || agencyPtoPolicy?.trainingPtoEnabled !== true" />
              </label>
            </div>

            <!-- Current balances (directly editable) -->
            <div class="field-row" style="grid-template-columns: 1fr 1fr; margin-top: 10px;">
              <div class="field">
                <label>Current Sick balance (hours)</label>
                <input
                  v-if="editingPto"
                  v-model.number="ptoForm.sickBalanceHours"
                  type="number" step="0.01" min="0"
                />
                <input v-else :value="fmtNum(Number(ptoAccount?.sick_balance_hours || 0))" type="text" disabled />
              </div>
              <div class="field">
                <label>Current Training balance (hours)</label>
                <input
                  v-if="editingPto && agencyPtoPolicy?.trainingPtoEnabled === true && (ptoAccount?.training_pto_eligible || agencyPtoPolicy?.sharedLeaveAccrualEnabled)"
                  v-model.number="ptoForm.trainingBalanceHours"
                  type="number" step="0.01" min="0"
                />
                <input v-else :value="(agencyPtoPolicy?.trainingPtoEnabled === true && (ptoAccount?.training_pto_eligible || agencyPtoPolicy?.sharedLeaveAccrualEnabled)) ? fmtNum(Number(ptoAccount?.training_balance_hours || 0)) : '—'" type="text" disabled />
              </div>
            </div>

            <div v-if="agencyPtoPolicy?.sharedLeaveAccrualEnabled" class="field">
              <label>ADP training balance includes pay periods through</label>
              <input v-if="editingPto" v-model="ptoForm.trainingAdpThroughDate" type="date" />
              <span v-else>{{ ptoAccount?.training_adp_through_date ? String(ptoAccount.training_adp_through_date).slice(0,10) : 'Needs confirmation' }}</span>
              <p class="muted">Enter or confirm the current training balance above, then choose the last completed payroll period included by ADP. App accrual begins with the following period. Existing balances are preserved.</p>
            </div>
            <div v-if="agencyPtoPolicy?.schoolSupportEnabled" class="field"><label>School Support Hours</label><span>{{ fmtNum(Number(ptoAccount?.school_support_balance_hours || 0)) }} / 20 hours</span></div>
            <!-- PTO pay rate -->
            <div class="field-row" style="grid-template-columns: 1fr 1fr; margin-top: 10px;">
              <div class="field">
                <label>PTO pay rate ($/hr)</label>
                <input
                  v-if="editingPto"
                  v-model.number="ptoForm.ptoPayRate"
                  type="number" step="0.01" min="0"
                  :placeholder="`Agency default: ${fmtMoney(Number(agencyDefaultPtoPayRate || 0))}`"
                />
                <div v-else>
                  <span v-if="ptoAccount?.pto_pay_rate !== null && ptoAccount?.pto_pay_rate !== undefined">
                    {{ fmtMoney(Number(ptoAccount.pto_pay_rate)) }}<span class="muted" style="font-size:12px; margin-left:6px;">(per-user override)</span>
                  </span>
                  <span v-else class="muted">{{ fmtMoney(Number(agencyDefaultPtoPayRate || 0)) }} <span style="font-size:12px;">(agency default)</span></span>
                </div>
              </div>
              <div class="field" style="align-self: flex-end;">
                <div class="muted" style="font-size: 12px; margin-top: 4px;">
                  Leave blank to use the agency default. Clear the field to reset to agency default.
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Dual-rate hourly contract (EMP-0485 pilot) -->
        <div v-if="showDualRateContractCard" class="settings-card" style="border-color: #0d9488;">
          <div class="settings-head">
            <div>
              <h3 class="card-title" style="margin: 0;">New Hourly Contract</h3>
              <div class="muted" style="margin-top: 4px;">
                Dual-rate Log Time: left-side activities pay at Indirect; right-side (Type 2) pay at Other 1.
                Direct services continue through normal service codes.
              </div>
            </div>
          </div>
          <div v-if="dualRateSwitchError" class="error-box" style="margin-top: 10px;">{{ dualRateSwitchError }}</div>
          <div v-if="dualRateSwitchMessage" class="muted" style="margin-top: 10px; color: #0f766e;">{{ dualRateSwitchMessage }}</div>
          <div v-if="isDualRateActive" class="muted" style="margin-top: 12px;">
            <span class="dual-rate-badge">Dual-rate hourly contract active</span>
            Set Direct, Indirect, and Other 1 on the hourly rate card below before their first Log Time submit.
          </div>
          <div v-else style="margin-top: 12px;">
            <button
              type="button"
              class="btn btn-primary"
              :disabled="switchingDualRate || !selectedAgencyId"
              @click="switchToNewHourlyContract"
            >
              {{ switchingDualRate ? 'Switching…' : 'Switch to New Hourly Contract' }}
            </button>
            <div class="muted" style="margin-top: 8px; font-size: 12px;">
              Ends the active salary position for this company, enables hourly Log Time, and turns on Indirect + Other 1 split submit.
            </div>
          </div>
        </div>

        <!-- Salary -->
        <div class="settings-card">
          <div class="settings-head">
            <div>
              <h3 class="card-title" style="margin: 0;">Salary{{ selectedAgencyName ? ` for ${selectedAgencyName}` : '' }}</h3>
              <div class="muted" style="margin-top: 4px;">True salary paid each pay period. Each company can have a different salary.</div>
              <div v-if="payrollAgencyOptions.length > 1" class="field" style="margin-top: 10px;">
                <label>Company</label>
                <select v-model="selectedAgencyId" class="agency-select-inline">
                  <option v-for="a in payrollAgencyOptions" :key="a.id" :value="a.id">{{ a.name }}</option>
                </select>
              </div>
            </div>
            <div class="actions">
              <button class="btn btn-secondary" type="button" @click="loadSalaryPositions" :disabled="salaryPositionsLoading || savingSalary">Reload</button>
              <button v-if="!editingSalary" class="btn btn-secondary" type="button" @click="beginEditSalary" :disabled="salaryPositionsLoading">Edit</button>
              <template v-else>
                <button class="btn btn-secondary" type="button" @click="cancelEditSalary" :disabled="savingSalary">Cancel</button>
                <button class="btn btn-danger" type="button" @click="deleteSalaryPosition" :disabled="savingSalary || !(salaryPositions && salaryPositions.length)">Delete</button>
                <button class="btn btn-primary" type="button" @click="saveSalaryPosition" :disabled="savingSalary">
                  {{ savingSalary ? 'Saving…' : 'Save' }}
                </button>
              </template>
            </div>
          </div>

          <div v-if="salaryPositionsError" class="error-box" style="margin-top: 10px;">{{ salaryPositionsError }}</div>
          <div v-if="salaryPositionsLoading" class="muted" style="margin-top: 10px;">Loading salary position…</div>
          <div v-else style="margin-top: 10px;">
            <div class="muted" v-if="!(salaryPositions && salaryPositions.length)" style="margin-bottom: 8px;">No salary position on file.</div>

            <div class="field">
              <label>Annual salary ($)</label>
              <input v-model="salaryDraft.annualSalary" type="number" step="0.01" min="0" placeholder="e.g. 80000" :disabled="!editingSalary" />
              <div class="muted" style="margin-top: 4px;" v-if="salaryBiWeeklyEquivalent">
                Bi-weekly (every 2 weeks): {{ fmtMoney(salaryBiWeeklyEquivalent) }}
              </div>
            </div>

            <div class="field">
              <label>Mode</label>
              <div class="muted" style="margin-top: 6px;">
                <label style="display: inline-flex; gap: 8px; align-items: center;">
                  <input v-model="salaryDraft.includeServicePay" type="checkbox" :disabled="!editingSalary" />
                  Also pay per-session service pay
                </label>
              </div>
              <div class="muted" style="margin-top: 6px;">
                <label style="display: inline-flex; gap: 8px; align-items: center;">
                  <input v-model="salaryDraft.prorateByDays" type="checkbox" :disabled="!editingSalary" />
                  Prorate by active days
                </label>
              </div>
            </div>

            <div class="field-row" style="grid-template-columns: 1fr 1fr; margin-top: 10px;">
              <div class="field">
                <label>Effective start (optional)</label>
                <div style="display: flex; gap: 8px; align-items: center;">
                  <input v-model="salaryDraft.effectiveStart" type="date" :disabled="!editingSalary" />
                  <button v-if="editingSalary && salaryDraft.effectiveStart" type="button" class="btn btn-secondary" @click="salaryDraft.effectiveStart = ''" title="Clear date">Clear</button>
                </div>
              </div>
              <div class="field">
                <label>Effective end (optional)</label>
                <div style="display: flex; gap: 8px; align-items: center;">
                  <input v-model="salaryDraft.effectiveEnd" type="date" :disabled="!editingSalary" />
                  <button v-if="editingSalary && salaryDraft.effectiveEnd" type="button" class="btn btn-secondary" @click="salaryDraft.effectiveEnd = ''" title="Clear date">Clear</button>
                </div>
              </div>
            </div>

            <div class="muted" style="margin-top: 8px;" v-if="salaryPositions && salaryPositions.length">
              Current record id #{{ salaryPositions[0].id }} • created {{ String(salaryPositions[0].created_at || '').slice(0, 19).replace('T',' ') }}
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import AuricwellPayStubServices from '../payroll/AuricwellPayStubServices.vue';
import CollectedRevenueRates from '../payroll/CollectedRevenueRates.vue';
import RecurringPayments from '../payroll/RecurringPayments.vue';
import { computed, onMounted, ref, watch } from 'vue';
import api from '../../services/api';
import { formatDateRange } from '../../utils/payStubBreakdown.js';
import { useAuthStore } from '../../store/auth';
import UserLogTimeDutiesPanel from './UserLogTimeDutiesPanel.vue';
import UserTimeCategoriesPanel from './UserTimeCategoriesPanel.vue';
import {
  isDualRateContractPilotUser,
  isHourlyDualRateEnabled
} from '../../utils/hourlyDualRateContract.js';

const props = defineProps({
  userId: { type: Number, required: true },
  userAgencies: { type: Array, default: () => [] },
  user: { type: Object, default: null }
});

const emit = defineEmits(['dual-rate-contract-switched']);

const authStore = useAuthStore();
const myRole = computed(() => String(authStore.user?.role || '').trim());

const dualRateLocal = ref(null);
const switchingDualRate = ref(false);
const dualRateSwitchError = ref('');
const dualRateSwitchMessage = ref('');

const dualRateUser = computed(() => {
  const base = props.user || { id: props.userId };
  if (dualRateLocal.value && typeof dualRateLocal.value === 'object') {
    return { ...base, ...dualRateLocal.value };
  }
  return base;
});

const isDualRatePilot = computed(() => isDualRateContractPilotUser({
  ...dualRateUser.value,
  id: props.userId
}));

const isDualRateActive = computed(() => isHourlyDualRateEnabled(dualRateUser.value));

const showDualRateContractCard = computed(() => isDualRatePilot.value || isDualRateActive.value);

const switchToNewHourlyContract = async () => {
  if (!selectedAgencyId.value || !props.userId) return;
  const ok = window.confirm(
    'Switch this user to the New Hourly Contract?\n\n'
    + '• End their active salary position for this company\n'
    + '• Enable hourly worker Log Time\n'
    + '• Enable Indirect + Other 1 split on Log Time submits\n\n'
    + 'You must set Direct, Indirect, and Other 1 rates on their hourly rate card afterward.'
  );
  if (!ok) return;
  try {
    switchingDualRate.value = true;
    dualRateSwitchError.value = '';
    dualRateSwitchMessage.value = '';
    const resp = await api.post(
      `/payroll/users/${props.userId}/switch-hourly-dual-rate-contract`,
      { agencyId: selectedAgencyId.value }
    );
    dualRateLocal.value = resp.data?.user || {
      is_hourly_worker: true,
      hourly_dual_rate_enabled: true
    };
    dualRateSwitchMessage.value = resp.data?.reminder
      || 'Dual-rate hourly contract is active. Set Direct / Indirect / Other 1 rates on the rate card.';
    await loadSalaryPositions();
    emit('dual-rate-contract-switched', resp.data || {});
  } catch (e) {
    dualRateSwitchError.value = e.response?.data?.error?.message || e.message || 'Failed to switch contract';
  } finally {
    switchingDualRate.value = false;
  }
};

const selectedAgencyId = ref(null);
const payrollAgencyOptions = computed(() => {
  const list = Array.isArray(props.userAgencies) ? props.userAgencies : [];
  // Payroll runs at the agency organization level only.
  return list.filter((a) => String(a?.organization_type || 'agency').toLowerCase() === 'agency');
});
const selectedAgencyName = computed(() => {
  const id = selectedAgencyId.value;
  if (!id) return '';
  const a = (payrollAgencyOptions.value || []).find((ag) => Number(ag?.id) === Number(id));
  return a?.name || '';
});
const loading = ref(false);
const error = ref('');
const periods = ref([]);
const openPeriodId = ref(null);

const compLoading = ref(false);
const compError = ref('');
const hasPayrollAccessForAgency = ref(false);
const rateCard = ref(null);
const compensationSchedule = ref(null);
const showLegacyRates = ref(false);
const perCodeRates = ref([]);
const serviceCodeRules = ref([]);
const percentOfChargePayEnabled = ref(false);
const percentagePayDefaultPercent = ref(0);
const userPercentPayEnabled = ref(false);
const savingUserPercentToggle = ref(false);
const userRateVisibilityRows = ref([]);
const missedApptCompMode = ref('none');
const missedApptCompPercent = ref(50);
const savingMissedApptComp = ref(false);

const ptoLoading = ref(false);
const savingPto = ref(false);
const ptoError = ref('');
const ptoAccount = ref(null);
const agencyPtoPolicy = ref(null);
const agencyDefaultPtoPayRate = ref(0);
const ptoForm = ref({
  employmentType: 'hourly',
  trainingEligible: false,
  sickBalanceHours: 0,
  trainingBalanceHours: 0,
  ptoPayRate: ''
});

// Salary position (true salary)
const salaryPositionsLoading = ref(false);
const salaryPositionsError = ref('');
const salaryPositions = ref([]); // history (most recent first)
const salaryDraft = ref({
  id: null,
  annualSalary: '',
  salaryPerPayPeriod: '',
  includeServicePay: false,
  prorateByDays: true,
  effectiveStart: '',
  effectiveEnd: ''
});
const savingSalary = ref(false);

const salaryBiWeeklyEquivalent = computed(() => {
  const annual = Number(salaryDraft.value.annualSalary || 0);
  if (!Number.isFinite(annual) || annual <= 0) return null;
  return Math.round((annual / 26) * 100) / 100;
});

const loadSalaryPositions = async () => {
  if (!selectedAgencyId.value) return;
  try {
    salaryPositionsLoading.value = true;
    salaryPositionsError.value = '';
    const resp = await api.get(`/payroll/users/${props.userId}/salary-positions`, { params: { agencyId: selectedAgencyId.value } });
    const list = resp.data?.positions || [];
    salaryPositions.value = list;
    const cur = list?.[0] || null;
    const perPeriod = cur?.salary_per_pay_period != null ? Number(cur.salary_per_pay_period) : null;
    const annual = perPeriod != null && perPeriod > 0 ? Math.round(perPeriod * 26 * 100) / 100 : '';
    salaryDraft.value = {
      id: cur?.id || null,
      annualSalary: annual === '' ? '' : String(annual),
      salaryPerPayPeriod: perPeriod == null ? '' : String(perPeriod),
      includeServicePay: !!cur?.include_service_pay,
      prorateByDays: cur?.prorate_by_days === undefined || cur?.prorate_by_days === null ? true : !!cur?.prorate_by_days,
      effectiveStart: String(cur?.effective_start || '').slice(0, 10),
      effectiveEnd: String(cur?.effective_end || '').slice(0, 10)
    };
  } catch (e) {
    salaryPositionsError.value = e.response?.data?.error?.message || e.message || 'Failed to load salary position';
    salaryPositions.value = [];
  } finally {
    salaryPositionsLoading.value = false;
  }
};

const saveSalaryPosition = async () => {
  if (!selectedAgencyId.value) return;
  try {
    savingSalary.value = true;
    salaryPositionsError.value = '';
    const annual = Number(salaryDraft.value.annualSalary || 0);
    const perPeriod = Number(salaryDraft.value.salaryPerPayPeriod || 0);
    const salaryPerPayPeriod = annual > 0 ? Math.round((annual / 26) * 100) / 100 : perPeriod;
    if (!Number.isFinite(salaryPerPayPeriod) || salaryPerPayPeriod < 0) {
      salaryPositionsError.value = 'Enter a valid annual salary (e.g. 80000) or per-period amount.';
      return;
    }
    await api.post(`/payroll/users/${props.userId}/salary-positions`, {
      agencyId: selectedAgencyId.value,
      id: salaryDraft.value.id || null,
      salaryPerPayPeriod,
      includeServicePay: !!salaryDraft.value.includeServicePay,
      prorateByDays: !!salaryDraft.value.prorateByDays,
      effectiveStart: salaryDraft.value.effectiveStart || null,
      effectiveEnd: salaryDraft.value.effectiveEnd || null
    });
    await loadSalaryPositions();
    editingSalary.value = false;
  } catch (e) {
    salaryPositionsError.value = e.response?.data?.error?.message || e.message || 'Failed to save salary position';
  } finally {
    savingSalary.value = false;
  }
};

const deleteSalaryPosition = async () => {
  if (!selectedAgencyId.value) return;
  const cur = salaryPositions.value?.[0] || null;
  if (!cur?.id) return;
  const ok = window.confirm('Delete the current salary position? Payroll will fall back to hourly/per-session unless a salary override is entered per pay period.');
  if (!ok) return;
  try {
    savingSalary.value = true;
    salaryPositionsError.value = '';
    await api.delete(`/payroll/users/${props.userId}/salary-positions/${cur.id}`, { params: { agencyId: selectedAgencyId.value } });
    await loadSalaryPositions();
    editingSalary.value = false;
  } catch (e) {
    salaryPositionsError.value = e.response?.data?.error?.message || e.message || 'Failed to delete salary position';
  } finally {
    savingSalary.value = false;
  }
};

const ruleByCode = computed(() => {
  const m = new Map();
  for (const r of serviceCodeRules.value || []) {
    const code = String(r.service_code || '').trim();
    if (!code) continue;
    m.set(code, r);
  }
  return m;
});

const visibilityByCode = computed(() => {
  const m = new Map();
  for (const r of userRateVisibilityRows.value || []) {
    const code = String(r.service_code || '').trim();
    if (!code) continue;
    m.set(code, r.show_in_rate_sheet === undefined || r.show_in_rate_sheet === null ? true : !!r.show_in_rate_sheet);
  }
  return m;
});

// ── Compensation Level ──────────────────────────────────────────────────────
const COMP_CATEGORIES = {
  1: { label: 'Unlicensed', description: 'Unlicensed — Bachelors, Interns, QBHA, Peer & Unlicensed Masters' },
  2: { label: 'Pre-licensed', description: 'Pre-licensed Masters Level' },
  3: { label: 'Licensed', description: 'Licensed Professionals' }
};

const compLevelLoading = ref(false);
const compLevelSaving = ref(false);
const compLevelError = ref('');
const compLevelSaveSuccess = ref(false);
const currentCompLevel = ref(null);
const allCompLevels = ref([]);

const previewCompLevel = computed(() => {
  if (!currentCompLevel.value || currentCompLevel.value.bypass) return null;
  const { category, level } = currentCompLevel.value;
  if (!category || !level) return null;
  return allCompLevels.value.find((r) => r.category === category && r.level === level) || null;
});

const paySysFlags = ref({
  paySystemEnabled: false,
  waiveProbation: false,
  waiveMinimumWorkload: false,
  spanishBonusEligible: false,
  locationBonusEligible: false,
  probationStartOverride: '',
  probationEndedOn: '',
  paySystemEffectiveStart: ''
});
const paySysFlagsSaving = ref(false);
const paySysFlagsError = ref('');
const paySysFlagsSuccess = ref(false);

const inProbationaryPeriod = computed({
  get: () => !paySysFlags.value.waiveProbation,
  set: (v) => { paySysFlags.value.waiveProbation = !v; }
});

const addDaysYmd = (ymd, days) => {
  const s = String(ymd || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + Number(days || 0));
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${dt.getFullYear()}-${mm}-${dd}`;
};

const paySysTimelineHint = computed(() => {
  const parts = [];
  const go = String(paySysFlags.value.paySystemEffectiveStart || '').slice(0, 10);
  if (go) {
    const until = addDaysYmd(go, 90);
    if (until) {
      parts.push(`Current staff hired before Go are protected from dropping into probation / minimum-workload rates until ${until} (90 days from ${go}).`);
    }
  }
  const ended = String(paySysFlags.value.probationEndedOn || currentCompLevel.value?.probation_ended_on || '').slice(0, 10);
  if (ended) {
    parts.push(`Probation ended ${ended}. Services that date and later use current rates; earlier services in the same period stay on probation rates.`);
  } else if (!paySysFlags.value.waiveProbation) {
    parts.push('Probation ends automatically 90 days after hire (or the start override). Same CPT codes before/after that date show as separate stub lines.');
  }
  return parts.join(' ');
});

const syncPaySysFlagsFromAssignment = (assignment) => {
  paySysFlags.value = {
    paySystemEnabled: !!Number(assignment?.pay_system_enabled || 0),
    waiveProbation: !!Number(assignment?.waive_probation || 0),
    waiveMinimumWorkload: !!Number(assignment?.waive_minimum_workload || 0),
    spanishBonusEligible: !!Number(assignment?.spanish_bonus_eligible || 0),
    locationBonusEligible: !!Number(assignment?.location_bonus_eligible || 0),
    probationStartOverride: assignment?.probation_start_override
      ? String(assignment.probation_start_override).slice(0, 10)
      : '',
    probationEndedOn: assignment?.probation_ended_on
      ? String(assignment.probation_ended_on).slice(0, 10)
      : '',
    paySystemEffectiveStart: assignment?.pay_system_effective_start
      ? String(assignment.pay_system_effective_start).slice(0, 10)
      : ''
  };
};

const fetchCompLevel = async () => {
  if (!selectedAgencyId.value || !props.userId) return;
  compLevelLoading.value = true;
  compLevelError.value = '';
  try {
    const [assignRes, defsRes] = await Promise.all([
      api.get(`/payroll/users/${props.userId}/compensation-level`, { params: { agencyId: selectedAgencyId.value } }),
      api.get('/payroll/compensation-levels', { params: { agencyId: selectedAgencyId.value } })
    ]);
    currentCompLevel.value = assignRes.data?.assignment || null;
    allCompLevels.value = defsRes.data?.levels || [];
    syncPaySysFlagsFromAssignment(currentCompLevel.value);
  } catch (e) {
    compLevelError.value = e.response?.data?.error?.message || 'Failed to load compensation level';
  } finally {
    compLevelLoading.value = false;
  }
};

const savePaySysFlags = async () => {
  if (!selectedAgencyId.value || !props.userId) return;
  paySysFlagsSaving.value = true;
  paySysFlagsError.value = '';
  paySysFlagsSuccess.value = false;
  try {
    const res = await api.patch(`/payroll/users/${props.userId}/pay-system-flags`, {
      agencyId: selectedAgencyId.value,
      paySystemEnabled: !!paySysFlags.value.paySystemEnabled,
      waiveProbation: !!paySysFlags.value.waiveProbation,
      waiveMinimumWorkload: !!paySysFlags.value.waiveMinimumWorkload,
      spanishBonusEligible: !!paySysFlags.value.spanishBonusEligible,
      locationBonusEligible: !!paySysFlags.value.locationBonusEligible,
      probationStartOverride: paySysFlags.value.probationStartOverride || null,
      paySystemEffectiveStart: paySysFlags.value.paySystemEffectiveStart || null,
      probationEndedOn: paySysFlags.value.waiveProbation
        ? (paySysFlags.value.probationEndedOn || undefined)
        : null
    });
    currentCompLevel.value = res.data?.assignment || currentCompLevel.value;
    syncPaySysFlagsFromAssignment(currentCompLevel.value);
    paySysFlagsSuccess.value = true;
    setTimeout(() => { paySysFlagsSuccess.value = false; }, 3000);
  } catch (e) {
    paySysFlagsError.value = e.response?.data?.error?.message || 'Failed to save pay-system flags';
  } finally {
    paySysFlagsSaving.value = false;
  }
};

/** Apply rates from the currently-assigned level (bypass must be false). */
const assignCompLevel = async () => {
  if (!currentCompLevel.value?.category || !currentCompLevel.value?.level) return;
  if (currentCompLevel.value.bypass) return;
  compLevelSaving.value = true;
  compLevelError.value = '';
  compLevelSaveSuccess.value = false;
  try {
    const res = await api.post(`/payroll/users/${props.userId}/compensation-level`, {
      agencyId: selectedAgencyId.value,
      category: currentCompLevel.value.category,
      level: currentCompLevel.value.level,
      bypass: false,
      applyRates: true
    });
    currentCompLevel.value = res.data?.assignment || null;
    compLevelSaveSuccess.value = true;
    setTimeout(() => { compLevelSaveSuccess.value = false; }, 3000);
    await loadComp();
  } catch (e) {
    compLevelError.value = e.response?.data?.error?.message || 'Failed to apply rates';
  } finally {
    compLevelSaving.value = false;
  }
};

const removeCompLevel = async () => {
  if (!confirm('Remove compensation level assignment?')) return;
  compLevelSaving.value = true;
  compLevelError.value = '';
  try {
    await api.delete(`/payroll/users/${props.userId}/compensation-level`, { params: { agencyId: selectedAgencyId.value } });
    currentCompLevel.value = null;
    compLevelDraft.value = { category: null, level: null };
  } catch (e) {
    compLevelError.value = e.response?.data?.error?.message || 'Failed to remove level';
  } finally {
    compLevelSaving.value = false;
  }
};

// ── Rate Templates ───────────────────────────────────────────────────────────
const templates = ref([]);
const selectedTemplateId = ref(null);
const templateDetails = ref(null);
const applyingTemplate = ref(false);
const creatingTemplate = ref(false);
const renamingTemplate = ref(false);
const deletingTemplate = ref(false);
const newTemplateName = ref('');
const renameTemplateName = ref('');

const canEditRates = computed(() => {
  const role = myRole.value;
  if (role === 'super_admin' || role === 'admin') return true;
  if (role === 'staff' || role === 'support') return !!hasPayrollAccessForAgency.value;
  return false;
});

const otherRateTitles = ref({ title1: 'Other 1', title2: 'Other 2', title3: 'Other 3', source: 'default' });
const otherRateTitlesDraft = ref({ title1: '', title2: '', title3: '' });
const savingOtherRateTitles = ref(false);
const editingOtherRateTitles = ref(false);
const otherRateTitlesDraftBeforeEdit = ref({ title1: '', title2: '', title3: '' });
const loadOtherRateTitles = async () => {
  if (!selectedAgencyId.value) return;
  try {
    const resp = await api.get('/payroll/other-rate-titles', { params: { agencyId: selectedAgencyId.value, userId: props.userId } });
    const t = resp.data || {};
    otherRateTitles.value = {
      title1: t.title1 || 'Other 1',
      title2: t.title2 || 'Other 2',
      title3: t.title3 || 'Other 3',
      source: t.source || 'default'
    };
    otherRateTitlesDraft.value = {
      title1: t.userOverrideTitle1 || '',
      title2: t.userOverrideTitle2 || '',
      title3: t.userOverrideTitle3 || ''
    };
    if (!editingOtherRateTitles.value) {
      otherRateTitlesDraftBeforeEdit.value = { ...otherRateTitlesDraft.value };
    }
  } catch {
    otherRateTitles.value = { title1: 'Other 1', title2: 'Other 2', title3: 'Other 3', source: 'default' };
    otherRateTitlesDraft.value = { title1: '', title2: '', title3: '' };
    if (!editingOtherRateTitles.value) {
      otherRateTitlesDraftBeforeEdit.value = { ...otherRateTitlesDraft.value };
    }
  }
};

const beginEditOtherRateTitles = () => {
  if (!canEditRates.value) return;
  editingOtherRateTitles.value = true;
  otherRateTitlesDraftBeforeEdit.value = { ...otherRateTitlesDraft.value };
};

const cancelEditOtherRateTitles = () => {
  otherRateTitlesDraft.value = { ...otherRateTitlesDraftBeforeEdit.value };
  editingOtherRateTitles.value = false;
};

const saveOtherRateTitlesOverride = async () => {
  if (!selectedAgencyId.value || !canEditRates.value) return;
  try {
    savingOtherRateTitles.value = true;
    await api.put(`/payroll/other-rate-titles/users/${props.userId}`, {
      agencyId: selectedAgencyId.value,
      title1: String(otherRateTitlesDraft.value.title1 || '').trim() || null,
      title2: String(otherRateTitlesDraft.value.title2 || '').trim() || null,
      title3: String(otherRateTitlesDraft.value.title3 || '').trim() || null
    });
    await loadOtherRateTitles();
    editingOtherRateTitles.value = false;
  } finally {
    savingOtherRateTitles.value = false;
  }
};

const clearOtherRateTitlesOverride = async () => {
  otherRateTitlesDraft.value = { title1: '', title2: '', title3: '' };
  await saveOtherRateTitlesOverride();
};

const editingPto = ref(false);
const ptoFormBeforeEdit = ref(null);
const beginEditPto = () => {
  editingPto.value = true;
  ptoFormBeforeEdit.value = { ...(ptoForm.value || {}) };
};
const cancelEditPto = () => {
  if (ptoFormBeforeEdit.value) ptoForm.value = { ...(ptoFormBeforeEdit.value || {}) };
  editingPto.value = false;
};

const editingSalary = ref(false);
const salaryDraftBeforeEdit = ref(null);
const beginEditSalary = () => {
  editingSalary.value = true;
  salaryDraftBeforeEdit.value = { ...(salaryDraft.value || {}) };
};
const cancelEditSalary = () => {
  if (salaryDraftBeforeEdit.value) salaryDraft.value = { ...(salaryDraftBeforeEdit.value || {}) };
  editingSalary.value = false;
};

const editingRates = ref(false);
const savingRates = ref(false);
const editError = ref('');
const rateDraftByCode = ref({});
const percentDraftByCode = ref({});
const rateCardDraft = ref({
  directRate: '',
  indirectRate: '',
  otherRate1: '',
  otherRate2: '',
  otherRate3: '',
  otherBucket1: 'other',
  otherBucket2: 'other',
  otherBucket3: 'other'
});

const openPeriod = computed(() => periods.value.find((p) => p.id === openPeriodId.value) || null);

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
    // If there's no carryover, or this is a flat bucket line, show as-is.
    if (!(oldUnits > 1e-9) || bucket === 'flat') {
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

const openPeriodServiceLines = computed(() => splitBreakdownForDisplay(openPeriod.value?.breakdown || null));

const openPeriodBreakdown = computed(() => {
  const b = openPeriod.value?.breakdown;
  return b && typeof b === 'object' ? b : null;
});
const openPeriodAdjustments = computed(() => {
  const adj = openPeriodBreakdown.value?.__adjustments;
  return adj && typeof adj === 'object' ? adj : {};
});
const manualPayLines = computed(() => {
  const adj = openPeriodAdjustments.value;
  const b = openPeriodBreakdown.value;
  const list = adj?.manualPayLines || b?.__manualPayLines || [];
  return Array.isArray(list) ? list : [];
});
const absGtZero = (n) => Math.abs(Number(n || 0)) > 1e-9;
const visibleAdjustmentLines = computed(() => {
  const lines = openPeriodAdjustments.value?.lines;
  const arr = Array.isArray(lines) ? lines : [];
  return arr.filter((l) => {
    const amount = Number(l?.amount || 0);
    const hours = Number(l?.meta?.hours || 0);
    const rate = Number(l?.meta?.rate || 0);
    return absGtZero(amount) || absGtZero(hours) || absGtZero(rate);
  });
});
const showOverrideRow = (field) => absGtZero(openPeriodAdjustments.value?.[field]);
const showManualPayLinesRow = computed(() => {
  if (manualPayLines.value.length) return true;
  return absGtZero(openPeriodAdjustments.value?.manualPayLinesAmount);
});
const showPtoRow = computed(
  () => absGtZero(openPeriodAdjustments.value?.ptoHours) || absGtZero(openPeriodAdjustments.value?.ptoPay)
);
const hasAdjustments = computed(() => {
  const adj = openPeriodAdjustments.value;
  if (!adj || typeof adj !== 'object') return false;
  if (visibleAdjustmentLines.value.length) return true;
  if (manualPayLines.value.length) return true;
  return (
    showOverrideRow('mileageAmount') ||
    showOverrideRow('medcancelAmount') ||
    showOverrideRow('otherTaxableAmount') ||
    showOverrideRow('imatterAmount') ||
    showOverrideRow('missedAppointmentsAmount') ||
    showOverrideRow('bonusAmount') ||
    showOverrideRow('reimbursementAmount') ||
    showOverrideRow('tuitionReimbursementAmount') ||
    showOverrideRow('timeClaimsAmount') ||
    showManualPayLinesRow.value ||
    showPtoRow.value ||
    showOverrideRow('salaryAmount')
  );
});

const fmtMoney = (v) => {
  const n = Number(v || 0);
  return n.toLocaleString(undefined, { style: 'currency', currency: 'USD' });
};
const fmtNum = (v) => {
  const n = Number(v || 0);
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
};
const fmtPercent = (v) => {
  const n = Number(v || 0);
  if (!Number.isFinite(n)) return '—';
  return `${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
};

const payrollRuleByCode = computed(() => {
  const m = new Map();
  for (const r of serviceCodeRules.value || []) {
    const code = String(r?.service_code || '').trim().toUpperCase();
    if (code) m.set(code, r);
  }
  return m;
});

const buildRateRowMeta = (serviceCode, rateRow) => {
  const code = String(serviceCode || '').trim();
  const rule = payrollRuleByCode.value.get(code.toUpperCase()) || null;
  const isPercentPay = ['percent_collected','percent_billed'].includes(rateRow?.pay_method) || percentOfChargePayEnabled.value
    && String(rule?.pay_method || '').trim().toLowerCase() === 'percent_of_charge';
  const userPercentRaw = rateRow?.pay_percent;
  const userPercent = userPercentRaw === null || userPercentRaw === undefined || userPercentRaw === ''
    ? null
    : Number(userPercentRaw);
  const codePercentRaw = rule?.pay_percent;
  const codePercent = codePercentRaw === null || codePercentRaw === undefined || codePercentRaw === ''
    ? null
    : Number(codePercentRaw);
  const agencyDefault = Number(percentagePayDefaultPercent.value || 0);
  const effectivePercent = (Number.isFinite(userPercent) ? userPercent : null)
    ?? (Number.isFinite(codePercent) ? codePercent : null)
    ?? agencyDefault;
  return {
    isPercentPay,
    collectedPay: ['percent_collected','percent_billed'].includes(rateRow?.pay_method),
    payPercent: Number.isFinite(userPercent) ? userPercent : null,
    codePercent: Number.isFinite(codePercent) ? codePercent : null,
    agencyDefault,
    effectivePercent
  };
};

const ratePercentDisplay = (row) => {
  if (!row?.isPercentPay) return '—';
  const base = fmtPercent(row.effectivePercent);
  if (row.payPercent === null) {
    return `${base} (default)`;
  }
  return base;
};

const percentPlaceholder = (row) => {
  const fallback = row?.codePercent ?? row?.agencyDefault ?? 0;
  return `default ${Number(fallback).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
};

const fullRateRows = computed(() => {
  const codes = new Map();
  for (const r of serviceCodeRules.value || []) {
    const code = String(r.service_code || '').trim();
    if (!code) continue;
    if (code.toUpperCase() === 'SALARY') continue; // Salary is paid via Salary card only, not per-code
    codes.set(code, { serviceCode: code });
  }
  const out = Array.from(codes.values()).sort((a, b) => a.serviceCode.localeCompare(b.serviceCode));
  // listForUser is ordered by service_code ASC, effective_start DESC.
  // Keep the FIRST row for each code so UI matches payroll's "best current" pick.
  const rateByCode = new Map();
  for (const r of perCodeRates.value || []) {
    const code = String(r.service_code || '').trim().toUpperCase();
    if (!code) continue;
    if (!rateByCode.has(code)) rateByCode.set(code, r);
  }
  return out.map((x) => {
    const r = rateByCode.get(x.serviceCode.toUpperCase()) || null;
    const vis = visibilityByCode.value.get(x.serviceCode);
    const meta = buildRateRowMeta(x.serviceCode, r);
    return {
      serviceCode: x.serviceCode,
      rateAmount: r ? Number(r.rate_amount) : null,
      visible: vis === undefined ? true : !!vis,
      ...meta
    };
  });
});

const visibleRateRows = computed(() => {
  return (fullRateRows.value || []).filter((r) => {
    if (!r.visible) return false;
    return r.rateAmount !== null || r.payPercent !== null;
  });
});

let periodRequest = 0;
const load = async () => {
  const request = ++periodRequest;
  periods.value = [];
  openPeriodId.value = null;
  if (!selectedAgencyId.value) { loading.value = false; return; }
  try {
    loading.value = true;
    error.value = '';
    const resp = await api.get(`/payroll/users/${props.userId}/periods`, {
      params: { agencyId: selectedAgencyId.value }
    });
    if (request !== periodRequest) return;
    periods.value = (resp.data || []).map((p) => {
      if (typeof p.breakdown === 'string') {
        try { p.breakdown = JSON.parse(p.breakdown); } catch { /* ignore */ }
      }
      return p;
    });
  } catch (e) {
    if (request === periodRequest) error.value = e.response?.data?.error?.message || e.message || 'Failed to load payroll';
  } finally {
    if (request === periodRequest) loading.value = false;
  }
};

const loadComp = async () => {
  if (!selectedAgencyId.value) return;
  try {
    compLoading.value = true;
    compError.value = '';
    hasPayrollAccessForAgency.value = false;
    templateDetails.value = null;
    compensationSchedule.value = null;
    showLegacyRates.value = false;
    const [rc, rates, rules, vis, tmpl, pctPolicy] = await Promise.all([
      api.get('/payroll/rate-cards', { params: { agencyId: selectedAgencyId.value, userId: props.userId } }),
      api.get('/payroll/rates', { params: { agencyId: selectedAgencyId.value, userId: props.userId } }),
      api.get('/payroll/service-code-rules', { params: { agencyId: selectedAgencyId.value } }),
      api.get('/payroll/rate-sheet-visibility', { params: { agencyId: selectedAgencyId.value, userId: props.userId } }),
      api.get('/payroll/rate-templates', { params: { agencyId: selectedAgencyId.value } }),
      api.get('/payroll/percentage-pay-policy', { params: { agencyId: selectedAgencyId.value } }).catch(() => ({ data: {} }))
    ]);
    rateCard.value = rc.data || null;
    compensationSchedule.value = rc.data?.compensationSchedule || null;
    perCodeRates.value = rates.data || [];
    serviceCodeRules.value = rules.data || [];
    percentOfChargePayEnabled.value = !!pctPolicy?.data?.enabled;
    percentagePayDefaultPercent.value = Number(pctPolicy?.data?.policy?.defaultPercent || 0);
    userPercentPayEnabled.value = !!(rc.data?.percent_pay_enabled);
    userRateVisibilityRows.value = vis.data || [];
    templates.value = tmpl.data || [];
    await loadOtherRateTitles();
    await loadSalaryPositions();
    hasPayrollAccessForAgency.value = true;
  } catch (e) {
    compError.value = e.response?.data?.error?.message || e.message || 'Failed to load compensation';
    if (e.response?.status === 401 || e.response?.status === 403) hasPayrollAccessForAgency.value = false;
  } finally {
    compLoading.value = false;
  }
};

const loadPtoAccount = async () => {
  if (!selectedAgencyId.value) return;
  try {
    ptoLoading.value = true;
    ptoError.value = '';
    const [acctResp, polResp] = await Promise.all([
      api.get(`/payroll/users/${props.userId}/pto-account`, { params: { agencyId: selectedAgencyId.value } }),
      api.get('/payroll/pto-policy', { params: { agencyId: selectedAgencyId.value } })
    ]);
    agencyPtoPolicy.value = polResp.data?.policy || null;
    agencyDefaultPtoPayRate.value = Number(polResp.data?.defaultPayRate || 0);
    const acct = acctResp.data?.account || acctResp.data || null;
    ptoAccount.value = acct;
    ptoForm.value = {
      employmentType: String(acct?.employment_type || 'hourly'),
      trainingEligible: !!acct?.training_pto_eligible || agencyPtoPolicy.value?.sharedLeaveAccrualEnabled,
      trainingAdpThroughDate:acct?.training_adp_through_date?String(acct.training_adp_through_date).slice(0,10):'',
      sickBalanceHours: Number(acct?.sick_balance_hours || 0),
      trainingBalanceHours: Number(acct?.training_balance_hours || 0),
      ptoPayRate: (acct?.pto_pay_rate !== null && acct?.pto_pay_rate !== undefined) ? Number(acct.pto_pay_rate) : ''
    };
  } catch (e) {
    ptoError.value = e.response?.data?.error?.message || e.message || 'Failed to load PTO account';
    ptoAccount.value = null;
    agencyPtoPolicy.value = null;
  } finally {
    ptoLoading.value = false;
  }
};

const savePtoAccount = async () => {
  if (!selectedAgencyId.value) return;
  try {
    if (!editingPto.value) return;
    savingPto.value = true;
    ptoError.value = '';
    // ptoPayRate: '' or undefined → null (clear override); number → set
    const rawRate = ptoForm.value.ptoPayRate;
    const ptoPayRate = (rawRate === '' || rawRate === null || rawRate === undefined) ? null : Number(rawRate);
    await api.put(`/payroll/users/${props.userId}/pto-account`, {
      agencyId: selectedAgencyId.value,
      employmentType: ptoForm.value.employmentType,
      trainingPtoEligible: ptoForm.value.trainingEligible ? 1 : 0,
      sickBalanceHours: Number(ptoForm.value.sickBalanceHours || 0),
      trainingBalanceHours: Number(ptoForm.value.trainingBalanceHours || 0),
      trainingAdpThroughDate:ptoForm.value.trainingAdpThroughDate||undefined,
      ptoPayRate
    });
    await loadPtoAccount();
    editingPto.value = false;
  } catch (e) {
    ptoError.value = e.response?.data?.error?.message || e.message || 'Failed to save PTO account';
  } finally {
    savingPto.value = false;
  }
};

const loadTemplate = async () => {
  if (!selectedAgencyId.value || !selectedTemplateId.value) return;
  try {
    compError.value = '';
    const resp = await api.get(`/payroll/rate-templates/${selectedTemplateId.value}`, { params: { agencyId: selectedAgencyId.value } });
    templateDetails.value = resp.data || null;
    renameTemplateName.value = templateDetails.value?.template?.name || '';
  } catch (e) {
    compError.value = e.response?.data?.error?.message || e.message || 'Failed to load template';
  }
};

watch(selectedTemplateId, () => {
  templateDetails.value = null;
});

const saveUserPercentPayToggle = async (val) => {
  if (!selectedAgencyId.value) return;
  try {
    savingUserPercentToggle.value = true;
    const rc = rateCard.value || {};
    await api.post('/payroll/rate-cards', {
      agencyId: selectedAgencyId.value,
      userId: props.userId,
      directRate: rc.direct_rate ?? 0,
      indirectRate: rc.indirect_rate ?? 0,
      otherRate1: rc.other_rate_1 ?? 0,
      otherRate2: rc.other_rate_2 ?? 0,
      otherRate3: rc.other_rate_3 ?? 0,
      otherRate1Bucket: rc.other_rate_1_bucket,
      otherRate2Bucket: rc.other_rate_2_bucket,
      otherRate3Bucket: rc.other_rate_3_bucket,
      percentPayEnabled: val
    });
    userPercentPayEnabled.value = val;
  } catch (e) {
    editError.value = e.response?.data?.error?.message || 'Failed to update percent pay toggle';
  } finally {
    savingUserPercentToggle.value = false;
  }
};

function hydrateMissedApptCompFromUser() {
  const u = props.user || {};
  const mode = String(
    u.missed_appointment_compensation_mode || u.missedAppointmentCompensationMode || 'none'
  ).toLowerCase();
  missedApptCompMode.value = ['none', 'hourly', 'percent_of_fee'].includes(mode) ? mode : 'none';
  const pct = Number(u.missed_appointment_compensation_percent ?? u.missedAppointmentCompensationPercent);
  missedApptCompPercent.value = Number.isFinite(pct) ? pct : 50;
}

const saveMissedApptCompensation = async () => {
  if (!canEditRates.value || !props.userId) return;
  try {
    savingMissedApptComp.value = true;
    editError.value = '';
    await api.put(`/users/${props.userId}`, {
      missedAppointmentCompensationMode: missedApptCompMode.value,
      missedAppointmentCompensationPercent:
        missedApptCompMode.value === 'percent_of_fee' ? Number(missedApptCompPercent.value) : null
    });
  } catch (e) {
    editError.value = e.response?.data?.error?.message || e.message || 'Failed to save missed appointment compensation';
  } finally {
    savingMissedApptComp.value = false;
  }
};

watch(
  () => [
    props.user?.missed_appointment_compensation_mode,
    props.user?.missedAppointmentCompensationMode,
    props.user?.missed_appointment_compensation_percent,
    props.user?.missedAppointmentCompensationPercent
  ],
  () => hydrateMissedApptCompFromUser(),
  { immediate: true }
);

const beginEditRates = () => {
  if (!canEditRates.value) return;
  editError.value = '';
  editingRates.value = true;

  const next = {};
  const nextPct = {};
  for (const row of fullRateRows.value || []) {
    const code = row.serviceCode;
    next[code] = row.rateAmount === null || row.rateAmount === undefined ? '' : String(row.rateAmount);
    nextPct[code] = row.payPercent === null || row.payPercent === undefined ? '' : String(row.payPercent);
  }
  rateDraftByCode.value = next;
  percentDraftByCode.value = nextPct;

  const rc = rateCard.value || {};
  rateCardDraft.value = {
    directRate: rc?.direct_rate === null || rc?.direct_rate === undefined ? '' : String(rc.direct_rate),
    indirectRate: rc?.indirect_rate === null || rc?.indirect_rate === undefined ? '' : String(rc.indirect_rate),
    otherRate1: rc?.other_rate_1 === null || rc?.other_rate_1 === undefined ? '' : String(rc.other_rate_1),
    otherRate2: rc?.other_rate_2 === null || rc?.other_rate_2 === undefined ? '' : String(rc.other_rate_2),
    otherRate3: rc?.other_rate_3 === null || rc?.other_rate_3 === undefined ? '' : String(rc.other_rate_3),
    otherBucket1: String(rc?.other_rate_1_bucket || 'other').toLowerCase(),
    otherBucket2: String(rc?.other_rate_2_bucket || 'other').toLowerCase(),
    otherBucket3: String(rc?.other_rate_3_bucket || 'other').toLowerCase()
  };
};

const cancelEditRates = () => {
  editingRates.value = false;
  savingRates.value = false;
  editError.value = '';
  rateDraftByCode.value = {};
  percentDraftByCode.value = {};
};

const saveRates = async () => {
  if (!selectedAgencyId.value || !canEditRates.value) return;
  try {
    savingRates.value = true;
    editError.value = '';

    const toNumOrNull = (s) => {
      const t = String(s ?? '').trim();
      if (!t) return null;
      const n = Number(t);
      if (!Number.isFinite(n) || n < 0) throw new Error('Rates must be non-negative numbers');
      return n;
    };
    const toPercentOrNull = (s) => {
      const t = String(s ?? '').trim();
      if (!t) return null;
      const n = Number(t);
      if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error('Pay percentages must be between 0 and 100');
      return n;
    };
    const rowMetaByCode = new Map((fullRateRows.value || []).map((r) => [String(r.serviceCode || '').trim(), r]));

    // Save hourly card (best-effort). If left blank, treat as 0.
    const dr = toNumOrNull(rateCardDraft.value.directRate);
    const ir = toNumOrNull(rateCardDraft.value.indirectRate);
    const o1 = toNumOrNull(rateCardDraft.value.otherRate1);
    const o2 = toNumOrNull(rateCardDraft.value.otherRate2);
    const o3 = toNumOrNull(rateCardDraft.value.otherRate3);
    await api.post('/payroll/rate-cards', {
      agencyId: selectedAgencyId.value,
      userId: props.userId,
      directRate: dr ?? 0,
      indirectRate: ir ?? 0,
      otherRate1: o1 ?? 0,
      otherRate2: o2 ?? 0,
      otherRate3: o3 ?? 0,
      otherRate1Bucket: String(rateCardDraft.value.otherBucket1 || 'other').trim().toLowerCase(),
      otherRate2Bucket: String(rateCardDraft.value.otherBucket2 || 'other').trim().toLowerCase(),
      otherRate3Bucket: String(rateCardDraft.value.otherBucket3 || 'other').trim().toLowerCase()
    });

    // listForUser is ordered by service_code ASC, effective_start DESC.
    // Compare against the first (most recent/active) row per code.
    const current = new Map();
    for (const r of perCodeRates.value || []) {
      const code = String(r.service_code || '').trim();
      if (!code || current.has(code)) continue;
      const pct = r.pay_percent === null || r.pay_percent === undefined || r.pay_percent === ''
        ? null
        : Number(r.pay_percent);
      current.set(code, {
        amount: Number(r.rate_amount),
        payPercent: Number.isFinite(pct) ? pct : null
      });
    }
    const changes = [];
    const deletes = [];
    const allowedCodes = new Set((fullRateRows.value || []).map((r) => String(r.serviceCode || '').trim()).filter(Boolean));
    // Cleanup orphan per-code overrides for service codes no longer in agency rules.
    for (const code of current.keys()) {
      if (!allowedCodes.has(code) && !perCodeRates.value.some(r=>String(r.service_code || '').trim().toUpperCase()===code.toUpperCase() && ['percent_collected','percent_billed'].includes(r.pay_method))) deletes.push(code);
    }

    // Merge dollar and percent drafts per code — both fields are independent.
    // For each allowed code, compute the desired (rateAmount, payPercent) pair and
    // emit a change only when something actually differs from what's stored.
    for (const code of allowedCodes) {
      if (perCodeRates.value.some(r=>String(r.service_code || '').trim().toUpperCase()===code.toUpperCase() && ['percent_collected','percent_billed'].includes(r.pay_method))) continue;
      const dollarStr = String(rateDraftByCode.value?.[code] ?? '').trim();
      const pctStr    = String(percentDraftByCode.value?.[code] ?? '').trim();

      const newAmount  = dollarStr === '' ? null : Number(dollarStr);
      const newPercent = pctStr    === '' ? null : toPercentOrNull(pctStr);

      if (newAmount !== null && (!Number.isFinite(newAmount) || newAmount < 0))
        throw new Error(`Rates must be non-negative numbers (${code})`);
      if (newPercent !== null && (!Number.isFinite(newPercent) || newPercent < 0 || newPercent > 100))
        throw new Error(`Pay percentages must be between 0 and 100 (${code})`);

      const prev = current.get(code);

      // Both empty → delete any existing override
      if (newAmount === null && newPercent === null) {
        if (prev) deletes.push(code);
        continue;
      }

      const prevAmount  = prev ? Number(prev.amount) : null;
      const prevPercent = prev?.payPercent ?? null;
      const amountChanged  = newAmount  !== null ? (!prev || Math.abs((prevAmount ?? 0) - newAmount)  > 0.000001) : (prevAmount  !== null && prevAmount  > 0);
      const percentChanged = newPercent !== null ? (!prev || Math.abs((prevPercent ?? -1) - newPercent) > 0.000001) : (prevPercent !== null);

      if (amountChanged || percentChanged) {
        changes.push({
          serviceCode: code,
          rateAmount:  newAmount  ?? prev?.amount  ?? 0,
          payPercent:  newPercent ?? null
        });
      }
    }

    const dedupDeletes = Array.from(new Set(deletes));
    await Promise.all([
      ...changes.map((c) =>
        api.post('/payroll/rates', {
          agencyId: selectedAgencyId.value,
          userId: props.userId,
          serviceCode: c.serviceCode,
          rateAmount: c.rateAmount,
          payPercent: c.payPercent ?? null,
          effectiveStart: null,
          effectiveEnd: null
        })
      ),
      ...dedupDeletes.map((serviceCode) =>
        api.delete('/payroll/rates', { params: { agencyId: selectedAgencyId.value, userId: props.userId, serviceCode } })
      )
    ]);

    editingRates.value = false;
    await loadComp();
  } catch (e) {
    editError.value = e.response?.data?.error?.message || e.message || 'Failed to save rates';
  } finally {
    savingRates.value = false;
  }
};

const toggleRuleVisibility = async (serviceCode) => {
  if (!selectedAgencyId.value || !canEditRates.value) return;
  const code = String(serviceCode || '').trim();
  if (!code) return;
  // If no explicit per-user override exists yet, treat as visible by default.
  const currentVisible = visibilityByCode.value.has(code) ? !!visibilityByCode.value.get(code) : true;
  const next = !currentVisible;
  try {
    savingRates.value = true;
    editError.value = '';
    await api.put('/payroll/rate-sheet-visibility', {
      agencyId: selectedAgencyId.value,
      userId: props.userId,
      serviceCode: code,
      showInRateSheet: next ? 1 : 0
    });
    await loadComp();
  } catch (e) {
    editError.value = e.response?.data?.error?.message || e.message || 'Failed to update visibility';
  } finally {
    savingRates.value = false;
  }
};

const applyTemplate = async () => {
  if (!selectedAgencyId.value || !selectedTemplateId.value) return;
  try {
    applyingTemplate.value = true;
    compError.value = '';
    await api.post(`/payroll/rate-templates/${selectedTemplateId.value}/apply`, {
      agencyId: selectedAgencyId.value,
      userId: props.userId
    });
    await loadComp();
  } catch (e) {
    compError.value = e.response?.data?.error?.message || e.message || 'Failed to apply template';
  } finally {
    applyingTemplate.value = false;
  }
};

const createTemplateFromUser = async () => {
  if (!selectedAgencyId.value || !newTemplateName.value) return;
  try {
    creatingTemplate.value = true;
    compError.value = '';
    const resp = await api.post('/payroll/rate-templates/from-user', {
      agencyId: selectedAgencyId.value,
      userId: props.userId,
      name: newTemplateName.value
    });
    newTemplateName.value = '';
    await loadComp();
    const createdId = resp.data?.template?.id || null;
    if (createdId) selectedTemplateId.value = createdId;
  } catch (e) {
    compError.value = e.response?.data?.error?.message || e.message || 'Failed to create template';
    // If the name already exists, auto-select it to reduce friction.
    const existingId = e.response?.data?.existingTemplateId || null;
    if (e.response?.status === 409 && existingId) {
      selectedTemplateId.value = existingId;
      await loadTemplate();
    }
  } finally {
    creatingTemplate.value = false;
  }
};

const deleteTemplate = async () => {
  if (!selectedAgencyId.value || !selectedTemplateId.value) return;
  const ok = window.confirm('Delete this template? This cannot be undone.');
  if (!ok) return;
  try {
    deletingTemplate.value = true;
    compError.value = '';
    await api.delete(`/payroll/rate-templates/${selectedTemplateId.value}`, { params: { agencyId: selectedAgencyId.value } });
    selectedTemplateId.value = null;
    templateDetails.value = null;
    renameTemplateName.value = '';
    await loadComp();
  } catch (e) {
    compError.value = e.response?.data?.error?.message || e.message || 'Failed to delete template';
  } finally {
    deletingTemplate.value = false;
  }
};

const renameTemplate = async () => {
  if (!selectedAgencyId.value || !selectedTemplateId.value || !renameTemplateName.value) return;
  try {
    renamingTemplate.value = true;
    compError.value = '';
    await api.patch(`/payroll/rate-templates/${selectedTemplateId.value}`, {
      agencyId: selectedAgencyId.value,
      name: renameTemplateName.value
    });
    await loadComp();
  } catch (e) {
    compError.value = e.response?.data?.error?.message || e.message || 'Failed to rename template';
  } finally {
    renamingTemplate.value = false;
  }
};

const customPeriodLabel = period => {
  const label = String(period?.label || '').trim().replace(/(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?/gi, '$1');
  return /^\d{4}-\d{2}-\d{2}\s*(?:to|→|–|-)\s*\d{4}-\d{2}-\d{2}$/i.test(label) ? '' : label;
};
const periodTitle = period => customPeriodLabel(period) ||
  (period.period_start || period.period_end ? formatDateRange(period.period_start, period.period_end) : period.label || 'Pay period');

const toggleOpen = (p) => {
  openPeriodId.value = openPeriodId.value === p.id ? null : p.id;
};

watch(
  () => props.userAgencies,
  (agencies) => {
    const nextAgencies = payrollAgencyOptions.value;
    if (!Array.isArray(nextAgencies) || !nextAgencies.length) {
      selectedAgencyId.value = null;
      return;
    }
    const validIds = new Set(nextAgencies.map((a) => a?.id).filter(Boolean));
    // If nothing selected yet, or the current agency isn't valid for this user, pick the first available.
    if (!selectedAgencyId.value || !validIds.has(selectedAgencyId.value)) {
      selectedAgencyId.value = nextAgencies[0].id;
    }
  },
  { immediate: true }
);

// When switching users in-place (same component instance), ensure we reload compensation + titles for the new user.
watch(
  () => props.userId,
  async () => {
    const agencies = payrollAgencyOptions.value;
    const validIds = new Set(agencies.map((a) => a?.id).filter(Boolean));
    if (agencies.length && (!selectedAgencyId.value || !validIds.has(selectedAgencyId.value))) {
      // This will trigger the selectedAgencyId watcher which loads everything.
      selectedAgencyId.value = agencies[0].id;
      return;
    }
    // If agency selection didn't change, force reloads because the userId did.
    await load();
    await loadComp();
    await loadPtoAccount();
    await fetchCompLevel();
  }
);

watch(
  selectedAgencyId,
  async () => {
    await load();
    await loadComp();
    await loadPtoAccount();
    await fetchCompLevel();
  },
  { immediate: true }
);
</script>

<style scoped>
.section-description {
  margin: 0 0 12px 0;
  color: var(--text-secondary);
}
.field {
  margin-bottom: 12px;
}
label {
  display: block;
  font-size: 12px;
  color: var(--text-secondary);
  margin-bottom: 6px;
}
select {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: white;
  color: var(--text-primary);
}
select option {
  color: var(--text-primary);
}
.table-wrap {
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: 10px;
}
.table {
  width: 100%;
  border-collapse: collapse;
}
.table th,
.table td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
}
.right {
  text-align: right;
}
.title {
  font-weight: 600;
}
.meta {
  font-size: 12px;
  color: var(--text-secondary);
  margin-top: 2px;
}
.muted {
  color: var(--text-secondary);
}
.clickable {
  cursor: pointer;
}
.period-toggle {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}
.period-toggle:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
.breakdown-card {
  margin: 0;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: white;
}
.comp-card {
  margin-bottom: 14px;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: white;
}
.template-card {
  padding: 10px 12px;
  border: 1px dashed var(--border);
  border-radius: 12px;
  background: #fafafa;
}
.template-title-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.template-title {
  font-weight: 700;
}
.rate-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 10px;
}
.rate-grid--edit {
  grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
  gap: 8px;
}
.rate-item {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 8px;
  align-items: center;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 10px 12px;
  background: #fff;
}
.rate-item--edit {
  grid-template-columns: auto 1fr;
  align-items: center;
  padding: 6px 10px;
}
.rate-item--hidden {
  background: #f9fafb;
  border-style: dashed;
}
.rate-code {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.code-badge {
  display: inline;
  padding: 0;
  border: none;
  background: transparent;
  font-family: inherit;
  letter-spacing: normal;
}
.rate-value {
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.rate-edit {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: flex-end;
}
.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: #fff;
  color: var(--text-primary);
  cursor: pointer;
  flex: 0 0 auto;
}
.icon {
  width: 16px;
  height: 16px;
  fill: currentColor;
}
.mini-select {
  width: 92px;
  padding: 4px 6px;
  font-size: 12px;
}
.percent-edit-wrap {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.percent-suffix {
  font-size: 0.9em;
  color: #666;
}

.rate-inputs-wrap {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.rate-input-row {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}
.rate-input-prefix {
  font-size: 0.85em;
  color: #666;
  width: 10px;
  text-align: right;
  flex-shrink: 0;
}
.rate-val-dollar {
  display: block;
  font-size: 0.92em;
}
.rate-val-pct {
  display: block;
  font-size: 0.85em;
  color: #6b7280;
}
.pct-toggle-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 10px;
  padding: 10px 12px;
  background: #f0fdf4;
  border: 1px solid #bbf7d0;
  border-radius: 8px;
}
.missed-appt-comp-row {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: flex-end;
  margin-top: 12px;
  padding: 12px;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  background: #f8fafc;
}
.missed-appt-comp-row label {
  display: grid;
  gap: 4px;
  font-size: 13px;
}
.missed-appt-comp-row .input {
  min-width: 220px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid #cbd5e1;
}
.pct-toggle-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  font-size: 0.9rem;
  cursor: pointer;
}

.mini-input {
  width: 92px;
  text-align: right;
  padding: 4px 6px;
  font-size: 12px;
}
.rate-card-table th,
.rate-card-table td {
  text-align: center;
}
.rate-card-table input {
  width: 110px;
  margin: 0 auto;
  text-align: right;
  padding: 6px 8px;
}
.comp-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.comp-title {
  margin: 0;
}
.actions {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
.comp-toolbar select {
  width: auto;
  min-width: 220px;
  max-width: 420px;
}
.comp-toolbar .btn {
  flex: 0 0 auto;
  width: auto;
}
.comp-subtoolbar {
  display: flex;
  gap: 10px;
  align-items: flex-end;
  flex-wrap: wrap;
}
.comp-subgroup {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
.comp-subgroup input {
  width: 240px;
  max-width: 100%;
}
.comp-subgroup .btn {
  flex: 0 0 auto;
  width: auto;
  white-space: nowrap;
}

.settings-grid {
  margin-top: 14px;
  display: grid;
  grid-template-columns: 1fr;
  gap: 12px;
}

@media (min-width: 980px) {
  .settings-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    align-items: start;
  }
}

.settings-card {
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: white;
}

.dual-rate-badge {
  display: inline-block;
  margin-right: 8px;
  padding: 3px 10px;
  border-radius: 999px;
  background: #ccfbf1;
  color: #0f766e;
  font-size: 12px;
  font-weight: 700;
}

.settings-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.btn {
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: white;
  color: var(--text-primary);
  cursor: pointer;
}
.btn.btn-primary {
  background: #111827;
  color: white;
  border-color: #111827;
}
.btn.btn-secondary {
  background: #f9fafb;
}
input {
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: white;
  color: var(--text-primary);
}
.breakdown-title {
  margin: 0 0 10px 0;
}
.breakdown-grid {
  display: grid;
  gap: 6px;
}
.breakdown-row {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr 1fr;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 10px;
}
.code {
  font-weight: 600;
}
.error-box {
  background: #fee;
  border: 1px solid #fcc;
  padding: 10px 12px;
  border-radius: 10px;
  margin-bottom: 12px;
}
.loading {
  color: var(--text-secondary);
}
.save-success {
  background: #dcfce7;
  color: #166534;
  border: 1px solid #bbf7d0;
  border-radius: 6px;
  padding: 8px 12px;
  font-size: 13px;
}
.comp-level-badge-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding: 10px 14px;
  background: #f0fdf4;
  border: 1px solid #bbf7d0;
  border-radius: 8px;
  margin-bottom: 12px;
}
.comp-level-badge {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
}
.comp-level-cat {
  font-weight: 700;
  color: #2e5d50;
}
.comp-level-sep {
  color: #9ca3af;
}
.comp-level-lbl {
  font-weight: 600;
}
.comp-level-bypass-badge {
  background: #f1f5f9;
  color: #475569;
  font-size: 12px;
  font-weight: 700;
  padding: 2px 10px;
  border-radius: 999px;
}
.comp-bypass-notice {
  font-size: 13px;
  color: #92400e;
  background: #fffbeb;
  border: 1px solid #fde68a;
  border-radius: 8px;
  padding: 10px 14px;
  margin-bottom: 12px;
}
.pay-sys-flags {
  margin-top: 14px;
  padding: 12px 14px;
  border: 1px solid #dbeafe;
  background: #f8fbff;
  border-radius: 8px;
}
.pay-sys-flags-title {
  font-size: 13px;
  font-weight: 700;
  color: #1e3a5f;
  margin-bottom: 8px;
}
.pay-sys-flags-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 18px;
  margin-bottom: 10px;
}
.pay-sys-flag {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: #374151;
  cursor: pointer;
}
.pay-sys-flag--date {
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
}
.pay-sys-flag-hint {
  font-size: 11px;
  color: #9ca3af;
  font-weight: 400;
  margin-left: 2px;
}
.pay-sys-flag--date input[type="date"] {
  padding: 4px 8px;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  font-size: 12px;
}
.pay-sys-flags-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.comp-level-name {
  color: #6b7280;
  font-size: 12px;
}
.comp-level-rates {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 12px;
  color: #374151;
}
.comp-level-remove {
  margin-left: auto;
  padding: 2px 8px;
  color: #ef4444;
  background: none;
  border: 1px solid #fca5a5;
  border-radius: 4px;
  font-size: 11px;
  cursor: pointer;
}
.comp-level-remove:hover { background: #fef2f2; }
.comp-level-assign-row {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  flex-wrap: wrap;
}
.field-inline {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.field-inline label {
  font-size: 11px;
  font-weight: 600;
  color: #6b7280;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  margin-bottom: 0;
}
.field-inline select {
  padding: 6px 8px;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  font-size: 13px;
  min-width: 200px;
}
.comp-level-preview {
  padding: 8px 12px;
  background: #f8fafc;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
}
.comp-level-preview-rates {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 13px;
  margin-top: 2px;
}
</style>
