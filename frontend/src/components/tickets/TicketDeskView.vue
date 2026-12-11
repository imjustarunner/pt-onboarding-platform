<template>
  <div
    class="ticket-desk conversa-surface"
    :class="{
      compact,
      'ticket-desk--platform': isPlatformTheme,
      'ticket-desk--focus': !!selectedId && !compact && !embedded,
      'ticket-desk--embedded': embedded
    }"
  >
    <header v-if="!embedded && !compact && !selectedId" class="desk-header">
      <div>
        <ConversaBrand heading="h2" compact />
        <p class="desk-sub">Tickets · Manage and respond to support requests.</p>
      </div>
      <div class="desk-header-actions">
        <router-link v-if="canAnswer && replyLibraryAgencyId" class="btn btn-secondary btn-sm"
          :to="{ path: `${route.params.organizationSlug ? '/' + route.params.organizationSlug : ''}/admin/support-review`, query: { agencyId: replyLibraryAgencyId } }">Daily reply review</router-link>
        <button
          v-if="!useMineForced"
          type="button"
          class="btn btn-secondary btn-sm"
          :class="{ 'is-active': viewMode === 'mine' }"
          @click="toggleViewMode"
        >
          {{ viewMode === 'mine' ? 'Show all tickets' : 'My tickets' }}
        </button>
        <button type="button" class="btn btn-secondary btn-sm" @click="loadAll" :disabled="loading">
          {{ loading ? 'Loading…' : 'Refresh' }}
        </button>
      </div>
    </header>

    <div v-if="!embedded && (!selectedId || compact)" class="queue-scope">
      <span>Support tickets · <strong>{{ queueScopeLabel }}</strong></span>
      <button type="button" class="btn btn-secondary btn-sm" :aria-expanded="tenantPickerOpen" @click="tenantPickerOpen = !tenantPickerOpen">Change tenant</button>
    </div>
    <div v-if="tenantPickerOpen && (!selectedId || compact) && !embedded" class="tenant-rail-wrap">
      <button
        v-if="showPlatformChip"
        type="button"
        class="platform-chip"
        :class="{ active: agencyIdInput === 'platform' }"
        title="Plot Twist HQ platform support queue"
        @click="selectPlatformQueue"
      >
        <div class="platform-chip-mark" aria-hidden="true">PT</div>
        <span class="platform-chip-name">Platform</span>
        <div class="platform-chip-counts">
          <span class="tcs-count open">{{ platformCounts.open > 99 ? '99+' : platformCounts.open }}</span>
          <span class="tcs-count mine">{{ platformCounts.mine > 99 ? '99+' : platformCounts.mine }}</span>
        </div>
      </button>
      <TenantContextSwitcher
        v-if="showTenantSwitcher"
        v-model="tenantAgencyId"
        :tenants="agencyOptions"
        :counts="agencyCounts"
        :allow-all="agencyOptions.length > 1"
        :compact="compact"
        :platform-theme="isPlatformTheme"
        aria-label="Switch tenant for tickets"
        @select="onTenantSelect"
      />
    </div>


    <div v-if="!embedded && !compact && !selectedId" class="metrics">
      <button
        v-for="m in metricCards"
        :key="m.key"
        type="button"
        class="metric-card"
        :class="{ active: displayStatus === m.key }"
        @click="toggleMetric(m.key)"
      >
        <span class="metric-label">{{ m.label }}</span>
        <span class="metric-value">{{ m.value }}</span>
      </button>
    </div>

    <FaxTriageQueue v-if="!embedded && !selectedId && canReviewFaxes && faxQueueAgencyId" :key="faxQueueAgencyId" :agency-id="faxQueueAgencyId" @created="loadTickets" />
    <p v-if="embedded && error" class="error" role="alert">{{ error }}</p>
    <div class="desk-body">
      <aside
        v-if="!embedded && (!selectedId || compact)"
        class="list-pane"
        :class="{ 'hide-mobile': selectedId && isNarrow }"
      >
        <div class="list-toolbar">
          <input
            v-model="searchInput"
            class="search"
            type="search"
            placeholder="Search tickets or schools…"
          />
          <div class="filters">
            <select v-model="priorityFilter" @change="loadTickets">
              <option value="">Priority</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <select v-model="sourceChannel" @change="loadTickets">
              <option value="">Source</option>
              <option value="portal">Portal</option>
              <option value="email">Email</option>
              <option value="public_web">Public page</option>
              <option value="phone">Phone</option>
              <option value="fax">Fax</option>
            </select>
            <select v-if="!isSchoolStaff" v-model="creatorRoleFilter" @change="loadTickets">
              <option value="">Creator</option>
              <option value="school_staff">School staff</option>
              <option value="client_guardian">Guardian</option>
            </select>
            <select v-model="topicFilter" @change="loadTickets">
              <option value="">Audience</option>
              <option v-for="t in ticketTopics" :key="t.id" :value="t.id">{{ t.id === 'billing' ? 'Billing tickets' : t.short }}</option>
            </select>
            <button
              v-if="!useMineForced"
              type="button"
              class="btn btn-secondary btn-sm"
              :class="{ 'is-active': viewMode === 'mine' }"
              title="Show only tickets claimed by you"
              @click="toggleViewMode"
            >
              {{ viewMode === 'mine' ? 'Show all tickets' : 'My tickets' }}
            </button>
            <button
              v-if="canFocusBilling"
              type="button"
              class="btn btn-secondary btn-sm"
              :class="{ 'is-active': topicFilter === 'billing' }"
              title="Show billing tickets. Medical billing access makes these easier to spot; everyone on the desk can still open them."
              @click="toggleBillingFocus"
            >
              Billing tickets
            </button>
            <select v-model="ticketSort" aria-label="Sort tickets">
              <option value="newest">Newest received</option>
              <option value="activity">Most recent activity</option>
              <option value="oldest">Oldest received</option>
              <option value="priority">Open and priority first</option>
              <option value="school_asc">School A→Z</option>
              <option value="school_desc">School Z→A</option>
            </select>
          </div>
        </div>

        <div v-if="error" class="error pad">{{ error }}</div>
        <div v-else-if="loading && !tickets.length" class="muted pad">Loading tickets…</div>
        <div v-else-if="!tickets.length" class="muted pad">
          <p>{{ hasListFilters ? 'No tickets match the selected filters.' : 'No tickets match.' }}</p>
          <button v-if="hasListFilters" type="button" class="btn btn-secondary btn-sm" @click="clearListFilters">
            Clear filters
          </button>
        </div>
        <ul v-else class="ticket-list">
          <li
            v-for="t in tickets"
            :key="t.id"
            class="ticket-row"
            tabindex="0" role="button"
            @keydown.enter.prevent="selectTicket(t)" @keydown.space.prevent="selectTicket(t)"
            :style="websiteTicket(t) ? {borderLeft: `5px solid ${ticketAgencyColor(t)}`} : {}"
            :class="{ active: selectedId === t.id, 'ticket-row--billing': String(t.topic || '') === 'billing' }"
            @click="selectTicket(t)"
          >
            <div class="row-top">
              <span class="ticket-id">#{{ t.id }}</span>
              <span class="prio" :class="`prio-${(t.priority || 'medium')}`">{{ t.priority || 'medium' }}</span>
              <span class="status-pill" :class="`st-${t.display_status || t.status}`">
                {{ statusLabel(t) }}
              </span>
            </div>
            <div v-if="websiteTicket(t)" class="website-ticket-brand"><img v-if="ticketAgencyLogo(t)" :src="ticketAgencyLogo(t)" alt="" />{{ t.website_name || t.agency_name || 'Website inquiry' }} · Website</div>
            <div class="subject">{{ t.subject || 'Support ticket' }}</div>
            <div class="preview">{{ previewText(t) }}</div>
            <div class="row-context"><span>{{ t.agency_name || agencyOptions.find(a => Number(a.id) === Number(t.agency_id))?.name || 'Agency' }}</span><span>{{ sourceLabel(t) }}</span><span>{{ assigneeName(t) || 'Unassigned' }}</span></div>
            <div class="row-meta">
              <span v-if="isGuardianTicket(t)" class="creator-chip">Guardian</span>
              <span
                v-if="isProductHelpRequest(t)"
                class="topic-chip topic-product-help"
                title="Submitter asked for product/platform help — escalate when ready"
              >Product help</span>
              <span
                v-if="t.topic && t.topic !== 'general'"
                class="topic-chip"
                :class="`topic-${t.topic}`"
              >{{ ticketTopicLabel(t.topic) }}</span>
              <span>{{ t.school_name || '—' }}</span>
              <span v-if="t.client_identifier_code || t.client_initials">
                · {{ t.client_identifier_code || t.client_initials }}
              </span>
              <span class="updated" :title="ticketSort === 'activity' ? 'Most recent activity' : 'Received'">{{ formatRelative(ticketSort === 'activity' ? (t.last_activity_at || t.updated_at || t.created_at) : t.created_at) }}</span>
            </div>
            <div v-if="assigneeName(t)" class="assignee">{{ assigneeName(t) }}</div>
          </li>
        </ul>
      </aside>

      <section v-if="selectedId || compact || embedded" class="detail-pane" :class="{ 'hide-mobile': !selectedId && isNarrow }">
        <div v-if="!selected" class="empty-detail">
          <p>Select a ticket to view the conversation.</p>
        </div>
        <template v-else>
          <div class="detail-header">
            <button
              type="button"
              v-if="!embedded"
              class="btn-exit-ticket"
              title="Back to queue"
              aria-label="Back to queue"
              @click="exitToQueue"
            >
              ← Tickets
            </button>
            <div class="detail-title-block">
              <div v-if="websiteTicket(selected)" class="website-ticket-brand" :style="{borderLeft: `5px solid ${ticketAgencyColor(selected)}`}"><img v-if="ticketAgencyLogo(selected)" :src="ticketAgencyLogo(selected)" alt="" />{{ selected.website_name || selected.agency_name }} · Website inquiry</div>
              <div class="detail-id">Ticket #{{ selected.id }}</div>
              <h3 class="detail-subject">{{ selected.subject || 'Client message' }}</h3>
              <a v-if="selected.created_by_source_key === 'insurance_card_review'" :href="`/admin/medical-billing?agencyId=${selected.agency_id}&amp;cardTicketId=${selected.id}`">Open insurance card review</a>
              <p v-if="selected.created_by_source_key === 'auricwell_records_request'">Support coordinates follow-up only. Keep medical records and identity evidence in AuricWell.
                <a v-if="recordsRequestQueueUrl(selected)" :href="recordsRequestQueueUrl(selected)" target="_blank" rel="noopener noreferrer">Open in AuricWell — Records Manager access required</a>
              </p>
              <div class="breadcrumb">
                <span v-if="selected.agency_name">{{ selected.agency_name }}</span>
                <span v-if="selected.school_name && Number(selected.school_organization_id) !== Number(selected.agency_id)"> → {{ selected.school_name }}</span>
                <span v-if="createdByName"> · Submitted by {{ createdByName }}</span>
              </div>
              <div class="badge-row">
                <span class="prio" :class="`prio-${selected.priority || 'medium'}`">
                  {{ (selected.priority || 'medium') }} priority
                </span>
                <span
                  v-if="isProductHelpRequest(selected)"
                  class="topic-chip topic-product-help"
                  title="Submitter asked for product/platform help"
                >Product help</span>
                <span
                  v-if="selected.topic"
                  class="topic-chip"
                  :class="`topic-${selected.topic || 'general'}`"
                  :title="`Routed to ${ticketTopicLabel(selected.topic)} audience`"
                >{{ ticketTopicLabel(selected.topic) }}</span>
                <span class="status-pill" :class="`st-${selected.display_status || selected.status}`">
                  {{ statusLabel(selected) }}
                </span>
                <span v-if="forwardHistory.length" class="claimed-chip">{{ selected.status==='closed' ? 'Closed · Forwarded' : 'Previously forwarded' }}</span>
                <span v-if="assigneeName(selected)" class="claimed-chip">
                  Assigned to: {{ assigneeName(selected) }}
                </span>
              </div>
            </div>
            <div class="detail-actions">
              <TicketAssignmentControl
                ref="assignmentControl"
                v-if="canAssignOthers && selected.agency_id && selected.status !== 'closed' && (!canonicalTicketId || Number(canonicalTicketId) === Number(selectedId))"
                :key="selected.id"
                :ticket-id="selected.id"
                :agency-id="selected.agency_id"
                :owner-id="selected.claimed_by_user_id"
                :owner-name="assigneeName(selected)"
                :viewer-id="myUserId"
                @updated="refreshAssignedTicket"
                @refresh="loadMessages(selected.id, { quiet: true })"
              />
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                :disabled="!canGoPrev"
                v-if="!embedded"
                title="Previous ticket in queue"
                @click="goAdjacent(-1)"
              >
                Previous
              </button>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                :disabled="!canGoNext"
                v-if="!embedded"
                title="Next ticket in queue"
                @click="goAdjacent(1)"
              >
                Next
              </button>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                v-if="!embedded"
                title="Save draft and open next ticket"
                @click="saveDraftAndNext"
              >
                Save draft &amp; next
              </button>
              <button
                v-if="canClaim && !selected.claimed_by_user_id"
                type="button"
                class="btn btn-primary btn-sm"
                :disabled="busy"
                @click="claim"
              >
                Claim
              </button>
              <button
                v-if="canClaim && selected.claimed_by_user_id === myUserId"
                type="button"
                class="btn btn-secondary btn-sm"
                :disabled="busy"
                @click="unclaim"
              >
                Unclaim
              </button>
              <button
                v-if="canEscalateToPlatform"
                type="button"
                class="btn btn-secondary btn-sm"
                :disabled="busy || escalating"
                :title="'Send this ticket to Plot Twist HQ platform support'"
                @click="escalateToPlatform"
              >
                {{ escalating ? 'Escalating…' : 'Escalate to Platform' }}
              </button>
              <button
                v-if="canClose"
                type="button"
                class="btn btn-primary btn-sm"
                :disabled="busy || selected.status === 'closed'"
                @click="closeTicket"
              >
                Mark closed
              </button>
              <button v-if="canClose && selected.source_channel === 'email'" type="button" class="btn btn-secondary btn-sm" :disabled="busy || selected.status === 'closed'" @click="closeTicket(true)">No reply needed, close ticket</button>
            </div>
          </div>

          <div class="detail-main">
            <div class="conversation-col">
              <div class="tab-row">
                <button
                  type="button"
                  class="tab"
                  :class="{ active: detailTab === 'conversation' }"
                  @click="detailTab = 'conversation'"
                >Conversation</button>
                <button
                  type="button"
                  class="tab"
                  :class="{ active: detailTab === 'details' }"
                  @click="threadQuery = ''; detailTab = 'details'"
                >Details</button>
                <button v-if="emailReceipts.length" type="button" class="tab" @click="emailHistoryOpen = true">Email history ({{ emailReceipts.length }})</button>
                <ThreadEmailSearch
                  v-if="newestFirst && detailTab === 'conversation'"
                  :key="selectedId"
                  v-model:query="threadQuery"
                  :match-count="visibleMessages.length + Number(showOriginalInquiry)"
                />
                <span v-if="ticketAttachments.length" class="attach-chip">
                  {{ ticketAttachments.length }} attachment{{ ticketAttachments.length === 1 ? '' : 's' }}
                </span>
                <button
                  v-if="canAnswer && isEmailTicket && !suggestedActionsDismissed"
                  type="button"
                  class="btn btn-secondary btn-xs suggest-tab-btn"
                  :disabled="suggestingActions || ticketActionsLoading"
                  @click="rerunSuggestActions"
                >
                  {{ suggestingActions ? 'Analyzing…' : (ticketActions.length ? 'Re-analyze' : 'Analyze') }}
                </button>
              </div>

              <div v-if="canonicalTicketId && Number(canonicalTicketId) !== Number(selectedId)" class="email-delivery-notice">
                This email thread continues in ticket #{{ canonicalTicketId }}. Closing notes remain here.
                <button type="button" class="btn btn-secondary btn-xs" @click="openCanonicalThread">Open email conversation</button>
              </div>
              <div ref="conversationScroller" class="conversation-scroll">
              <FaxReferralIntake v-if="detailTab === 'conversation' && selected.source_channel === 'fax' && canReviewFaxes"
                :key="selectedId" :ticket-id="Number(selectedId)" :agency-id="Number(selected.agency_id)" @filed="loadTickets" />
              <!-- Conversation tab -->
              <template v-if="detailTab === 'conversation'">
                <div v-if="messagesLoading" class="muted pad">Loading conversation…</div>
                <div v-else-if="messagesError" class="error pad">{{ messagesError }}</div>
                <div v-else class="thread">
                  <div v-if="originalInquiry && !newestFirst" class="bubble">
                    <div class="bubble-meta"><strong>{{ selected.source_email_from || 'Original inquiry' }}</strong><span>{{ formatDateTime(selected.created_at) }}</span></div>
                    <ConversationEmailBody v-if="selected.source_channel === 'email'" :message="{ body_text: originalInquiry }" />
                    <div v-else class="bubble-body"><MessageLinkText :text="originalInquiry" /></div>
                  </div>
                  <div
                    v-for="m in visibleMessages"
                    :key="m.id"
                    class="bubble"
                    :class="{
                      mine: m.author_user_id === myUserId,
                      internal: !!m.is_internal
                    }"
                  >
                    <div v-if="m.is_internal" class="internal-label">Internal note</div>
                    <div class="bubble-meta">
                      <strong>{{ messageAuthor(m) }}</strong>
                      <span>{{ formatDateTime(m.created_at) }}</span>
                    </div>
                    <div v-if="m.email_delivery" class="email-envelope">
                      <span>{{ m.email_delivery.from_name || m.email_delivery.from_email }}</span>
                      <span v-if="m.email_delivery.from_name">&lt;{{ m.email_delivery.from_email }}&gt;</span>
                      <strong>{{ deliveryLabel(m.email_delivery) }}</strong>
                    </div>
                    <ConversationEmailBody v-if="m.email_delivery && !m.is_internal && !m.is_deleted" :message="{ body_text: m.body }" />
                    <div v-else class="bubble-body"><MessageLinkText :text="m.body || '(deleted)'" /></div>
                  </div>

                  <p v-if="attachmentOpenError" class="error" role="alert">{{ attachmentOpenError }}</p>
                  <div v-if="showOriginalInquiry && newestFirst" class="bubble">
                    <div class="bubble-meta"><strong>{{ selected.source_email_from || 'Original inquiry' }}</strong><span>{{ formatDateTime(selected.created_at) }}</span></div>
                    <ConversationEmailBody v-if="selected.source_channel === 'email'" :message="{ body_text: originalInquiry }" />
                    <div v-else class="bubble-body"><MessageLinkText :text="originalInquiry" /></div>
                  </div>
                  <TicketAttachmentFiling
                    v-if="ticketAttachments.length && !threadQuery.trim()"
                    :key="selected.id"
                    :ticket="selected"
                    :attachments="ticketAttachments"
                    :can-file="canAnswer"
                    :linking-client-id="linkingClientId"
                    :packet-busy="packetBusy"
                    @create-client="createClientFromAttachment"
                    @open="openTicketAttachment"
                    @link-client="linkTicketClient($event, { addToSchool: false })"
                  />
                  <div v-if="!originalInquiry && !messages.length && !ticketAttachments.length" class="muted pad">No messages yet.</div>
                </div>
              </template>

              <!-- Details tab -->
              <div v-else-if="detailTab === 'details'" class="email-details-panel">
                <div v-if="selected.source_channel === 'email'" class="detail-section">
                  <div class="detail-row">
                    <span class="detail-label">From</span>
                    <span class="detail-value">{{ selected.source_email_from || '—' }}</span>
                  </div>
                  <div class="detail-row" v-if="emailRecipients(selected).length">
                    <span class="detail-label">To / CC</span>
                    <span class="detail-value">{{ emailRecipients(selected).join(', ') }}</span>
                  </div>
                  <div class="detail-row">
                    <span class="detail-label">Subject</span>
                    <span class="detail-value">{{ selected.source_email_subject || selected.subject || '—' }}</span>
                  </div>
                  <div class="detail-row">
                    <span class="detail-label">Received</span>
                    <span class="detail-value">{{ formatDateTime(selected.source_email_received_at || selected.email_ingested_at) }}</span>
                  </div>
                  <div class="detail-row" v-if="selected.sent_at">
                    <span class="detail-label">Reply sent</span>
                    <span class="detail-value">{{ formatDateTime(selected.sent_at) }}</span>
                  </div>
                </div>
                <div v-else class="detail-section">
                  <div class="detail-row"><span class="detail-label">Source</span><span>{{ websiteTicket(selected) ? 'Public website' : sourceLabel(selected) }}</span></div>
                  <div class="detail-row"><span class="detail-label">Organization</span><span>{{ selected.website_name || selected.agency_name || selected.school_name }}</span></div><div v-if="selected.source_website_url" class="detail-row"><span class="detail-label">Website</span><span>{{ selected.source_website_url }}</span></div>
                  <div v-if="selected.source_email_from" class="detail-row"><span class="detail-label">Reply email</span><span>{{ selected.source_email_from }}</span></div>
                  <div v-if="selected.fax_source" class="detail-row"><a :href="faxClientLocation(selected.fax_source)">{{ selected.fax_source.clientId ? 'Open client for assignment or Client Exchange' : 'Review fax and create client' }}</a></div>
                  <div v-if="selected.question" class="bubble-body"><strong>Original inquiry</strong><p>{{ selected.question }}</p><PublicCareReferralLink :ticket="selected"/></div>
                </div>

                <div class="detail-section mt-12">
                  <div class="detail-row">
                    <span class="detail-label">Ticket #</span>
                    <span class="detail-value">{{ selected.id }}</span>
                  </div>
                  <div class="detail-row">
                    <span class="detail-label">Created</span>
                    <span class="detail-value">{{ formatDateTime(selected.created_at) }}</span>
                  </div>
                  <div class="detail-row" v-if="createdByName">
                    <span class="detail-label">Submitted by</span>
                    <span class="detail-value">{{ createdByName }}</span>
                  </div>
                  <div class="detail-row">
                    <span class="detail-label">School</span>
                    <span class="detail-value">{{ Number(selected.school_organization_id) === Number(selected.agency_id) ? 'Not linked to a school' : (selected.school_name || 'Not linked to a school') }}</span>
                  </div>
                  <div class="detail-row">
                    <span class="detail-label">Status</span>
                    <span class="detail-value">{{ statusLabel(selected) }}</span>
                  </div>
                  <div class="detail-row" v-if="assigneeName(selected)">
                    <span class="detail-label">Assigned to</span>
                    <span class="detail-value">{{ assigneeName(selected) }}</span>
                  </div>
                  <div class="detail-row" v-if="selected.escalation_reason">
                    <span class="detail-label">Escalation</span>
                    <span class="detail-value">{{ selected.escalation_reason.replace(/_/g, ' ') }}</span>
                  </div>
                </div>
            <div class="ticket-management">
              <div class="meta-block">
                <label>Status</label>
                <div class="status-pill" :class="`st-${selected.display_status || selected.status}`">
                  {{ statusLabel(selected) }}
                </div>
              </div>
              <div class="meta-block">
                <label>Priority</label>
                <select
                  v-if="canSetPriority"
                  :value="selected.priority || 'medium'"
                  :disabled="busy"
                  @change="onPriorityChange"
                >
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
                <span v-else class="prio" :class="`prio-${selected.priority || 'medium'}`">
                  {{ selected.priority || 'medium' }}
                </span>
              </div>
              <div class="meta-block">
                <label>Source</label>
                <div>{{ sourceLabel(selected) }}</div>
              </div>
              <div v-if="selected.source_channel === 'email'" class="meta-block">
                <label>From</label>
                <div class="meta-email-from">{{ selected.source_email_from || '—' }}</div>
              </div>
              <div v-if="selected.source_channel === 'email' && emailRecipients(selected).length" class="meta-block">
                <label>Recipients</label>
                <div class="meta-email-from">{{ emailRecipients(selected).join(', ') }}</div>
              </div>
              <div class="meta-block">
                <label>Assigned to</label>
                <div>{{ assigneeName(selected) || 'Unassigned' }}</div>
                <div class="ticket-assignment-history" aria-label="Assignment history">
                  <p v-for="event in assignmentHistory" :key="event.id">{{ assignmentEventLabel(event) }} by {{ event.actorName }} · {{ formatDateTime(event.at) }}<span v-if="event.reason"> · {{ event.reason }}</span></p>
                  <p v-if="selected.claimed_by_user_id && !assignmentHistory.length" class="muted">This earlier assignment has no recorded assigning person.</p>
                </div>
              </div>
              <div class="meta-block">
                <label>School</label>
                <div>{{ Number(selected.school_organization_id) === Number(selected.agency_id) ? 'Not linked to a school' : (selected.school_name || 'Not linked to a school') }}</div>
              </div>
              <div class="meta-block">
                <label>Client</label>
                <div>{{ selected.client_identifier_code || selected.client_initials || '—' }}</div>
              </div>
              <div class="meta-block">
                <label>Created</label>
                <div>{{ formatDateTime(selected.created_at) }}</div>
              </div>
              <div class="meta-block">
                <label>Updated</label>
                <div>{{ formatDateTime(selected.updated_at) }}</div>
              </div>

              <div v-if="forwardHistory.length" class="meta-block"><label>Forwarded</label><p v-for="entry in forwardHistory" :key="entry.id">{{ entry.forwardedBy }} → {{ entry.forwardedTo?.map(person=>person.providerName).join(', ') }} · {{ formatDateTime(entry.created_at) }}</p></div>
              <div v-if="canForward && selected.status !== 'closed'" class="meta-block forward-block">
                <label>Forward to provider &amp; close</label>
                <p class="muted">Creates a private message in the provider’s My messages inbox. The provider can reply to the original sender, you, or both.</p>
                <button
                  type="button"
                  class="btn btn-secondary btn-xs"
                  :disabled="forwardProvidersLoading"
                  @click="loadForwardProviders"
                >
                  {{ forwardProvidersLoading ? 'Loading…' : showForward ? 'Hide providers' : 'Load providers' }}
                </button>
                <div v-if="showForward" class="forward-list">
                  <div v-if="!forwardProviders.length" class="muted">No eligible providers found.</div>
                  <input v-if="forwardProviders.length > 10" v-model="forwardSearch" aria-label="Find a provider to forward to" placeholder="Find provider…" />
                  <label v-for="p in filteredForwardProviders" :key="p.id" class="forward-pill">
                    <input v-model="forwardSelectedIds" type="checkbox" :value="Number(p.id)" />
                    <span>{{ formatAssignee(p) }}</span>
                  </label>
                  <textarea
                    v-if="forwardProviders.length"
                    v-model="forwardNote"
                    rows="2"
                    class="forward-note"
                    placeholder="Add a forward message: Hi Michael, here is a message that came through for you…"
                  />
                  <button
                    v-if="forwardProviders.length"
                    type="button"
                    class="btn btn-secondary btn-xs"
                    :disabled="forwarding || !forwardSelectedIds.length || !canActOnSelected"
                    @click="submitForward"
                  >
                    {{ forwarding ? 'Forwarding…' : 'Forward & close' }}
                  </button>
                </div>
              </div>
            </div>
              </div>

              </div><!-- /.conversation-scroll -->

            </div><!-- /.conversation-col -->
            <aside class="reply-col" aria-label="Reply workspace">
              <div
                v-if="canAnswer && isEmailTicket && visibleResponsePlan && !responsePlanDismissed"
                class="response-plan-banner"
                :class="{ collapsed: responsePlanCollapsed }"
              >
                <div class="response-plan-head">
                  <strong>{{ visibleResponsePlan.title || 'Response plan' }}</strong>
                  <span class="muted"> · {{ responsePlanStatusLabel(visibleResponsePlan.status) }}</span>
                  <button
                    type="button"
                    class="btn btn-secondary btn-xs"
                    :disabled="responsePlanLoading"
                    @click="refreshResponsePlan"
                  >
                    {{ responsePlanLoading ? 'Refreshing…' : 'Refresh' }}
                  </button>
                  <button
                    type="button"
                    class="btn btn-secondary btn-xs"
                    @click="responsePlanCollapsed = !responsePlanCollapsed"
                  >
                    {{ responsePlanCollapsed ? 'Show' : 'Hide' }}
                  </button>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs"
                    title="Dismiss response plan"
                    @click="dismissResponsePlan"
                  >
                    Dismiss
                  </button>
                </div>
                <template v-if="!responsePlanCollapsed">
                  <ol class="response-plan-steps">
                    <li
                      v-for="step in (visibleResponsePlan.steps || []).filter(s => !['draft_reply', 'notify'].includes(s.type))"
                      :key="`plan-step-${step.step}-${step.type}-${step.actionItemId || ''}`"
                      class="response-plan-step"
                      :class="`step-${step.status}`"
                    >
                      <div class="response-plan-step-main">
                        <span class="response-plan-step-num">{{ step.step }}</span>
                        <div>
                          <div class="response-plan-step-title">
                            {{ responsePlanStepTypeLabel(step.type) }}: {{ step.title === 'Send official reply' ? 'Send reply' : step.title }}
                          </div>
                          <div v-if="step.detail" class="response-plan-step-detail muted">{{ step.detail }}</div>
                        </div>
                        <span class="response-plan-step-status">{{ responsePlanStepStatusLabel(step.status) }}</span>
                      </div>
                      <div v-if="step.type === 'match_client' && step.status === 'blocked' && matchStepCandidates(step).length" class="response-plan-step-actions match-candidates">
                        <div
                          v-for="cand in matchStepCandidates(step)"
                          :key="`match-cand-${cand.clientId}`"
                          class="match-candidate-row"
                        >
                          <div class="match-candidate-info">
                            <strong>{{ cand.fullName || cand.initials || `Client #${cand.clientId}` }}</strong>
                            <span v-if="cand.initials" class="muted"> · {{ cand.initials }}</span>
                            <span v-if="cand.priorSchoolName" class="match-prior"> · was at {{ cand.priorSchoolName }}</span>
                            <span v-else-if="cand.atTargetSchool" class="match-at-school"> · already at this school</span>
                          </div>
                          <div class="match-candidate-btns">
                            <button
                              v-if="cand.needsSchoolTransfer || cand.priorSchoolName"
                              type="button"
                              class="btn btn-primary btn-xs"
                              :disabled="linkingClientId === cand.clientId"
                              @click="linkTicketClient(cand, { addToSchool: true })"
                            >
                              {{ linkingClientId === cand.clientId ? 'Linking…' : `Add to ${cand.targetSchoolName || step.targetSchoolName || 'school'} & link` }}
                            </button>
                            <button
                              type="button"
                              class="btn btn-secondary btn-xs"
                              :disabled="linkingClientId === cand.clientId"
                              @click="linkTicketClient(cand, { addToSchool: false })"
                            >
                              {{ linkingClientId === cand.clientId ? 'Linking…' : 'Link only' }}
                            </button>
                          </div>
                        </div>
                      </div>
                      <div
                        v-else-if="step.type === 'match_client' && step.status === 'blocked'"
                        class="response-plan-step-actions match-manual"
                      >
                        <div class="match-manual-label">Search clients to link manually</div>
                        <div class="match-manual-row">
                          <input
                            v-model="manualMatchQuery"
                            type="search"
                            class="match-manual-input"
                            placeholder="Initials or name (e.g. KorDre)"
                            @keyup.enter="searchManualMatchClients"
                          />
                          <button
                            type="button"
                            class="btn btn-secondary btn-xs"
                            :disabled="manualMatchSearching || !manualMatchQuery.trim()"
                            @click="searchManualMatchClients"
                          >
                            {{ manualMatchSearching ? 'Searching…' : 'Search' }}
                          </button>
                        </div>
                        <div v-if="manualMatchError" class="error tiny">{{ manualMatchError }}</div>
                        <div
                          v-for="cand in manualMatchResults"
                          :key="`manual-cand-${cand.clientId}`"
                          class="match-candidate-row"
                        >
                          <div class="match-candidate-info">
                            <strong>{{ cand.fullName || cand.initials || `Client #${cand.clientId}` }}</strong>
                            <span v-if="cand.initials" class="muted"> · {{ cand.initials }}</span>
                            <span v-if="cand.priorSchoolName" class="match-prior"> · {{ cand.priorSchoolName }}</span>
                          </div>
                          <div class="match-candidate-btns">
                            <button
                              type="button"
                              class="btn btn-primary btn-xs"
                              :disabled="linkingClientId === cand.clientId"
                              @click="linkTicketClient(cand, { addToSchool: true })"
                            >
                              {{ linkingClientId === cand.clientId ? 'Linking…' : `Add to ${step.targetSchoolName || selected?.school_name || 'school'} & link` }}
                            </button>
                            <button
                              type="button"
                              class="btn btn-secondary btn-xs"
                              :disabled="linkingClientId === cand.clientId"
                              @click="linkTicketClient(cand, { addToSchool: false })"
                            >
                              Link only
                            </button>
                          </div>
                        </div>
                      </div>
                      <div v-else-if="step.type === 'draft_reply' && step.status === 'ready'" class="response-plan-step-actions">
                        <button
                          v-if="selected.ai_draft_response"
                          type="button"
                          class="btn btn-secondary btn-xs"
                          @click="useAiDraft"
                        >
                          Use AI draft
                        </button>
                        <button
                          type="button"
                          class="btn btn-secondary btn-xs"
                          :disabled="generatingDraft"
                          @click="generateDraft"
                        >
                          {{ generatingDraft ? 'Generating…' : 'Generate draft' }}
                        </button>
                      </div>
                      <div v-else-if="step.type === 'notify' && step.status === 'ready'" class="response-plan-step-actions">
                        <button type="button" class="btn btn-primary btn-xs" @click="focusComposerForReply">
                          Review & send reply
                        </button>
                      </div>
                    </li>
                  </ol>
                </template>
              </div>

              <div
                v-if="canAnswer && !suggestedActionsDismissed && (ticketActions.length || ticketActionsLoading)"
                class="suggested-actions-banner"
                :class="{ collapsed: suggestedActionsCollapsed }"
              >
                <div class="suggested-actions-head">
                  <strong>Suggested actions</strong>
                  <span v-if="proposedActionCount" class="muted"> · {{ proposedActionCount }}</span>
                  <span v-if="ticketActionsLoading" class="muted"> · loading…</span>
                  <button
                    type="button"
                    class="btn btn-secondary btn-xs"
                    @click="suggestedActionsCollapsed = !suggestedActionsCollapsed"
                  >
                    {{ suggestedActionsCollapsed ? 'Show' : 'Hide' }}
                  </button>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs"
                    title="Dismiss"
                    @click="dismissSuggestedActions"
                  >
                    ×
                  </button>
                </div>
                <template v-if="!suggestedActionsCollapsed">
                <div
                  v-for="action in ticketActions"
                  :key="action.id"
                  class="suggested-action-row"
                >
                  <div class="suggested-action-main">
                    <div class="suggested-action-title">{{ action.title }}</div>
                    <div class="suggested-action-meta muted">
                      {{ actionTypeLabel(action.action_type) }}
                      · {{ action.status }}
                      <span v-if="action.payload?.email"> · {{ action.payload.email }}</span>
                      <span v-if="action.payload?.roleTitle"> · {{ action.payload.roleTitle }}</span>
                      <span v-if="action.payload?.fileName"> · {{ action.payload.fileName }}</span>
                    </div>
                    <div
                      v-if="action.result?.draftId && action.status === 'completed'"
                      class="suggested-action-meta"
                    >
                      Uploaded to {{ action.result.organizationName || 'school' }} as a new client packet draft.
                    </div>
                    <div
                      v-if="oneTimePasswords[action.id]"
                      class="temp-password-box"
                    >
                      <div class="temp-password-label">Temporary password (shown once)</div>
                      <code class="temp-password-value">{{ oneTimePasswords[action.id] }}</code>
                      <div class="suggested-action-buttons">
                        <button
                          type="button"
                          class="btn btn-secondary btn-xs"
                          @click="copyTempPassword(action.id)"
                        >
                          Copy password
                        </button>
                        <button
                          type="button"
                          class="btn btn-primary btn-xs"
                          @click="insertTempPasswordIntoDraft(action)"
                        >
                          Insert into reply draft
                        </button>
                      </div>
                    </div>
                  </div>
                  <div v-if="action.status === 'proposed' || action.status === 'failed'" class="suggested-action-buttons">
                    <button
                      type="button"
                      class="btn btn-primary btn-xs"
                      :disabled="actionBusyId === action.id"
                      @click="approveTicketAction(action)"
                    >
                      {{ actionBusyId === action.id ? 'Running…' : 'Approve & Run' }}
                    </button>
                    <button
                      type="button"
                      class="btn btn-secondary btn-xs"
                      :disabled="actionBusyId === action.id"
                      @click="rejectTicketAction(action)"
                    >
                      Reject
                    </button>
                  </div>
                </div>
                </template>
              </div>

              <div ref="composerEl" class="composer">
                <section v-if="canAnswer && composerMode !== 'internal'" class="reply-suggestion" aria-label="Suggested reply">
                  <h3>Suggested reply</h3>
                  <p v-if="generatingDraft" role="status">Preparing a suggestion…</p>
                  <template v-else-if="suggestedReply">
                    <p v-if="suggestionIsStale" class="muted">This suggestion was prepared before the latest conversation activity.</p>
                    <div class="reply-suggestion-text">{{ suggestedReply }}</div>
                    <p v-if="draftWarnings.length" class="email-delivery-notice">Review before sending · {{ draftWarnings.join(' · ') }}</p>
                  </template>
                  <p v-else-if="draftPreparationNotice" class="muted" role="status">{{ draftPreparationNotice }}</p>
                  <p v-else-if="!messagesLoading" class="muted">{{ selected.ai_draft_status === 'suppressed' ? 'No suggested reply for this message.' : 'No suggestion is available yet.' }}</p>
                  <div v-if="canActOnSelected" class="draft-choice">
                    <button v-if="suggestedReply && !generatingDraft" type="button" class="btn btn-secondary btn-xs" :disabled="suggestionIsStale || draft === suggestedReply" @click="useAiDraft">Use draft</button>
                    <button v-if="suggestedReply && !generatingDraft && draftSnapshotId && draft.trim()" type="button" class="btn btn-secondary btn-xs" :disabled="reviewingDraft || draftIsStale" @click="markDraftReview(draft.trim() === suggestedReply ? 'accepted' : 'edited')">{{ ['accepted','edited'].includes(selected.ai_draft_review_state) ? 'Draft accepted' : 'Accept draft' }}</button>
                    <button type="button" class="btn btn-secondary btn-xs" @click="writeOwnReply">Write my own</button>
                  </div>
                </section>
                <div v-if="canInternal || canAnswer" class="composer-tabs">
                  <button
                    type="button"
                    class="composer-tab"
                    :class="{ active: composerMode === 'reply' }"
                    @click="switchComposerMode('reply')"
                  >
                    Reply
                  </button>
                  <button
                    v-if="canInternal"
                    type="button"
                    class="composer-tab"
                    :class="{ active: composerMode === 'internal' }"
                    @click="switchComposerMode('internal')"
                  >
                    Internal note
                  </button>
                  <button
                    v-if="canAnswer && !isEmailTicket"
                    type="button"
                    class="composer-tab"
                    :class="{ active: composerMode === 'answer' }"
                    @click="switchComposerMode('answer')"
                  >
                    Official answer
                  </button>
                </div>
                <div v-if="isEmailTicket && canSelectSharedSender && composerMode !== 'internal'" class="email-sender-controls">
                  <label>Reply from
                    <select v-model="senderIdentityId" aria-label="Email address">
                      <optgroup v-for="agency in senderAgencies" :key="agency" :label="agency"><option v-for="option in senderOptions.filter(row=>(row.agencyName || 'Current agency')===agency)" :key="option.id" :value="option.id">{{ option.fromEmail }}{{ option.senderKind === 'staff' ? ' (my work address)' : '' }}</option></optgroup>
                    </select>
                  </label>
                  <label>Name and signature
                    <select v-model="senderMode" aria-label="Name and signature">
                      <option value="staff">Self · {{ selectedSender?.staffDisplayName || 'My name and signature' }}</option>
                      <option v-if="selectedSender?.senderKind !== 'staff'" value="team">Group · {{ selectedSender?.teamDisplayName || selectedSender?.displayName || 'Group name and signature' }}</option>
                    </select>
                  </label>
                  <p v-if="selectedSender">{{ senderMode === 'staff' ? selectedSender.staffDisplayName : selectedSender.teamDisplayName }} &lt;{{ selectedSender.fromEmail }}&gt;</p>
                  <p v-if="selectedSender?.replyToEmail" class="muted">Replies return to {{ selectedSender.replyToEmail }} so the conversation stays in this ticket.</p>
                  <p v-if="selectedSender" class="muted">{{ senderMode === 'staff' ? 'Uses your staff signature, including when sending from a shared address.' : 'Uses the selected group’s signature.' }}</p>
                  <p v-else class="error">No shared sender is configured for this conversation.</p>
                  <button type="button" class="btn btn-secondary btn-sm" :disabled="previewBusy || !draft.trim() || !selectedSender" @click="previewReply">{{ previewBusy ? 'Preparing preview…' : 'Preview email & signature' }}</button>

                </div>
                <div v-if="draftIsStale && composerMode !== 'internal'" class="email-delivery-notice">
                  This draft was prepared before the latest conversation activity. Review the messages above.
                  <button type="button" class="btn btn-secondary btn-xs" @click="startFreshReply">I reviewed the conversation; keep my reply</button>
                </div>
                <p v-if="emailNotice" class="email-delivery-notice" role="status">{{ emailNotice }}</p>
                <textarea ref="replyInput"
                  v-model="draft"
                  class="composer-textarea"
                  :disabled="messagesLoading"
                  :rows="composerTextRows"
                  :placeholder="composerPlaceholder"
                />
                <MessageLinkControl :textarea="replyInput" :disabled="messagesLoading" />
                <details v-if="visibleDraftSources.length && composerMode !== 'internal'" class="draft-sources composer-draft-sources"><summary>Draft sources ({{ visibleDraftSources.length }})</summary>
                  <div class="draft-sources-label">Draft based on:</div>
                  <ul class="draft-sources-list">
                    <li v-for="(src, idx) in visibleDraftSources" :key="`composer-${src.type}-${src.id || idx}`">
                      <span class="draft-source-type">{{ draftSourceTypeLabel(src.type) }}</span>
                      {{ src.label }}
                      <span v-if="src.detail" class="muted"> — {{ src.detail }}</span>
                    </li>
                  </ul>
                </details>
                <div
                  v-if="canAnswer && composerMode !== 'internal' && showRegenGuidance"
                  class="regen-guidance-box"
                >
                  <label class="regen-guidance-label">How should we regenerate this draft?</label>
                  <textarea
                    v-model="regenGuidance"
                    class="regen-guidance-input"
                    rows="3"
                    placeholder="e.g. Be warmer, ask which portal (school vs staff), and include next steps for password reset…"
                  />
                  <div class="regen-guidance-actions">
                    <button
                      type="button"
                      class="btn btn-primary btn-sm"
                      :disabled="generatingDraft || !regenGuidance.trim()"
                      @click="runRegenWithGuidance"
                    >
                      {{ generatingDraft ? 'Generating…' : 'Generate with this suggestion' }}
                    </button>
                    <button type="button" class="btn btn-secondary btn-sm" @click="showRegenGuidance = false">Cancel</button>
                  </div>
                </div>
                <label v-if="composerMode === 'answer' && canAnswer" class="promote-library-check">
                  <input v-model="promoteToLibrary" type="checkbox" />
                  Save this answer to the reply library
                </label>
                <input
                  v-if="composerMode === 'answer' && canAnswer && promoteToLibrary"
                  v-model="promoteLibraryTitle"
                  type="text"
                  class="promote-library-title"
                  placeholder="Library template title (optional)"
                />
                <TicketAttachmentComposer ref="replyAttachments" v-if="selected?.id && composerMode !== 'internal'" :key="selected.id" :ticket-id="selected.id" :disabled="sending || messagesLoading" :show-files="false" @busy="replyAttachmentBusy = $event" @uploaded="loadMessages(selected.id)" />
                <div class="composer-actions">
                  <button
                    v-if="canAnswer && canActOnSelected && composerMode !== 'internal'"
                    type="button"
                    class="btn btn-secondary"
                    :disabled="generatingDraft || busy || !selected?.id"
                    @click="generateDraft({ replace: true })"
                  >
                    {{ generatingDraft ? 'Generating…' : (suggestedReply ? 'Regenerate' : 'AI draft') }}
                  </button>
                  <button
                    v-if="canAnswer && canActOnSelected && composerMode !== 'internal'"
                    type="button"
                    class="btn btn-secondary"
                    :disabled="generatingDraft || busy || !selected?.id"
                    @click="showRegenGuidance = !showRegenGuidance"
                  >
                    Regenerate with suggestion…
                  </button>
                  <button
                    v-if="canAnswer"
                    type="button"
                    class="btn btn-secondary"
                    :disabled="!replyLibraryAgencyId"
                    @click="showReplyLibrary = true"
                  >
                    Reply library
                    <span v-if="pendingProposalCount" class="reply-lib-badge">{{ pendingProposalCount }}</span>
                  </button>
                </div>
                <div class="composer-send-bar">
                  <p v-if="actionError" class="error" role="alert">{{ actionError }}</p>
                  <p v-if="emailSendBlock" class="muted" id="ticket-send-block">{{ emailSendBlock }}</p>
                  <button
                    v-if="emailSendBlock && !canActOnSelected && assignmentControl"
                    type="button"
                    class="btn btn-secondary btn-xs"
                    @click="assignmentControl.showOptions()"
                  >Change owner</button>
                  <button
                    v-if="composerMode === 'answer'"
                    type="button"
                    class="btn btn-primary"
                    :disabled="sending || replyAttachmentBusy || !draft.trim() || !canActOnSelected"
                    @click="submitOfficialAnswer"
                  >
                    {{ sending ? 'Sending…' : 'Send answer' }}
                  </button>
                  <button
                    v-else
                    type="button"
                    class="btn btn-primary"
                    :disabled="sending || replyAttachmentBusy || !draft.trim() || messagesLoading || !!emailSendBlock"
                    :aria-describedby="emailSendBlock ? 'ticket-send-block' : undefined"
                    @click="sendMessage"
                  >
                    {{ sending ? 'Sending…' : composerMode === 'internal' ? 'Add note' : 'Send reply' }}
                  </button>
                </div>
              </div>
            </aside>

          </div>
        </template>
      </section>
    </div>
  </div>

  <TicketEmailDialog v-if="replyPreview" title="Email preview" @close="replyPreview = null">
    <p>{{ replyPreview.fromName }} &lt;{{ replyPreview.fromEmail }}&gt;</p>
    <div class="sent-email-preview" v-html="replyPreview.html" />
  </TicketEmailDialog>
  <TicketEmailDialog v-if="emailHistoryOpen" title="Email history" @close="emailHistoryOpen = false">
                  <section v-if="emailReceipts.length" class="ticket-email-receipts" aria-label="Email delivery and sent copies">

                    <details v-for="receipt in emailReceipts" :key="receipt.id" class="ticket-email-receipt">
                      <summary>{{ receipt.direction === 'inbound' ? 'Received email' : 'Sent email' }} · {{ receiptStatus(receipt) }} · {{ formatDateTime(receipt.sent_at || receipt.created_at) }}</summary>
                      <p><strong>From:</strong> {{ receipt.from_name }} &lt;{{ receipt.from_email }}&gt;</p>
                      <p><strong>To:</strong> {{ receipt.to?.join(', ') }}</p>
                      <p v-if="receipt.cc?.length"><strong>Cc:</strong> {{ Array.isArray(receipt.cc) ? receipt.cc.join(', ') : receipt.cc }}</p>
                      <p v-if="receipt.replyTo"><strong>Reply-to:</strong> {{ receipt.replyTo }}</p>
                      <p v-if="receipt.error_message" class="error">{{ receipt.error_message }}</p>
                      <p v-if="receipt.direction === 'outbound'" class="muted">Delivery confirmation: {{ receipt.delivered_at ? formatDateTime(receipt.delivered_at) : 'Not recorded' }}. Open signal: {{ receipt.opened_at ? formatDateTime(receipt.opened_at) : 'Not recorded' }}.</p>
                      <p v-if="receipt.direction === 'outbound'" class="muted">Sent means the mail provider accepted the email. Open signals can be affected by email privacy features.</p>
                      <button v-if="receipt.has_preview" type="button" class="btn btn-secondary btn-xs" @click="previewReceipt(receipt)">View sent email</button>
                      <p v-if="receiptErrors[receipt.id]" class="error">{{ receiptErrors[receipt.id] }}</p>
                      <div v-if="receiptPreviews[receipt.id]" class="sent-email-preview" v-html="receiptPreviews[receipt.id]" />
                    </details>
                  </section>
  </TicketEmailDialog>
  <ReferralUpload v-if="packetDraft" :organization-slug="packetDraft.organizationSlug" :initial-draft="packetDraft" @close="packetDraft = null" @submitted="onPacketClientCreated" />
  <SchoolSupportReplyLibraryModal
    :open="showReplyLibrary"
    :agency-id="replyLibraryAgencyId"
    :ticket-id="selected?.id"
    :school-organization-id="selected?.school_organization_id"
    @close="showReplyLibrary = false"
    @insert="insertReplyLibraryText"
    @proposals-updated="pendingProposalCount = $event"
  />
