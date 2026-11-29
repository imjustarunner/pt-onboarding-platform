<template>
  <div v-if="canRunBillingReports" class="mb-page" :class="{ 'mb-page--service-codes': serviceCodesOnly }">
    <header class="mb-header">
      <h1>{{ serviceCodesOnly ? 'Service codes' : 'Medical Billing' }}</h1>
      <router-link v-if="serviceCodesOnly" :to="feeScheduleLocation">Open fee schedules →</router-link>
      <router-link v-else-if="canRunBillingReports" :to="{name: 'FamilyBillingDesk',params:{organizationSlug:billingAgencySlug || agencyStore.currentAgency?.slug},query:{agencyId}}">Family balances, payment setup & collections →</router-link>
      <p v-if="!serviceCodesOnly" class="muted">
        {{ billingAgencyId ? 'Service codes, locations, claims, and clearinghouse settings for this company.' : 'Chart, signing, claims, and Claim.MD — available when enabled for this organization.' }}
      </p>
    </header>

    <div v-if="loading" class="muted">Loading…</div>
    <div v-else-if="!flags.medicalBillingEnabled" class="mb-card">
      <p>
        Medical Billing is <strong>off</strong> for this organization. Enable it under Company Profile → feature toggles
        (platform must expose the Medical Billing features first).
      </p>
    </div>
    <template v-else>
      <template v-if="!serviceCodesOnly">
      <section class="mb-card">
        <h2>Status</h2>
        <p>
          Medical Billing is <strong>on</strong>.
          Claim.MD:
          <span v-if="claimMd.configured">credentials configured</span>
          <span v-else>credentials not configured yet</span>
        </p>
      </section>

      <MedicalBillingReportsPanel v-if="canRunBillingReports" :agency-id="agencyId" />

      <section v-if="!billingAgencyId" class="mb-card">
        <h2>Client chart</h2>
        <div class="mb-row">
          <input v-model.number="chartClientId" class="mb-input" type="number" placeholder="Client ID" />
          <button type="button" class="mb-btn" @click="loadChart">Load chart</button>
        </div>
        <div v-if="chart" class="mb-chart">
          <p>
            <strong>Notes:</strong> {{ chart.notes?.length || 0 }}
            · <strong>Plans:</strong> {{ chart.plans?.length || 0 }}
            · <strong>Diagnoses:</strong> {{ chart.diagnoses?.length || 0 }}
            · <strong>Schedule encounters:</strong> {{ chart.sessions?.length || 0 }}
            · <strong>Billing encounters:</strong> {{ chart.billingEncounters?.length || 0 }}
          </p>
          <p v-if="chartPrimaryDx" class="muted">
            Primary dx:
            <code>{{ chartPrimaryDx.icd10_code }}</code>
            {{ chartPrimaryDx.description || '' }}
            <span v-if="chart.latestPlan">· Plan #{{ chart.latestPlan.id }} ({{ chart.latestPlan.status || 'active' }})</span>
          </p>
          <ul class="mb-list">
            <li v-for="n in (chart.notes || []).slice(0, 8)" :key="'n'+n.id">
              Note #{{ n.id }} {{ n.title }}
              <span v-if="n.provider_signed_at"> · signed</span>
              <span v-if="n.supervisor_cosigned_at"> · cosigned</span>
            </li>
          </ul>
          <ul v-if="(chart.sessions || []).length" class="mb-list">
            <li v-for="s in (chart.sessions || []).slice(0, 8)" :key="'s'+s.id">
              Session #{{ s.id }}
              · {{ String(s.scheduled_start_at || s.created_at || '').slice(0, 10) }}
              · {{ s.encounter_status || '—' }}
              <button
                type="button"
                class="mb-btn mb-btn--small"
                :disabled="readinessLoadingId === s.id"
                @click="checkSessionReadiness(s)"
              >
                {{ readinessLoadingId === s.id ? 'Checking…' : 'Clinical note checks' }}
              </button>
              <span
                v-if="sessionReadiness[s.id]"
                class="mb-ready"
                :class="sessionReadiness[s.id].ready ? 'mb-ready--ok' : 'mb-ready--bad'"
              >
                {{ sessionReadiness[s.id].ready ? 'Clinical checks passed — billing review remains' : 'Clinical documentation needs attention' }}
                <template v-if="(sessionReadiness[s.id].blockers || []).length">
                  — {{ sessionReadiness[s.id].blockers.join('; ') }}
                </template>
                <template v-else-if="(sessionReadiness[s.id].warnings || []).length">
                  — {{ sessionReadiness[s.id].warnings.join('; ') }}
                </template>
              </span>
            </li>
          </ul>
          <ul v-if="(chart.billingEncounters || []).length" class="mb-list">
            <li v-for="be in (chart.billingEncounters || []).slice(0, 12)" :key="'be'+be.id">
              Billing #{{ be.id }} · {{ (be.service_date || '').toString().slice(0, 10) }}
              · {{ be.service_code || '—' }} · POS {{ be.place_of_service || '—' }}
            </li>
          </ul>
        </div>
      </section>

      <section v-if="!billingAgencyId" class="mb-card">
        <h2>Notes awaiting cosign</h2>
        <button type="button" class="mb-btn" :disabled="signingLoading" @click="loadSigningNotes">Refresh</button>
        <ul v-if="signingNotes.length" class="mb-list">
          <li v-for="n in signingNotes" :key="n.id">
            #{{ n.id }} — {{ n.title }}
            <ClinicalNoteCosignReview :note-id="n.id" :agency-id="agencyId" :provider-id="n.created_by_user_id" @signed="loadSigningNotes" @returned="loadSigningNotes" />
          </li>
        </ul>
        <p v-else class="muted">No notes waiting for cosign.</p>
      </section>

      </template>
      <section v-if="serviceCodesOnly" class="mb-card">
        <h2>Default booking durations</h2>
        <p class="muted">Each service has a default booking length that sets the session end time when selected. The standard psychotherapy defaults are 90832: 30 minutes, 90834: 45 minutes and 90837: 60 minutes. You can customize these in Booking &amp; service types; billing units and minimum billable time are configured separately below.</p>
        <router-link v-if="canManageCredentials" :to="bookingDurationSettingsLocation">Manage default booking durations →</router-link>
      </section>
      <section v-if="serviceCodesOnly" class="mb-card">
        <h2>Catalog and billing rules</h2>
        <p class="muted">
          Add codes missing from the catalog. Configure single-unit vs multi-unit, minutes per unit,
          Medicaid 8-minute bands, min/max time, and an overflow code when duration is too long.
        </p>
        <h3 v-if="editingServiceCode" role="status">Editing {{ editingServiceCode }}</h3>
        <p v-if="serviceRelationship" class="muted">{{ serviceRelationship.isAddon ? `Calculated automatically with ${serviceRelationship.parent}. This add-on cannot be selected as a standalone service.` : `One unit of ${serviceRelationship.parent}; ${serviceRelationship.addon} is added automatically starting at ${serviceRelationship.addonStart} eligible minutes, then every ${serviceRelationship.increment} minutes.` }}</p>
        <div ref="serviceCodeEditor" class="mb-form-grid" tabindex="-1">
          <input v-model="svcForm.serviceCode" class="mb-input" aria-label="Service code" placeholder="Code (e.g. 90837)" />
          <input v-model="svcForm.description" class="mb-input mb-input--wide" placeholder="Description" />
          <select v-if="!serviceRelationship" v-model="svcForm.unitCalcMode" class="mb-input">
            <option value="SINGLE">Single unit (1 per encounter)</option>
            <option value="MEDICAID_8_MINUTE_LADDER">Medicaid 8-minute ladder (15-min units)</option>
            <option value="FIXED_BLOCK">Fixed block (floor minutes ÷ unit)</option>
            <option value="CUSTOM_BANDS">Custom bands (use ladder JSON)</option>
            <option value="NONE">None / not unitized</option>
          </select>
          <input v-if="!serviceRelationship" v-model.number="svcForm.unitMinutes" class="mb-input" type="number" placeholder="Min per unit" />
          <input v-if="!serviceRelationship" v-model.number="svcForm.minMinutes" class="mb-input" type="number" placeholder="Min time" />
          <input v-if="!serviceRelationship" v-model.number="svcForm.maxMinutes" class="mb-input" type="number" placeholder="Max time" />
          <input v-model.number="svcForm.maxUnitsPerSession" class="mb-input" type="number" placeholder="Max units/session" />
          <input v-model.number="svcForm.maxUnitsPerDay" class="mb-input" type="number" placeholder="Max units/day" />
          <input v-if="!serviceRelationship" v-model="svcForm.overflowServiceCode" class="mb-input" placeholder="Overflow code" />
          <input v-if="!serviceRelationship" v-model.number="svcForm.overflowAtMinutes" class="mb-input" type="number" placeholder="Overflow at (min)" />
          <input v-model="svcForm.defaultPlaceOfService" class="mb-input" placeholder="Default POS" maxlength="2" />
          <select v-model="svcForm.sessionMode" class="mb-input" title="Session mode for Book Session primary codes">
            <option value="individual">Session mode: Individual</option>
            <option value="group">Session mode: Group</option>
            <option value="either">Session mode: Either</option>
          </select>
          <select v-model="svcForm.missedBillingMode" class="mb-input mb-input--wide" title="Missed / no-show billing override">
            <option value="none">Missed event billing: none (default — no insurance claim)</option>
            <option value="fee_ledger_only">Missed event: fee ledger only (no claim)</option>
            <option value="secondary_claim_draft">Missed event: secondary claim draft for billing review</option>
          </select>
          <input
            v-if="svcForm.missedBillingMode !== 'none'"
            v-model="svcForm.missedBillingServiceCode"
            class="mb-input"
            placeholder="Missed-fee code (optional)"
          />
          <input
            v-if="svcForm.missedBillingMode !== 'none'"
            v-model="svcForm.missedBillingTriggers"
            class="mb-input mb-input--wide"
            placeholder="Triggers: no_show,late_cancel"
          />
          <label class="mb-check"><input v-model="svcForm.tierQbha" type="checkbox" /> QBHA</label>
          <label class="mb-check"><input v-model="svcForm.tierBachelors" type="checkbox" /> Bachelor’s+</label>
          <label class="mb-check"><input v-model="svcForm.tierInternPlus" type="checkbox" /> Licensed / pre-licensed</label>
          <label class="mb-check"><input v-model="svcForm.isActive" type="checkbox" /> Enabled for clinical use</label>
          <p v-if="!svcForm.isActive" class="muted mb-input--wide">Catalog reference only. Verify payer coverage, units, provider qualifications and required service-role approval before enabling.</p>
          <div class="mb-pos-list">
            <span class="muted">Allowed POS (where this code may be offered)</span>
            <p v-if="manualPlaces" class="muted">October 2026 billing manual · page {{ manualPlaces.page }}. Select the locations this practice offers. Telehealth requires the applicable telehealth and payer rules.</p>
            <button v-if="manualPlaces" type="button" class="mb-btn mb-btn--small" @click="svcForm.allowedPos=[...manualPlaces.places]">Use manual locations</button>
            <label v-for="p in servicePosChoices" :key="`pos-${p.code}`" class="mb-check">
              <input v-model="svcForm.allowedPos" type="checkbox" :value="p.code" />
              {{ p.code }} — {{ p.label }}
            </label>
          </div>
          <button type="button" class="mb-btn" :disabled="svcSaving" @click="saveServiceCode">{{ editingServiceCode ? `Save ${editingServiceCode}` : 'Save code' }}</button>
        </div>
        <ServiceInformation v-if="svcForm.serviceCode" :service-code="svcForm.serviceCode" :agency-id="agencyId" :service-info="serviceCodes.find(item => String(item.service_code || item.serviceCode).toUpperCase() === String(svcForm.serviceCode).toUpperCase())?.serviceInfo || null" />
        <div class="mb-row" style="margin-top: 0.75rem;">
          <input v-model.number="previewMinutes" class="mb-input" type="number" placeholder="Preview minutes" />
          <button type="button" class="mb-btn mb-btn--small" @click="previewUnits">Preview units</button>
          <span v-if="previewResult" class="muted">{{ previewResult }}</span>
        </div>
        <div class="mb-row inventory-filters">
          <label>Service category <select v-model="inventoryGroup" class="mb-input"><option value="all">All services, including inactive references</option><option v-for="group in inventoryGroups" :key="group.value" :value="group.value">{{ group.label }}</option></select></label>
          <label>Find a code <input v-model="inventoryQuery" class="mb-input" type="search" placeholder="Code or description" /></label>
        </div>
        <p class="muted">Colors identify the service category; the text labels identify its pay basis. An inactive reference is visible here while clinical use remains disabled.</p>
        <div class="service-code-scroll" tabindex="0" aria-label="Service code catalog"><table class="service-code-table"><thead><tr><th>Service</th><th>Description</th><th>Billing units and limits</th><th>Allowed place of service</th><th></th></tr></thead><tbody>
          <tr v-for="c in visibleServiceCodes" :key="c.id" :class="`inventory-${c.inventory?.group || 'other'}`">
            <td><strong>{{ c.service_code }}</strong>
            <span v-if="c.inventory" class="service-category" :class="`category-${c.inventory.group}`">{{ c.inventory.groupLabel }}</span><span class="catalog-status" :class="{inactive:!c.isActive}">{{ c.isActive ? 'Enabled' : 'Inactive · setup required' }}</span>
            <span
              v-if="serviceCodeSessionMode(c) === 'group'"
              class="mb-ready mb-ready--group"
              title="Group session code"
            >Group</span>
            <span
              v-else-if="serviceCodeSessionMode(c) === 'individual'"
              class="mb-ready"
              title="Individual session code"
            >Indiv</span>
            </td><td class="service-description" :title="[c.description,c.inventory?.compensationBasis,c.inventory?.claimTiming].filter(Boolean).join(' · ')">{{ c.description || '' }} <span v-if="c.inventory" class="muted">{{ c.inventory.payLabel }}<span v-if="c.inventory.compensationBasis"> · {{ c.inventory.compensationBasis }}</span><span v-if="c.inventory.requiredRole"> · Testing role required<span v-if="c.inventory.medicaidOnly"> · Medicaid only</span></span><span v-if="c.inventory.claimTiming"> · {{ c.inventory.claimTiming }}</span><span v-if="c.inventory.baseCode"> · Add-on to {{ c.inventory.baseCode }}</span></span></td>
            <td><span>{{ serviceUnitLabel(c) }}</span>
            <span v-if="c.min_minutes != null">min {{ c.min_minutes }}m</span>
            <span v-if="c.max_minutes != null">max {{ c.max_minutes }}m</span>
            <span v-if="c.overflow_service_code">→ {{ c.overflow_service_code }}</span>
            <span v-if="c.missed_billing_mode && c.missed_billing_mode !== 'none'" class="muted">
              missed: {{ c.missed_billing_mode }}{{ c.missed_billing_service_code ? ` (${c.missed_billing_service_code})` : '' }}
            </span>
            </td><td><span v-if="formatAllowedPos(c)" class="muted">{{ formatAllowedPos(c) }}</span></td>
            <td><button type="button" class="mb-btn mb-btn--small" @click="editServiceCode(c)">Edit</button></td>
          </tr>
        </tbody></table></div>
        <p v-if="!visibleServiceCodes.length" class="muted">No service codes match this selection.</p>
      </section>
      <template v-if="!serviceCodesOnly">
      <section class="mb-card"><h2>Service codes and fee schedules</h2><p>Manage the shared code catalog and unit rules in Settings. Set practice, payer, provider and self-pay charges in Fee schedules.</p><router-link :to="serviceCodeSettingsLocation">Service code settings →</router-link> · <router-link :to="feeScheduleLocation">Fee schedules →</router-link></section>
      <section class="mb-card">
        <h2>Service locations</h2>
        <p class="muted">
          Where care happened (tracked on the note). Claims bill under the linked office address;
          locations do not need to be credentialed facilities.
        </p>
        <div class="mb-form-grid">
          <input v-model="locForm.name" class="mb-input mb-input--wide" placeholder="Location name" />
          <input v-model="locForm.placeOfService" class="mb-input" placeholder="POS (11, 02, 12…)" maxlength="2" />
          <select v-model.number="locForm.billingOfficeLocationId" class="mb-input mb-input--wide">
            <option :value="0">Billing office (credentialed) — optional</option>
            <option v-for="o in billingOffices" :key="o.id" :value="o.id">{{ o.name || `Office #${o.id}` }}</option>
          </select>
          <select
            v-model.number="locForm.schoolOrganizationId"
            class="mb-input mb-input--wide"
            @change="onSchoolSitePicked"
          >
            <option :value="0">School / service site (optional)</option>
            <option v-for="s in affiliatedSchools" :key="s.id" :value="s.id">{{ s.name }}</option>
          </select>
          <input v-address-autocomplete="{ model: locForm, fields: { street: 'streetAddress', city: 'city', state: 'state', postalCode: 'postalCode' }, locale: 'en', scopeKey: billingAgencyId }" autocomplete="street-address" v-model="locForm.streetAddress" class="mb-input mb-input--wide" placeholder="Street (optional)" />
          <input v-model="locForm.city" class="mb-input" placeholder="City" />
          <input v-model="locForm.state" class="mb-input" placeholder="State" />
          <input v-model="locForm.postalCode" class="mb-input" placeholder="ZIP" />
          <label class="mb-check">
            <input v-model="locForm.requiresCredentialing" type="checkbox" />
            Requires credentialing
          </label>
          <button type="button" class="mb-btn" :disabled="locSaving" @click="saveServiceLocation">Add location</button>
        </div>
        <ul class="mb-list">
          <li v-for="l in serviceLocations" :key="l.id">
            <strong>{{ l.name }}</strong>
            <span>POS {{ l.place_of_service }}</span>
            <span v-if="l.default_modifiers" class="muted">mods {{ l.default_modifiers }}</span>
            <span v-if="l.location_kind" class="muted"> · {{ l.location_kind === 'school' ? 'assigned school' : l.location_kind === 'office_pos' ? 'default location' : l.location_kind }}</span>
            <span v-if="l.location_kind === 'school' && !l.street_address" class="muted"> · address missing</span>
            <span v-if="l.billing_office_name" class="muted">bills under {{ l.billing_office_name }}</span>
            <span v-else class="muted">no billing office linked</span>
            <span v-if="schoolNameForLocation(l)" class="muted"> · {{ schoolNameForLocation(l) }}</span>
            <select
              class="mb-input"
              :value="Number(l.billing_office_location_id || 0)"
              @change="linkLocationOffice(l, $event)"
            >
              <option :value="0">Office…</option>
              <option v-for="o in billingOffices" :key="`loc-${l.id}-off-${o.id}`" :value="o.id">
                {{ o.name || `Office #${o.id}` }}
              </option>
            </select>
          </li>
        </ul>
        <p v-if="!serviceLocations.length" class="muted">No service locations yet.</p>
      </section>

      <section v-if="canRunBillingReports" class="mb-card">
        <h2>Claims queue</h2>
        <button type="button" class="mb-btn" :disabled="claimsLoading" @click="loadClaims">Refresh claims</button>
        <ul v-if="claims.length" class="mb-list">
          <li v-for="c in claims" :key="c.id">
            {{ c.claim_reference || c.claim_number || `Claim #${c.id}` }}
            <span class="mb-ready" :class="claimLifecycleClass(c)">{{ c.claim_lifecycle || c.claim_status }}</span>
            <span v-for="balance in c.familyResponsibilities || (c.familyResponsibility ? [c.familyResponsibility] : [])" :key="balance.id" class="muted">Family balance #{{ balance.id }}<template v-if="balance.attemptNumber"> · attempt {{ balance.attemptNumber }}</template>: ${{ ((balance.amount_cents-balance.paid_cents)/100).toFixed(2) }} remaining · {{ balance.status }}</span>
            — {{ formatCents(c.amount_cents) }}
            <span v-if="c.date_of_service"> · DOS {{ String(c.date_of_service).slice(0, 10) }}</span>
            <span v-if="c.place_of_service"> · POS {{ c.place_of_service }}</span>
            <span v-if="c.clinical_note_id"> · note #{{ c.clinical_note_id }}</span>
            <span v-if="claimDxLabel(c)"> · dx {{ claimDxLabel(c) }}</span>
            <span v-if="c.claimmd_claim_id"> · Claim.MD {{ c.claimmd_claim_id }}</span>
            <button
              v-if="claimMd.configured"
              type="button"
              class="mb-btn mb-btn--small"
              @click="claimMdWorkspace?.reviewClaim(c.id)"
            >Review and approve</button>
            <button type="button" class="mb-btn mb-btn--small" @click="claimMdWorkspace?.showHistory(c.id)">History &amp; follow-up</button>
            <button v-if="['draft','ready','rejected'].includes(c.claim_lifecycle)" type="button" class="mb-btn mb-btn--small" @click="claimMdWorkspace?.editClaim(c.id)">Edit billing fields</button>
            <button
              type="button"
              class="mb-btn mb-btn--small"
              @click="quickClaimPosOverride(c)"
            >POS override</button>
          </li>
        </ul>
        <p v-else class="muted">No claims yet. Signed Note Workspace notes draft claims here for billing review (no auto Claim.MD submit).</p>

        <h3 style="margin-top: 1.25rem;">Billing overrides (claim-side)</h3>
        <p class="muted">
          Correct claim fields with a documented reason, policy reference, and effective dates. The claim must accurately represent the service. Clinical corrections require an addendum to the signed note.
        </p>
        <div class="mb-row">
          <select v-model="overrideForm.scope" class="mb-input">
            <option value="payer">Payer</option>
            <option value="client">Client</option>
            <option value="claim">Claim</option>
          </select>
          <select v-model="overrideForm.fieldKey" class="mb-input">
            <option value="place_of_service">Place of service</option>
            <option value="billing_npi">Billing NPI</option>
            <option value="taxonomy_code">Taxonomy</option>
            <option value="modifiers">Modifiers</option>
            <option value="billing_office_location_id">Billing office</option>
          </select>
          <input
            v-if="overrideForm.scope === 'payer'"
            v-model="overrideForm.payerId"
            class="mb-input"
            placeholder="Exact payer ID"
          />
          <input
            v-if="overrideForm.scope === 'client'"
            v-model.number="overrideForm.clientId"
            class="mb-input"
            type="number"
            placeholder="Client ID"
          />
          <input
            v-if="overrideForm.scope === 'claim'"
            v-model.number="overrideForm.claimId"
            class="mb-input"
            type="number"
            placeholder="Claim ID"
          />
          <input
            v-model="overrideForm.fromValue"
            class="mb-input"
            :placeholder="overrideForm.fieldKey === 'place_of_service' ? 'From POS (optional)' : 'From value (optional)'"
            :maxlength="overrideForm.fieldKey === 'place_of_service' ? 2 : 32"
          />
          <input
            v-model="overrideForm.toValue"
            class="mb-input"
            :placeholder="overrideForm.fieldKey === 'billing_npi' ? 'To NPI' : (overrideForm.fieldKey === 'place_of_service' ? 'To POS' : 'To value')"
            :maxlength="overrideForm.fieldKey === 'place_of_service' ? 2 : 32"
          />
          <input v-if="overrideForm.scope === 'payer'" v-model="overrideForm.planType" class="mb-input" placeholder="Exact insurance plan type" aria-label="Insurance plan type" />
          <label>Effective from<input v-model="overrideForm.effectiveFrom" type="date" class="mb-input" /></label>
          <label>Effective through<input v-model="overrideForm.effectiveThrough" type="date" class="mb-input" /></label>
          <input v-model="overrideForm.policyReference" class="mb-input mb-input--wide" placeholder="Payer policy reference or documented instruction" aria-label="Policy reference" maxlength="1000" />
          <textarea v-model="overrideForm.reason" class="mb-input mb-input--wide" placeholder="Why is this correction appropriate for the actual service?" aria-label="Override reason" maxlength="1000" />
          <label v-if="overrideForm.id"><input v-model="overrideForm.isActive" type="checkbox" /> Keep replacement active</label>
          <button type="button" class="mb-btn" :disabled="overrideSaving" @click="saveOverride">Save audited override</button>
          <button type="button" class="mb-btn" :disabled="overrideSaving" @click="overrideForm = emptyOverride()">New override / cancel edit</button>
        </div>
        <ul class="mb-list">
          <li v-for="o in claimOverrides" :key="o.id">
            #{{ o.id }} · {{ o.scope }} · {{ o.field_key || 'place_of_service' }}
            <template v-if="o.payer_name"> · {{ o.payer_name }}</template>
            <template v-if="o.client_id"> · client {{ o.client_id }}</template>
            <template v-if="o.claim_id"> · claim {{ o.claim_id }}</template>
            · {{ o.from_value || '*' }} → {{ o.to_value }}
            <small>{{ o.notes || 'Legacy rule: needs documented review' }} · {{ o.policy_reference || 'Policy reference missing' }} · {{ o.effective_from || 'Dates missing' }} – {{ o.effective_through || '—' }}</small>
            <span v-if="!o.is_active" class="muted"> (inactive)</span>
            <button v-else type="button" class="mb-btn" @click="editOverride(o)">Replace / retire</button>
          </li>
        </ul>
        <p v-if="!claimOverrides.length" class="muted">No claim overrides yet.</p>

      </section>

      <ClaimMdWorkspace v-if="canRunBillingReports" ref="claimMdWorkspace" :key="agencyId" :agency-id="agencyId" :connection="claimMd" @updated="loadClaims" />

      <section v-if="canRunBillingReports" class="mb-card">
        <h2>Claim.MD credentials</h2>
        <p v-if="claimMd.source === 'secret_manager'">This agency uses the management company’s server-side secret. Credentials are managed in Google Cloud.</p>
        <p class="muted">AccountKey is encrypted at rest. BAA required before production use.</p>
        <div class="mb-row">
          <input v-if="canManageCredentials && claimMd.source !== 'secret_manager'" v-model="accountId" class="mb-input" placeholder="Account ID (optional)" />
          <input v-if="canManageCredentials && claimMd.source !== 'secret_manager'" v-model="accountKey" class="mb-input" type="password" placeholder="AccountKey" />
          <button type="button" class="mb-btn" v-if="canManageCredentials && claimMd.source !== 'secret_manager'" @click="saveCredentials">Save</button>
        </div>
        <div class="mb-row" style="margin-top: 0.75rem;">
          <button type="button" class="mb-btn" @click="loadEras">List ERAs</button>
        </div>
        <pre v-if="claimMdLog" class="mb-log">{{ claimMdLog }}</pre>
      </section>
      </template>
    </template>
    <p v-if="error" class="mb-error">{{ error }}</p>
  </div>
  <p v-else role="status" class="mb-access-message">{{ serviceCodesOnly ? 'Service code setup' : 'Medical billing' }} requires billing access for this practice. Ask a practice administrator to assign the billing role for this organization.</p>
</template>

<script setup>
import ClinicalNoteCosignReview from '../../components/clinical/ClinicalNoteCosignReview.vue';
import ServiceInformation from '../../components/notes/ServiceInformation.vue';
import { computed, watch, ref, nextTick } from 'vue';
import {linkedServiceRelationship} from '../../utils/linkedServiceBilling.js';
import {BILLING_MANUAL_POS,BILLING_POS_CHOICES} from '../../navigation/billingManualPlaces.js';
import ClaimMdWorkspace from '../../components/admin/ClaimMdWorkspace.vue';
import { canAccessMedicalBilling } from '../../config/medicalBillingAccess.js';
import { useAgencyStore } from '../../store/agency';
import { useAuthStore } from '../../store/auth';
import api from '../../services/api';
import MedicalBillingReportsPanel from '../../components/admin/MedicalBillingReportsPanel.vue';

const props = defineProps({ billingAgencyId: { type: Number, default: null }, billingAgencySlug: { type: String, default: '' }, serviceCodesOnly: { type: Boolean, default: false } });
const agencyStore = useAgencyStore();
const authStore = useAuthStore();
const agencyId = computed(() => Number(props.billingAgencyId || agencyStore.currentAgency?.id || 0));
const scopedSlug = computed(() => props.billingAgencySlug || (agencyStore.agencies || []).find(a => Number(a.id) === agencyId.value)?.slug || '');
const feeScheduleLocation = computed(() => ({ path: scopedSlug.value ? `/${scopedSlug.value}/admin/medical-billing` : '/admin/medical-billing', query: { agencyId: String(agencyId.value), billingSection: 'fee-schedules' } }));
const serviceCodeSettingsLocation = computed(() => ({ path: scopedSlug.value ? `/${scopedSlug.value}/admin/settings` : '/admin/settings', query: { agencyId: String(agencyId.value), category: 'general', item: 'service-codes' } }));
const bookingDurationSettingsLocation = computed(() => ({ path: scopedSlug.value ? `/${scopedSlug.value}/admin/settings` : '/admin/settings', query: { agencyId: String(agencyId.value), category: 'general', item: 'booking-service-types' } }));
const canRunBillingReports = computed(() => canAccessMedicalBilling(authStore.user, agencyId.value));
const canManageCredentials = computed(() => ['admin', 'super_admin'].includes(authStore.user?.role));
const claimMdWorkspace = ref(null);