</template>

<script setup>
import { sortTicketQueue } from '../../utils/ticketQueueSort.js';
import PublicCareReferralLink from './PublicCareReferralLink.vue';
import MessageLinkText from '../messages/MessageLinkText.vue';
import MessageLinkControl from '../messages/MessageLinkControl.vue';
import FaxReferralIntake from './FaxReferralIntake.vue';
import FaxTriageQueue from './FaxTriageQueue.vue';
import { renderEmailContent } from '../../utils/emailPresentation';
import ConversationEmailBody from '../messages/ConversationEmailBody.vue';
import TicketAttachmentComposer from './TicketAttachmentComposer.vue';
import { openPrivateAttachment } from '../../utils/openPrivateAttachment.js';
import { faxClientLocation } from '../../utils/faxWorkflowLinks.js';
import { canAccessTicketDesk } from '../../utils/ticketAccess.js';
import { ownsIndependentBusiness } from '../../utils/independentBusinessAccess.js';
import ConversaBrand from '../../components/conversa/ConversaBrand.vue';
import { recordsRequestQueueUrl } from '../../utils/recordsRequestTicket.js';
import TicketAttachmentFiling from './TicketAttachmentFiling.vue';
import TicketEmailDialog from './TicketEmailDialog.vue';
import TicketAssignmentControl from './TicketAssignmentControl.vue';
import ThreadEmailSearch from '../messages/ThreadEmailSearch.vue';
import { emailConversationText } from '../../utils/emailConversationText';
import { rankEmailMessages } from '../../utils/threadEmailSearch';
import { publicTicketOriginalInquiry, websiteTicket, ticketAgencyColor, ticketAgencyLogo } from '../../utils/publicTicketPresentation';
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import api from '../../services/api';
import { useAgencyStore } from '../../store/agency';
import { useAuthStore } from '../../store/auth';
import TenantContextSwitcher from '../TenantContextSwitcher.vue';
import SchoolSupportReplyLibraryModal from './SchoolSupportReplyLibraryModal.vue';
import {
  TICKET_TOPICS,
  ticketTopicLabel
} from '../../utils/ticketTopics';