const loading = ref(true);
const error = ref('');
const flags = ref({
  medicalBillingEnabled: false,
  clinicalChartEnabled: false,
  clinicalNoteSigningEnabled: false,
  medicalClaimsEnabled: false,
  claimMdEnabled: false
});
const claimMd = ref({ configured: false });
const signingNotes = ref([]);
const signingLoading = ref(false);
const claims = ref([]);
const claimsLoading = ref(false);
const claimOverrides = ref([]);
const overrideSaving = ref(false);
const emptyOverride = () => ({
  id: null, isActive: true,
  scope: 'payer',
  fieldKey: 'place_of_service',
  payerId: '', planType: '', effectiveFrom: '', effectiveThrough: '', reason: '', policyReference: '',
  clientId: null,
  claimId: null,
  fromValue: '',
  toValue: ''
});
const overrideForm = ref(emptyOverride());
const editOverride = o => { overrideForm.value = { id:o.id,isActive:true,scope:o.scope,fieldKey:o.field_key,payerId:o.payer_id || '',planType:o.plan_type || '',clientId:o.client_id,claimId:o.claim_id,fromValue:o.from_value || '',toValue:o.to_value,reason:'',policyReference:o.policy_reference || '',effectiveFrom:String(o.effective_from || '').slice(0,10),effectiveThrough:String(o.effective_through || '').slice(0,10) }; };
const accountId = ref('');
const accountKey = ref('');
const claimMdLog = ref('');
const chartClientId = ref(null);
const chart = ref(null);
const sessionReadiness = ref({});
const readinessLoadingId = ref(null);
const serviceCodes = ref([]);
const inventoryGroup = ref('all');
const inventoryQuery = ref('');
const inventoryGroups = computed(() => [...new Map(serviceCodes.value.filter(c => c.inventory).map(c => [c.inventory.group, { value: c.inventory.group, label: c.inventory.groupLabel }])).values()]);
const visibleServiceCodes = computed(() => serviceCodes.value.filter(c => (inventoryGroup.value === 'all' || c.inventory?.group === inventoryGroup.value) && `${c.service_code} ${c.description || ''}`.toLowerCase().includes(inventoryQuery.value.toLowerCase().trim())));
const serviceLocations = ref([]);
const billingOffices = ref([]);

const chartPrimaryDx = computed(() => {
  const list = chart.value?.diagnoses || [];
  return list.find((d) => Number(d.is_primary) === 1 && (d.is_active == null || Number(d.is_active) === 1))
    || list.find((d) => d && (d.is_active == null || Number(d.is_active) === 1))
    || null;
});

const claimLifecycleClass = (c) => {
  const life = String(c?.claim_lifecycle || c?.claim_status || '').toLowerCase();
  if (life === 'ready' || life === 'submitted' || life === 'paid') return 'mb-ready--ok';
  if (life === 'denied' || life === 'rejected') return 'mb-ready--bad';
  return '';
};

const claimDxLabel = (c) => {
  let raw = c?.diagnosis_codes_json;
  if (!raw) return '';
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return String(raw).slice(0, 40); }
  }
  if (Array.isArray(raw)) return raw.filter(Boolean).join(', ');
  if (typeof raw === 'object') return Object.values(raw).filter(Boolean).join(', ');
  return '';
};
const svcSaving = ref(false);
const locSaving = ref(false);
const previewMinutes = ref(53);
const previewResult = ref('');
const manualPlaces=computed(()=>BILLING_MANUAL_POS[String(svcForm.value.serviceCode || '').trim().toUpperCase()] || null);
const servicePosChoices=computed(()=>{
  const selected=svcForm.value.allowedPos || [];
  const manual=manualPlaces.value;
  const choices=BILLING_POS_CHOICES.filter(p=>!manual || manual.places.includes(p.code) || ['02','10'].includes(p.code) || selected.includes(p.code));
  return [...choices,...selected.filter(code=>!choices.some(p=>p.code===code)).map(code=>({code,label:'Saved practice location — review policy'}))];
});