const replyInput = ref(null);
const ReferralUpload = defineAsyncComponent(() => import('../school/ReferralUpload.vue'));

const props = defineProps({
  compact: { type: Boolean, default: false },
  embedded: { type: Boolean, default: false },
  initialTicketId: { type: [Number, String], default: null },
  initialStatus: { type: String, default: '' },
  active: { type: Boolean, default: true },
  agencyId: { type: [Number, String], default: null },
  syncRoute: { type: Boolean, default: true },
  /** When true, school_staff uses /mine; agency uses queue */
  mode: { type: String, default: 'auto' }, // auto | mine | queue
  /** Plot Twist HQ dark chrome (platform command center) */
  theme: { type: String, default: 'default' } // default | platform
});

const emit = defineEmits(['selection-change', 'updated', 'loaded']);

const authStore = useAuthStore();
const agencyStore = useAgencyStore();
const route = useRoute();
const router = useRouter();

const myUserId = computed(() => authStore.user?.id || null);
const role = computed(() => ownsIndependentBusiness(authStore.user,
  selected.value?.agency_id || props.agencyId || agencyStore.currentAgency?.id,
  [...(agencyStore.userAgencies || []), agencyStore.currentAgency])
  ? 'admin' : String(authStore.user?.role || '').toLowerCase());
const isSchoolStaff = computed(() => role.value === 'school_staff');
const isSuperAdmin = computed(() => role.value === 'super_admin');
const peopleOpsCanWork = computed(() => String(selected.value?.topic || '').toLowerCase()==='people_operations'
  ? selected.value?.people_operations_can_work === true : null);
const canClaim = computed(() =>
  peopleOpsCanWork.value ?? ['admin','support','super_admin'].includes(role.value)
);
const canClose = computed(() =>
  selected.value?.created_by_source_key !== 'insurance_card_review' && (peopleOpsCanWork.value ?? canAccessTicketDesk(authStore.user, selected.value?.agency_id || agencyStore.currentAgency?.id, role.value))
);
const canInternal = computed(() =>
  peopleOpsCanWork.value ?? canAccessTicketDesk(authStore.user, selected.value?.agency_id || agencyStore.currentAgency?.id, role.value)
);
const canSetPriority = computed(() =>
  peopleOpsCanWork.value ?? ['admin', 'support', 'super_admin', 'clinical_practice_assistant'].includes(role.value)
);
const canAnswer = computed(() =>
  selected.value?.created_by_source_key !== 'insurance_card_review' && (peopleOpsCanWork.value ?? ['admin', 'support', 'super_admin'].includes(role.value))
);
const canSelectSharedSender = computed(() => peopleOpsCanWork.value ?? canAccessTicketDesk(authStore.user, selected.value?.agency_id || props.agencyId || agencyStore.currentAgency?.id, role.value));
const isEmailTicket = computed(() =>
  (selected.value?.source_channel==='email'||selected.value?.source_channel==='public_web'&&!!selected.value?.source_email_from) && selected.value?.created_by_source_key !== 'office_kiosk_support'
);
const canAssignOthers = computed(() =>
  peopleOpsCanWork.value !== false && ['admin', 'support', 'super_admin'].includes(role.value)
);
const canForward = computed(() =>
  peopleOpsCanWork.value === null && ['admin', 'support', 'super_admin'].includes(role.value)
);

const tickets = ref([]);
const metrics = ref({ open: 0, in_progress: 0, waiting: 0, closed_today: 0 });
const loading = ref(false);
const error = ref('');
const actionError = ref('');
const selectedId = ref(null);
const selected = ref(null);
const detailTab = ref('conversation'); // conversation | details
const messages = ref([]);
const messagesLoading = ref(false);
const messagesError = ref('');
const draft = ref('');
const composerMode = ref('reply');
const composerDrafts = ref({ reply: '', internal: '', answer: '' });
const senderOptions = ref([]);
const senderAgencies = computed(()=>[...new Set(senderOptions.value.map(option=>option.agencyName||'Current agency'))].sort());
const assignmentHistory = ref([]);
const emailReceipts = ref([]);
const receiptPreviews = ref({});
const receiptErrors = ref({});
const replyPreview = ref(null);
const emailHistoryOpen = ref(false);
const packetBusy = ref(null), packetDraft = ref(null);
const previewBusy = ref(false);
async function previewReply(){
 if(previewBusy.value)return;previewBusy.value=true;replyPreview.value=null;
 try{const ticketId=selected.value.id;const {data}=await api.post(`/support-tickets/${ticketId}/email-preview`,{body:draft.value,senderIdentityId:senderIdentityId.value,senderMode:senderMode.value},{skipGlobalLoading:true});
  if(selected.value?.id===ticketId)replyPreview.value={...data,html:renderEmailContent(data,{collapseQuotes:false}).html};
 }catch(error){actionError.value=error?.response?.data?.error?.message||'Could not preview this reply';}finally{previewBusy.value=false;}
}
function receiptStatus(receipt){
 if(receipt.error_code==='external_delivery_delayed')return 'Sent · delivery warning recorded';
 if(receipt.opened_at)return 'Open signal recorded';
 if(receipt.delivered_at||receipt.delivery_status==='delivered')return 'Delivered';
 return ({sent:'Sent to mail provider',received:'Received',failed:'Failed',queued:'Queued',sending:'Confirming send'})[receipt.send_status]||receipt.send_status;
}
async function previewReceipt(receipt){
 const ticketId=selected.value?.id;
 try{
  const {data}=await api.get(`/support-tickets/${ticketId}/email-receipts/${receipt.communication_id}/preview`,{skipGlobalLoading:true});
  if(Number(selected.value?.id)!==Number(ticketId))return;
  receiptPreviews.value={...receiptPreviews.value,[receipt.id]:renderEmailContent(data,{collapseQuotes:false,loadExternalImages:false}).html};
 }catch{receiptErrors.value={...receiptErrors.value,[receipt.id]:'Could not load the saved email. Try again.'};}
}
const senderIdentityId = ref(null);
const senderMode = ref('staff');
const selectedSender = computed(() => senderOptions.value.find((x) => Number(x.id) === Number(senderIdentityId.value)));
watch(selectedSender,sender=>{if(sender?.senderKind==='staff')senderMode.value='staff';});
const draftSnapshotId = ref(null);
const draftThreadRevision = ref(null);
const lastMessageId = ref(0);
const draftWarnings = ref([]);
const emailNotice = ref('');
const canonicalTicketId = ref(null);
const draftIsStale = computed(() => draftSnapshotId.value && draftThreadRevision.value != null && String(draftThreadRevision.value) !== String(lastMessageId.value));
function startFreshReply() {
  switchComposerMode('reply');
  draftSnapshotId.value = null; draftThreadRevision.value = null;
  emailNotice.value = 'Your reply is now based on the conversation you have reviewed. The earlier generated draft remains in the review history.';
  saveDraftForTicket(selectedId.value, draft.value);
}
async function openCanonicalThread() {
  const id = canonicalTicketId.value;
  if (!id) return;
  const origin = selectedId.value;
  try {
    const ticket = tickets.value.find((t) => Number(t.id) === Number(id));
    if (ticket) selectTicket(ticket);
    else {
      const response = await api.get(`/support-tickets/${id}/messages`, { skipGlobalLoading: true });
      if (response.data?.ticket && selectedId.value === origin) selectTicket(response.data.ticket);
    }
  } catch (error) {
    if (selectedId.value === origin) actionError.value = error?.response?.data?.error?.message || 'Unable to open the email conversation.';
  }
}