const svcForm = ref({
  isActive: true,
  serviceCode: '',
  description: '',
  unitCalcMode: 'SINGLE',
  unitMinutes: 15,
  minMinutes: null,
  maxMinutes: null,
  maxUnitsPerSession: null,
  maxUnitsPerDay: null,
  overflowServiceCode: '',
  overflowAtMinutes: null,
  defaultPlaceOfService: '',
  sessionMode: 'either',
  missedBillingMode: 'none',
  missedBillingServiceCode: '',
  missedBillingTriggers: 'no_show,late_cancel',
  allowedPos: ['02', '10', '11', '03'],
  tierQbha: true,
  tierBachelors: true,
  tierInternPlus: true
});

const serviceCodeSessionMode = (row) => {
  const raw = String(row?.sessionMode || row?.session_mode || 'either').trim().toLowerCase();
  if (raw === 'group' || raw === 'individual') return raw;
  return 'either';
};

const parseAllowedPos = (raw) => {
  let arr = raw;
  if (typeof raw === 'string') {
    try { arr = JSON.parse(raw); } catch { arr = null; }
  }
  if (!Array.isArray(arr)) return [];
  return arr.map((p) => String(p || '').trim().slice(0, 2)).filter(Boolean);
};

const formatAllowedPos = (row) => {
  const list = parseAllowedPos(row?.allowed_place_of_service_json);
  return list.length ? list.join(', ') : '';
};