const sendAttempt = ref(null);
let composerScopeVersion = 0;
let activeSendRequest = null;
let disposed = false;
function invalidateComposerRequests({ resetAttachments = false } = {}) {
  composerScopeVersion++;
  activeSendRequest = null;
  sending.value = false;
  if (resetAttachments) {
    replyAttachmentBusy.value = false;
    if (generatingDraft.value && selectedId.value) autoDraftPreparedIds.value.delete(`${selectedId.value}:${lastMessageId.value}`);
    draftGenerationSequence++;
    generatingDraft.value = false;
    reviewingDraft.value = false;
  }
}
function beginTicketSend(ticketId, mode) {
  const version = composerScopeVersion;
  const actorId = Number(authStore.user?.id);
  const actorRole = authStore.user?.role;
  const agencyId = Number(selected.value?.agency_id || agencyStore.currentAgency?.id);
  const requestId = Symbol('ticket-send');
  activeSendRequest = requestId;
  sending.value = true;
  return {
    current: () => !disposed && activeSendRequest === requestId && version === composerScopeVersion
      && Number(selectedId.value) === Number(ticketId) && composerMode.value === mode
      && Number(authStore.user?.id) === actorId && authStore.user?.role === actorRole
      && Number(selected.value?.agency_id || agencyStore.currentAgency?.id) === agencyId,
    finish: () => { if (activeSendRequest === requestId) { activeSendRequest = null; sending.value = false; } }
  };
}
let messageLoadSequence = 0;
let draftGenerationSequence = 0;
let restoringDraft = false;
let senderModeInitialized = false;
let messagePollTimer;
function deliveryLabel(delivery) {
  if (delivery.direction === 'inbound') return 'Received';
  return { sent: 'Sent', queued: 'Waiting to send', pending_approval: 'Awaiting approval', failed: 'Delivery not confirmed', sending: 'Sending' }[delivery.send_status] || delivery.send_status;
}
function switchComposerMode(mode) {
  if (mode === composerMode.value) return;
  invalidateComposerRequests();
  composerDrafts.value[composerMode.value] = draft.value;
  composerMode.value = mode;
  draft.value = composerDrafts.value[mode] || '';
  if (selectedId.value) saveDraftForTicket(selectedId.value, draft.value);
}
function setReplyDraft(text) {
  switchComposerMode(isEmailTicket.value ? 'reply' : 'answer');
  draft.value = text;
}
const sending = ref(false);
const replyAttachments=ref(null);
const replyAttachmentBusy=ref(false);
const busy = ref(false);
const searchInput = ref('');
const priorityFilter = ref('');
const sourceChannel = ref('');
const creatorRoleFilter = ref('');
const topicFilter = ref('');
const ticketSort = ref('newest');
const ticketTopics = TICKET_TOPICS;
const hasBillingAccess = computed(() =>
  !!(authStore.user?.hasBillingAccess || authStore.user?.has_billing_access)
);
const canFocusBilling = computed(() =>
  hasBillingAccess.value || ['admin', 'support', 'super_admin', 'staff'].includes(role.value)
);
function toggleBillingFocus() {
  topicFilter.value = topicFilter.value === 'billing' ? '' : 'billing';
  loadTickets();
}
function sortTicketsForViewer(list) {
  const rows = Array.isArray(list) ? [...list] : [];
  if (ticketSort.value !== 'priority') return sortTicketQueue(rows, ticketSort.value);
  if (!hasBillingAccess.value || topicFilter.value) return rows;
  return rows.sort((a, b) => {
    const ab = String(a.topic || '') === 'billing' ? 0 : 1;
    const bb = String(b.topic || '') === 'billing' ? 0 : 1;
    return ab - bb;
  });
}
/** Selected tenant id (number|null) or 'platform'. null = all tenants. */
const agencyIdInput = ref(null);
const faxQueueAgencyId = computed(() => agencyIdInput.value === 'platform' ? 0 : Number(agencyIdInput.value || agencyStore.currentAgency?.id || 0));
const canReviewFaxes = computed(() => ['admin', 'support', 'super_admin'].includes(role.value));
const tenantPickerOpen = ref(false);
const queueScopeLabel = computed(() => agencyIdInput.value === 'platform' ? 'Platform' : !agencyIdInput.value ? 'All tenants' : agencyOptions.value.find(a => Number(a.id) === Number(agencyIdInput.value))?.name || `Agency #${agencyIdInput.value}`);

const agencyCounts = ref([]);
const platformCounts = ref({ open: 0, mine: 0 });
const escalating = ref(false);
const displayStatus = ref('');

/** v-model bridge: tenant chips never bind the 'platform' sentinel */
const tenantAgencyId = computed({
  get: () => (agencyIdInput.value === 'platform' ? null : agencyIdInput.value),
  set: (v) => {
    agencyIdInput.value = v == null || v === '' ? null : Number(v) || v;
  }
});
const viewMode = ref('all'); // all | mine (agency queue)
const isNarrow = ref(false);
const conversationScroller = ref(null);
const threadQuery = ref('');
const assignmentControl = ref(null);
watch(selectedId, () => { threadQuery.value = ''; });
watch(threadQuery, () => {
  if (conversationScroller.value) conversationScroller.value.scrollTop = 0;
});
function ticketMessageTime(message) {
  return Date.parse(message.email_delivery?.sent_at || message.created_at) || 0;
}
const newestFirst = computed(() => isEmailTicket.value && !isSchoolStaff.value);
const displayedMessages = computed(() => newestFirst.value
  ? [...messages.value].sort((a, b) => ticketMessageTime(b) - ticketMessageTime(a) || Number(b.id) - Number(a.id))
  : messages.value);
const generatingDraft = ref(false);
const draftPreparationNotice = ref('');
const autoDraftPreparedIds = ref(new Set());
const reviewingDraft = ref(false);
const markingSent = ref(false);
const showReplyLibrary = ref(false);
const promoteToLibrary = ref(false);
const promoteLibraryTitle = ref('');
const draftSources = ref([]);
const pendingProposalCount = ref(0);
const showRegenGuidance = ref(false);
const regenGuidance = ref('');
const visibleDraftSources = computed(() => {
  if (draftSources.value.length) return draftSources.value;
  return Array.isArray(selected.value?.draft_sources) ? selected.value.draft_sources : [];
});

function draftSourceTypeLabel(type) {
  const map = {
    ticket: 'Ticket',
    school: 'School',
    client: 'Client',
    checklist: 'Checklist',
    checklist_item: 'Checklist',
    provider_assignment: 'Provider',
    ticket_message: 'Message',
    client_note: 'Note',
    prior_ticket: 'Prior ticket',
    recent_answer: 'Recent reply',
    reply_library: 'Library',
    ticket_answer: 'Past reply',
    past_reply: 'Past reply',
    prompt_guardrail: 'Guardrail',
    attachment: 'Attachment',
    intent: 'Intent',
    regen_guidance: 'Guidance'
  };
  return map[String(type || '').toLowerCase()] || 'Source';
}

const visibleResponsePlan = computed(() => {
  const plan = responsePlan.value;
  if (!plan || plan.status === 'dismissed') return null;
  return plan;
});

function responsePlanStatusLabel(status) {
  const map = {
    proposed: 'Proposed',
    in_progress: 'In progress',
    completed: 'Completed',
    dismissed: 'Dismissed'
  };
  return map[String(status || '').toLowerCase()] || 'Proposed';
}

function responsePlanStepTypeLabel(type) {
  const map = {
    match_client: 'Match',
    pull_status: 'Status',
    draft_reply: 'Draft',
    action_item: 'Action',
    notify: 'Send'
  };
  return map[String(type || '').toLowerCase()] || 'Step';
}

function responsePlanStepStatusLabel(status) {
  const map = {
    done: 'Done',
    ready: 'Ready',
    blocked: 'Blocked',
    skipped: 'Skipped',
    needs_approval: 'Needs approval',
    failed: 'Failed'
  };
  return map[String(status || '').toLowerCase()] || status || '';
}

function focusComposerForReply() {
  switchComposerMode(isEmailTicket.value ? 'reply' : 'answer');
  if (selected.value?.ai_draft_response && !draft.value.trim()) {
    useAiDraft();
  }
  composerEl.value?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
}

const replyLibraryAgencyId = computed(() =>
  Number(selected.value?.agency_id || agencyIdInput.value || agencyStore.currentAgency?.id || 0) || null
);
const ticketActions = ref([]);
const ticketActionsLoading = ref(false);
const responsePlan = ref(null);
const responsePlanLoading = ref(false);
const responsePlanCollapsed = ref(true);
const responsePlanDismissed = ref(false);
const linkingClientId = ref(null);
const manualMatchQuery = ref('');
const manualMatchResults = ref([]);
const manualMatchSearching = ref(false);
const manualMatchError = ref('');

function matchStepCandidates(step) {
  const list = Array.isArray(step?.candidates) ? step.candidates : [];
  return list.filter((c) => Number(c?.clientId || 0) > 0).slice(0, 5);
}

async function searchManualMatchClients() {
  const ticketId = Number(selected.value?.id || 0);
  const q = String(manualMatchQuery.value || '').trim();
  if (!ticketId || !q) return;
  manualMatchSearching.value = true;
  manualMatchError.value = '';
  try {
    const r = await api.get(`/support-tickets/${ticketId}/client-search`, {
      params: { q },
      skipGlobalLoading: true
    });
    manualMatchResults.value = Array.isArray(r.data?.clients) ? r.data.clients : [];
    if (!manualMatchResults.value.length) {
      manualMatchError.value = 'No clients found for that search.';
    }
  } catch (e) {
    manualMatchResults.value = [];
    manualMatchError.value = e?.response?.data?.error?.message || 'Search failed.';
  } finally {
    manualMatchSearching.value = false;
  }
}

async function linkTicketClient(cand, { addToSchool = false } = {}) {
  const ticketId = Number(selected.value?.id || 0);
  const clientId = Number(cand?.clientId || 0);
  if (!ticketId || !clientId || linkingClientId.value) return;
  linkingClientId.value = clientId;
  actionError.value = '';
  try {
    const r = await api.post(
      `/support-tickets/${ticketId}/link-client`,
      { clientId, addToSchool },
      { skipGlobalLoading: true }
    );
    if (Number(selected.value?.id) !== ticketId) return;
    if (selected.value) {
      selected.value = {
        ...selected.value,
        client_id: clientId,
        client_initials: r.data?.client?.initials || cand.initials || selected.value.client_initials,
        client_full_name: r.data?.client?.fullName || cand.fullName || selected.value.client_full_name
      };
    }
    if (r.data?.responsePlan) {
      responsePlan.value = r.data.responsePlan;
      responsePlanDismissed.value = false;
    } else {
      await refreshResponsePlan();
    }
    manualMatchResults.value = [];
    manualMatchQuery.value = '';
    manualMatchError.value = '';
  } catch (e) {
    actionError.value = e?.response?.data?.error?.message || e?.message || 'Failed to link client';
  } finally {
    linkingClientId.value = null;
  }
}
const composerEl = ref(null);
const suggestingActions = ref(false);
const actionBusyId = ref(null);
const ticketAttachments = ref([]);
const attachmentOpenError = ref('');
const suggestedActionsCollapsed = ref(true);
const suggestedActionsDismissed = ref(false);
const proposedActionCount = computed(
  () => ticketActions.value.filter((a) => a.status === 'proposed' || a.status === 'failed').length
);
/** One-time plaintext passwords keyed by action id (never reloaded from server). */
const oneTimePasswords = ref({});
const showForward = ref(false);
const forwardProviders = ref([]);
const forwardSearch = ref('');
const filteredForwardProviders = computed(()=>forwardProviders.value.filter(person=>`${person.first_name||''} ${person.last_name||''}`.toLowerCase().includes(forwardSearch.value.toLowerCase())));
const forwardProvidersLoading = ref(false);
const forwardSelectedIds = ref([]);
const forwardNote = ref('');
const forwardAttempt = ref(null);
const forwardHistory = ref([]);
const forwarding = ref(false);

const isPlatformTheme = computed(
  () =>
    props.theme === 'platform' ||
    (isSuperAdmin.value &&
      !!agencyStore.platformMode &&
      !String(route.params?.organizationSlug || '').trim())
);

const isMainTenantOrg = (a) => {
  const t = String(a?.organization_type || a?.organizationType || 'agency').toLowerCase();
  return t === 'agency' || t === 'life_coach' || t === 'consultant';
};
const isSandboxishTenant = (a) => {
  const hay = `${a?.name || ''} ${a?.slug || ''} ${a?.portal_url || ''}`.toLowerCase();
  return ['demo', 'fake', 'sandbox', 'training', 'sample', 'test'].some((k) => hay.includes(k));
};
const agencyOptions = computed(() => {
  // Superadmin: all main (non-sandbox) tenants from the catalog.
  // Others: memberships only.
  const memberships = agencyStore.userAgencies || [];
  const catalog = agencyStore.agencies || [];
  let list = isSuperAdmin.value
    ? (catalog.length ? catalog : memberships)
    : (memberships.length ? memberships : catalog);
  list = (list || []).filter(isMainTenantOrg);
  if (isSuperAdmin.value) {
    list = list.filter((a) => !isSandboxishTenant(a));
  }
  const counts = new Map(
    (agencyCounts.value || []).map((c) => [
      Number(c.agencyId),
      { open: Number(c.open || 0), mine: Number(c.mine || 0) }
    ])
  );
  // Mine first, then open volume, then name — scales when many tenants are live.
  return [...list].sort((a, b) => {
    const ca = counts.get(Number(a.id)) || { open: 0, mine: 0 };
    const cb = counts.get(Number(b.id)) || { open: 0, mine: 0 };
    if (cb.mine !== ca.mine) return cb.mine - ca.mine;
    if (cb.open !== ca.open) return cb.open - ca.open;
    return String(a.name || '').localeCompare(String(b.name || ''));
  });
});
const showTenantSwitcher = computed(() => !isSchoolStaff.value && agencyOptions.value.length >= 1);
const hasPlatformSupportCap = computed(
  () =>
    isSuperAdmin.value ||
    authStore.user?.has_platform_support === true ||
    authStore.user?.has_platform_support === 1 ||
    authStore.user?.hasPlatformSupport === true
);
const showPlatformChip = computed(
  () =>
    !isSchoolStaff.value &&
    (hasPlatformSupportCap.value || ['admin', 'support'].includes(role.value))
);
const canEscalateToPlatform = computed(() => {
  if (!selected.value) return false;
  if (!['admin', 'support', 'super_admin'].includes(role.value)) return false;
  const scope = String(selected.value.target_scope || 'tenant').toLowerCase();
  return scope !== 'platform';
});

const metricCards = computed(() => [
  { key: 'open', label: 'Open', value: metrics.value.open },
  { key: 'in_progress', label: 'In Progress', value: metrics.value.in_progress },
  { key: 'waiting', label: 'Waiting', value: metrics.value.waiting },
  { key: 'closed', label: 'Closed (Today)', value: metrics.value.closed_today }
]);

const createdByName = computed(() => {
  const t = selected.value;
  if (!t) return '';
  // Inbound email tickets: show the real sender, not a fallback admin user.
  if (String(t.source_channel || '').toLowerCase() === 'email' || String(t.created_by_source_key || '') === 'inbound_email') {
    const meta = (() => {
      try {
        const raw = t.ai_draft_metadata_json;
        if (!raw) return null;
        return typeof raw === 'string' ? JSON.parse(raw) : raw;
      } catch { return null; }
    })();
    const display = meta?.fromDisplayName || null;
    const email = t.source_email_from || meta?.fromEmail || null;
    if (display && email) return `${display} <${email}>`;
    if (email) return email;
    if (display) return display;
  }
  return [t.created_by_first_name, t.created_by_last_name].filter(Boolean).join(' ') || t.created_by_email || '';
});

const useMineForced = computed(() => props.mode === 'mine' || isSchoolStaff.value);
// /mine lists tickets submitted by the user. Assigned tickets stay on the
// staff queue with mine=true, matching the tenant chips' Mine counts.
const useSubmittedTickets = computed(() => {
  if (props.mode === 'mine') return true;
  if (props.mode === 'queue') return false;
  return isSchoolStaff.value;
});
const hasListFilters = computed(() => !!(
  displayStatus.value || searchInput.value.trim() || priorityFilter.value
  || sourceChannel.value || creatorRoleFilter.value || topicFilter.value
));

const canActOnSelected = computed(() => {
  const claimed = Number(selected.value?.claimed_by_user_id || 0);
  if (!claimed) return true;
  return claimed === Number(myUserId.value || 0);
});

const emailSendBlock = computed(() => {
  if (!isEmailTicket.value || composerMode.value === 'internal') return '';
  if (canonicalTicketId.value && Number(canonicalTicketId.value) !== Number(selectedId.value)) {
    return `Open ticket #${canonicalTicketId.value} to reply to this conversation.`;
  }
  if (!canActOnSelected.value) {
    const owner = assigneeName(selected.value) || 'another team member';
    return `This ticket is assigned to ${owner}. Take over the ticket to send your reply.`;
  }
  if (!selectedSender.value && !messagesLoading.value) {
    return senderOptions.value.length
      ? 'Choose a Reply from address to send your reply.'
      : 'Your account has no available sender for this ticket.';
  }
  return '';
});

function ticketIsAwaitingAnswer(t = selected.value) {
  if (!t) return false;
  const status = String(t?.status || '').toLowerCase();
  if (['answered', 'closed'].includes(status)) return false;
  const latestEmail = displayedMessages.value.find(message => message.email_delivery && !message.is_internal && !message.is_deleted
    && !['scheduled', 'cancelled', 'failed', 'preparing'].includes(message.email_delivery.send_status));
  return latestEmail ? latestEmail.email_delivery.direction === 'inbound' : !t?.sent_at;
}

const suggestedReply = computed(() => String(selected.value?.ai_draft_response || '').trim());
const suggestionIsStale = computed(() => selected.value?.ai_draft_thread_revision != null
  && String(selected.value.ai_draft_thread_revision) !== String(lastMessageId.value));

const composerPlaceholder = computed(() => {
  if (composerMode.value === 'internal') return 'Internal note (agency only)…';
  if (composerMode.value === 'answer') return 'Official answer (marks ticket answered)…';
  return 'Write a reply…';
});

const composerTextRows = computed(() => {
  if (composerMode.value === 'internal') return 4;
  const len = String(draft.value || '').length;
  if (composerMode.value === 'answer' || len > 40) return 12;
  return 6;
});

function statusLabel(t) {
  if(t?.closed_reason==='forwarded')return 'Closed · Forwarded';
  const d = t?.display_status || t?.status || '';
  const map = { open: 'Open', in_progress: 'In Progress', waiting: 'Waiting', answered: 'Waiting', closed: 'Closed' };
  return map[d] || d;
}

function isGuardianTicket(t) {
  return String(t?.created_by_role || '').toLowerCase() === 'client_guardian';
}

function isProductHelpRequest(t) {
  return !!(
    t?.requests_platform_help === 1 ||
    t?.requests_platform_help === true ||
    t?.requestsPlatformHelp === true
  );
}

function previewText(t) {
  const q = String(t?.question || '').trim();
  if (q) return q.length > 90 ? `${q.slice(0, 90)}…` : q;
  return 'No preview';
}

function assigneeName(t) {
  return [t?.claimed_by_first_name, t?.claimed_by_last_name].filter(Boolean).join(' ') || '';
}

function formatAssignee(u) {
  const name = [u?.first_name, u?.last_name].filter(Boolean).join(' ').trim();
  return name || u?.email || `User #${u?.id}`;
}

function assignmentEventLabel(event) {
  const previous = event.previousName || (event.previousUserId && `User #${event.previousUserId}`);
  const assignee = event.assigneeName || (event.assigneeUserId && `User #${event.assigneeUserId}`);
  if (event.kind === 'unassigned') return previous ? `Returned to queue from ${previous}` : 'Returned to queue';
  if (previous && assignee) return `Reassigned from ${previous} to ${assignee}`;
  const action = event.kind === 'routed' ? 'Automatically routed' : event.kind === 'claimed' ? 'Claimed' : 'Assigned';
  return assignee ? `${action} to ${assignee}` : action;
}

function messageAuthor(m) {
  if (String(m?.author_role || '').toLowerCase() === 'system_email') {
    const t = selected.value;
    const meta = (() => {
      try {
        const raw = t?.ai_draft_metadata_json;
        if (!raw) return null;
        return typeof raw === 'string' ? JSON.parse(raw) : raw;
      } catch { return null; }
    })();
    return meta?.fromDisplayName
      || t?.source_email_from
      || meta?.fromEmail
      || 'Inbound email';
  }
  return [m.author_first_name, m.author_last_name].filter(Boolean).join(' ') || m.author_role || 'User';
}

const originalInquiry = computed(() => publicTicketOriginalInquiry(selected.value, messages.value));
const emailSearchIndex = computed(() => displayedMessages.value.filter(message => !message.is_internal && !message.is_deleted).map(message => ({
  message,
  header: [message.email_delivery?.subject || selected.value.subject, messageAuthor(message),
    message.email_delivery?.from_email, message.email_delivery?.from_name].filter(Boolean).join(' '),
  body: emailConversationText({ body_text: message.body })
})));
const visibleMessages = computed(() => newestFirst.value && threadQuery.value.trim()
  ? rankEmailMessages(emailSearchIndex.value, threadQuery.value)
  : displayedMessages.value);