const tiersFromForm = () => {
  const tiers = [];
  if (svcForm.value.tierQbha) tiers.push('qbha');
  if (svcForm.value.tierBachelors) tiers.push('bachelors');
  if (svcForm.value.tierInternPlus) tiers.push('intern_plus');
  return tiers.length ? tiers : null;
};

const applyTiersToForm = (raw) => {
  let arr = raw;
  if (typeof raw === 'string') {
    try { arr = JSON.parse(raw); } catch { arr = null; }
  }
  if (!Array.isArray(arr) || !arr.length) {
    svcForm.value.tierQbha = true;
    svcForm.value.tierBachelors = true;
    svcForm.value.tierInternPlus = true;
    return;
  }
  const set = new Set(arr.map((t) => String(t).toLowerCase()));
  svcForm.value.tierQbha = set.has('qbha');
  svcForm.value.tierBachelors = set.has('bachelors');
  svcForm.value.tierInternPlus = set.has('intern_plus');
};
const locForm = ref({
  name: '',
  placeOfService: '11',
  billingOfficeLocationId: 0,
  schoolOrganizationId: 0,
  streetAddress: '',
  city: '',
  state: '',
  postalCode: '',
  requiresCredentialing: false
});
const affiliatedSchools = ref([]);

const formatCents = (c) => `$${((Number(c) || 0) / 100).toFixed(2)}`;

const loadServiceCodes = async () => {
  if (!agencyId.value || !flags.value.medicalBillingEnabled) return;
  try {
    const res = await api.get('/medical-billing/service-codes', {
      params: { agencyId: agencyId.value, includeInactive: props.serviceCodesOnly ? '1' : '0' }
    });
    serviceCodes.value = res?.data?.items || [];
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to load service codes';
  }
};

const loadServiceLocations = async () => {
  if (!agencyId.value || !flags.value.medicalBillingEnabled) return;
  try {
    const res = await api.get('/medical-billing/service-locations', {
      params: { agencyId: agencyId.value }
    });
    serviceLocations.value = res?.data?.items || [];
    billingOffices.value = res?.data?.billingOffices || [];
    affiliatedSchools.value = res?.data?.schools || [];
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to load service locations';
  }
};

const serviceCodeEditor = ref(null), editingServiceCode = ref('');
const serviceRelationship = computed(() => linkedServiceRelationship(svcForm.value.serviceCode));
const serviceUnitLabel = row => {
  const relation=linkedServiceRelationship(row.service_code);
  return relation ? relation.isAddon ? `Auto with ${relation.parent} · each ${relation.increment}m` : `1 unit + auto ${relation.addon}` : row.unit_calc_mode;
};
const editServiceCode = async (row) => {
  editingServiceCode.value=row.service_code;
  previewResult.value='';error.value='';
  const allowed = parseAllowedPos(row.allowed_place_of_service_json);
  svcForm.value = {
    isActive: row.isActive === true || Number(row.is_active) === 1,
    serviceCode: row.service_code || '',
    description: row.description || '',
    unitCalcMode: row.unit_calc_mode || 'SINGLE',
    unitMinutes: row.unit_minutes ?? 15,
    minMinutes: row.min_minutes,
    maxMinutes: row.max_minutes,
    maxUnitsPerSession: row.max_units_per_session,
    maxUnitsPerDay: row.max_units_per_day,
    overflowServiceCode: row.overflow_service_code || '',
    overflowAtMinutes: row.overflow_at_minutes,
    defaultPlaceOfService: row.default_place_of_service || '',
    sessionMode: serviceCodeSessionMode(row),
    missedBillingMode: row.missed_billing_mode || 'none',
    missedBillingServiceCode: row.missed_billing_service_code || '',
    missedBillingTriggers: row.missed_billing_triggers || 'no_show,late_cancel',
    allowedPos: allowed.length ? allowed : [...(BILLING_MANUAL_POS[row.service_code]?.places || [])],
    tierQbha: true,
    tierBachelors: true,
    tierInternPlus: true
  };
  applyTiersToForm(row.allowed_credential_tiers_json);
  await nextTick();
  serviceCodeEditor.value?.scrollIntoView?.({behavior:'smooth',block:'center'});
  serviceCodeEditor.value?.querySelector('input')?.focus({preventScroll:true});
};

const saveServiceCode = async () => {
  if (!agencyId.value || !svcForm.value.serviceCode) return;
  svcSaving.value = true;
  error.value = '';
  try {
    await api.post('/medical-billing/service-codes', {
      agencyId: agencyId.value,
      serviceCode: svcForm.value.serviceCode,
      isActive: svcForm.value.isActive,
      description: svcForm.value.description,
      unitCalcMode: svcForm.value.unitCalcMode,
      unitMinutes: svcForm.value.unitMinutes,
      minMinutes: svcForm.value.minMinutes,
      maxMinutes: svcForm.value.maxMinutes,
      maxUnitsPerSession: svcForm.value.maxUnitsPerSession,
      maxUnitsPerDay: svcForm.value.maxUnitsPerDay,
      overflowServiceCode: svcForm.value.overflowServiceCode || null,
      overflowAtMinutes: svcForm.value.overflowAtMinutes,
      defaultPlaceOfService: svcForm.value.defaultPlaceOfService || null,
      allowedPlaceOfService: Array.isArray(svcForm.value.allowedPos) ? svcForm.value.allowedPos : [],
      sessionMode: svcForm.value.sessionMode || 'either',
      missedBillingMode: svcForm.value.missedBillingMode || 'none',
      missedBillingServiceCode: svcForm.value.missedBillingServiceCode || null,
      missedBillingTriggers: svcForm.value.missedBillingTriggers || 'no_show,late_cancel',
      allowedCredentialTiers: tiersFromForm()
    });
    await loadServiceCodes();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to save service code';
  } finally {
    svcSaving.value = false;
  }
};