const showOriginalInquiry = computed(() => !!originalInquiry.value && (!threadQuery.value.trim() ||
  rankEmailMessages([{ message: originalInquiry.value, header: selected.value.subject, body: originalInquiry.value }], threadQuery.value).length > 0));
function sourceLabel(t) {
  if (t?.source_channel === 'fax') return 'Fax referral';
  if (t?.source_channel) return String(t.source_channel);
  if (t?.created_by_source_key) return 'External';
  return 'Portal';
}

function emailRecipients(t) {
  if (!t) return [];
  const raw = t.source_email_recipients;
  if (!raw) return [];
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatDateTime(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (!Number.isFinite(d.getTime())) return '—';
  return d.toLocaleString();
}

function formatRelative(v) {
  if (!v) return '';
  const d = new Date(v);
  if (!Number.isFinite(d.getTime())) return '';
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  return d.toLocaleDateString();
}

function toggleMetric(key) {
  displayStatus.value = displayStatus.value === key ? '' : key === 'closed' ? 'closed' : key;
  loadTickets();
}

function toggleViewMode() {
  viewMode.value = viewMode.value === 'mine' ? 'all' : 'mine';
  // An Open-only filter excludes claimed tickets, so reset it when changing views.
  displayStatus.value = '';
  loadTickets();
}

function clearListFilters() {
  displayStatus.value = '';
  searchInput.value = '';
  priorityFilter.value = '';
  sourceChannel.value = '';
  creatorRoleFilter.value = '';
  topicFilter.value = '';
  loadTickets();
}

function onTenantSelect(agency) {
  if (agency?.id) {
    agencyIdInput.value = Number(agency.id);
    // Platform HQ ticket filter must not leave Plot Twist HQ branding/context.
    if (!isPlatformTheme.value && !agencyStore.platformMode) {
      agencyStore.setCurrentAgency(agency);
    }
  } else {
    agencyIdInput.value = null;
  }
  loadTickets();
  loadMetrics();
  loadAgencyCounts();
}

function selectPlatformQueue() {
  agencyIdInput.value = 'platform';
  loadTickets();
  loadMetrics();
  loadAgencyCounts();
}

async function escalateToPlatform() {
  if (!selected.value?.id || !canEscalateToPlatform.value) return;
  const note = window.prompt('Optional note for Plot Twist HQ (or leave blank):', '') ?? null;
  if (note === null) return;
  escalating.value = true;
  actionError.value = '';
  try {
    const r = await api.post(`/support-tickets/${selected.value.id}/escalate-to-platform`, {
      note: String(note || '').trim() || undefined
    });
    selected.value = r.data || selected.value;
    agencyIdInput.value = 'platform';
    await loadAll();
    if (selected.value?.id) await loadMessages(selected.value.id);
  } catch (e) {
    actionError.value =
      e?.response?.data?.error?.message || e?.message || 'Could not escalate to platform';
  } finally {
    escalating.value = false;
  }
}

function onResize() {
  isNarrow.value = typeof window !== 'undefined' && window.innerWidth < 900;
}

async function loadAgencyCounts() {
  if (props.embedded) return;
  if (!showTenantSwitcher.value && !showPlatformChip.value) return;
  try {
    const r = await api.get('/support-tickets/counts-by-agency', { skipGlobalLoading: true });
    agencyCounts.value = Array.isArray(r.data?.agencies) ? r.data.agencies : [];
    platformCounts.value = {
      open: Number(r.data?.platform?.open || 0),
      mine: Number(r.data?.platform?.mine || 0)
    };
  } catch {
    agencyCounts.value = [];
    platformCounts.value = { open: 0, mine: 0 };
  }
}

async function loadMetrics() {
  if (props.embedded) return;
  if (useSubmittedTickets.value) return;
  try {
    const params = {};
    if (agencyIdInput.value === 'platform') {
      params.targetScope = 'platform';
    } else {
      const aid = Number(agencyIdInput.value);
      if (Number.isFinite(aid) && aid > 0) params.agencyId = aid;
    }
    const r = await api.get('/support-tickets/metrics', { params, skipGlobalLoading: true });
    metrics.value = {
      open: Number(r.data?.open || 0),
      in_progress: Number(r.data?.in_progress || 0),
      waiting: Number(r.data?.waiting || 0),
      closed_today: Number(r.data?.closed_today || 0)
    };
  } catch {
    // ignore
  }
}

let ticketLoadSequence = 0;
async function loadTickets() {
  if (props.embedded) return;
  const sequence = ++ticketLoadSequence;
  const current = () => !disposed && sequence === ticketLoadSequence;
  loading.value = true;
  error.value = '';
  try {
    const isPlatform = agencyIdInput.value === 'platform';
    const selectedAgencyId = Number(agencyIdInput.value);
    const hasAgency = !isPlatform && Number.isFinite(selectedAgencyId) && selectedAgencyId > 0;
    if (useSubmittedTickets.value) {
      const r = await api.get('/support-tickets/mine', { skipGlobalLoading: true });
      if (!current()) return;
      let list = Array.isArray(r.data) ? r.data : [];
      if (isPlatform) {
        list = list.filter((t) => String(t.target_scope || 'tenant').toLowerCase() === 'platform');
      } else if (hasAgency) {
        list = list.filter((t) => Number(t.agency_id || t.agencyId) === selectedAgencyId);
      }
      if (displayStatus.value) {
        list = list.filter((t) => (t.display_status || t.status) === displayStatus.value
          || (displayStatus.value === 'waiting' && t.status === 'answered'));
      }
      if (searchInput.value.trim()) {
        const q = searchInput.value.trim().toLowerCase();
        list = list.filter((t) =>
          String(t.subject || '').toLowerCase().includes(q)
          || String(t.school_name || '').toLowerCase().includes(q)
        );
      }
      if (topicFilter.value) {
        list = list.filter(
          (t) => String(t.topic || 'general').toLowerCase() === topicFilter.value
        );
      }
      tickets.value = sortTicketsForViewer(list);
    } else {
      const params = { limit: 80, sort: ticketSort.value };
      if (searchInput.value.trim()) params.q = searchInput.value.trim();
      if (priorityFilter.value) params.priority = priorityFilter.value;
      if (sourceChannel.value) params.sourceChannel = sourceChannel.value;
      if (creatorRoleFilter.value) params.creatorRole = creatorRoleFilter.value;
      if (topicFilter.value) params.topic = topicFilter.value;
      if (isPlatform) params.targetScope = 'platform';
      else if (hasAgency) params.agencyId = selectedAgencyId;
      if (displayStatus.value) params.displayStatus = displayStatus.value;
      if (viewMode.value === 'mine') params.mine = true;
      const r = await api.get('/support-tickets', { params, skipGlobalLoading: true });
      if (!current()) return;
      tickets.value = sortTicketsForViewer(Array.isArray(r.data) ? r.data : []);
    }
    if (selectedId.value) {
      const found = tickets.value.find((t) => t.id === selectedId.value);
      if (found) selected.value = found;
    }
  } catch (e) {
    if (!current()) return;
    error.value = e?.response?.data?.error?.message || e?.message || 'Failed to load tickets';
    tickets.value = [];
  } finally {
    if (current()) loading.value = false;
  }
}

async function loadMessages(ticketId, { quiet = false } = {}) {
  const sequence = ++messageLoadSequence;
  if (!quiet) messagesLoading.value = true;
  messagesError.value = '';
  const current = () => Number(selectedId.value) === Number(ticketId) && sequence === messageLoadSequence;
  try {
    const r = await api.get(`/support-tickets/${ticketId}/messages`, { skipGlobalLoading: true });
    if (!current()) return;
    canonicalTicketId.value = r.data?.canonicalTicketId || null;
    messages.value = Array.isArray(r.data?.messages) ? r.data.messages : [];
    ticketAttachments.value = Array.isArray(r.data?.attachments) ? r.data.attachments : [];
    if (r.data?.ticket) selected.value = { ...selected.value, ...r.data.ticket };
    senderOptions.value = r.data?.senderOptions || [];
    assignmentHistory.value = r.data?.assignmentHistory || [];
    emailReceipts.value = r.data?.emailReceipts || [];
    forwardHistory.value = r.data?.forwardHistory || [];
    if (!senderModeInitialized) {
      const departmentalKeys = ['payroll', 'billing', 'credentialing', 'support', 'admin', 'technology', 'compliance', 'medical_records'];
      senderMode.value = senderOptions.value.some(option => departmentalKeys.includes(option.identityKey)) ? 'team' : 'staff';
      senderModeInitialized = true;
    }
    if (!senderOptions.value.some((x) => Number(x.id) === Number(senderIdentityId.value))) {
      senderIdentityId.value = (senderOptions.value.find((x) => x.identityKey === (selected.value?.source_channel === 'public_web' ? 'support' : 'schools')) || senderOptions.value[0])?.id || null;
    }
    if (selected.value) Object.assign(selected.value, { ai_draft_snapshot_id: r.data?.draftSnapshotId || null, ai_draft_thread_revision: r.data?.draftThreadRevision ?? null });
    const revision = Number(r.data?.lastMessageId || 0);
    if (quiet && revision > lastMessageId.value && draft.value.trim()) {
      emailNotice.value = 'The conversation has new activity. Review the latest message before sending.';
    }
    lastMessageId.value = revision;
    draftWarnings.value = r.data?.draftWarnings || [];
    if (canAnswer.value) loadTicketActions(ticketId);
    void maybeAutoPrepareDraftOnOpen(selected.value);
    await nextTick();
    if (current() && !quiet && document.visibilityState === 'visible' && document.hasFocus()) emit('loaded', {ticketId,readBefore:r.data?.readBefore,lastReadMessageId:r.data?.lastVisibleMessageId,observedReadEpoch:r.data?.readEpoch});
    if (current() && !quiet && conversationScroller.value) {
      const scroller = conversationScroller.value;
      scroller.scrollTop = newestFirst.value ? 0 : scroller.scrollHeight;
    }
  } catch (e) {
    if (!current()) return;
    messagesError.value = e?.response?.data?.error?.message || e?.message || 'Failed to load messages';
  } finally {
    if (current()) messagesLoading.value = false;
  }
}

function draftStorageKey(id) {
  return `support-composer:v2:${authStore.user?.id}:${selected.value?.agency_id || agencyStore.currentAgency?.id}:${id}`;
}
function saveDraftForTicket(id, text) {
  if (!id || restoringDraft) return;
  composerDrafts.value[composerMode.value] = String(text ?? '');
  try {
    sessionStorage.setItem(draftStorageKey(id), JSON.stringify({ modes: composerDrafts.value,
      mode: composerMode.value, draftSnapshotId: draftSnapshotId.value, draftThreadRevision: draftThreadRevision.value,
      senderIdentityId: senderIdentityId.value, senderMode: senderMode.value, sendAttempt: sendAttempt.value }));
  } catch { /* Private mode or quota: the editor remains available. */ }
}
function restoreDraftForTicket(id) {
  senderModeInitialized = false;
  restoringDraft = true;
  try {
    const saved = JSON.parse(sessionStorage.getItem(draftStorageKey(id)) || '{}');
    composerDrafts.value = { reply: '', internal: '', answer: '', ...saved.modes };
    composerMode.value = ['reply', 'internal', 'answer'].includes(saved.mode) ? saved.mode : 'reply';
    if (isEmailTicket.value && composerMode.value === 'answer') composerMode.value = 'reply';
    draft.value = composerDrafts.value[composerMode.value] || '';
    draftSnapshotId.value = saved.draftSnapshotId || null;
    draftThreadRevision.value = saved.draftThreadRevision ?? null;
    senderIdentityId.value = saved.senderIdentityId || null;
    senderMode.value = saved.senderMode === 'team' ? 'team' : 'staff';
    senderModeInitialized = ['team', 'staff'].includes(saved.senderMode);
    sendAttempt.value = saved.sendAttempt || null;
  } catch {
    composerDrafts.value = { reply: '', internal: '', answer: '' };
    composerMode.value = 'reply'; draft.value = ''; draftSnapshotId.value = null;
    draftThreadRevision.value = null; senderIdentityId.value = null; senderMode.value = 'staff'; sendAttempt.value = null;
  } finally { restoringDraft = false; }
}
function clearDraftForTicket(id) {
  if (Number(id) === Number(selectedId.value)) {
    composerDrafts.value[composerMode.value] = '';
    saveDraftForTicket(id, '');
  }
}
watch(senderIdentityId,()=>{if(selectedSender.value?.senderKind==='staff')senderMode.value='staff';});
watch([draft, senderIdentityId, senderMode], () => {
  replyPreview.value=null;
  if (!restoringDraft && selectedId.value) saveDraftForTicket(selectedId.value, draft.value);
}, { flush: 'sync' });

const selectedIndex = computed(() =>
  tickets.value.findIndex((t) => Number(t.id) === Number(selectedId.value))
);
const canGoPrev = computed(() => selectedIndex.value > 0);
const canGoNext = computed(() =>
  selectedIndex.value >= 0 && selectedIndex.value < tickets.value.length - 1
);

function ticketIsClosed(t) {
  const st = String(t?.status || t?.display_status || '').toLowerCase();
  return st === 'closed';
}

function goAdjacent(delta) {
  const idx = selectedIndex.value;
  if (idx < 0) return;
  const next = tickets.value[idx + delta];
  if (next) selectTicket(next);
}

function saveDraftAndNext() {
  if (selectedId.value) saveDraftForTicket(selectedId.value, draft.value);
  if (canGoNext.value) goAdjacent(1);
}

function exitToQueue() {
  if (selectedId.value) saveDraftForTicket(selectedId.value, draft.value);
  clearSelection();
}

function selectTicket(t) {
  invalidateComposerRequests({ resetAttachments: true });
  if (selectedId.value && Number(selectedId.value) !== Number(t.id)) {
    saveDraftForTicket(selectedId.value, draft.value);
  }
  selectedId.value = t.id;
  selected.value = t;
  detailTab.value = 'conversation';
  emailHistoryOpen.value = false; packetDraft.value = null;
  restoreDraftForTicket(t.id);
  messages.value = [];
  senderOptions.value = []; assignmentHistory.value = []; emailReceipts.value = []; receiptPreviews.value = {}; receiptErrors.value = {}; replyPreview.value = null; forwardHistory.value=[]; forwardAttempt.value=null;
  lastMessageId.value = 0;
  emailNotice.value = '';
  canonicalTicketId.value = null;
  draftWarnings.value = [];
  draftSources.value = [];
  actionError.value = '';
  showRegenGuidance.value = false;
  regenGuidance.value = '';
  draftPreparationNotice.value = '';
  showForward.value = false;
  forwardProviders.value = [];
  forwardSelectedIds.value = [];
  forwardNote.value = '';
  ticketActions.value = [];
  responsePlan.value = null;
  responsePlanDismissed.value = false;
  responsePlanCollapsed.value = true;
  ticketAttachments.value = [];
  attachmentOpenError.value = "";
  suggestedActionsDismissed.value = false;
  suggestedActionsCollapsed.value = true;
  oneTimePasswords.value = {};
  emit('selection-change', t);
  if (props.syncRoute) {
    const q = { ...route.query, ticketId: String(t.id) };
    router.replace({ query: q }).catch(() => {});
  }
  loadMessages(t.id);
  if (canAnswer.value) loadTicketActions(t.id);
  if (canAnswer.value && isEmailTicket.value) loadResponsePlan(t.id);

}

async function maybeAutoPrepareDraftOnOpen(t) {
  const ticket = t || selected.value;
  if (!ticket?.id || !canAnswer.value) return;
  if (String(ticket.source_channel || '').toLowerCase() !== 'email') return;
  if (!ticketIsAwaitingAnswer(ticket)) return;
  const preparationKey = `${ticket.id}:${lastMessageId.value}`;
  if (autoDraftPreparedIds.value.has(preparationKey)) return;
  if (!canActOnSelected.value || composerMode.value === 'internal') return;
  if (suggestedReply.value && !suggestionIsStale.value) return;
  if (ticket.ai_draft_status === 'suppressed') return;
  if (canonicalTicketId.value && Number(canonicalTicketId.value) !== Number(ticket.id)) return;

  autoDraftPreparedIds.value = new Set([...autoDraftPreparedIds.value, preparationKey]);
  await generateDraft({ automatic: true });
}

function clearSelection({ persist = true } = {}) {
  invalidateComposerRequests({ resetAttachments: true });
  if (persist && selectedId.value) saveDraftForTicket(selectedId.value, draft.value);
  selectedId.value = null;
  selected.value = null;
  draft.value = '';
  messages.value = [];
  ticketActions.value = [];
  responsePlan.value = null;
  responsePlanDismissed.value = false;
  responsePlanCollapsed.value = true;
  ticketAttachments.value = [];
  attachmentOpenError.value = "";
  suggestedActionsDismissed.value = false;
  oneTimePasswords.value = {};
  draft.value = '';
  draftSources.value = [];
  emit('selection-change', null);
  if (props.syncRoute) {
    const q = { ...route.query };
    delete q.ticketId;
    router.replace({ query: q }).catch(() => {});
  }
}

function actionTypeLabel(type) {
  const t = String(type || '').toLowerCase();
  if (t === 'create_school_contact') return 'Create contact';
  if (t === 'create_school_staff_account') return 'Create staff account';
  if (t === 'generate_temp_password') return 'Temp password';
  if (t === 'update_school_contact') return 'Update contact';
  if (t === 'upload_school_packet') return 'Upload school packet';
  return t || 'Action';
}

function dismissSuggestedActions() {
  suggestedActionsDismissed.value = true;
}

async function openTicketAttachment(att) {
  const ticketId=Number(selected.value?.id),actorId=Number(myUserId.value),sourceAgency=Number(selected.value?.agency_id);
  if (!ticketId || !att?.id) return;
  attachmentOpenError.value='';
  const current=()=>Number(selected.value?.id)===ticketId&&Number(myUserId.value)===actorId&&Number(selected.value?.agency_id)===sourceAgency;
  try {
    await openPrivateAttachment(({signal}) => api.get(
      `/support-tickets/${ticketId}/attachments/${att.id}/view`,
      { responseType: 'blob', skipGlobalLoading: true, signal }
    ), att.file_name, {isCurrent:current});
  } catch (e) {
    if(current())attachmentOpenError.value = e.message || 'Failed to open attachment';
  }
}

function writeOwnReply() {
  switchComposerMode('reply');
  draft.value = '';
  draftSnapshotId.value = null;
  draftThreadRevision.value = null;
  if (selectedId.value) autoDraftPreparedIds.value.add(`${selectedId.value}:${lastMessageId.value}`);
  nextTick(() => composerEl.value?.querySelector('textarea')?.focus());
}
async function createClientFromAttachment(attachment) {
  if (packetBusy.value || !selected.value?.school_organization_id) return;
  const ticketId = selected.value.id;
  packetBusy.value = attachment.id; actionError.value = '';
  try {
    let action = ticketActions.value.find(a => a.action_type === 'upload_school_packet' && a.status !== 'rejected' && Number(a.payload?.attachmentId) === Number(attachment.id));
    if (!action) {
      const { data } = await api.post(`/support-tickets/${ticketId}/suggest-actions`, { force: true }, { skipGlobalLoading: true });
      if (selectedId.value !== ticketId) return;
      ticketActions.value = data.actions || [];
      action = ticketActions.value.find(a => a.action_type === 'upload_school_packet' && a.status !== 'rejected' && Number(a.payload?.attachmentId) === Number(attachment.id));
    }
    if (!action) throw new Error('Could not prepare this packet. Check that the ticket has a school and a PDF attachment.');
    if (['proposed', 'failed'].includes(action.status)) {
      const { data } = await api.post(`/support-tickets/${ticketId}/actions/${action.id}/approve`, {}, { skipGlobalLoading: true });
      action = data.action;
      if (selectedId.value !== ticketId) return;
      ticketActions.value = ticketActions.value.map(a => a.id === action.id ? action : a);
    }
    const result = action?.result;
    if (!result?.draftId || !result.organizationSlug) throw new Error('This packet is still being prepared. Try again shortly.');
    if (selectedId.value === ticketId) packetDraft.value = { ...result, id: result.draftId, ticketId };
  } catch (error) { if (selectedId.value === ticketId) actionError.value = error.response?.data?.error?.message || error.message; }
  finally { packetBusy.value = null; }
}
async function onPacketClientCreated(result) {
  const ticketId = packetDraft.value?.ticketId;
  packetDraft.value = null;
  if (selectedId.value === ticketId && result?.clientId) await linkTicketClient({ clientId: result.clientId }, { addToSchool: false });
}

async function loadResponsePlan(ticketId) {
  const id = Number(ticketId || selected.value?.id || 0);
  if (!id || !canAnswer.value) {
    responsePlan.value = null;
    return;
  }
  responsePlanLoading.value = true;
  try {
    const r = await api.get(`/support-tickets/${id}/response-plan`, { skipGlobalLoading: true });
    if (Number(selectedId.value) !== id) return;
    responsePlan.value = r.data?.responsePlan || null;
  } catch (e) {
    if (Number(selectedId.value) !== id) return;
    responsePlan.value = null;
    if (e?.response?.status !== 404 && e?.response?.status !== 409) {
      console.warn('Failed to load response plan', e?.message || e);
    }
  } finally {
    if (Number(selectedId.value) === id) responsePlanLoading.value = false;
  }
}

async function refreshResponsePlan() {
  if (!selected.value?.id) return;
  responsePlanLoading.value = true;
  actionError.value = '';
  try {
    const r = await api.post(`/support-tickets/${selected.value.id}/response-plan/build`, {}, { skipGlobalLoading: true });
    responsePlan.value = r.data?.responsePlan || null;
    responsePlanDismissed.value = false;
  } catch (e) {
    actionError.value = e?.response?.data?.error?.message || e?.message || 'Failed to refresh response plan';
  } finally {
    responsePlanLoading.value = false;
  }
}

async function dismissResponsePlan() {
  if (!selected.value?.id) {
    responsePlanDismissed.value = true;
    return;
  }
  try {
    const r = await api.post(`/support-tickets/${selected.value.id}/response-plan/dismiss`, {}, { skipGlobalLoading: true });
    responsePlan.value = r.data?.responsePlan || null;
  } catch {
    // ignore
  } finally {
    responsePlanDismissed.value = true;
  }
}

async function loadTicketActions(ticketId) {
  const id = Number(ticketId || selected.value?.id || 0);
  if (!id || !canAnswer.value) {
    ticketActions.value = [];
    return;
  }
  ticketActionsLoading.value = true;
  try {
    const r = await api.get(`/support-tickets/${id}/actions`, { skipGlobalLoading: true });
    if (Number(selectedId.value) !== id) return;
    ticketActions.value = Array.isArray(r.data?.actions) ? r.data.actions : [];
  } catch (e) {
    if (Number(selectedId.value) !== id) return;
    // Table may not exist yet on older environments — keep quiet.
    ticketActions.value = [];
    if (e?.response?.status !== 404 && e?.response?.status !== 409) {
      console.warn('Failed to load ticket actions', e?.message || e);
    }
  } finally {
    if (Number(selectedId.value) === id) ticketActionsLoading.value = false;
  }
}

async function rerunSuggestActions() {
  if (!selected.value?.id || !canAnswer.value) return;
  suggestingActions.value = true;
  actionError.value = '';
  try {
    const r = await api.post(`/support-tickets/${selected.value.id}/suggest-actions`, { force: true });
    ticketActions.value = Array.isArray(r.data?.actions) ? r.data.actions : [];
    responsePlan.value = r.data?.responsePlan || responsePlan.value;
  } catch (e) {
    actionError.value = e?.response?.data?.error?.message || e?.message || 'Failed to suggest actions';
  } finally {
    suggestingActions.value = false;
  }
}

async function approveTicketAction(action) {
  if (!selected.value?.id || !action?.id) return;
  actionBusyId.value = action.id;
  actionError.value = '';
  try {
    const r = await api.post(`/support-tickets/${selected.value.id}/actions/${action.id}/approve`);
    const updated = r.data?.action || null;
    if (updated?.id) {
      ticketActions.value = ticketActions.value.map((a) =>
        Number(a.id) === Number(updated.id)
          ? {
              ...a,
              ...updated,
              payload: updated.payload || updated.payload_json || a.payload,
              result: updated.result || updated.result_json || a.result
            }
          : a
      );
    } else {
      await loadTicketActions(selected.value.id);
    }
    const temp = String(r.data?.temporaryPassword || '').trim();
    if (temp) {
      oneTimePasswords.value = { ...oneTimePasswords.value, [action.id]: temp };
    }
    if (r.data?.responsePlan) responsePlan.value = r.data.responsePlan;
  } catch (e) {
    actionError.value = e?.response?.data?.error?.message || e?.message || 'Failed to approve action';
    await loadTicketActions(selected.value.id);
  } finally {
    actionBusyId.value = null;
  }
}

async function rejectTicketAction(action) {
  if (!selected.value?.id || !action?.id) return;
  actionBusyId.value = action.id;
  actionError.value = '';
  try {
    const r = await api.post(`/support-tickets/${selected.value.id}/actions/${action.id}/reject`, {
      reason: 'Rejected from ticket desk'
    });
    const updated = r.data?.action || null;
    if (updated?.id) {
      ticketActions.value = ticketActions.value.map((a) =>
        Number(a.id) === Number(updated.id) ? { ...a, ...updated, status: 'rejected' } : a
      );
    } else {
      await loadTicketActions(selected.value.id);
    }
    if (r.data?.responsePlan) responsePlan.value = r.data.responsePlan;
  } catch (e) {
    actionError.value = e?.response?.data?.error?.message || e?.message || 'Failed to reject action';
  } finally {
    actionBusyId.value = null;
  }
}

async function copyTempPassword(actionId) {
  const text = String(oneTimePasswords.value?.[actionId] || '').trim();
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // ignore
  }
}

function insertTempPasswordIntoDraft(action) {
  const password = String(oneTimePasswords.value?.[action?.id] || '').trim();
  if (!password) return;
  const payload = action?.payload || {};
  const result = action?.result || {};
  const email = payload.email || result.email || '';
  const name = payload.fullName || nameFromEmail(email) || 'your colleague';
  const block = [
    `We've set up school portal access for ${name}.`,
    email ? `Login email: ${email}` : null,
    `Temporary password: ${password}`,
    'This password expires in 7 days — please sign in and change it on first login.',
    'Portal: https://plottwisthq.com/login'
  ]
    .filter(Boolean)
    .join('\n');

  switchComposerMode(isEmailTicket.value ? 'reply' : 'answer');
  const existing = draft.value.trim();
  draft.value = existing ? `${existing}\n\n${block}` : block;

  // Also append into stored AI draft so "Use draft" stays consistent if present.
  if (selected.value) {
    const prior = String(selected.value.ai_draft_response || '').trim();
    selected.value = {
      ...selected.value,
      ai_draft_response: prior ? `${prior}\n\n${block}` : block
    };
  }
}

function nameFromEmail(email) {
  const local = String(email || '').split('@')[0] || '';
  if (!local) return '';
  return local
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

async function sendMessage() {
  if (!selected.value?.id || !draft.value.trim() || sending.value || replyAttachmentBusy.value) return;
  const ticketId = selected.value.id;
  const mode = composerMode.value;
  const body = draft.value.trim();
  const email = isEmailTicket.value && mode !== 'internal';
  if (email && (emailSendBlock.value || !selectedSender.value)) return;
  const storageKey = draftStorageKey(ticketId);
  const fingerprint = JSON.stringify([ticketId, mode, body, senderIdentityId.value, senderMode.value]);
  if (sendAttempt.value?.fingerprint !== fingerprint) {
    sendAttempt.value = { fingerprint, id: globalThis.crypto.randomUUID() };
  }
  saveDraftForTicket(ticketId, draft.value);
  const request = { body, isInternal: mode === 'internal', clientRequestId: sendAttempt.value.id,
    senderIdentityId: senderIdentityId.value, senderMode: senderMode.value,
    draftSnapshotId: draftSnapshotId.value, expectedLastMessageId: lastMessageId.value };
  const sendContext = beginTicketSend(ticketId, mode);
  actionError.value = ''; emailNotice.value = '';
  try {
    if(replyAttachments.value?.hasFile?.() && !(await replyAttachments.value.uploadPending(ticketId))){if(sendContext.current())actionError.value='Your reply is saved. Add the file successfully before sending.';return;}
    if (!sendContext.current()) return;
    const replyResult = await api.post(`/support-tickets/${ticketId}/messages`, request);
    const receipt = replyResult.data?.emailReply;
    const current = sendContext.current();
    const confirmed = !email || receipt?.status === 'sent' || receipt?.sent === true;
    if (current && (receipt?.sent === false || (email && !confirmed))) {
      emailNotice.value = receipt?.status === 'queued' || receipt?.status === 'pending_approval'
        ? 'Your reply is waiting to send. It will show as sent after delivery is confirmed.'
        : receipt?.status === 'sending' ? 'Delivery is still being confirmed. Your reply remains saved.'
        : 'Delivery was not confirmed. Your reply is saved; check the conversation before trying again.';
    }
    if (confirmed && receipt?.sent !== false && !current && Number(selectedId.value) !== Number(ticketId)) {
      try {
        const saved = JSON.parse(sessionStorage.getItem(storageKey) || '{}');
        if (String(saved.modes?.[mode] || '').trim() === body && saved.sendAttempt?.id === request.clientRequestId) {
          saved.modes[mode] = ''; saved.sendAttempt = null; saved.draftSnapshotId = null;
          sessionStorage.setItem(storageKey, JSON.stringify(saved));
        }
      } catch { /* Keep current work intact if storage is unavailable. */ }
    }
    if (confirmed && receipt?.sent !== false && current && composerMode.value === mode && draft.value.trim() === body) {
      draft.value = ''; sendAttempt.value = null; draftSnapshotId.value = null;
      clearDraftForTicket(ticketId);
      if (email) emailNotice.value = 'Reply sent.';
    }
    if (!current) return;
    await loadMessages(ticketId);
    if (!sendContext.current()) return;
    emit('updated', selected.value);
    await loadTickets();
    if (sendContext.current()) await loadMetrics();
  } catch (e) {
    if (sendContext.current()) {
      actionError.value = e?.response?.data?.error?.message || e?.message || 'Send failed. Your reply is saved.';
      if (e?.response?.status === 409) await loadMessages(ticketId);
    }
  } finally { sendContext.finish(); }
}

async function claim() {
  if (!selected.value?.id) return;
  busy.value = true;
  try {
    await api.post(`/support-tickets/${selected.value.id}/claim`, {}, { skipGlobalLoading: true });
    await loadAll();
    await loadMessages(selected.value.id);
    emit('updated', selected.value);
  } catch (e) {
    error.value = e?.response?.data?.error?.message || e?.message || 'Claim failed';
  } finally {
    busy.value = false;
  }
}

async function unclaim() {
  if (!selected.value?.id) return;
  busy.value = true;
  try {
    await api.post(`/support-tickets/${selected.value.id}/unclaim`);
    await loadAll();
    await loadMessages(selected.value.id);
    emit('updated', selected.value);
  } catch (e) {
    error.value = e?.response?.data?.error?.message || e?.message || 'Unclaim failed';
  } finally {
    busy.value = false;
  }
}

async function closeTicket(noReplyNeeded = false) {
  noReplyNeeded = noReplyNeeded === true;
  if (!selected.value?.id) return;
  if (!noReplyNeeded && !window.confirm('Mark this ticket closed?')) return;
  const closedId = selected.value.id;
  const prevOrder = tickets.value.map((t) => t.id);
  const idx = prevOrder.findIndex((id) => Number(id) === Number(closedId));
  busy.value = true;
  try {
    await api.post(`/support-tickets/${closedId}/close`, noReplyNeeded ? { reason: 'no_reply_needed' } : undefined);
    clearDraftForTicket(closedId);
    await loadAll();
    if (props.embedded) {
      await loadMessages(closedId);
      emit('updated', selected.value);
      return;
    }
    emit('updated', selected.value);
    // Prefer the next still-open ticket after this one in the prior queue order.
    for (let i = idx + 1; i < prevOrder.length; i++) {
      const candidate = tickets.value.find(
        (t) => Number(t.id) === Number(prevOrder[i]) && !ticketIsClosed(t)
      );
      if (candidate) {
        selectTicket(candidate);
        return;
      }
    }
    for (let i = 0; i < idx; i++) {
      const candidate = tickets.value.find(
        (t) => Number(t.id) === Number(prevOrder[i]) && !ticketIsClosed(t)
      );
      if (candidate) {
        selectTicket(candidate);
        return;
      }
    }
    clearSelection();
  } catch (e) {
    error.value = e?.response?.data?.error?.message || e?.message || 'Close failed';
  } finally {
    busy.value = false;
  }
}

async function onPriorityChange(ev) {
  const priority = ev?.target?.value;
  if (!selected.value?.id || !priority) return;
  busy.value = true;
  try {
    const r = await api.post(`/support-tickets/${selected.value.id}/priority`, { priority });
    selected.value = { ...selected.value, ...r.data };
    await loadTickets();
  } catch (e) {
    error.value = e?.response?.data?.error?.message || e?.message || 'Priority update failed';
  } finally {
    busy.value = false;
  }
}

async function refreshAssignedTicket(ticket) {
  if (Number(selectedId.value) !== Number(ticket?.id)) return;
  await Promise.all([loadAll(), loadMessages(ticket.id, { quiet: true })]);
  if (Number(selectedId.value) === Number(ticket.id)) emit('updated', selected.value);
}

function insertReplyLibraryText(text) {
  const chunk = String(text || '').trim();
  if (!chunk) return;
  switchComposerMode(isEmailTicket.value ? 'reply' : 'answer');
  const existing = draft.value.trim();
  draft.value = existing ? `${existing}\n\n${chunk}` : chunk;
}

async function generateDraft({ replace = true, guidance = null, automatic = false } = {}) {
  if (!selected.value?.id || generatingDraft.value) return;
  if (!canActOnSelected.value) { actionError.value = `Ticket is claimed by ${assigneeName(selected.value) || 'someone else'}.`; return; }
  const ticketId = selected.value.id;
  const initialText = draft.value;
  const initialMode = composerMode.value;
  const sequence = ++draftGenerationSequence;
  generatingDraft.value = true; actionError.value = ''; draftPreparationNotice.value = '';
  try {
    if (!automatic && !isEmailTicket.value && !selected.value.claimed_by_user_id) {
      await api.post(`/support-tickets/${ticketId}/claim`, {}, { skipGlobalLoading: true });
    }
    const guide = String(guidance ?? '').trim();
    const r = await api.post(`/support-tickets/${ticketId}/generate-response`, guide ? { regenerationGuidance: guide } : {}, { skipGlobalLoading: true });
    if (Number(selectedId.value) !== Number(ticketId) || sequence !== draftGenerationSequence) return;
    const text = String(r.data?.suggestedAnswer || '').trim();
    draftSources.value = r.data?.draftSources || [];
    draftWarnings.value = r.data?.reviewWarnings || [];
    selected.value = { ...selected.value, ai_draft_response: text, ai_draft_status: r.data?.suppressed ? 'suppressed' : 'needs_review', ai_draft_review_state: 'pending', draft_sources: draftSources.value, ai_draft_snapshot_id: r.data?.draftSnapshotId || null, ai_draft_thread_revision: r.data?.lastMessageId ?? null };
    if (!text) {
      draftPreparationNotice.value = 'No suggested reply for this message.';
      return;
    }

    if (!isEmailTicket.value && draft.value === initialText && composerMode.value === initialMode) {
      draftSnapshotId.value = r.data?.draftSnapshotId || null;
      draftThreadRevision.value = r.data?.lastMessageId ?? null;
      setReplyDraft(replace || !initialText.trim() ? text : `${initialText.trim()}\n\n${text}`);
    }
    const found = tickets.value.find((x) => Number(x.id) === Number(ticketId));
    if (found) Object.assign(found, { ai_draft_response: text, ai_draft_review_state: 'pending' });
    showRegenGuidance.value = false;
    if (Number(r.data?.lastMessageId || 0) > lastMessageId.value) {
      await loadMessages(ticketId, { quiet: true });
    }
    if (Number(selectedId.value) === Number(ticketId)) await loadResponsePlan(ticketId);
  } catch (e) {
    if (Number(selectedId.value) === Number(ticketId) && sequence === draftGenerationSequence) {
      const message = e?.response?.data?.error?.message || e?.message || 'Failed to generate draft';
      draftPreparationNotice.value = message;
    }
  } finally { if (sequence === draftGenerationSequence) generatingDraft.value = false; }
}

async function runRegenWithGuidance() {
  const guide = String(regenGuidance.value || '').trim();
  if (!guide) {
    actionError.value = 'Add a short suggestion for how to regenerate the draft.';
    return;
  }
  await generateDraft({ replace: true, guidance: guide });
}

function useAiDraft() {
  if (!canActOnSelected.value || suggestionIsStale.value) return;
  draftSnapshotId.value = selected.value?.ai_draft_snapshot_id || null;
  draftThreadRevision.value = selected.value?.ai_draft_thread_revision ?? null;
  const text = String(selected.value?.ai_draft_response || '').trim();
  if (!text) return;
  setReplyDraft(text);
}

async function copyAiDraft() {
  const text = String(selected.value?.ai_draft_response || '').trim();
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // ignore
  }
}

async function markDraftReview(state, note = '') {
  const ticketId = selected.value?.id;
  if (!ticketId) return;
  reviewingDraft.value = true;
  actionError.value = '';
  try {
    await api.post(`/support-tickets/${ticketId}/review-draft`, { state, note: note || undefined }, { skipGlobalLoading: true });
    if (selectedId.value !== ticketId) return;
    selected.value = { ...selected.value, ai_draft_review_state: state };
    const found = tickets.value.find(ticket => ticket.id === ticketId);
    if (found) found.ai_draft_review_state = state;
  } catch (error) {
    if (selectedId.value === ticketId) actionError.value = error?.response?.data?.error?.message || 'Failed to update draft review';
  } finally {
    if (selectedId.value === ticketId) reviewingDraft.value = false;
  }
}

function rejectAiDraft() {
  const note = window.prompt('Why is this draft being rejected? (helps future AI drafts)');
  if (note === null) return;
  markDraftReview('rejected', String(note).trim());
}

async function loadPendingProposalCount() {
  const agencyId = replyLibraryAgencyId.value;
  if (!agencyId) {
    pendingProposalCount.value = 0;
    return;
  }
  try {
    const r = await api.get('/school-support-reply-library/proposals/count', {
      params: { agencyId },
      skipGlobalLoading: true
    });
    pendingProposalCount.value = Number(r.data?.count || 0);
  } catch {
    pendingProposalCount.value = 0;
  }
}

async function markDraftSent() {
  if (!selected.value?.id) return;
  markingSent.value = true;
  actionError.value = '';
  try {
    await api.post(`/support-tickets/${selected.value.id}/mark-sent`);
    await loadTickets();
    const found = tickets.value.find((x) => x.id === selected.value.id);
    if (found) selected.value = { ...selected.value, ...found };
  } catch (e) {
    actionError.value = e?.response?.data?.error?.message || e?.message || 'Failed to mark sent';
  } finally {
    markingSent.value = false;
  }
}