const previewUnits = async () => {
  if (!agencyId.value || !svcForm.value.serviceCode) {
    previewResult.value = 'Enter a service code first.';
    return;
  }
  try {
    const res = await api.post('/medical-billing/service-codes/preview-units', {
      agencyId: agencyId.value,
      serviceCode: svcForm.value.serviceCode,
      minutes: Number(previewMinutes.value || 0)
    });
    const d = res?.data || {};
    if (d.claimable === false) {
      previewResult.value = d.reason || 'Not claimable';
      return;
    }
    previewResult.value = [
      `${d.effectiveServiceCode || svcForm.value.serviceCode} × ${d.units}`,
      ...(d.addons || []).map(addon => `${addon.code} × ${addon.units} (automatic)`),
      d.effectiveServiceCode && d.effectiveServiceCode !== svcForm.value.serviceCode
        ? `as ${d.effectiveServiceCode}`
        : null,
      d.overflowApplied ? 'overflow' : null
    ].filter(Boolean).join(' · ');
  } catch (e) {
    previewResult.value = e.response?.data?.error?.message || 'Preview failed';
  }
};

const schoolNameForLocation = (loc) => {
  const sid = Number(loc?.school_organization_id || 0);
  if (!sid) return '';
  const hit = affiliatedSchools.value.find((s) => Number(s.id) === sid);
  return hit?.name || '';
};

const onSchoolSitePicked = () => {
  const sid = Number(locForm.value.schoolOrganizationId || 0);
  const school = affiliatedSchools.value.find((s) => Number(s.id) === sid);
  if (!school) return;
  if (!String(locForm.value.name || '').trim()) locForm.value.name = school.name;
  if (!String(locForm.value.placeOfService || '').trim() || locForm.value.placeOfService === '11') {
    locForm.value.placeOfService = '03';
  }
};

const linkLocationOffice = async (loc, event) => {
  const officeId = Number(event?.target?.value || 0) || null;
  if (!agencyId.value || !loc?.id) return;
  try {
    await api.patch(`/medical-billing/service-locations/${loc.id}`, {
      agencyId: agencyId.value,
      billingOfficeLocationId: officeId
    });
    await loadServiceLocations();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Could not link office';
  }
};

const saveServiceLocation = async () => {
  if (!agencyId.value || !locForm.value.name || !locForm.value.placeOfService) return;
  locSaving.value = true;
  error.value = '';
  try {
    await api.post('/medical-billing/service-locations', {
      agencyId: agencyId.value,
      name: locForm.value.name,
      placeOfService: locForm.value.placeOfService,
      billingOfficeLocationId: Number(locForm.value.billingOfficeLocationId || 0) || null,
      schoolOrganizationId: Number(locForm.value.schoolOrganizationId || 0) || null,
      streetAddress: locForm.value.streetAddress || null,
      city: locForm.value.city || null,
      state: locForm.value.state || null,
      postalCode: locForm.value.postalCode || null,
      requiresCredentialing: !!locForm.value.requiresCredentialing
    });
    locForm.value = {
      name: '',
      placeOfService: '11',
      billingOfficeLocationId: 0,
      schoolOrganizationId: 0,
      streetAddress: '',
      city: '',
      state: '',
      postalCode: '',
      requiresCredentialing: false
    };
    await loadServiceLocations();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to save location';
  } finally {
    locSaving.value = false;
  }
};

const loadChart = async () => {
  if (!agencyId.value || !chartClientId.value) return;
  try {
    const res = await api.get(`/medical-billing/clients/${chartClientId.value}/chart`, {
      params: { agencyId: agencyId.value }
    });
    chart.value = res?.data || null;
    sessionReadiness.value = {};
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to load chart';
  }
};

const checkSessionReadiness = async (session) => {
  const sessionId = Number(session?.id || 0);
  const clientId = Number(chartClientId.value || session?.client_id || 0);
  if (!agencyId.value || !sessionId || !clientId) return;
  readinessLoadingId.value = sessionId;
  try {
    const res = await api.get(`/medical-billing/sessions/${sessionId}/claim-readiness`, {
      params: { agencyId: agencyId.value, clientId }
    });
    sessionReadiness.value = {
      ...sessionReadiness.value,
      [sessionId]: res?.data?.readiness || { ready: false, blockers: ['No response'] }
    };
  } catch (e) {
    sessionReadiness.value = {
      ...sessionReadiness.value,
      [sessionId]: {
        ready: false,
        blockers: [e.response?.data?.error?.message || e.message || 'Readiness check failed']
      }
    };
  } finally {
    readinessLoadingId.value = null;
  }
};

const loadStatus = async () => {
  const statusAgencyId = agencyId.value;
  if (!agencyId.value) return;
  loading.value = true;
  error.value = '';
  try {
    const res = await api.get('/medical-billing/status', { params: { agencyId: agencyId.value } });
    if (statusAgencyId !== agencyId.value) return;
    flags.value = res?.data?.flags || flags.value;
    claimMd.value = res?.data?.claimMd || { configured: false };
  } catch (e) {
    error.value = e.response?.data?.error?.message || e.message || 'Failed to load status';
  } finally {
    loading.value = false;
  }
};

const loadSigningNotes = async () => {
  if (props.billingAgencyId) return;
  if (!agencyId.value || !flags.value.medicalBillingEnabled) return;
  signingLoading.value = true;
  try {
    const res = await api.get('/medical-billing/notes/signing', {
      params: { agencyId: agencyId.value, mode: 'cosign' }
    });
    signingNotes.value = res?.data?.notes || [];
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to load signing notes';
  } finally {
    signingLoading.value = false;
  }
};

const loadClaims = async () => {
  if (!agencyId.value || !flags.value.medicalBillingEnabled || !canRunBillingReports.value) return;
  const requestedAgency = agencyId.value;
  claimsLoading.value = true;
  try {
    const res = await api.get('/medical-billing/claims', { params: { agencyId: agencyId.value } });
    if (requestedAgency !== agencyId.value) return;
    claims.value = res?.data?.claims || [];
    await loadClaimOverrides();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to load claims';
  } finally {
    claimsLoading.value = false;
  }
};

const loadClaimOverrides = async () => {
  if (!agencyId.value) return;
  try {
    const res = await api.get('/medical-billing/claim-overrides', {
      params: { agencyId: agencyId.value },
      skipGlobalLoading: true
    });
    claimOverrides.value = res?.data?.items || [];
  } catch {
    claimOverrides.value = [];
  }
};

const saveOverride = async () => {
  if (overrideSaving.value) return;
  overrideSaving.value = true;
  try {
    await api.post('/medical-billing/claim-overrides', {
      ...overrideForm.value,
      agencyId: agencyId.value,
      scope: overrideForm.value.scope,
      clientId: overrideForm.value.scope === 'client' ? overrideForm.value.clientId : null,
      claimId: overrideForm.value.scope === 'claim' ? overrideForm.value.claimId : null,
      fromValue: overrideForm.value.fromValue || null,
      toValue: overrideForm.value.toValue,
      fieldKey: overrideForm.value.fieldKey || 'place_of_service'
    });
    await loadClaimOverrides();
    overrideForm.value = emptyOverride();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to save override';
  } finally { overrideSaving.value = false; }
};