async function submitOfficialAnswer() {
  if (sending.value || replyAttachmentBusy.value) return;
  if (isEmailTicket.value) return sendMessage();
  if (!selected.value?.id || !draft.value.trim()) return;
  if (!canActOnSelected.value) {
    actionError.value = `Ticket is claimed by ${assigneeName(selected.value) || 'someone else'}.`;
    return;
  }
  const answerTicketId = Number(selected.value.id);
  const answerMode = composerMode.value;
  const originalDraft = draft.value;
  const answerFinal = originalDraft.trim();
  const draftText = String(selected.value?.ai_draft_response || '').trim();
  const promotion = promoteToLibrary.value ? { title: promoteLibraryTitle.value.trim() || undefined } : undefined;
  const request = { answer: answerFinal, status: 'answered',
    aiDraftDecision: draftText ? (draftText === answerFinal ? 'accepted' : 'edited') : null,
    promoteToLibrary: promotion };
  saveDraftForTicket(answerTicketId, originalDraft);
  const sendContext = beginTicketSend(answerTicketId, answerMode);
  const answerCurrent = sendContext.current;
  actionError.value = '';
  try {
    if(replyAttachments.value?.hasFile?.() && !(await replyAttachments.value.uploadPending(answerTicketId))){if(answerCurrent())actionError.value='Your reply is saved. Add the file successfully before sending.';return;}
    if(!answerCurrent())return;
    const replyResult = await api.post(`/support-tickets/${answerTicketId}/answer`, request);
    if(!answerCurrent())return;
    const unchanged = draft.value === originalDraft;
    if (unchanged) {
      draft.value = '';
      clearDraftForTicket(answerTicketId);
      if (promoteToLibrary.value === !!promotion && (!promotion || promoteLibraryTitle.value.trim() === (promotion.title || ''))) {
        promoteToLibrary.value = false;
        promoteLibraryTitle.value = '';
      }
      draftSources.value = [];
    }
    await loadPendingProposalCount();
    if(!answerCurrent())return;
    await loadAll();
    if(!answerCurrent())return;
    await loadMessages(answerTicketId);
    if(!answerCurrent())return;
    await loadResponsePlan(answerTicketId);
    if(!answerCurrent())return;
    if (replyResult.data?.emailReply?.sent === false) actionError.value = replyResult.data.emailReply.reason;
    if (unchanged && !draft.value) composerMode.value = 'reply';
  } catch (e) {
    if(answerCurrent())actionError.value = e?.response?.data?.error?.message || e?.message || 'Failed to submit answer';
  } finally {
    sendContext.finish();
  }
}

async function loadForwardProviders() {
  if (!selected.value?.id) return;
  if (showForward.value) {
    showForward.value = false;
    return;
  }
  forwardProvidersLoading.value = true;
  actionError.value = '';
  try {
    const r = await api.get(`/support-tickets/${selected.value.id}/client-assigned-providers`, {
      skipGlobalLoading: true
    });
    forwardProviders.value = Array.isArray(r.data?.providers) ? r.data.providers : [];
    const requestedId=Number(String(selected.value?.question||'').match(/Requested provider:[^\n]*\(ID (\d+)\)/)?.[1]);
    if(!forwardSelectedIds.value.length&&forwardProviders.value.some(person=>Number(person.id)===requestedId))forwardSelectedIds.value=[requestedId];
    forwardSearch.value='';
    showForward.value = true;
  } catch (e) {
    actionError.value = e?.response?.data?.error?.message || e?.message || 'Failed to load providers';
    forwardProviders.value = [];
  } finally {
    forwardProvidersLoading.value = false;
  }
}

async function submitForward() {
  if (!selected.value?.id || !forwardSelectedIds.value.length) return;
  if (!canActOnSelected.value) {
    actionError.value = `Ticket is claimed by ${assigneeName(selected.value) || 'someone else'}.`;
    return;
  }
  forwarding.value = true;
  actionError.value = '';
  try {
    const fingerprint=JSON.stringify([selected.value.id,forwardSelectedIds.value,forwardNote.value]);
    if(forwardAttempt.value?.fingerprint!==fingerprint)forwardAttempt.value={fingerprint,id:globalThis.crypto.randomUUID()};
    await api.post(`/support-tickets/${selected.value.id}/forward-to-providers`, {
      clientRequestId:forwardAttempt.value.id,
      providerUserIds: forwardSelectedIds.value.map((id) => Number(id)),
      message: forwardNote.value.trim() || undefined
    });
    showForward.value = false;
    forwardSelectedIds.value = [];
    forwardNote.value = '';forwardAttempt.value=null;
    await loadAll();
    if (selected.value?.id) await loadMessages(selected.value.id);
  } catch (e) {
    actionError.value = e?.response?.data?.error?.message || e?.message || 'Failed to forward ticket';
  } finally {
    forwarding.value = false;
  }
}

async function loadAll() {
  await Promise.all([loadMetrics(), loadTickets(), loadAgencyCounts()]);
}

// Live search: debounce so we don't hammer the API on every keystroke.
let searchDebounceTimer = null;
watch(searchInput, () => {
  clearTimeout(searchDebounceTimer);
  searchDebounceTimer = setTimeout(() => loadTickets(), 350);
});

// Sort before the backend limit, so recent tickets outside the current page appear.
watch(ticketSort, () => loadTickets());

watch(
  () => route.query?.ticketId,
  (id) => {
    if (!props.syncRoute) return;
    const n = parseInt(String(id || ''), 10);
    if (!Number.isFinite(n) || n <= 0) return;
    if (selectedId.value === n) return;
    const found = tickets.value.find((t) => t.id === n);
    if (found) selectTicket(found);
    else {
      selectTicket({ id: n, agency_id: Number(agencyIdInput.value) || agencyStore.currentAgency?.id || null });
    }
  }
);

watch([() => props.initialTicketId, () => props.agencyId], ([id, agencyId]) => {
  if (!props.embedded || !Number(id)) return;
  agencyIdInput.value = Number(agencyId) || null;
  if (Number(selectedId.value) !== Number(id)) selectTicket({ id: Number(id), agency_id: agencyIdInput.value });
});

watch(() => [authStore.user?.id, authStore.user?.role, agencyStore.currentAgency?.id], () => {
  // The previous identity's draft was already saved by the input watcher. Do
  // not save it again under the newly selected user's storage namespace.
  clearSelection({ persist: false });
}, { flush: 'sync' });

onMounted(async () => {
  messagePollTimer = setInterval(() => {
    if (props.active && selectedId.value && isEmailTicket.value && !sending.value && !messagesLoading.value && !document.hidden) loadMessages(selectedId.value, { quiet: true });
  }, 30000);
  onResize();
  window.addEventListener('resize', onResize);
  if (props.embedded) {
    agencyIdInput.value = Number(props.agencyId || agencyStore.currentAgency?.id) || null;
    const id = Number(props.initialTicketId);
    if (id > 0) selectTicket({ id, agency_id: agencyIdInput.value });
    return;
  }
  if (!isSchoolStaff.value) {
    try {
      if (!(agencyStore.userAgencies || []).length) {
        await agencyStore.fetchUserAgencies();
      }
    } catch { /* ignore */ }
    // Superadmin needs the full main-tenant catalog for the chip rail.
    if (isSuperAdmin.value && !(agencyStore.agencies || []).length) {
      try { await agencyStore.fetchAgencies(); } catch { /* ignore */ }
    }
  }
  // Prefer current tenant context so tickets match what you're engaging with.
  const currentId = Number(props.agencyId || agencyStore.currentAgency?.id || 0);
  if (currentId > 0 && agencyOptions.value.some((a) => Number(a.id) === currentId)) {
    agencyIdInput.value = currentId;
  } else if (agencyOptions.value.length === 1) {
    agencyIdInput.value = Number(agencyOptions.value[0].id);
  }
  const linkedAgencyId = Number(route.query?.agencyId);
  if (linkedAgencyId > 0 && agencyOptions.value.some(a => Number(a.id) === linkedAgencyId)) {
    agencyIdInput.value = linkedAgencyId;
  }
  if (props.syncRoute && String(route.query?.targetScope || '').toLowerCase() === 'platform') {
    agencyIdInput.value = 'platform';
  }
  const qMine = String(props.syncRoute ? route.query?.mine || '' : '').toLowerCase();
  if (qMine === 'true' || qMine === '1') {
    viewMode.value = 'mine';
  }
  const qStatus = String(props.initialStatus || (props.syncRoute ? route.query?.status : '') || '').toLowerCase();
  if (['open', 'in_progress', 'waiting', 'closed'].includes(qStatus)) {
    displayStatus.value = qStatus;
  }
  await loadAll();
  await loadPendingProposalCount();
  const qid = parseInt(String(props.initialTicketId || (props.syncRoute ? route.query?.ticketId : '') || ''), 10);
  if (Number.isFinite(qid) && qid > 0) {
    const found = tickets.value.find((t) => t.id === qid);
    if (found) selectTicket(found);
    else {
      selectTicket({ id: qid, agency_id: Number(agencyIdInput.value) || agencyStore.currentAgency?.id || null });
    }
  }
});

onUnmounted(() => {
  disposed = true;
  invalidateComposerRequests({ resetAttachments: true });
  if (selectedId.value) saveDraftForTicket(selectedId.value, draft.value);
  clearInterval(messagePollTimer);
  clearTimeout(searchDebounceTimer);
  window.removeEventListener('resize', onResize);
});

defineExpose({ loadAll, clearSelection });
</script>

<style scoped>
.ticket-email-receipts { margin: 16px 0; padding: 12px; border: 1px solid #dbe5ee; border-radius: 10px; }
.ticket-email-receipt { padding: 8px 0; }
.ticket-email-receipt summary { cursor: pointer; font-weight: 600; }
.sent-email-preview { padding: 12px; background: white; border: 1px solid #ddd; overflow-wrap: anywhere; }
.sent-email-preview :deep(img) { max-width: 100%; }
.ticket-assignment-history { font-size: 12px; }
.ticket-desk.ticket-desk--embedded { height: 100%; min-height: 0; max-height: none; gap: 0; }
.ticket-desk--embedded .desk-body { grid-template-columns: 1fr; border: 0; border-radius: 0; }
.ticket-desk--embedded .detail-pane { width: 100%; }

.email-sender-controls { display: flex; flex-wrap: wrap; gap: 12px; padding: 10px 0; }
.email-sender-controls label { display: grid; gap: 4px; font-size: 12px; }
.email-sender-controls select { padding: 7px; border: 1px solid var(--border, #ddd); border-radius: 6px; background: var(--bg-card, white); color: inherit; }
.email-sender-controls p { flex-basis: 100%; margin: 0; font-size: 12px; }
.email-envelope { display: flex; flex-wrap: wrap; gap: 5px; font-size: 11px; color: var(--text-secondary, #555); margin-bottom: 8px; }
.email-envelope strong { margin-left: auto; }
.email-delivery-notice { padding: 8px 10px; background: var(--bg-secondary, #eef4f1); border-radius: 6px; font-size: 13px; }

.website-ticket-brand{display:flex;align-items:center;gap:8px;font-size:13px;padding:5px 8px}.website-ticket-brand img{width:36px;height:30px;object-fit:contain;background:white;border-radius:4px}

.ticket-desk {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  height: calc(100dvh - 120px);
  max-height: calc(100dvh - 80px);
  color: var(--text-primary, #1a3d2b);
}
.ticket-desk.compact {
  height: 100%;
  min-height: 420px;
  max-height: none;
}
.ticket-desk--focus {
  height: calc(100dvh - 48px);
  max-height: none;
  gap: 0;
}
.ticket-desk--focus .desk-body {
  grid-template-columns: 1fr;
  border-radius: 12px;
  flex: 1;
  min-height: 0;
}
.desk-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  flex-shrink: 0;
}
.desk-title { margin: 0; font-size: 1.5rem; font-weight: 800; }
.desk-sub { margin: 4px 0 0; color: var(--text-secondary, #64748b); font-size: 14px; }
.tenant-rail-wrap {
  display: flex;
  flex-wrap: nowrap;
  gap: 10px;
  align-items: flex-start;
  min-width: 0;
  overflow-x: auto;
  flex-shrink: 0;
}
.tenant-rail-wrap :deep(.tcs) {
  flex: 1;
  min-width: 0;
}
.platform-chip {
  flex: 0 0 auto;
  width: 104px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 8px 6px 7px;
  border: 2px solid #7c3aed;
  border-radius: 14px;
  background: linear-gradient(160deg, rgba(124, 58, 237, 0.08), #fff);
  cursor: pointer;
  font: inherit;
}
.platform-chip.active {
  box-shadow: 0 0 0 2px rgba(124, 58, 237, 0.28);
  background: linear-gradient(160deg, rgba(124, 58, 237, 0.16), #fff);
}
.platform-chip-mark {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  background: linear-gradient(135deg, #7c3aed, #2563eb);
  color: #fff;
  font-size: 12px;
  font-weight: 800;
}
.platform-chip-name {
  font-size: 11px;
  font-weight: 700;
  text-align: center;
  min-height: 2.4em;
  color: #0f172a;
}
.platform-chip-counts {
  display: flex;
  gap: 4px;
}
.platform-chip-counts .tcs-count,
.platform-compose .tcs-count {
  min-width: 1.5rem;
  padding: 1px 5px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 800;
  text-align: center;
}
.platform-chip-counts .open { background: rgba(37, 99, 235, 0.12); color: #1d4ed8; }
.platform-chip-counts .mine { background: rgba(16, 185, 129, 0.14); color: #047857; }
.platform-ask-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.platform-ask-hint { margin: 0; font-size: 12px; }
.platform-compose {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 12px;
  background: #fff;
}
.platform-compose textarea {
  width: 100%;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 10px;
  padding: 8px 10px;
  font: inherit;
  resize: vertical;
  box-sizing: border-box;
}
.platform-compose-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  flex-shrink: 0;
}
.metric-card {
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 12px;
  background: #fff;
  padding: 12px 14px;
  text-align: left;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.metric-card.active {
  border-color: var(--primary, #2d6a4f);
  background: rgba(45, 106, 79, 0.06);
}
.metric-label { font-size: 12px; font-weight: 700; color: var(--text-secondary, #64748b); }
.metric-value { font-size: 1.4rem; font-weight: 800; }
.desk-body {
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: grid;
  grid-template-columns: 1fr;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 12px;
  overflow-x: auto;
  overflow-y: hidden;
  background: #fff;
}
.ticket-desk.compact .desk-body {
  grid-template-columns: minmax(220px, 42%) 1fr;
}
.list-pane {
  border-right: 1px solid var(--border, #e2e8f0);
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: #fafbfa;
}
.list-toolbar { padding: 10px; display: flex; flex-direction: column; gap: 8px; }
.search {
  width: 100%;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--border, #e2e8f0);
}
.filters { display: flex; flex-wrap: wrap; gap: 6px; }
.filters select {
  flex: 1;
  min-width: 90px;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid var(--border, #e2e8f0);
  font-size: 12px;
}
.filters .btn.is-active {
  border-color: var(--primary, #2d6a4f);
  background: rgba(45, 106, 79, 0.12);
  color: var(--primary, #1a3d2b);
  font-weight: 700;
}
.desk-header-actions .btn.is-active {
  border-color: var(--primary, #2d6a4f);
  background: rgba(45, 106, 79, 0.12);
  color: var(--primary, #1a3d2b);
  font-weight: 700;
}
.ticket-list {
  list-style: none;
  margin: 0;
  padding: 0;
  overflow: auto;
  flex: 1;
}
.ticket-row {
  padding: 12px 14px;
  border-bottom: 1px solid var(--border, #e2e8f0);
  cursor: pointer;
  background: #fff;
}
.ticket-row:hover { background: #f8faf8; }
.ticket-row.active {
  background: rgba(45, 106, 79, 0.08);
  border-left: 3px solid var(--primary, #2d6a4f);
}
.ticket-row--billing {
  border-left: 3px solid #65a30d;
}
.row-top { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin-bottom: 4px; }
.ticket-id { font-size: 11px; font-weight: 800; color: var(--text-secondary, #64748b); }
.subject { font-weight: 700; font-size: 14px; }
.preview { font-size: 12px; color: var(--text-secondary, #64748b); margin-top: 2px; }
.row-meta { font-size: 11px; color: var(--text-secondary, #64748b); margin-top: 6px; display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
.creator-chip {
  display: inline-block;
  font-size: 10px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #3730a3;
  background: #e0e7ff;
  border-radius: 999px;
  padding: 1px 7px;
}
.topic-chip {
  display: inline-block;
  font-size: 10px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  border-radius: 999px;
  padding: 1px 7px;
  background: #e2e8f0;
  color: #334155;
}
.topic-billing { background: #ecfccb; color: #3f6212; }
.topic-credentialing { background: #e0f2fe; color: #075985; }
.topic-payroll { background: #ffedd5; color: #9a3412; }
.topic-general { background: #f1f5f9; color: #475569; }
.topic-product-help { background: #dcfce7; color: #166534; }
.updated { margin-left: auto; }
.assignee { font-size: 11px; margin-top: 4px; font-weight: 600; }
.prio {
  font-size: 10px;
  font-weight: 800;
  text-transform: uppercase;
  padding: 2px 6px;
  border-radius: 999px;
}
.prio-high { background: #fee2e2; color: #b91c1c; }
.prio-medium { background: #fef3c7; color: #b45309; }
.prio-low { background: #dcfce7; color: #166534; }
.status-pill {
  font-size: 10px;
  font-weight: 800;
  padding: 2px 8px;
  border-radius: 999px;
  background: #e2e8f0;
  text-transform: capitalize;
}
.st-open { background: #dbeafe; color: #1d4ed8; }
.st-in_progress { background: #e0e7ff; color: #3730a3; }
.st-waiting, .st-answered { background: #ffedd5; color: #c2410c; }
.st-closed { background: #e2e8f0; color: #475569; }
.detail-pane { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
.empty-detail {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-secondary, #64748b);
  padding: 24px;
}
.detail-header {
  display: flex;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border, #e2e8f0);
  align-items: flex-start;
  flex-wrap: wrap;
  flex: 0 0 auto;
  background: #fff;
  position: sticky;
  top: 0;
  z-index: 3;
}
.btn-exit-ticket {
  flex: 0 0 auto;
  width: 36px;
  height: 36px;
  border-radius: 10px;
  border: 1px solid var(--border, #e2e8f0);
  background: #fff;
  color: var(--text-primary, #1a3d2b);
  font-size: 1.5rem;
  line-height: 1;
  cursor: pointer;
  display: grid;
  place-items: center;
  padding: 0;
}
.btn-exit-ticket:hover {
  background: #f1f5f9;
  border-color: #cbd5e1;
}
.detail-title-block { flex: 1; min-width: 180px; }
.detail-id { font-size: 12px; font-weight: 700; color: var(--text-secondary, #64748b); }
.detail-subject { margin: 2px 0 4px; font-size: 1.15rem; }
.breadcrumb { font-size: 12px; color: var(--text-secondary, #64748b); }
.badge-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.claimed-chip {
  font-size: 11px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(45, 106, 79, 0.12);
}
.detail-actions { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; max-width: 100%; }
.detail-main {
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, min(260px, 32%));
}
.ticket-desk.compact .detail-main { grid-template-columns: 1fr; }
.conversation-col {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  overflow-x: hidden;
  border-right: 1px solid var(--border, #e2e8f0);
}
.ticket-desk.compact .conversation-col { border-right: none; }
.conversation-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 0;
  -webkit-overflow-scrolling: touch;
  user-select: text;
}
.tab-row {
  display: flex;
  gap: 4px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border, #e2e8f0);
  align-items: center;
  flex-wrap: wrap;
}
.suggest-tab-btn { margin-left: auto; }
.attach-chip {
  font-size: 11px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  background: #e0f2fe;
  color: #0369a1;
}
.thread {
  flex: 0 0 auto;
  min-height: 120px;
  overflow: visible;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.thread-attachments {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  padding: 8px 0;
}
.thread-attachments-label {
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  color: var(--text-secondary, #64748b);
  width: 100%;
}
.attachment-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid #90caf9;
  background: #fff;
  border-radius: 8px;
  padding: 6px 10px;
  cursor: pointer;
  font: inherit;
  max-width: 100%;
}
.attachment-chip:hover { background: #e3f2fd; }
.attachment-icon {
  font-size: 10px;
  font-weight: 800;
  color: #b91c1c;
  background: #fee2e2;
  border-radius: 4px;
  padding: 1px 5px;
}
.attachment-name {
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 240px;
}
.tab {
  border: none;
  background: transparent;
  padding: 6px 10px;
  font-weight: 700;
  font-size: 13px;
  color: var(--text-secondary, #64748b);
  border-radius: 8px;
  cursor: pointer;
}
.tab.active { background: rgba(45, 106, 79, 0.1); color: var(--primary, #2d6a4f); }
.tab:disabled { opacity: 0.45; cursor: not-allowed; }
.bubble {
  max-width: 85%;
  padding: 10px 12px;
  border-radius: 12px;
  background: #e8f1ff;
  align-self: flex-start;
}
.bubble.mine { background: #eef2f7; align-self: flex-end; }
.bubble.internal {
  background: #e8f5e9;
  border: 1px dashed #81c784;
  align-self: stretch;
  max-width: 100%;
}
.internal-label {
  font-size: 10px;
  font-weight: 800;
  text-transform: uppercase;
  color: #2e7d32;
  margin-bottom: 4px;
}
.bubble-meta {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  margin-bottom: 4px;
  color: var(--text-secondary, #64748b);
}
.bubble-body { white-space: pre-wrap; font-size: 14px; line-height: 1.4; }
.composer {
  border-top: 1px solid var(--border, #e2e8f0);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 0 0 auto;
  background: #fff;
  position: sticky;
  bottom: 0;
  z-index: 2;
}
.composer-tabs { display: flex; gap: 6px; }
.composer-tab {
  border: 1px solid var(--border, #e2e8f0);
  background: #fff;
  border-radius: 8px;
  padding: 4px 10px;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}
.composer-tab.active {
  border-color: var(--primary, #2d6a4f);
  background: rgba(45, 106, 79, 0.08);
}
.composer textarea {
  width: 100%;
  border-radius: 8px;
  border: 1px solid var(--border, #e2e8f0);
  padding: 8px 10px;
  resize: vertical;
  font: inherit;
}
.composer-actions {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
}
.library-sources {
  font-size: 12px;
  margin-top: 6px;
}
.draft-sources {
  font-size: 12px;
  margin-top: 8px;
  padding: 8px 10px;
  background: var(--surface-muted, #f8fafc);
  border-radius: 8px;
  border: 1px solid var(--border, #e2e8f0);
}
.composer-draft-sources {
  margin-top: 0;
  margin-bottom: 8px;
}
.draft-sources-label {
  font-weight: 600;
  margin-bottom: 4px;
}
.draft-sources-list {
  margin: 0;
  padding-left: 18px;
}
.draft-sources-list li {
  margin: 2px 0;
}
.draft-source-type {
  display: inline-block;
  min-width: 72px;
  font-weight: 600;
  color: var(--text-muted, #64748b);
}
.response-plan-banner {
  margin: 12px 0;
  padding: 10px 12px;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 10px;
  background: linear-gradient(180deg, #f8fbff 0%, #ffffff 100%);
}
.response-plan-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.response-plan-steps {
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
}
.response-plan-step {
  padding: 8px 0;
  border-top: 1px solid var(--border, #e2e8f0);
}
.response-plan-step:first-child {
  border-top: none;
}
.response-plan-step-main {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.response-plan-step-num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 999px;
  background: #e2e8f0;
  font-size: 12px;
  font-weight: 700;
  flex-shrink: 0;
}
.response-plan-step-title {
  font-size: 13px;
  font-weight: 600;
}
.response-plan-step-detail {
  font-size: 12px;
  margin-top: 2px;
}
.response-plan-step-status {
  margin-left: auto;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--text-muted, #64748b);
}
.response-plan-step.step-done .response-plan-step-num {
  background: #dcfce7;
  color: #166534;
}
.response-plan-step.step-ready .response-plan-step-num {
  background: #dbeafe;
  color: #1d4ed8;
}
.response-plan-step.step-blocked .response-plan-step-num,
.response-plan-step.step-failed .response-plan-step-num {
  background: #fee2e2;
  color: #b91c1c;
}
.response-plan-step.step-needs_approval .response-plan-step-num {
  background: #fef3c7;
  color: #b45309;
}
.response-plan-step-actions {
  display: flex;
  gap: 8px;
  margin-top: 6px;
  margin-left: 32px;
}
.response-plan-step-actions.match-candidates {
  flex-direction: column;
  gap: 8px;
  align-items: stretch;
}
.match-manual {
  flex-direction: column;
  gap: 8px;
  align-items: stretch;
}
.match-manual-label {
  font-size: 12px;
  font-weight: 600;
  color: #334155;
}
.match-manual-row {
  display: flex;
  gap: 8px;
  align-items: center;
}
.match-manual-input {
  flex: 1;
  min-width: 140px;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  padding: 5px 8px;
  font-size: 12px;
}
.match-candidate-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  padding: 8px 10px;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
}
.match-candidate-info {
  font-size: 12px;
  line-height: 1.35;
  flex: 1;
  min-width: 140px;
}
.match-prior { color: #b45309; }
.match-at-school { color: #166534; }
.match-candidate-btns {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.promote-library-check {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  margin-top: 8px;
}
.promote-library-title {
  width: 100%;
  margin-top: 6px;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 8px;
  padding: 6px 8px;
  font: inherit;
}
.reply-lib-badge {
  display: inline-flex;
  min-width: 18px;
  justify-content: center;
  margin-left: 6px;
  padding: 0 6px;
  border-radius: 999px;
  background: #f97316;
  color: #fff;
  font-size: 11px;
  font-weight: 700;
}
.ai-draft-banner {
  margin: 0 12px;
  padding: 12px 14px;
  border: 1px dashed #81c784;
  border-radius: 10px;
  background: #e8f5e9;
  max-width: 100%;
  box-sizing: border-box;
  overflow-wrap: anywhere;
  word-break: break-word;
}
.ai-draft-head { font-size: 13px; margin-bottom: 8px; }
.ai-draft-body {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
  font-size: 14px;
  line-height: 1.5;
  max-height: min(48vh, 420px);
  overflow: auto;
  margin-bottom: 10px;
  user-select: text;
  padding: 12px 14px;
  background: #fff;
  border: 1px solid #c8e6c9;
  border-radius: 8px;
  min-height: 120px;
  max-width: 100%;
  box-sizing: border-box;
}
.ai-draft-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.regen-guidance-box {
  margin-top: 10px;
  padding: 10px 12px;
  border: 1px solid #a5d6a7;
  border-radius: 8px;
  background: #f1f8f2;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.regen-guidance-label {
  font-size: 12px;
  font-weight: 700;
  color: #1b5e20;
}
.regen-guidance-input {
  width: 100%;
  border-radius: 8px;
  border: 1px solid #c8e6c9;
  padding: 8px 10px;
  font: inherit;
  resize: vertical;
  box-sizing: border-box;
  min-height: 72px;
}
.regen-guidance-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.composer-textarea {
  width: 100%;
  max-width: 100%;
  border-radius: 8px;
  border: 1px solid var(--border, #e2e8f0);
  padding: 10px 12px;
  resize: vertical;
  font: inherit;
  line-height: 1.45;
  min-height: 140px;
  box-sizing: border-box;
  overflow-wrap: anywhere;
  word-break: break-word;
}
.suggested-actions-banner {
  margin: 0 12px 8px;
  padding: 6px 10px;
  border: 1px solid #90caf9;
  border-radius: 8px;
  background: #e3f2fd;
  flex: 0 0 auto;
  max-height: none;
  overflow: visible;
}
.suggested-actions-banner.collapsed {
  max-height: none;
  overflow: visible;
}
.suggested-actions-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  margin-bottom: 0;
}
.suggested-actions-banner:not(.collapsed) .suggested-actions-head {
  margin-bottom: 6px;
  position: sticky;
  top: 0;
  background: #e3f2fd;
  z-index: 1;
}
.btn-ghost {
  border: none;
  background: transparent;
  font-size: 16px;
  line-height: 1;
  padding: 0 6px;
  cursor: pointer;
  color: var(--text-secondary, #64748b);
}
.suggested-actions-head .btn { margin-left: 0; }
.suggested-actions-head .btn-ghost { margin-left: auto; }
.suggested-action-row {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  justify-content: space-between;
  padding: 8px 0;
  border-top: 1px solid rgba(25, 118, 210, 0.15);
}
.suggested-action-row:first-of-type { border-top: none; }
.suggested-action-main { flex: 1; min-width: 0; }
.suggested-action-title {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.35;
}
.suggested-action-meta {
  font-size: 11px;
  margin-top: 2px;
}
.suggested-action-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  flex-shrink: 0;
}
.temp-password-box {
  margin-top: 8px;
  padding: 8px;
  border-radius: 8px;
  background: #fff8e1;
  border: 1px solid #ffe082;
}
.temp-password-label {
  font-size: 11px;
  font-weight: 600;
  margin-bottom: 4px;
}
.temp-password-value {
  display: inline-block;
  font-size: 13px;
  padding: 2px 6px;
  background: #fff;
  border-radius: 4px;
  margin-bottom: 6px;
}
.pad-sm { padding: 4px 0; }

.forward-block { border-top: 1px solid var(--border, #e2e8f0); padding-top: 10px; }
.forward-list { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; }
.forward-pill {
  display: flex;
  gap: 6px;
  align-items: center;
  font-size: 12px;
}
.forward-note {
  width: 100%;
  border-radius: 8px;
  border: 1px solid var(--border, #e2e8f0);
  padding: 6px 8px;
  font: inherit;
  resize: vertical;
}
.meta-sidebar {
  padding: 12px;
  overflow: auto;
  background: #fafbfa;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.meta-block label {
  display: block;
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  color: var(--text-secondary, #64748b);
  margin-bottom: 4px;
}
.meta-block select {
  width: 100%;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid var(--border, #e2e8f0);
}
.pad { padding: 14px; }
.error { color: #b91c1c; }
.muted { color: var(--text-secondary, #64748b); }

@media (max-width: 1100px) {
  .desk-body { grid-template-columns: minmax(0, minmax(220px, 42%)) minmax(0, 1fr); }
  .detail-main { grid-template-columns: minmax(0, 1fr); }
  .meta-sidebar { display: none; }
  .conversation-col { border-right: none; }
}
@media (max-width: 899px) {
  .metrics { grid-template-columns: repeat(2, 1fr); }
  .desk-body { grid-template-columns: 1fr; }
  .list-pane.hide-mobile,
  .detail-pane.hide-mobile { display: none; }
  .detail-main { grid-template-columns: 1fr; }
  .meta-sidebar { display: none; }
  .conversation-col { border-right: none; }
}

/* On a phone, a wrapped header and full reply editor cannot share a fixed-height
   pane without collapsing the received conversation. Let the focused ticket
   scroll as one page; the desktop split pane keeps its existing behavior. */
@media (max-width: 640px) {
  .ticket-desk--focus { height: auto; min-height: calc(100dvh - 48px); }
  .ticket-desk.ticket-desk--embedded { height: auto; }
  .ticket-desk--focus .desk-body, .ticket-desk--embedded .desk-body { flex: 0 0 auto; overflow: visible; }
  .ticket-desk--focus .detail-main, .ticket-desk--embedded .detail-main { flex: 0 0 auto; display: block; }
  .ticket-desk--focus .conversation-col, .ticket-desk--embedded .conversation-col { overflow: visible; }
  .ticket-desk--focus .conversation-scroll, .ticket-desk--embedded .conversation-scroll { flex: 0 0 auto; overflow: visible; }
  .ticket-desk--focus .detail-header,
  .ticket-desk--focus .composer,
  .ticket-desk--embedded .detail-header,
  .ticket-desk--embedded .composer { position: static; }
}

/* Follow the selected platform appearance. */
.ticket-desk--platform {




  color: var(--text-primary);
}
.ticket-desk--platform .desk-title,
.ticket-desk--platform .detail-subject,
.ticket-desk--platform .subject {
  color: var(--text-primary);
}
.ticket-desk--platform .desk-sub,
.ticket-desk--platform .muted,
.ticket-desk--platform .preview,
.ticket-desk--platform .row-meta,
.ticket-desk--platform .breadcrumb {
  color: var(--text-secondary);
}
.ticket-desk--platform .metric-card,
.ticket-desk--platform .search,
.ticket-desk--platform .filters select,
.ticket-desk--platform .list-pane,
.ticket-desk--platform .detail-pane,
.ticket-desk--platform .meta-sidebar,
.ticket-desk--platform .composer textarea,
.ticket-desk--platform :deep(.assignment-options select) {
  background: var(--bg-card);
  border-color: var(--border);
  color: var(--text-primary);
}
.ticket-desk--platform .metric-card.active {
  border-color: var(--primary);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--primary) 15%, var(--bg-card));
}
.ticket-desk--platform .ticket-row {
  background: var(--bg-card);
  border-color: var(--border);
  color: var(--text-primary);
}
.ticket-desk--platform .ticket-row:hover {
  background: var(--bg-alt);
}
.ticket-desk--platform .ticket-row.active {
  background: color-mix(in srgb, var(--primary) 15%, var(--bg-card));
  border-left-color: var(--primary);
}
.ticket-desk--platform .ticket-id {
  color: var(--text-secondary);
}
.ticket-desk--platform .desk-body {
  border-color: var(--border);
  background: var(--bg-card);
}
.ticket-desk--platform .list-toolbar,
.ticket-desk--platform .detail-header,
.ticket-desk--platform .composer {
  border-color: var(--border);
  background: var(--bg-alt);
}
.ticket-desk--platform .btn-exit-ticket {
  background: var(--bg-card);
  border-color: var(--border);
  color: var(--text-primary);
}
.ticket-desk--platform .btn-exit-ticket:hover {
  background: var(--bg-alt);
}
.ticket-desk--platform .platform-chip {
  background: var(--bg-card);
  border-color: color-mix(in srgb, var(--primary) 15%, var(--bg-card));
  color: var(--text-primary);
}
.ticket-desk--platform .platform-chip.active {
  background: color-mix(in srgb, var(--primary) 15%, var(--bg-card));
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--primary) 15%, var(--bg-card));
}
.ticket-desk--platform .platform-chip-mark {
  background: var(--primary);
  color: #fff;
}
.ticket-desk--platform .platform-chip-name {
  color: var(--text-primary);
}
.ticket-desk--platform .platform-chip-counts .open {
  background: rgba(56, 189, 248, 0.16);
  color: var(--text-primary);
}
.ticket-desk--platform .platform-chip-counts .mine {
  background: rgba(52, 211, 153, 0.16);
  color: var(--text-primary);
}
.ticket-desk--platform .btn-secondary {
  background: var(--bg-alt);
  border-color: var(--border);
  color: var(--text-primary);
}
.ticket-desk--platform .btn-primary {
  background: var(--primary);
  border-color: var(--primary);
}
.ticket-desk--platform .error {
  color: var(--danger, #c92a35);
}
.ticket-desk--platform .msg-bubble,
.ticket-desk--platform .thread .bubble {
  background: var(--bg-alt);
  color: var(--text-primary);
}

/* Email details tab */
.email-details-panel {
  padding: 12px 16px;
  overflow: auto;
  flex: 1;
  min-height: 0;
}
.detail-section {
  background: #f8faf9;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 10px;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.detail-section.mt-12 { margin-top: 12px; }
.detail-row {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  font-size: 13px;
  line-height: 1.4;
}
.detail-label {
  flex: 0 0 90px;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  color: var(--text-secondary, #64748b);
  padding-top: 1px;
}
.detail-value {
  flex: 1;
  color: var(--text-primary, #1a3d2b);
  word-break: break-word;
}
.meta-email-from {
  font-size: 12px;
  word-break: break-all;
  color: var(--text-primary, #1a3d2b);
}

/* The thread and response workspace each keep their own scroll position. */
.queue-scope{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:6px 0;font-size:13px}
.row-context{display:flex;gap:12px;color:var(--text-secondary,#64748b);font-size:11px;margin-top:4px}
.ticket-row{padding:10px 14px;border-left:3px solid var(--conversa-blue,#0047b3);cursor:pointer}
.ticket-row:focus-visible{outline:2px solid var(--primary,#0047b3);outline-offset:-3px}
.ticket-row .subject{font-size:14px}.ticket-row .preview{line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.detail-header{padding:10px 12px;gap:10px;flex-wrap:wrap}.detail-subject{font-size:18px}.detail-title-block{flex:1;min-width:200px}
.btn-exit-ticket{position:static;align-self:flex-start;width:auto;height:auto;flex-shrink:0;padding:6px 10px;font-size:12px;white-space:nowrap}
.badge-row{margin-top:5px}.detail-main{grid-template-columns:minmax(0,1.12fr) minmax(340px,1fr)}
.reply-col{display:flex;flex-direction:column;min-height:0;min-width:0;overflow:auto;background:var(--bg-secondary,#f7f9fc)}
.reply-col .composer{flex:1;position:static;padding:10px;border:0;background:var(--bg-card,#fff)}
.reply-col .response-plan-banner,.reply-col .suggested-actions-banner{margin:8px 10px 0;padding:8px;font-size:12px;flex-shrink:0}
.reply-col .response-plan-head,.reply-col .suggested-actions-head{gap:5px}.reply-col .response-plan-steps{padding-left:0}
.reply-suggestion {
  display: grid;
  gap: 8px;
  margin-bottom: 12px;
  padding: 12px;
  border: 1px solid var(--border, #dbe4ef);
  border-radius: 10px;
  background: var(--bg-secondary, #f5f8fc);
}
.reply-suggestion h3, .reply-suggestion p { margin: 0; }
.reply-suggestion h3 { font-size: .95rem; }
.reply-suggestion-text { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 220px; overflow: auto; }
.draft-choice { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.composer-send-bar {
  position: sticky;
  bottom: 0;
  display: flex;
  justify-content: flex-end;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
  padding: 8px 0;
  border-top: 1px solid var(--border, #dbe4ef);
  background: var(--bg-card, #fff);
}
.composer-send-bar p { flex: 1 1 200px; margin: 0; font-size: .85rem; }
.composer-tabs{margin-bottom:8px}.composer-actions{gap:6px;flex-wrap:wrap}.composer-actions .btn{font-size:12px;padding:6px 9px}
.reply-col .composer-textarea{min-height:180px;max-height:45dvh;resize:vertical;font-size:14px}
.reply-col .email-sender-controls{padding:6px;gap:6px;font-size:12px}.reply-col .email-sender-controls p{margin:3px 0}
.ticket-management{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;padding:10px}.ticket-management .meta-block{margin:0;font-size:12px}
.thread{padding:10px;gap:8px}.bubble{padding:10px 12px;max-width:100%}.bubble-body{font-size:14px;line-height:1.5}.bubble-meta,.email-envelope{font-size:11px}
.email-dialog-header{display:flex;gap:8px;align-items:center;justify-content:space-between}.email-dialog-header h3{font-size:14px;margin:0}
.ticket-desk.compact .detail-main{grid-template-columns:1fr}.ticket-desk.compact .reply-col{overflow:visible}
@media(max-width:899px){.detail-main{grid-template-columns:1fr}.reply-col{overflow:visible}.conversation-col{min-height:220px;max-height:55dvh}.ticket-management{grid-template-columns:1fr}.detail-actions{width:100%}}
@media(max-width:640px){.ticket-desk--focus .conversation-col,.ticket-desk--embedded .conversation-col{max-height:none}.reply-col .composer-textarea{min-height:150px}.detail-header{gap:6px}}


@media(min-width:1000px){.ticket-desk:not(.compact):not(.ticket-desk--focus):not(.ticket-desk--embedded) .ticket-row{display:grid;grid-template-columns:140px minmax(0,1.8fr) minmax(0,1fr) 170px;gap:3px 14px;align-items:center}.ticket-desk:not(.compact):not(.ticket-desk--focus):not(.ticket-desk--embedded) .row-top{grid-column:1;grid-row:1/3;margin:0}.ticket-desk:not(.compact):not(.ticket-desk--focus):not(.ticket-desk--embedded) .subject{grid-column:2;grid-row:1}.ticket-desk:not(.compact):not(.ticket-desk--focus):not(.ticket-desk--embedded) .preview{grid-column:2;grid-row:2}.ticket-desk:not(.compact):not(.ticket-desk--focus):not(.ticket-desk--embedded) .row-context{grid-column:3;grid-row:1/3;flex-direction:column;gap:3px}.ticket-desk:not(.compact):not(.ticket-desk--focus):not(.ticket-desk--embedded) .row-meta{grid-column:4;grid-row:1/3;margin:0}.ticket-desk:not(.compact):not(.ticket-desk--focus):not(.ticket-desk--embedded) .assignee{display:none}.ticket-desk:not(.compact):not(.ticket-desk--focus):not(.ticket-desk--embedded) .website-ticket-brand{grid-column:2;grid-row:auto}}
</style>