const quickClaimPosOverride = async (claim) => {
  const from = String(claim?.place_of_service || '');
  overrideForm.value = {
    scope: 'claim',
    fieldKey: 'place_of_service',
    payerId: '', planType: '', reason: '', policyReference: '',
    effectiveFrom: String(claim.date_of_service || '').slice(0,10), effectiveThrough: String(claim.date_of_service || '').slice(0,10),
    clientId: null,
    claimId: Number(claim.id),
    fromValue: from,
    toValue: ''
  };
  document.querySelector('[aria-label="Override reason"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
};

const saveCredentials = async () => {
  try {
    await api.post('/medical-billing/claimmd/credentials', {
      agencyId: agencyId.value,
      accountId: accountId.value || null,
      accountKey: accountKey.value
    });
    accountKey.value = '';
    await loadStatus();
    claimMdLog.value = 'Credentials saved.';
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to save credentials';
  }
};

const loadEras = async () => {
  try {
    const res = await api.get('/medical-billing/claimmd/eras', { params: { agencyId: agencyId.value } });
    claimMdLog.value = JSON.stringify(res?.data, null, 2);
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'ERA list failed';
  }
};

watch(agencyId, async () => {
  overrideForm.value = emptyOverride();
  claims.value = []; claimOverrides.value = []; claimMdLog.value = ''; chart.value = null;
  claimMd.value = { configured: false }; flags.value = { medicalBillingEnabled: false }; error.value = '';
  if (!canRunBillingReports.value) { loading.value = false; return; }
  const id = agencyId.value;
  await loadStatus();
  if (id !== agencyId.value) return;
  if (props.serviceCodesOnly) await loadServiceCodes();
  else await Promise.all([loadSigningNotes(), loadClaims(), loadServiceLocations()]);
}, { immediate: true });

</script>

<style scoped>
.mb-page { max-width: 1420px; margin: 0 auto; padding: 1.25rem 1rem 3rem; }
.mb-page--service-codes{width:100%;max-width:none;margin:0;box-sizing:border-box;padding:0 0 2rem}.service-code-scroll{overflow-x:auto;max-width:100%;margin-top:16px}.service-code-table{width:100%;border-collapse:collapse;text-align:left}.service-code-table th,.service-code-table td{padding:11px 10px;border-bottom:1px solid #e5eaf0;white-space:nowrap;vertical-align:middle}.service-code-table th{font-size:12px;color:#5c6570}.service-code-table .service-description{max-width:48vw;overflow:hidden;text-overflow:ellipsis}.service-code-table td>span+span{margin-left:8px}
.mb-header h1 { margin: 0 0 0.35rem; font-size: 1.5rem; }
.muted { color: #5c6570; font-size: 0.92rem; }
.mb-card {
  background: #fff;
  border: 1px solid #e2e6ea;
  border-radius: 10px;
  padding: 1rem 1.1rem;
  margin-top: 1rem;
}
.mb-flags { margin: 0.5rem 0 0; padding-left: 1.2rem; }
.mb-list { list-style: none; padding: 0; margin: 0.75rem 0 0; }
.mb-list li {
  display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center;
  padding: 0.45rem 0; border-bottom: 1px solid #f0f2f4;
}
.mb-row { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
.mb-form-grid {
  display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; margin-top: 0.75rem;
}
.mb-input {
  border: 1px solid #cfd6dd; border-radius: 6px; padding: 0.4rem 0.55rem; min-width: 140px;
}
.mb-input--wide { min-width: 220px; flex: 1 1 220px; }
.mb-check { display: inline-flex; align-items: center; gap: 0.35rem; font-size: 0.9rem; }
.mb-pos-list {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
  align-items: center;
  padding: 0.5rem 0;
}
.mb-btn {
  border: 1px solid #2f5d8c; background: #2f5d8c; color: #fff;
  border-radius: 6px; padding: 0.4rem 0.75rem; cursor: pointer;
}
.mb-btn--small { padding: 0.25rem 0.5rem; font-size: 0.85rem; }
.mb-ready {
  display: inline-block;
  margin: 0 0.35rem;
  padding: 0.1rem 0.45rem;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 700;
  background: #e2e8f0;
  color: #334155;
}
.mb-ready--ok { background: #d1fae5; color: #065f46; }
.mb-ready--bad { background: #fee2e2; color: #991b1b; }
.mb-ready--group { background: #ede9fe; color: #5b21b6; }
.mb-log {
  margin-top: 0.75rem; background: #f6f8fa; padding: 0.75rem; border-radius: 6px;
  max-height: 280px; overflow: auto; font-size: 0.8rem;
}
.mb-error { color: #a12622; margin-top: 1rem; }

.inventory-filters{align-items:end;gap:16px;margin:22px 0 12px}.inventory-filters label{display:grid;gap:5px;font-size:12px}.service-inventory>li{border-left:4px solid #8b96a3;padding-left:14px}.service-category,.catalog-status{display:inline-block;font-size:11px;line-height:1.5;padding:3px 8px;border:1px solid #cbd5e1;border-radius:20px;margin:3px 5px}.service-category{background:#f1f5f9;color:#334155}.category-testing-evaluation{background:#f2eafa;color:#593477;border-color:#cab1e1}.category-testing-administration{background:#e7effc;color:#214c84;border-color:#a9c4ea}.category-direct-care{background:#e4f3ef;color:#165b4a;border-color:#a3cbbf}.category-clinical{background:#edf0f8;color:#354874;border-color:#b8c5df}.category-indirect{background:#fff1db;color:#7a4b18;border-color:#dfc494}.category-tutoring{background:#e9f6fd;color:#175370;border-color:#9dcbdc}.category-childcare{background:#fceaf1;color:#7e3555;border-color:#dfb3c6}.category-addon{background:#f4eee7;color:#6a4c2d;border-color:#d6c0a5}.inventory-testing-evaluation{border-left-color:#80609d!important}.inventory-testing-administration{border-left-color:#4c78ad!important}.inventory-direct-care{border-left-color:#38886e!important}.inventory-indirect{border-left-color:#b68b4c!important}.catalog-status{background:#f2f7f4;color:#285844}.catalog-status.inactive{background:#fff7eb;color:#80552b;border-color:#dac7ad}.inventory-basis{font-size:12px;line-height:1.7;margin:8px 0}.inventory-basis small{display:block;color:#5b6572}
.category-program{background:#f1ecf8;color:#5d3d7d;border-color:#c9b8df}.inventory-program{border-left-color:#80629e!important}
</style>
