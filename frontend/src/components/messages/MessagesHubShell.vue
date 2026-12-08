<template>
  <Teleport to="body" :disabled="!readerFullscreen">
  <div
    class="msg-hub conversa-surface"
    :role="readerFullscreen ? 'dialog' : undefined"
    :aria-modal="readerFullscreen || undefined"
    aria-label="Messages"
    :class="{
      'msg-hub--drawer': isDrawerLayout,
      'reader-fullscreen': readerFullscreen,
      'list-fullscreen': readerFullscreen && !hasOpenReader,
      'folders-collapsed': foldersCollapsed,
      'msg-hub--mobile-thread': mobileShowThread && (!!selected || !!selectedConversation || !!conversationPreview),
      'person-focus': personFocus,
      'chat-like': personFocus && isChatLikeMethod
    }"
  >
    <header class="msg-hub-head">
      <div class="msg-hub-head-main">
        <button
          type="button"
          class="msg-hub-rail-toggle"
          :aria-expanded="railOpen"
          @click="railOpen = !railOpen"
        >
          Menu
        </button>
        <div>
          <ConversaBrand heading="h2" compact />
          <p class="msg-hub-sub">{{ hubSubtitle }}</p>
        </div>
      </div>
      <div class="msg-hub-head-actions">
        <button type="button" class="btn btn-secondary" :disabled="refreshing" @click="refreshMail">{{ refreshing ? 'Refreshing…' : '↻ Refresh' }}</button>
        <button
          type="button"
          class="btn btn-secondary btn-xs"
          v-if="!isTicketQueue && !selectedReviewCategory && ['all','internal','group','channel'].includes(inboxChannel)"
          @click="openTeamChat('channels')"
        >
          # Channels
        </button>
        <button v-if="!isTicketQueue && !selectedReviewCategory && ['all','internal','group','channel'].includes(inboxChannel)" type="button" class="btn btn-secondary" @click="openGroupPicker">Group chat</button>
        <button v-if="!isTicketQueue && !selectedReviewCategory" type="button" class="btn btn-primary" @click="openNewConversation()" :disabled="channelNeedsActivation" :title="channelActivationMessage || newMessageLabel">
          + {{ newMessageLabel }}
        </button>
      </div>
    </header>

    <div v-if="previewArchiveReceipt" class="msg-hub-group-help" role="status">
      <span>Ticket closed and archived for everyone in the shared inbox.</span>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="closingPreviewTicket" @click="undoPreviewTicketArchive">Undo</button>
    </div>
    <QaRecipientEmailInbox />
    <div class="email-channel-filters" role="group" aria-label="Filter conversations by channel">
      <button v-for="channel in inboxChannels" :key="channel.id" type="button" :data-channel="channel.id" :aria-pressed="!isTicketQueue && inboxChannel === channel.id" @click="selectInboxChannel(channel.id)">
        <ConversaIcon :type="channel.id" :size="16" />{{ channel.label }}
        <span v-if="channelBadgeText(channel.id)" class="msg-hub-channel-count" :title="channel.id === 'all' ? communicationsCountsStore.unreadBadge?.title : undefined" :aria-label="channel.id === 'all' ? communicationsCountsStore.unreadBadge?.title : `${channelUnreadCount(channel.id)} unread conversations`">{{ channelBadgeText(channel.id) }}</span>
      </button>
      <template v-if="canUseTickets">
        <button type="button" data-ticket-queue="mine" :aria-pressed="navId === 'my_tickets'" @click="selectTicketQueue('my_tickets')">My tickets <span v-if="ticketUnreadCounts.mine" class="msg-hub-channel-count" :aria-label="`${ticketUnreadCounts.mine} unread assigned tickets`">{{ ticketUnreadCounts.mine }}</span></button>
        <button type="button" data-ticket-queue="all" :aria-pressed="navId === 'tickets'" @click="selectTicketQueue('tickets')">Tickets <span v-if="ticketUnreadCounts.total" class="msg-hub-channel-count" :aria-label="`${ticketUnreadCounts.total} unread tickets`">{{ ticketUnreadCounts.total }}</span></button>
      </template>
    </div>
    <div v-if="channelActivationMessage" class="msg-hub-channel-status" role="status">{{ channelActivationMessage }}</div>
    <div v-if="inboxChannel === 'channel'" class="msg-hub-group-help">
      <span>Messages go to the members of the selected channel.</span>
      <button type="button" class="btn btn-secondary btn-sm" @click="openTeamChat('channels')">Browse # channels</button>
    </div>
    <section v-if="inboxChannel === 'group'" ref="groupFilters" class="msg-hub-group-filters" aria-label="Your groups">
      <div class="msg-hub-group-toolbar">
        <button ref="groupFilterToggle" type="button" class="btn btn-secondary btn-sm" :aria-expanded="!groupFiltersCollapsed" :aria-controls="groupFiltersId" @click="toggleGroupFilters">
          {{ groupFiltersCollapsed ? 'Show group filters' : 'Hide group filters' }}
        </button>
        <span v-if="groupFiltersCollapsed">{{ groupFilterSummary }}</span>
      </div>
      <div v-show="!groupFiltersCollapsed" :id="groupFiltersId" ref="groupFilterOptions">
        <div class="msg-hub-group-help">
          <span>Your department mail and message groups. Department email is managed through its linked ticket.</span>
          <button type="button" class="btn btn-secondary btn-sm" @click="openGroupPicker">Choose a group</button>
        </div>
        <div class="msg-hub-memberships">
          <button type="button" :aria-pressed="selectedGroupInboxId == null && !selectedReviewCategory && navId !== claimedTicketNoticeCategory" @click="selectGroupInbox(null)">All groups <span v-if="!countsUnavailable" class="msg-hub-channel-count">{{ channelUnreadCount('group') }}</span></button>
          <button v-for="box in visibleDepartmentInboxes" :key="`department-${box.id}`" type="button" :title="box.from_email" :aria-pressed="String(selectedGroupInboxId) === String(box.id)" @click="selectGroupInbox(box.id)"><GroupEmailBadge :mailbox="box" /><span v-if="!countsUnavailable" class="msg-hub-channel-count">{{ groupMailboxCount(box, 'unreadByInbox') }}</span></button>
          <span class="msg-hub-group-label">Email notices</span>
          <button v-for="category in reviewCategories" :key="category.id" type="button" :aria-pressed="selectedReviewCategory === category.id" @click="selectReviewCategory(category.id)">{{ category.label }} <span class="msg-hub-review-count">{{ inboxCounts.reviewByCategory?.[category.id] || 0 }} to review</span></button>
          <button type="button" :aria-pressed="navId === claimedTicketNoticeCategory" @click="openGroupClaimedTicketNotices">
            Claimed ticket notices <span class="msg-hub-review-count">{{ inboxCounts.claimedTicketNoticesByChannel?.group || 0 }} to review</span>
          </button>
          <span v-if="visibleInternalGroups.length" class="msg-hub-group-label">Group conversations</span>
          <button v-for="group in visibleInternalGroups" :key="`chat-${group.groupId}`" type="button" @click="onOpenGroupFromModal(group)"><ConversaIcon type="group" :size="16" /> {{ group.displayName }} · Chat <span class="msg-hub-channel-count">{{ group.unreadCount || 0 }}</span></button>
        </div>
      </div>
    </section>
    <div v-if="inboxChannel === 'group' && selectedReviewCategory" class="msg-hub-group-help">
      <span>These email notices stay here for review and are excluded from unread mail and app notifications.</span>
      <button type="button" class="btn btn-secondary" :disabled="reviewingNotices || !inboxCounts.reviewByCategory?.[selectedReviewCategory]" @click="reviewAllNotices">{{ reviewingNotices ? 'Updating…' : 'Mark all reviewed' }}</button>
    </div>
    <div v-if="smsReceiptNotice" role="status">{{ smsReceiptNotice }}
      <button type="button" class="btn btn-ghost btn-sm" @click="smsReceiptNotice = ''">Dismiss</button>
    </div>
    <div v-if="error || timelineError || (isConversationMode || isQueuedMode) && listLoadError" class="msg-hub-error" role="alert">{{ error || timelineError || listLoadError }}</div>
    <p v-if="countsUnavailable && !isTicketQueue" class="msg-hub-group-help" role="status">Message counts are unavailable. Refresh to try again.</p>
    <div v-if="isConversationMode && partialListNotice && !listLoadError" class="msg-hub-group-help" role="status">{{ partialListNotice }}</div>

    <div class="msg-hub-reading-controls" role="toolbar" aria-label="Reading layout">
      <button v-if="readerFullscreen" type="button" class="btn btn-secondary" @click="exitReaderFullscreen">← Back to messages</button>
      <template v-else>
        <button v-if="hasOpenReader" type="button" class="btn btn-secondary" @click="backToList">← Back to list</button>
        <div class="msg-hub-panel-controls">
          <button type="button" class="btn btn-secondary" :aria-expanded="!foldersCollapsed" @click="foldersCollapsed = !foldersCollapsed">{{ foldersCollapsed ? 'Show folders' : 'Hide folders' }}</button>
          <button type="button" class="btn btn-secondary" :aria-expanded="!listColCollapsed" :disabled="!hasOpenReader" @click="listColCollapsed = !listColCollapsed">{{ listColCollapsed ? 'Show message list' : 'Hide message list' }}</button>
          <button type="button" class="btn btn-secondary" :aria-expanded="!detailsCollapsed" @click="detailsCollapsed = !detailsCollapsed">{{ detailsCollapsed ? 'Show details' : 'Hide details' }}</button>
        </div>
        <button ref="fullscreenButton" type="button" class="btn btn-secondary" @click="readerFullscreen = true">Full screen</button>
      </template>
      <div v-if="readerFullscreen && !hasOpenReader && fullscreenInboxFiltersVisible" class="msg-hub-fullscreen-filters" role="group" aria-label="Full-screen inbox filters">
        <button v-for="item in availableFullscreenInboxFilters" :key="item.id" type="button" class="btn btn-secondary" :aria-pressed="navId === item.id" @click="selectNav('inbox',item.id,{keepFullscreen:true})">{{ item.label }}</button>
      </div>
      <label v-if="inboxChannel === 'group' && !selectedReviewCategory && navId !== claimedTicketNoticeCategory" class="msg-hub-sort">Ownership
        <select v-model="claimState" @change="changeMessageScope"><option value="">All</option><option value="claimed">Claimed</option><option value="unclaimed">Unclaimed</option></select>
      </label>

      <div v-if="hasOpenReader" class="msg-hub-message-navigation">
        <button type="button" class="btn btn-secondary" :disabled="readerNavigating || loadingEmail || readingIndex <= 0" @click="navigateReader(-1)">← Previous</button>
        <span v-if="readingIndex >= 0" role="status">{{ readingIndex + 1 }} of {{ readingSequence.length }}</span>
        <button type="button" class="btn btn-secondary" :disabled="readerNavigating || loadingEmail || !hasNextReader" @click="navigateReader(1)">Next →</button>
        <button v-if="readerFullscreen" type="button" class="btn btn-secondary" :disabled="readerNavigating || readingIndex < 0 || readingIndex >= readingSequence.length - 1" @click="reviewAndNext(false)">Mark read &amp; next</button>
        <button v-if="readerFullscreen" type="button" class="btn btn-secondary" :disabled="readerNavigating || readingIndex < 0 || readingIndex >= readingSequence.length - 1" @click="reviewAndNext(true)">Keep unread &amp; next</button>
      </div>
    </div>

    <div class="msg-hub-body" @scroll.capture.passive="onReadingPaneScroll">
      <div
        v-if="railOpen"
        class="msg-hub-rail-backdrop"
        @click="railOpen = false"
      />

      <nav
        class="msg-hub-rail"
        :class="{ open: railOpen }"
        aria-label="Messages by Conversa navigation"
      >
        <div class="msg-hub-rail-section">
          <p class="msg-hub-rail-label">Inbox</p>
          <button
            v-for="item in inboxNavItems"
            :key="'inbox-' + item.id"
            type="button"
            class="msg-hub-rail-item"
            :class="{ active: navSection === 'inbox' && (isTicketQueue ? ticketFolder === item.id : navId === item.id) }"
            @click="isTicketQueue ? selectTicketFolder(item.id) : selectNav('inbox', item.id)"
          >
            <span>{{ item.label }}</span>
            <span
              v-if="inboxBadgeCount(item.id)"
              class="msg-hub-rail-badge"
              :aria-label="`${inboxBadgeCount(item.id)} ${item.label}`"
            >{{ inboxBadgeCount(item.id) }}</span>
          </button>
        </div>
        <div v-if="['all','internal'].includes(inboxChannel) && !isTicketQueue" class="msg-hub-rail-section">
          <button type="button" class="msg-hub-rail-item" @click="showPersonalChatArchive = true">Archived direct messages</button>
        </div>
        <div v-if="peopleNavItems.length" class="msg-hub-rail-section">
          <p class="msg-hub-rail-label">People</p>
          <button
            v-for="item in peopleNavItems"
            :key="'people-' + item.id"
            type="button"
            class="msg-hub-rail-item"
            :class="{ active: navSection === 'people' && navId === item.id }"
            @click="selectNav('people', item.id)"
          >
            {{ item.label }}
          </button>
        </div>
        <div v-if="toolsNavItems.length" class="msg-hub-rail-section">
          <p class="msg-hub-rail-label">Tools</p>
          <button
            v-for="item in toolsNavItems"
            :key="'tools-' + item.id"
            type="button"
            class="msg-hub-rail-item"
            :class="{ active: navSection === 'tools' && navId === item.id }"
            @click="selectNav('tools', item.id)"
          >
            {{ item.label }}
            <span v-if="item.stub" class="msg-hub-rail-soon">Soon</span>
          </button>
        </div>
      </nav>

      <div class="msg-hub-grid" :class="{ 'reader-layout': true, 'list-collapsed': listColCollapsed && hasOpenReader, 'context-collapsed': detailsCollapsed }">
        <section
          class="msg-hub-list-col"
          :aria-label="listColumnTitle"
        >
          <div class="msg-hub-list-head">
            <h3>{{ listColumnTitle }}</h3>
            <button
              v-if="personFocus"
              type="button"
              class="msg-hub-list-collapse"
              title="Back to people and inbox"
              @click="closePerson"
            >
              «
            </button>
            <button
              v-else-if="hasOpenReader"
              type="button"
              class="msg-hub-list-collapse"
              :title="listColCollapsed ? 'Expand conversation list' : 'Collapse conversation list'"
              @click="listColCollapsed = !listColCollapsed"
            >
              {{ listColCollapsed ? '»' : '«' }}
            </button>
            <label
              v-if="fullscreenInboxFilters.some(item => item.id === navId) && isConversationMode"
              class="msg-hub-sort"
            >
              <span class="sr-only">Sort list</span>
              <select v-model="inboxSort" @change="changeInboxSort">
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <optgroup label="Sort loaded messages">
                  <option value="unread">Unread first</option>
                  <option value="sender">Sender A–Z</option>
                  <option value="subject">Subject A–Z</option>
                </optgroup>
              </select>
            </label>
          </div>
          <label class="msg-hub-search">
            <span class="sr-only">Filter list</span>
            <input
              v-model="listSearch"
              type="search"
              :placeholder="listSearchPlaceholder"
            />
          </label>
          <div v-if="isPeopleBrowseMode && isMyClientsList" class="msg-hub-bulk-actions">
            <label class="msg-hub-sort"><span class="sr-only">Sort my clients</span>
              <select v-model="clientSort">
                <option v-for="option in clientContactSortOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
              </select>
            </label>
            <button type="button" class="btn btn-primary btn-sm" @click="emailMyClients">Email my clients</button>
          </div>
          <button v-if="emailSearchEnabled && listSearch.trim() && hasMoreEmailResults" type="button" :disabled="loadingList" @click="moreEmailResults">Show more search results</button>
          <div v-if="isConversationMode && selectableConversations.length" class="msg-hub-bulk-actions" role="toolbar" aria-label="Selected messages">
            <label><input type="checkbox" :checked="allVisibleSelected" :indeterminate="selectedMessageKeys.length > 0 && !allVisibleSelected" :disabled="bulkUpdating" @change="selectAllVisible($event.target.checked)" /> Select all shown</label>
            <span role="status">{{ selectedMessageKeys.length }} selected</span>
            <button type="button" class="btn btn-secondary btn-sm" :disabled="bulkUpdating || !selectedMessageKeys.length" @click="bulkUpdateMessages('read')">Mark read</button>
            <button v-if="!isTicketQueue && !selectionContainsTickets" type="button" class="btn btn-secondary btn-sm" :disabled="bulkUpdating || !selectedMessageKeys.length" @click="bulkUpdateMessages('archive')">Archive</button>
            <button v-if="selectedMessageKeys.length" type="button" class="btn btn-secondary btn-sm" :disabled="bulkUpdating" @click="selectedMessageKeys = []">Clear</button>
          </div>
          <div v-if="loadingList || loadingQueued" class="msg-hub-muted pad">Loading…</div>

          <ul v-else-if="isQueuedMode && queuedItems.length" class="msg-hub-list">
            <li
              v-for="q in queuedItems"
              :key="q.id"
              class="msg-hub-row"
            >
              <div class="msg-hub-avatar" aria-hidden="true">
                <span>{{ initials(q.subject || q.channel || '?') }}</span>
              </div>
              <div class="msg-hub-row-body">
                <div class="msg-hub-row-top">
                  <strong>{{ methodLabel(q.channel) || q.channel }} · {{ q.requiresDeliveryReview ? 'Delivery needs review' : queueReasonLabel(q.queueReason) }}</strong>
                  <span v-if="q.scheduledSendAt" class="msg-hub-time">{{ formatTime(q.scheduledSendAt) }}</span>
                </div>
                <p v-if="q.requiresDeliveryReview" class="msg-hub-snippet">Check communication history or contact Support before resending. Queue #{{ q.id.replace('hubq-', '') }}</p>
                <p v-else class="msg-hub-snippet">{{ q.subject || q.bodyPreview || '' }}</p>
              </div>
              <button v-if="!q.requiresDeliveryReview" type="button" class="btn btn-ghost btn-sm" @click="undoQueuedItem(q)">Undo</button>
            </li>
          </ul>
          <div v-else-if="isQueuedMode" class="msg-hub-empty">
            <p>No queued messages. Delayed sends, scheduled messages, and availability holds appear here.</p>
          </div>

          <ul v-else-if="personFocus && isSubjectChannel" class="msg-hub-list">
            <li
              class="msg-hub-row msg-hub-row--compact"
              :class="{ active: !activePersonThreadKey }"
              @click="startNewSubjectCompose"
            >
              <div class="msg-hub-row-body">
                <div class="msg-hub-row-top">
                  <strong>+ New {{ sendMethod === 'email' ? 'email' : 'secure message' }}</strong>
                </div>
                <p class="msg-hub-snippet">Start a conversation with a subject</p>
              </div>
            </li>
            <li v-for="draft in personNewDrafts" :key="draft.id" class="msg-hub-row msg-hub-row--compact" @click="openEmailComposer(router, { draftId: draft.id })">
              <div class="msg-hub-row-body"><strong>Draft · {{ draft.subject || 'New email' }}</strong><p class="msg-hub-snippet">Continue writing</p></div>
            </li>
            <li
              v-for="thread in filteredPersonThreads"
              :key="thread.key"
              class="msg-hub-row msg-hub-row--compact"
              :class="{ active: activePersonThreadKey === thread.key }"
              @click="openPersonSubjectThread(thread)"
            >
              <div class="msg-hub-row-body">
                <div class="msg-hub-row-top">
                  <strong>{{ thread.subject }}</strong>
                  <span class="msg-hub-time">{{ formatTime(thread.messages[thread.messages.length - 1]?.createdAt) }}</span>
                </div>
                <p class="msg-hub-snippet">{{ personThreadSnippet(thread) }}</p>
              </div>
              <span class="msg-hub-kind" :class="'kind-' + sendMethod">{{ thread.messages.length }}</span>
            </li>
          </ul>
          <div v-else-if="personFocus && isSubjectChannel" class="msg-hub-empty">
            <p>No {{ sendMethod === 'email' ? 'email' : 'secure' }} conversations with this person yet. Write below to start one.</p>
          </div>

          <ul v-else-if="isConversationMode && filteredConversations.length" class="msg-hub-list">
            <li
              v-for="c in filteredConversations"
              :key="c.id"
              class="msg-hub-row"
              :class="{
                active: selectedConversation?.id === c.id,
                'email-list-row': c.channel === 'email',
                'sms-list-row': c.channel === 'sms',
                'selectable-list-row': canSelectMessage(c),
                'compact-inbox-row': readerFullscreen && !hasOpenReader,
                'claimed-ticket-notice': isClaimedTicketNotice(c),
                unread: c.is_unread
              }"
              tabindex="0" role="button" @keydown.enter.self="pickConversation(c)" @keydown.space.self.prevent="pickConversation(c)"
              @mouseenter="previewEmail(c, $event)" @mouseleave="scheduleHidePreview" @focus="previewEmail(c, $event)" @blur="scheduleHidePreview"
              @click="pickConversation(c)"
            >
              <input v-if="canSelectMessage(c)" class="msg-hub-select-message" type="checkbox" :aria-label="`Select ${c.subject || conversationThreadTitle(c)}`" :checked="selectedMessageKeys.includes(readerKey(c))" :disabled="bulkUpdating" @click.stop @keydown.stop @change="toggleMessageSelection(c, $event.target.checked)" />
              <div v-if="readerFullscreen && !hasOpenReader" class="msg-hub-compact-fields">
                <strong class="msg-hub-compact-sender" :title="conversationThreadTitle(c)">{{ conversationThreadTitle(c) }}</strong>
                <span class="msg-hub-compact-subject" :title="c.subject">{{ c.channel === 'sms' ? (c.sms?.relationship && c.sms?.clientName ? c.sms.relationship + ' for ' + c.sms.clientName : '') : c.subject }}</span>
                <span class="msg-hub-compact-preview">{{ emailPreviewText(c.last_message_preview || '') }}</span>
                <span class="msg-hub-compact-status">
                  <ConversaBadge :type="c.message_category === 'email_notifications' ? 'email_notification' : c.channel || c.hubKind" :label="c.message_category === 'email_notifications' ? undefined : c.hubChannelLabel || undefined" />
                  <span v-if="c.is_unread" :class="needsNoticeReview(c) ? 'msg-hub-review-count' : 'msg-hub-unread-pill'">{{ needsNoticeReview(c) ? 'To review' : 'Unread' }}</span>
                  <span v-if="c.support_ticket_id && c.message_category !== 'email_notifications'" class="msg-hub-claim-pill">{{ c.ticket_claimed_by_user_id ? 'Claimed' : 'Unclaimed' }}</span>
                </span>
                <time v-if="c.last_message_at">{{ formatTime(c.last_message_at) }}</time>
              </div>
              <template v-else>
              <div class="msg-hub-avatar-wrap">
                <GroupEmailBadge v-if="isGroupEmail(c)" :mailbox="c" icon-only />
                <div v-else class="msg-hub-avatar" aria-hidden="true">
                  <img v-if="c.photoUrl" :src="photoSrc(c.photoUrl)" :alt="''" />
                  <span v-else>{{ initials(conversationThreadTitle(c)) }}</span>
                </div>
                <span
                  class="msg-hub-ch-badge"
                  :class="'ch-' + (c.channel || c.hubKind || 'email')"
                  :title="hubChannelTitle(c)"
                  aria-hidden="true"
                >
                  <ConversaIcon :type="c.channel || c.hubKind" :size="12" />
                </span>
                <span v-if="c.is_unread" class="msg-hub-unread-dot" :class="{ 'msg-hub-review-dot': needsNoticeReview(c) }" aria-hidden="true" />
              </div>
              <div class="msg-hub-row-body">
                <div class="msg-hub-row-top">
                  <strong>{{ conversationThreadTitle(c) }}</strong>
                  <ConversaBadge :type="c.message_category === 'email_notifications' ? 'email_notification' : c.channel || c.hubKind" :label="c.message_category === 'email_notifications' ? undefined : c.hubChannelLabel || undefined" />
                  <span v-if="c.is_unread" :class="needsNoticeReview(c) ? 'msg-hub-review-count' : 'msg-hub-unread-pill'">
                    {{ needsNoticeReview(c) ? 'To review' : c.unreadCount > 1 ? `${c.unreadCount} unread` : 'Unread' }}
                  </span>
                  <span v-if="c.support_ticket_id && c.message_category !== 'email_notifications'" class="msg-hub-claim-pill">{{ c.ticket_claimed_by_user_id ? 'Claimed' : 'Unclaimed' }}</span>
                  <span v-if="c.last_message_at && c.channel !== 'sms'" class="msg-hub-time">{{ formatTime(c.last_message_at) }}</span>
                </div>
                <p v-if="c.channel === 'email'" class="msg-hub-snippet"><strong>{{ c.subject || '(No subject)' }}</strong></p>
                <p v-if="c.deliveryLabel" role="status">{{ c.deliveryLabel }}</p>
                <button v-if="!c.draftId && draftByConversation[c.conversationId || c.id]" type="button" class="msg-hub-btn secondary sm" @click.stop="openEmailComposer(router,{draftId:draftByConversation[c.conversationId || c.id]})" @keydown.enter.stop>Draft · Continue writing</button>
                <template v-if="c.channel === 'sms'">
                  <p v-if="c.sms?.relationship && c.sms.clientName" class="msg-hub-sms-meta">{{ c.sms.relationship }} for {{ c.sms.clientName }}</p>
                  <p class="msg-hub-sms-meta">{{ smsLineLabel(c.sms) || 'Text conversation' }}<template v-if="c.last_message_at"> · {{ formatTime(c.last_message_at) }}</template></p>
                </template>
                <ConversaMailbox v-else :conversation="c" />
                <div v-if="c.support_ticket_id && c.message_category !== 'email_notifications'" class="msg-hub-ticket-label">
                  <GroupEmailBadge v-if="isTicketedGroup(c)" :mailbox="c" />
                  <span>Ticket #{{ c.support_ticket_id }}</span>
                  <span v-if="c.ticket_replied">Replied</span>
                  <span v-else-if="c.ticket_claimed_by_user_id">Claimed{{ c.owner_first_name ? ` by ${c.owner_first_name}` : '' }}</span>
                  <span v-else>Unclaimed</span>
                </div>
                <p class="msg-hub-snippet">
                  <span v-if="isConversationSnoozed(c)" class="msg-hub-snooze-tag" title="Snoozed">⏰</span>
                  <span
                    v-if="c.is_unknown_sender || c.sender_trust === 'unknown' || navId === 'unknown'"
                    class="msg-hub-unknown-tag"
                    title="Unknown sender"
                  >Unknown</span>
                  {{ emailPreviewText(c.last_message_preview || '') }}
                </p>
              </div>
              <button v-if="c.draftId && !c.deliveryLabel" type="button" class="msg-hub-btn secondary sm" @click.stop="discardListedDraft(c)">Discard</button>
              <div v-else-if="!c.deliveryLabel && c.channel !== 'sms' && !isTicketedGroup(c) && (!c.hubKind || c.hubKind === 'email')" class="msg-hub-row-actions" @click.stop>
                <div class="msg-hub-snooze-wrap">
                  <button
                    type="button"
                    class="msg-hub-snooze-btn"
                    :class="{ on: isConversationSnoozed(c) }"
                    title="Snooze email" aria-label="Snooze email" data-tooltip="Snooze email"
                    @click="toggleSnoozeMenu(c.id)"
                  >
                    ⏰
                  </button>
                  <div v-if="snoozeMenuFor === c.id" class="msg-hub-snooze-menu">
                    <button type="button" @click="snoozeConversation(c, '1h')">1 hour</button>
                    <button type="button" @click="snoozeConversation(c, 'later_today')">Later today</button>
                    <button type="button" @click="snoozeConversation(c, 'tomorrow')">Tomorrow 9am</button>
                    <button type="button" @click="snoozeConversation(c, 'next_week')">Next week</button>
                    <button
                      v-if="isConversationSnoozed(c)"
                      type="button"
                      @click="snoozeConversation(c, null)"
                    >
                      Clear snooze
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  class="msg-hub-star-btn"
                  :class="{ on: !!c.starred }"
                  :title="c.starred ? 'Unstar' : 'Star'"
                  @click="toggleConversationStar(c)"
                >
                  {{ c.starred ? '★' : '☆' }}
                </button>
              </div>
              </template>
            </li>
          </ul>

          <ul v-else-if="isPeopleBrowseMode && filteredPeople.length" class="msg-hub-list">
            <li
              v-for="p in filteredPeople"
              :key="p.personKey"
              class="msg-hub-row"
              :class="{ active: isPersonRowActive(p) }"
              @click="openPeopleRow(p)"
            >
              <div class="msg-hub-avatar" aria-hidden="true">
                <img v-if="p.photoUrl" :src="photoSrc(p.photoUrl)" :alt="''" />
                <img
                  v-else-if="rowAvatarIcon(p)"
                  class="msg-hub-avatar-tenant"
                  :src="photoSrc(rowAvatarIcon(p))"
                  :alt="''"
                />
                <span v-else>{{ initials(p.displayName) }}</span>
              </div>
              <div class="msg-hub-row-body">
                <div class="msg-hub-row-top">
                  <strong>{{ peopleRowTitle(p) }}</strong>
                  <span v-if="p.occurredAt" class="msg-hub-time">{{ formatTime(p.occurredAt) }}</span>
                </div>
                <p class="msg-hub-snippet">
                  <span v-if="peopleTalkingTo(p)" class="msg-hub-talking">Talking to: {{ peopleTalkingTo(p) }}</span>
                  <template v-else>
                    <span
                      v-if="agencyLabel(p)"
                      class="msg-hub-agency"
                      :class="{ 'msg-hub-agency-other': isOtherAgency(p) }"
                    >{{ agencyLabel(p) }}</span>
                    <span v-if="agencyLabel(p) && personRoleLabel(p)"> · </span>
                    {{ personRoleLabel(p) }}
                  </template>
                </p>
                <p v-if="isClientRecipient(p)" class="msg-hub-snippet">{{ p.guardianAccessLabel || 'No linked portal account' }}{{ !p.email && !p.canEditClientEmail ? ' · No client email on file' : '' }}</p>
                <button v-if="isClientRecipient(p) && !p.email && p.canEditClientEmail" type="button" class="btn btn-secondary btn-sm" @click.stop="addClientEmail(p)">Add client email</button>
                <p v-if="p.accessLabel" class="msg-hub-snippet">{{ p.accessLabel }}</p>
                <div v-if="peopleChannelChips(p).length" class="msg-hub-chip-row">
                  <span
                    v-for="ch in peopleChannelChips(p)"
                    :key="ch"
                    class="msg-hub-mini-chip"
                  >{{ ch }}</span>
                </div>
              </div>
              <span
                class="msg-hub-kind"
                :class="personBadgeClass(p)"
              >
                {{ personBadgeLabel(p) }}
              </span>
            </li>
          </ul>

          <div v-else class="msg-hub-empty">
            <p>{{ listLoadError ? 'Messages could not be loaded. Please try Refresh.' : emptyListCopy }}</p>
            <button v-if="!countsUnavailable && navId === 'unread' && !selectedReviewCategory && inboxChannel !== 'all' && inboxCounts.unread > inboxBadgeCount('unread')" type="button" class="btn btn-secondary" @click="selectInboxChannel('all')">Show unread across all channels ({{ inboxCounts.unread }})</button>
            <button
              v-if="navSection !== 'tools' && !selectedReviewCategory && !isTicketQueue"
              type="button"
              class="btn btn-primary"
              @click="openNewConversation()" :disabled="channelNeedsActivation" :title="channelActivationMessage || newMessageLabel"
            >
              + {{ newMessageLabel }}
            </button>
          </div>
          <button v-if="hasMoreConversations && navId !== 'assigned' && !(emailSearchEnabled && listSearch.trim())" type="button" class="btn btn-secondary" :disabled="loadingList || loadingMoreList" @click="loadConversations({ append: true })">{{ loadingMoreList ? 'Loading more…' : isTicketQueue ? 'Show more tickets' : 'Show more messages' }}</button>
        </section>

        <section class="msg-hub-thread-col" aria-label="Conversation">
          <div v-if="selected && sendMethod === 'internal' && chatThreadId" class="msg-hub-group-help">
            <button type="button" class="btn btn-secondary" :disabled="archivingPersonalChat" @click="archiveCurrentChat">
              {{ archivingPersonalChat ? 'Updating…' : 'Archive for me' }}
            </button>
            <span v-if="personalArchiveNotice" role="status">{{ personalArchiveNotice }}</span>
          </div>
          <SecureMessageBanner v-if="selected && sendMethod === 'secure'" :thread-id="chatThreadId" :shared="!!clientMessaging || !!selectedClientId || (selected.kinds || []).some(k => ['guardian', 'client'].includes(k))" />
          <SecureFamilyAudience v-if="selected && familySecureCompose" ref="secureFamilyAudience" required :personal-user-id="personalSecureRecipientId" :agency-id="selected.agencyId || agencyId" :client-id="clientMessaging?.clientId || selectedClientId || selected.clientId" :person-key="selected.personKey" :me-id="authStore.user?.id" :scope-key="`${selected.personKey}:${sendMethod}`" />
          <template v-if="selected">
            <header class="msg-hub-thread-head">
              <button
                type="button"
                class="msg-hub-back-list"
                @click="closePerson"
              >
                ← People
              </button>
              <div class="msg-hub-avatar lg" aria-hidden="true">
                <img v-if="selected.photoUrl" :src="photoSrc(selected.photoUrl)" :alt="''" />
                <img
                  v-else-if="rowAvatarIcon(selected)"
                  class="msg-hub-avatar-tenant"
                  :src="photoSrc(rowAvatarIcon(selected))"
                  :alt="''"
                />
                <span v-else>{{ initials(selected.displayName) }}</span>
              </div>
              <div>
                <h3>
                  <button
                    v-if="clientProfilePath"
                    type="button"
                    class="msg-hub-name-link"
                    title="Open client profile"
                    @click="openClientProfile"
                  >
                    {{ threadTitle }}
                  </button>
                  <span v-else>{{ threadTitle }}</span>
                </h3>
                <p class="msg-hub-muted">
                  <template v-if="talkingToLabel">Talking to: {{ talkingToLabel }}</template>
                  <template v-else>
                    <span
                      v-if="agencyLabel(selected)"
                      class="msg-hub-agency"
                      :class="{ 'msg-hub-agency-other': isOtherAgency(selected) }"
                    >{{ agencyLabel(selected) }}</span>
                    <span v-if="agencyLabel(selected) && personRoleLabel(selected)"> · </span>
                    {{ personRoleLabel(selected) }}
                  </template>
                </p>
              </div>
              <button
                type="button"
                class="btn btn-ghost btn-sm msg-hub-mark-unread"
                title="Put this conversation back in Unread"
                @click="markSelectedUnread"
              >
                Mark unread
              </button>
            </header>

            <p v-if="clientNoPortalBanner" class="msg-hub-banner-warn">
              {{ clientNoPortalBanner }}
            </p>

            <div v-if="clientMessaging?.guardians?.length && sendMethod !== 'secure'" class="msg-hub-talking-bar">
              <label>
                Talking to
                <select v-model.number="talkingToUserId" class="msg-hub-talking-select" @change="onTalkingToChange">
                  <option
                    v-for="g in clientMessaging.guardians"
                    :key="g.userId"
                    :value="g.userId"
                  >
                    {{ g.displayName }}{{ g.portalAccess ? '' : ' (no portal)' }}
                  </option>
                </select>
              </label>
            </div>

            <div class="msg-hub-channel-toggles" role="tablist" aria-label="Send via">
              <button
                v-for="ch in methodButtons"
                :key="ch.id"
                type="button"
                class="msg-hub-channel"
                :class="{
                  active: sendMethod === ch.id,
                  recommended: ch.recommended,
                  unavailable: !ch.available
                }"
                :disabled="!ch.available"
                :title="ch.reason || ''"
                @click="selectMethod(ch.id)"
              >
                <span>{{ methodLabel(ch.id) }}</span>
                <span v-if="ch.recommended && ch.available" class="msg-hub-rec">Best</span>
                <span v-else-if="!ch.available" class="msg-hub-not-yet">{{ methodUnavailableShort(ch) }}</span>
              </button>
            </div>
            <p v-if="methodUnavailableHint" class="msg-hub-method-hint">{{ methodUnavailableHint }}</p>
            <p v-if="secureHint" class="msg-hub-secure-hint">{{ secureHint }}</p>

            <div v-if="sendMethod === 'sms'" class="msg-hub-email-thread-head">
              <label>Text conversation <select v-model="selectedSmsThreadKey" @change="smsConversationChoiceExplicit = true"><option :value="null">New text to current contact number</option><option v-for="key in smsThreads" :key="key" :value="key">{{ key.split(':').slice(-2).join(' → ') }}</option></select></label>
            </div>
            <button v-if="historyAvailable" class="btn btn-secondary btn-xs" :disabled="historyLoading" @click="loadOlderHistory">{{ historyLoading ? 'Loading…' : 'Load older messages' }}</button>
            <div ref="timelineEl" class="msg-hub-timeline">
              <div v-if="loadingTimeline" class="msg-hub-muted">Loading conversation…</div>
              <template v-else-if="sendMethod === 'email'">
                <div
                  v-if="!personFocus"
                  class="msg-hub-email-thread-bar msg-hub-email-thread-list"
                >
                  <button
                    type="button"
                    class="msg-hub-email-new-btn"
                    :class="{ active: !activeEmailThreadKey }"
                    @click="startNewEmailCompose"
                  >
                    + New email
                  </button>
                  <button
                    v-for="thread in emailSubjectThreads"
                    :key="thread.key"
                    type="button"
                    class="msg-hub-email-thread-row"
                    :class="{ active: activeEmailThreadKey === thread.key }"
                    :title="thread.subject"
                    @click="openEmailSubjectThread(thread)"
                  >
                    <span class="msg-hub-email-thread-sub">{{ thread.subject }}</span>
                    <span class="msg-hub-email-thread-meta">
                      <span class="msg-hub-email-thread-preview">{{ personThreadSnippet(thread) }}</span>
                      <span class="msg-hub-email-thread-count">{{ thread.messages.length }}</span>
                      <time>{{ formatTime(thread.messages[thread.messages.length - 1]?.createdAt) }}</time>
                    </span>
                  </button>
                </div>
                <template v-if="!activeEmailThreadKey">
                  <div class="msg-hub-empty soft">
                    {{ personFocus ? 'Pick a conversation on the left, or start a new email.' : 'Pick a thread above to continue, or start a new email.' }}
                  </div>
                </template>
                <template v-else-if="visibleTimeline.length">
                  <div class="msg-hub-email-thread-head">
                    <button type="button" class="msg-hub-btn secondary sm" :aria-pressed="emailComposeMode === 'reply'" @click="setEmailReplyMode('reply')">Reply</button>
                    <button type="button" class="msg-hub-btn secondary sm" :aria-pressed="emailComposeMode === 'reply_all'" @click="setEmailReplyMode('reply_all')">Reply all</button>
                    <strong>{{ activeEmailThreadSubject }}</strong>
                    <button
                      type="button"
                      class="msg-hub-forward-btn"
                      title="Forward this email thread"
                      @click="startForwardFromActiveThread"
                    >
                      Forward
                    </button>
                  </div>
                  <div
                    v-for="msg in visibleTimeline"
                    :key="msg.id"
                    class="msg-hub-bubble is-wide"
                    :class="[msg.direction, `ch-${msg.channel}`]"
                  >
                    <div class="msg-hub-bubble-top">
                      <span class="msg-hub-bubble-ch">{{ methodLabel(msg.channel) }}</span>
                      <div class="msg-hub-bubble-who">
                        <div class="msg-hub-bubble-avatar" aria-hidden="true">
                          <img
                            v-if="hubMsgPhoto(msg)"
                            :src="photoSrc(hubMsgPhoto(msg))"
                            :alt="''"
                          />
                          <span v-else>{{ initials(hubMsgName(msg)) }}</span>
                        </div>
                        <span class="msg-hub-bubble-name">{{ hubMsgName(msg) }}<small v-if="msg.sender?.schoolNames?.length" class="msg-hub-sender-school">{{ msg.sender.schoolNames.join(' · ') }}<template v-if="msg.sender.title"> · {{ msg.sender.title }}</template></small></span>
                        <time class="msg-hub-bubble-time">{{ formatTime(msg.createdAt) }}</time>
                        <span
                          v-if="msg.meta?.sendStatus === 'scheduled'"
                          class="msg-hub-sent-tag"
                        >Queued</span>
                        <span
                          v-else-if="msg.direction === 'outbound'"
                          class="msg-hub-sent-tag"
                        >Sent</span>
                        <span
                          v-if="msg.meta?.openedAt"
                          class="msg-hub-open-tag"
                          :title="formatTime(msg.meta.openedAt)"
                        >Opened</span>
                        <span
                          v-else-if="msg.direction === 'outbound' && msg.meta?.sendStatus !== 'scheduled'"
                          class="msg-hub-open-tag pending"
                        >Not opened</span>
                      </div>
                    </div>
                    <p v-if="msg.to?.length" class="msg-hub-email-recipients">To: {{ msg.to.map((a) => a.email || a).join(', ') }}<template v-if="msg.cc?.length"> · CC: {{ msg.cc.map((a) => a.email || a).join(', ') }}</template></p>
                    <p v-if="msg.bodyPreview" class="msg-hub-bubble-body">{{ msg.bodyPreview }}</p>
                    <div v-if="msg.attachments?.length" class="msg-hub-bubble-atts">
                      <template v-for="att in msg.attachments" :key="att.id || att.file_path">
                      <AuthorizedChatAttachment v-if="att.privatePreview" :attachment="att" :enabled="!inboxReadsSuspended" :scope-key="[authStore.user?.id, authStore.user?.role, authStore.user?.scopedAgencyId, agencyId, msg.meta?.threadId].join(':')" />
                      <a
                        v-else
                        class="msg-hub-att-link"
                        :href="att.downloadPath ? '#' : att.file_url"
                        @click="downloadHubAttachment($event, att)"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <img
                          v-if="!att.downloadPath && isImageAttachment(att)"
                          :src="att.file_url"
                          :alt="att.original_filename || 'attachment'"
                          class="msg-hub-att-img"
                        />
                        <span v-else>{{ att.original_filename || 'Attachment' }}</span>
                      </a>
                      </template>
                    </div>
                    <div class="msg-hub-bubble-meta">
                      <button
                        v-if="msg.meta?.conversationId"
                        type="button"
                        class="msg-hub-star-btn"
                        :class="{ on: !!msg.meta?.starred }"
                        :title="msg.meta?.starred ? 'Unstar conversation' : 'Star conversation'"
                        @click="toggleStarByConversationId(msg.meta.conversationId, !!msg.meta?.starred, msg)"
                      >
                        {{ msg.meta?.starred ? '★' : '☆' }}
                      </button>
                      <button
                        v-if="msg.meta?.conversationId && msg.meta?.sendStatus === 'scheduled'"
                        type="button"
                        class="msg-hub-like"
                        title="Undo / recall"
                        @click="undoScheduledMessage(msg)"
                      >
                        Undo
                      </button>
                      <button
                        v-else-if="msg.meta?.conversationId"
                        type="button"
                        class="msg-hub-like"
                        :title="msg.reactions?.some((r) => r.reactedByMe) ? 'Remove like' : 'Like'"
                        :aria-pressed="!!msg.reactions?.some((r) => r.reactedByMe)"
                        :disabled="reactingId === msg.id"
                        @click="reactToMessage(msg)"
                      >
                        {{ reactingId === msg.id ? '…' : '❤️' }} {{ msg.reactions?.find((r) => r.emoji === '❤️')?.count || '' }}
                      </button>
                    </div>
                  </div>
                </template>
                <div v-else class="msg-hub-empty soft">No messages in this email thread yet.</div>
              </template>
              <template v-else-if="visibleTimeline.length">
                <div
                  v-for="msg in visibleTimeline"
                  :key="msg.id"
                  class="msg-hub-bubble"
                  :class="[
                    msg.direction,
                    `ch-${msg.channel}`,
                    { 'is-chat': isChatChannel(msg.channel), 'is-wide': true }
                  ]"
                >
                  <div class="msg-hub-bubble-top">
                    <span class="msg-hub-bubble-ch">{{ methodLabel(msg.channel) }}</span>
                    <div class="msg-hub-bubble-who">
                      <div class="msg-hub-bubble-avatar" aria-hidden="true">
                        <img
                          v-if="hubMsgPhoto(msg)"
                          :src="photoSrc(hubMsgPhoto(msg))"
                          :alt="''"
                        />
                        <span v-else>{{ initials(hubMsgName(msg)) }}</span>
                      </div>
                      <span class="msg-hub-bubble-name">{{ hubMsgName(msg) }}<small v-if="msg.sender?.schoolNames?.length" class="msg-hub-sender-school">{{ msg.sender.schoolNames.join(' · ') }}<template v-if="msg.sender.title"> · {{ msg.sender.title }}</template></small></span>
                      <time class="msg-hub-bubble-time">{{ formatTime(msg.createdAt) }}</time>
                      <span
                        v-if="msg.meta?.sendStatus === 'scheduled'"
                        class="msg-hub-sent-tag"
                      >Queued</span>
                      <span
                        v-else-if="msg.direction === 'outbound' && msg.channel === 'sms'"
                        class="msg-hub-sent-tag"
                      >{{ smsDeliveryLabel(msg.meta?.sendStatus) }}</span>
                      <span
                        v-else-if="msg.direction === 'outbound' && isChatChannel(msg.channel)"
                        class="msg-hub-sent-tag"
                      >{{ (msg.readBy || []).length ? 'Read' : 'Sent' }}</span>
                      <span
                        v-else-if="msg.direction === 'outbound'"
                        class="msg-hub-sent-tag"
                      >Sent</span>
                      <div
                        v-if="(msg.readBy || []).length"
                        class="msg-hub-read-faces"
                        :title="hubReadByTitle(msg)"
                      >
                        <div
                          v-for="r in msg.readBy"
                          :key="r.userId"
                          class="msg-hub-read-face"
                          :title="r.displayName || 'Read'"
                        >
                          <img
                            v-if="r.photoPath"
                            :src="photoSrc(r.photoPath)"
                            :alt="r.displayName || ''"
                          />
                          <span v-else>{{ initials(r.displayName || '?') }}</span>
                        </div>
                      </div>
                      <span
                        v-if="msg.meta?.openedAt"
                        class="msg-hub-open-tag"
                        :title="formatTime(msg.meta.openedAt)"
                      >
                        Opened
                      </span>
                      <span
                        v-else-if="msg.channel === 'email' && msg.direction === 'outbound' && msg.meta?.sendStatus !== 'scheduled'"
                        class="msg-hub-open-tag pending"
                      >
                        Not opened
                      </span>
                    </div>
                  </div>
                  <p v-if="msg.bodyPreview" class="msg-hub-bubble-body">{{ msg.bodyPreview }}</p>
                  <div v-if="msg.attachments?.length" class="msg-hub-bubble-atts">
                    <template v-for="att in msg.attachments" :key="att.id || att.file_path">
                    <AuthorizedChatAttachment v-if="att.privatePreview" :attachment="att" :enabled="!inboxReadsSuspended" :scope-key="[authStore.user?.id, authStore.user?.role, authStore.user?.scopedAgencyId, agencyId, msg.meta?.threadId].join(':')" />
                    <a
                      v-else
                      class="msg-hub-att-link"
                      :href="att.downloadPath ? '#' : att.file_url"
                        @click="downloadHubAttachment($event, att)"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <img
                        v-if="!att.downloadPath && isImageAttachment(att)"
                        :src="att.file_url"
                        :alt="att.original_filename || 'attachment'"
                        class="msg-hub-att-img"
                      />
                      <span v-else>{{ att.original_filename || 'Attachment' }}</span>
                    </a>
                    </template>
                  </div>
                  <div
                    v-if="isChatChannel(msg.channel)"
                    class="msg-hub-reactions"
                  >
                    <button
                      v-for="rx in (msg.reactions || [])"
                      :key="rx.code"
                      type="button"
                      class="msg-hub-rx-chip"
                      :class="{ mine: rx.mineActive }"
                      :title="rx.code"
                      @click="toggleChatReaction(msg, rx.code)"
                    >
                      <span>{{ rx.code }}</span>
                      <span v-if="rx.count > 1" class="msg-hub-rx-count">{{ rx.count }}</span>
                    </button>
                    <div class="msg-hub-rx-add-wrap">
                      <button
                        type="button"
                        class="msg-hub-rx-add"
                        title="Add reaction"
                        @click.stop="reactionPickerFor = reactionPickerFor === msg.id ? null : msg.id"
                      >
                        🙂+
                      </button>
                      <div v-if="reactionPickerFor === msg.id" class="msg-hub-rx-picker" @click.stop>
                        <button
                          v-for="emoji in QUICK_REACTIONS"
                          :key="emoji"
                          type="button"
                          @click="toggleChatReaction(msg, emoji); reactionPickerFor = null"
                        >{{ emoji }}</button>
                      </div>
                    </div>
                  </div>
                  <div
                    v-if="msg.channel === 'email' && msg.meta?.conversationId"
                    class="msg-hub-bubble-meta"
                  >
                    <button
                      type="button"
                      class="msg-hub-star-btn"
                      :class="{ on: !!msg.meta?.starred }"
                      :title="msg.meta?.starred ? 'Unstar conversation' : 'Star conversation'"
                      @click="toggleStarByConversationId(msg.meta.conversationId, !!msg.meta?.starred, msg)"
                    >
                      {{ msg.meta?.starred ? '★' : '☆' }}
                    </button>
                    <button
                      v-if="msg.meta?.sendStatus === 'scheduled'"
                      type="button"
                      class="msg-hub-like"
                      title="Undo / recall"
                      @click="undoScheduledMessage(msg)"
                    >
                      Undo
                    </button>
                    <button
                      v-else
                      type="button"
                      class="msg-hub-like"
                      :title="msg.reactions?.some((r) => r.reactedByMe) ? 'Remove like' : 'Like'"
                        :aria-pressed="!!msg.reactions?.some((r) => r.reactedByMe)"
                      :disabled="reactingId === msg.id"
                      @click="reactToMessage(msg)"
                    >
                      {{ reactingId === msg.id ? '…' : '❤️' }} {{ msg.reactions?.find((r) => r.emoji === '❤️')?.count || '' }}
                    </button>
                  </div>
                </div>
              </template>
              <div v-else-if="sendMethod === 'secure' && !activeEmailThreadKey" class="msg-hub-empty soft" role="status">
                <p>{{ undoBanner ? 'Your secure message is queued. You can undo it below.' : secureSubjectThreads.length ? 'Choose a subject to read its secure messages.' : 'Write a subject and message below to start a secure conversation.' }}</p>
                <button v-if="secureSubjectThreads.length" type="button" class="btn btn-secondary btn-sm" @click="mobileShowThread = false">View secure conversations</button>
              </div>
              <div v-else class="msg-hub-empty soft">
                No messages yet. Write below and send.
              </div>
            </div>

            <div v-if="sendMethod !== 'email'" class="msg-hub-composer" :class="{ 'is-email': sendMethod === 'email' }">
              <div v-if="undoBanner" class="msg-hub-undo">
                <span>
                  {{ undoBannerLabel }}
                  <strong v-if="undoCountdownLabel"> {{ undoCountdownLabel }}</strong>
                </span>
                <button type="button" @click="undoBannerSend">Undo</button>
              </div>
              <template v-if="sendMethod === 'email'">
                <div
                  v-if="emailComposeMode === 'forward'"
                  class="msg-hub-email-row msg-hub-to-row"
                >
                  <label>Forward to</label>
                  <input
                    v-model="forwardToEmails"
                    type="text"
                    class="msg-hub-input"
                    placeholder="email@example.com, other@example.com"
                    autocomplete="off"
                  />
                </div>
                <div v-else class="msg-hub-email-row msg-hub-to-row">
                  <label>To</label>
                  <div class="msg-hub-to-value">
                    <strong>{{ composeToName || '—' }}</strong>
                    <span v-if="composeToEmail" class="msg-hub-to-email">{{ composeToEmail }}</span>
                    <span v-else class="msg-hub-to-missing">No email on this recipient</span>
                  </div>
                  <div class="msg-hub-cc-bcc-btns">
                    <button
                      v-if="!showCcField"
                      type="button"
                      class="msg-hub-inline-add"
                      @click="showCcField = true"
                    >
                      Add Cc
                    </button>
                    <button
                      v-if="!showBccField"
                      type="button"
                      class="msg-hub-inline-add"
                      @click="showBccField = true"
                    >
                      Add Bcc
                    </button>
                  </div>
                </div>
                <input
                  v-model="composeSubject"
                  type="text"
                  class="msg-hub-subject"
                  placeholder="Subject"
                />
                <div class="msg-hub-email-row">
                  <label>Send as</label>
                  <select
                    v-model="composeAgencyId"
                    class="msg-hub-alias"
                    @change="onComposeAgencyChange"
                  >
                    <option
                      v-for="a in sendAgencies"
                      :key="a.id"
                      :value="a.id"
                    >
                      {{ a.name }}
                    </option>
                    <option v-if="!sendAgencies.length" :value="null">
                      Current tenant
                    </option>
                  </select>
                </div>
                <div class="msg-hub-email-row">
                  <label>From</label>
                  <span v-if="replyMailboxEmail">{{ composeSenderAlias?.fromEmail || replyMailboxEmail }}</span>
                  <select v-else v-model="composeFromAliasId" class="msg-hub-alias">
                    <option v-for="a in emailAliases" :key="a.id || a.email" :value="a.id">
                      {{ a.fromEmail || a.email }} ({{ a.kind === 'personal' ? 'You' : a.displayName }})
                    </option>
                    <option v-if="!emailAliases.length" :value="null">Configure a work mailbox</option>
                  </select>
                </div>
                <div v-if="composeSenderAlias?.replyTo" class="msg-hub-email-row">
                  <label>Replies to</label>
                  <span>{{ composeSenderAlias.replyTo }}</span>
                </div>
                <p v-if="composeSenderAlias?.sendingUnavailable" role="alert">
                  This sender could not be verified. Please try again before sending.
                </p>
                <p v-if="composeSenderAlias?.personalAliasUnavailableReason" role="status">
                  {{ composeSenderAlias.personalAliasUnavailableReason }}
                </p>
                <input
                  v-if="showCcField"
                  v-model="composeCc"
                  type="text"
                  class="msg-hub-subject"
                  placeholder="Cc — type a name or email, pick from staff"
                  list="msg-hub-staff-suggest"
                  @input="onCcBccInput('cc')"
                />
                <input
                  v-if="showBccField"
                  v-model="composeBcc"
                  type="text"
                  class="msg-hub-subject"
                  placeholder="Bcc — type a name or email, pick from staff"
                  list="msg-hub-staff-suggest"
                  @input="onCcBccInput('bcc')"
                />
                <datalist id="msg-hub-staff-suggest">
                  <option
                    v-for="s in staffSuggest"
                    :key="s.email"
                    :value="s.email"
                  >
                    {{ s.displayName }}{{ s.agencyName ? ` · ${s.agencyName}` : '' }}
                  </option>
                </datalist>
                <ul v-if="composeAttachments.length" class="msg-hub-attach-list">
                  <li v-for="(f, i) in composeAttachments" :key="i">
                    {{ f.filename }}
                    <button type="button" @click="composeAttachments.splice(i, 1)">×</button>
                  </li>
                </ul>
              </template>
              <input
                v-if="sendMethod === 'secure'"
                v-model="composeSubject"
                type="text"
                class="msg-hub-subject"
                placeholder="Subject (required for a new conversation)"
                :required="newSecureSubject" maxlength="200" aria-label="Secure conversation subject"
              />
              <label v-if="newSecureSubject && familySecureCompose" class="msg-hub-secure-review"><input v-model="newSecureReviewed" type="checkbox" /> I understand this new conversation is encrypted and shared with everyone listed above. Messages are not therapy; private matters belong in a scheduled private session.</label>
              <div
                v-if="smartReply || smartReplyLoading"
                class="msg-hub-smart-reply"
              >
                <span class="msg-hub-smart-label">Suggested reply</span>
                <p v-if="smartReplyLoading" class="msg-hub-smart-text loading">Thinking…</p>
                <p v-else class="msg-hub-smart-text">{{ smartReply }}</p>
                <button
                  v-if="smartReply && !smartReplyLoading"
                  type="button"
                  class="btn btn-ghost btn-sm"
                  @click="applySmartReply"
                >
                  Apply suggestion
                </button>
              </div>
              <HubEmailBodyEditor
                v-if="sendMethod === 'email'"
                ref="emailEditorEl"
                v-model="composeBody"
                :placeholder="composerPlaceholder"
                @attach-files="onAttachFiles"
                @attach-images="onAttachFiles"
              />
              <textarea
                v-else
                ref="composeEl"
                v-model="composeBody"
                rows="3"
                :placeholder="composerPlaceholder"
                :disabled="sending || (sendMethod==='internal' && (hubDraftLookupPending || hubDraftState==='loading' || hubDraftState==='review'))"
                @keydown.meta.enter.prevent="send"
                @keydown.ctrl.enter.prevent="send"
              />
              <div v-if="hubDraftState || hubDraftLookupPending" class="msg-hub-draft-hint" role="status">
                <span v-if="hubDraftLookupPending || hubDraftState==='loading'">Checking saved draft…</span>
                <span v-else-if="hubDraftState==='saved' && composeBody">Text draft saved privately</span>
                <span v-else-if="hubDraftState==='dirty' || hubDraftState==='saving'">Saving text draft…</span>
                <span v-else-if="hubDraftState==='unsupported'">This conversation does not support saved text drafts across reload.</span>
                <span v-else-if="hubDraftState==='target_changed'">The saved draft destination changed or is unavailable. Do not send this writing from another thread; reopen the original conversation or contact Support.</span>
                <span v-else-if="hubDraftState==='error'">Saved draft unavailable. Keep this page open. <button type="button" :disabled="sending" @click="retryHubDraft">Retry save / check</button></span>
                <span v-else-if="hubDraftState==='conflict'">Saved draft changed. <button type="button" :disabled="sending" @click="resolveHubDraft('local')">Keep my writing</button> <button type="button" :disabled="sending" @click="resolveHubDraft('remote')">Use saved draft</button></span>
                <span v-else-if="hubDraftState==='review'">Previous send requires review. <button v-if="hubDraftReceipt?.available" type="button" :disabled="sending || hubDraftReceipt.evidence?.kind==='checking'" @click="hubDraftSync.checkReviewEvidence()">Check recorded send</button> <span v-if="hubDraftReceipt?.evidence?.kind==='recorded'">Recorded as message #{{ hubDraftReceipt.evidence.messageId }}. Do not resend. This does not confirm delivery or reading.</span><span v-else-if="hubDraftReceipt?.evidence?.kind==='unknown'">No matching receipt. The outcome is still uncertain; do not infer that it was not sent.</span><span v-else-if="hubDraftReceipt?.evidence?.kind==='changed'">Saved revision changed; reload the saved draft before reviewing.</span><span v-else-if="hubDraftReceipt?.evidence?.kind==='unavailable'">Receipt unavailable. Do not infer that it was not sent.</span><span v-else-if="hubDraftReceipt?.evidence?.kind==='checking'">Checking receipt…</span> <button type="button" :disabled="sending" @click="loadTimeline(selected.personKey,{markRead:false})">Check conversation</button> <button type="button" :disabled="sending" @click="resolveHubDraft('remote')">Use saved text</button> <button type="button" :disabled="sending || hubDraftReceipt?.evidence?.kind==='recorded'" @click="resolveHubSendReview(false)">I checked — not sent</button> <button type="button" :disabled="sending" @click="resolveHubSendReview(true)">I checked — discard draft</button></span>
                <span v-if="hubDraftTarget && chatStagedAttachments.length"> Attachments are not saved across reload.</span>
              </div>
              <div v-if="hubSendStatus" role="alert" class="msg-hub-error inline">{{ hubSendStatus.message }}
                <button v-if="canRetryConversaSend(hubSendStatus) && hubDraftState!=='review'" type="button" :disabled="sending" @click="send()">Retry</button>
                <button v-if="hubSendStatus.kind==='review' && hubDraftState!=='review'" type="button" :disabled="sending" @click="resolveHubSendReview(false)">I checked — not sent</button>
                <button v-if="['review','recorded'].includes(hubSendStatus.kind) && hubDraftState!=='review'" type="button" :disabled="sending" @click="resolveHubSendReview(true)">Discard reviewed draft</button>
              </div>
              <MessageLinkControl v-if="sendMethod !== 'email'" :textarea="composeEl" :disabled="sending" />
              <div
                v-if="sendMethod === 'internal' || sendMethod === 'secure'"
                class="msg-hub-chat-tools"
              >
                <ul v-if="chatStagedAttachments.length" class="msg-hub-attach-list chat">
                  <li v-for="(f, i) in chatStagedAttachments" :key="f.filePath || i">
                    {{ f.originalFilename || 'File' }}
                    <button type="button" @click="chatStagedAttachments.splice(i, 1)">×</button>
                  </li>
                </ul>
                <div class="msg-hub-chat-tool-row">
                  <div class="msg-hub-emoji-wrap">
                    <button
                      type="button"
                      class="msg-hub-tool-btn"
                      :class="{ active: emojiPickerOpen }"
                      title="Insert emoji"
                      @click.stop="emojiPickerOpen = !emojiPickerOpen"
                    >
                      🙂
                    </button>
                    <div v-if="emojiPickerOpen" class="msg-hub-emoji-picker" @click.stop>
                      <div v-for="group in EMOJI_GRID" :key="group.label" class="msg-hub-emoji-group">
                        <div class="msg-hub-emoji-group-label">{{ group.label }}</div>
                        <div class="msg-hub-emoji-row">
                          <button
                            v-for="e in group.emojis"
                            :key="e"
                            type="button"
                            class="msg-hub-emoji-btn"
                            @click="insertEmoji(e)"
                          >{{ e }}</button>
                        </div>
                      </div>
                    </div>
                  </div>
                  <label class="msg-hub-tool-btn" title="Attach file">
                    📎
                    <input type="file" multiple hidden :disabled="uploadingChatAttach" @change="onChatAttachFiles" />
                  </label>
                  <span v-if="uploadingChatAttach" class="msg-hub-muted">Uploading…</span>
                </div>
              </div>
              <div class="msg-hub-compose-actions">
                <span class="msg-hub-muted">Via {{ methodLabel(sendMethod) || '…' }}</span>
                <span v-if="draftSaveHint" class="msg-hub-draft-hint">{{ draftSaveHint }}</span>
                <label class="msg-hub-delay-label">
                  Undo delay
                  <select v-model.number="undoDelaySeconds" class="msg-hub-delay-select">
                    <option v-for="opt in undoDelayOptions" :key="opt.value" :value="opt.value">
                      {{ opt.label }}
                    </option>
                  </select>
                </label>
                <div ref="sendSplitEl" class="msg-hub-send-split" :class="{ open: showSchedule }">
                  <button
                    type="button"
                    class="btn btn-primary msg-hub-send-main"
                    :disabled="sending || !canSendCompose || !activeMethod?.available"
                    :title="sendQueueReason || undefined"
                    @click="send"
                  >
                    <span class="msg-hub-send-main-label">{{ sendButtonLabel }}</span>
                    <span v-if="sendQueueReason" class="msg-hub-send-main-why">{{ sendQueueReason }}</span>
                  </button>
                  <button
                    type="button"
                    class="btn btn-primary msg-hub-send-caret"
                    aria-label="Send options"
                    aria-haspopup="menu"
                    :aria-expanded="showSchedule ? 'true' : 'false'"
                    :disabled="sending || !canSendCompose || !activeMethod?.available"
                    @click.stop="toggleSendMenu"
                  >
                    ▾
                  </button>
                  <div v-if="showSchedule" class="msg-hub-schedule-menu" role="menu" @click.stop>
                    <button type="button" role="menuitem" @click="pickSchedule(null); send()">
                      <span class="msg-hub-menu-title">Send now</span>
                      <span class="msg-hub-menu-sub">Uses the undo delay above</span>
                    </button>
                    <button
                      v-if="senderOutsideHours"
                      type="button"
                      role="menuitem"
                      @click="queueAndSend('next_available')"
                    >
                      <span class="msg-hub-menu-title">During my availability hours</span>
                      <span class="msg-hub-menu-sub">Hold until you’re back on the clock</span>
                    </button>
                    <button type="button" role="menuitem" @click="queueAndSend('in_1_hour')">
                      <span class="msg-hub-menu-title">In 1 hour</span>
                      <span class="msg-hub-menu-sub">Schedule send</span>
                    </button>
                    <button type="button" role="menuitem" @click="queueAndSend('tomorrow_9am')">
                      <span class="msg-hub-menu-title">Tomorrow 9am</span>
                      <span class="msg-hub-menu-sub">Schedule send</span>
                    </button>
                    <button type="button" role="menuitem" @click="queueAndSend('monday_9am')">
                      <span class="msg-hub-menu-title">Next Monday 9am</span>
                      <span class="msg-hub-menu-sub">Schedule send</span>
                    </button>
                    <button type="button" role="menuitem" @click="openSetTimePicker">
                      <span class="msg-hub-menu-title">Set time</span>
                      <span class="msg-hub-menu-sub">Pick a day and time</span>
                    </button>
                    <div v-if="showSetTimePicker" class="msg-hub-set-time" @click.stop>
                      <label class="msg-hub-set-time-label">
                        Send at
                        <input v-model="customScheduleLocal" type="datetime-local" class="msg-hub-set-time-input" />
                      </label>
                      <p v-if="customSchedulePreviewLabel" class="msg-hub-menu-sub msg-hub-set-time-preview">
                        {{ customScheduleSnapped ? 'Unavailable then — will send' : 'Will send' }}
                        {{ customSchedulePreviewLabel }}
                      </p>
                      <p v-else-if="customSchedulePreviewLoading" class="msg-hub-menu-sub">Checking availability…</p>
                      <div class="msg-hub-set-time-actions">
                        <button type="button" class="btn btn-ghost" @click="showSetTimePicker = false">Cancel</button>
                        <button
                          type="button"
                          class="btn btn-primary"
                          :disabled="!customScheduleLocal || customSchedulePreviewLoading"
                          @click="confirmSetTimeAndSend"
                        >
                          Queue send
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <p v-if="senderOutsideHours" class="msg-hub-muted msg-hub-sender-avail">
                {{ selected?.senderGate?.message || "You're outside your availability hours." }}
                Guardians and families still get mail when you send — open the send ▾ menu and choose
                <strong>During my availability hours</strong>
                if you want to wait.
                <router-link v-if="myWorkSchedulePath" :to="myWorkSchedulePath" class="msg-hub-inline-link">
                  Edit availability hours
                </router-link>
              </p>
              <div
                v-if="sendMethod === 'email' && signaturePreview?.eligible && signaturePreview?.html"
                class="msg-hub-sig-preview"
              >
                <div class="msg-hub-sig-preview-head">
                  <span>Email signature preview</span>
                  <span v-if="!signaturePreview.enabled" class="msg-hub-muted">Off on profile</span>
                </div>
                <p class="msg-hub-muted msg-hub-sig-preview-note">
                  Recipients get a live <strong>Report misdirected email</strong> button in this footer (unique link per send). The preview button is a sample only.
                </p>
                <div class="msg-hub-sig-preview-body" v-html="signaturePreview.html" />
              </div>
              <EmailDeliveryChoice :info="availabilityPrompt" :busy="sending" @choose="send({deliveryChoice:$event})" @cancel="availabilityPrompt=null" />
              <p v-if="sendError" class="msg-hub-error inline">{{ sendError }}</p>
            </div>
          </template>

          <template v-else-if="conversationPreview">
            <header class="msg-hub-thread-head">
              <button type="button" class="msg-hub-back-list" @click="backToList">← List</button>
              <div class="msg-hub-thread-head-main">
                <h3>{{ conversationThreadTitle(selectedConversation) }}</h3>
                <p class="msg-hub-muted">
                  {{ selectedConversation?.primary_participant_email || 'Inbox conversation' }}
                  <span v-if="isConversationSnoozed(selectedConversation)" class="msg-hub-snooze-until">
                    · Snoozed until {{ formatTime(selectedConversation.snoozed_until) }}
                  </span>
                </p>
              </div>
              <div v-if="selectedConversation?.id && !ticketedEmailPreview" class="msg-hub-thread-actions">
                <div class="msg-hub-snooze-wrap">
                  <button
                    type="button"
                    class="msg-hub-snooze-btn lg"
                    :class="{ on: isConversationSnoozed(selectedConversation) }"
                    title="Snooze"
                    @click="toggleSnoozeMenu(`thread-${selectedConversation.id}`)"
                  >
                    ⏰ Snooze
                  </button>
                  <div
                    v-if="snoozeMenuFor === `thread-${selectedConversation.id}`"
                    class="msg-hub-snooze-menu end"
                  >
                    <button type="button" @click="snoozeConversation(selectedConversation, '1h')">1 hour</button>
                    <button type="button" @click="snoozeConversation(selectedConversation, 'later_today')">Later today</button>
                    <button type="button" @click="snoozeConversation(selectedConversation, 'tomorrow')">Tomorrow 9am</button>
                    <button type="button" @click="snoozeConversation(selectedConversation, 'next_week')">Next week</button>
                    <button
                      v-if="isConversationSnoozed(selectedConversation)"
                      type="button"
                      @click="snoozeConversation(selectedConversation, null)"
                    >
                      Clear snooze
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  class="btn btn-ghost btn-sm msg-hub-mark-unread"
                  title="Put this conversation back in Unread"
                  @click="markSelectedUnread"
                >
                  Mark unread
                </button>
                <button
                  type="button"
                  class="msg-hub-star-btn lg"
                  :class="{ on: !!selectedConversation.starred }"
                  :title="selectedConversation.starred ? 'Unstar' : 'Star'"
                  @click="toggleConversationStar(selectedConversation)"
                >
                  {{ selectedConversation.starred ? '★' : '☆' }}
                </button>
              </div>
            </header>
            <EmailWorkPanel v-if="conversationPreview.conversation?.channel === 'email'" :conversation="conversationPreview.conversation"
              :activity-id="conversationPreview.emailWorkActivityId" :viewer-id="authStore.user?.id"
              @updated="refreshEmailWork" @refresh="refreshEmailWork" />
            <div v-if="ticketedEmailPreview && selectedConversation?.message_category !== 'email_notifications'" class="msg-hub-ticket-panel">
              <GroupEmailBadge v-if="isTicketedGroup(conversationPreview.conversation)" :mailbox="conversationPreview.conversation" />
              <button v-if="conversationPreview.conversation.support_ticket_id" type="button" class="btn btn-primary" @click="openPreviewTicket">Reply to email</button>
              <span>Replies use this email’s existing shared conversation.</span>
              <button v-if="canArchivePreviewTicket" type="button" class="btn btn-secondary" :disabled="closingPreviewTicket" @click="closePreviewTicketWithoutReply">{{ closingPreviewTicket ? 'Resolving…' : 'Resolve & archive' }}</button>
            </div>
            <ConversaBadge v-else-if="selectedConversation?.message_category === 'email_notifications'" type="email_notification" />
            <div v-if="isUnknownConversation" class="msg-hub-unknown-banner">
              <div>
                <strong>Unknown sender</strong>
                <p>
                  This address isn’t in your known contacts. Mark them known and add to contacts to bring
                  unread mail into Unread.
                </p>
              </div>
              <button type="button" class="btn btn-primary" @click="openResolveUnknown">
                Mark known &amp; add to contacts
              </button>
            </div>
            <section v-if="threadFiling && threadFiling.conversationId === conversationPreview.conversation?.id" class="msg-hub-empty" role="dialog" aria-label="File conversation with clients">
              <p>Select every client discussed in this thread. Existing record links are retained.</p>
              <label v-for="client in threadFiling.clients" :key="client.id"><input type="checkbox" v-model="threadFiling.clientIds" :value="client.id" /> {{ client.name }}</label>
              <p v-if="!threadFiling.clients.length">No accessible client records match these participants. You can still read and reply to the email.</p>
              <button type="button" class="btn btn-primary" :disabled="!threadFiling.clientIds.length" @click="saveThreadFiling">Save to selected client records</button>
              <button type="button" class="btn" @click="threadFiling=null">Close</button>
            </section>
            <EmailThreadReader v-if="conversationPreview.conversation?.channel === 'email'" :conversation="conversationPreview.conversation" :messages="conversationPreview.messages || []"
              :has-older="!!conversationPreview.nextBeforeId" :loading-older="loadingEmailHistory"
              :read-only="ticketedEmailPreview"
              @compose="composeEmail" @unread="markSelectedUnread" @older="loadEarlierEmail"
              :can-print="true" :can-file="true" @file="openThreadFiling" @print="printReaderThread" @attachment="downloadReaderAttachment" @like="likeReaderMessage" />
            <template v-else-if="conversationPreview.conversation?.channel === 'sms'">
              <div class="msg-hub-timeline msg-hub-sms-timeline">
                <article v-for="msg in conversationPreview.messages || []" :key="msg.id" class="msg-hub-bubble"
                  :class="{ 'msg-hub-sms-outbound': String(msg.direction).toLowerCase() === 'outbound' }">
                  <p class="msg-hub-bubble-body"><MessageLinkText :text="msg.body_text || msg.subject" /></p>
                  <span v-if="msg.direction === 'outbound' && !msg.is_internal_note" class="msg-hub-sent-tag">{{ smsDeliveryLabel(msg.send_status) }}</span>
                  <time>{{ formatTime(msg.sent_at || msg.created_at) }}</time>
                </article>
              </div>
              <form class="msg-hub-sms-reply" @submit.prevent="replyReaderSms">
                <div class="msg-hub-sms-route">
                  <span><strong>From</strong> {{ smsLineLabel(conversationPreview.conversation.sms) || 'Original sending line' }}</span>
                  <span><strong>To</strong> {{ conversationThreadTitle(conversationPreview.conversation) }}<template v-if="conversationPreview.conversation.sms?.recipientEnding"> · ending in {{ conversationPreview.conversation.sms.recipientEnding }}</template></span>
                </div>
                <template v-if="readerSmsEligibility?.eligible">
                  <label class="msg-hub-sms-reply-input">Reply
                    <textarea ref="readerSmsInput" v-model="readerSmsText" rows="3" maxlength="1600" placeholder="Write a text message…" :disabled="sending" required />
                  </label>
                  <MessageLinkControl :textarea="readerSmsInput" :disabled="sending" />
                </template>
                <p v-else role="status">{{ readerSmsEligibility?.message || 'Checking whether this recipient can receive texts…' }}</p>
                <div class="msg-hub-sms-reply-actions">
                  <button v-if="readerSmsEligibility?.eligible" type="submit" class="btn btn-primary" :disabled="sending || !readerSmsText.trim()">{{ sending ? 'Sending…' : 'Send text' }}</button>
                  <button v-else-if="readerSmsEligibility" type="button" class="btn btn-secondary" @click="openNewConversation('sms')">New SMS</button>
                </div>
              </form>
            </template>
            <div v-else class="msg-hub-timeline">
              <article v-for="msg in conversationPreview.messages || []" :key="msg.id" class="msg-hub-bubble">
                <p class="msg-hub-bubble-body"><MessageLinkText :text="msg.body_text || msg.subject" /></p>
                <time>{{ formatTime(msg.sent_at || msg.created_at) }}</time>
              </article>
            </div>
          </template>

          <div v-else-if="selectedConversation" class="msg-hub-thread-empty">
            <p role="status">{{ loadingEmail ? 'Opening conversation…' : 'This conversation could not be loaded.' }}</p>
            <button v-if="!loadingEmail" type="button" class="btn btn-secondary" @click="pickConversation(selectedConversation)">Try again</button>
          </div>
          <div v-else class="msg-hub-thread-empty">
            <h3>{{ isTicketQueue ? 'Select a ticket' : 'Who do you want to reach?' }}</h3>
            <p>
              {{ isTicketQueue ? 'Open a ticket from the list to read or respond.' : 'Browse your clients by name or school, open someone recent, or search by name, email, or phone.' }}
            </p>
            <button v-if="!isTicketQueue && !selectedReviewCategory" type="button" class="btn btn-primary" @click="openNewConversation()" :disabled="channelNeedsActivation" :title="channelActivationMessage || newMessageLabel">
              + {{ newMessageLabel }}
            </button>
          </div>
        </section>

        <aside class="msg-hub-context" aria-label="Context">
          <template v-if="selected">
            <section class="msg-hub-panel">
              <h3>Profile</h3>
              <div class="msg-hub-profile-head">
                <div class="msg-hub-avatar lg" aria-hidden="true">
                  <img v-if="selected.photoUrl" :src="photoSrc(selected.photoUrl)" :alt="''" />
                  <img
                    v-else-if="rowAvatarIcon(selected)"
                    class="msg-hub-avatar-tenant"
                    :src="photoSrc(rowAvatarIcon(selected))"
                    :alt="''"
                  />
                  <span v-else>{{ initials(selected.displayName) }}</span>
                </div>
                <div>
                  <p class="msg-hub-profile-name">
                    <button
                      v-if="clientProfilePath"
                      type="button"
                      class="msg-hub-name-link"
                      @click="openClientProfile"
                    >
                      {{ selected.displayName }}
                    </button>
                    <template v-else>{{ selected.displayName }}</template>
                  </p>
                  <p class="msg-hub-muted">
                    <span
                      v-if="agencyLabel(selected)"
                      class="msg-hub-agency"
                      :class="{ 'msg-hub-agency-other': isOtherAgency(selected) }"
                    >{{ agencyLabel(selected) }}</span>
                    <span v-if="agencyLabel(selected) && personRoleLabel(selected)"> · </span>
                    {{ personRoleLabel(selected) }}
                  </p>
                </div>
              </div>
              <ul class="msg-hub-kv">
                <li v-if="agencyLabel(selected)"><span>Agency</span><strong>{{ agencyLabel(selected) }}</strong></li>
                <li v-if="selected.schoolNames?.length"><span>School</span><strong>{{ selected.schoolNames.join(' · ') }}</strong></li>
                <template v-if="isAgencyStaffSelection">
                  <li>
                    <span>Work email</span>
                    <strong v-if="staffWorkEmail">{{ staffWorkEmail }}</strong>
                    <strong v-else class="msg-hub-missing">None on file</strong>
                  </li>
                  <li>
                    <span>Work phone</span>
                    <strong v-if="selected.workPhone">{{ selected.workPhone }}</strong>
                    <strong v-else class="msg-hub-missing">None on file</strong>
                  </li>
                  <li>
                    <span>Extension</span>
                    <strong v-if="selected.workPhoneExtension">{{ selected.workPhoneExtension }}</strong>
                    <strong v-else class="msg-hub-missing">None on file</strong>
                  </li>
                  <li>
                    <span>Office</span>
                    <strong v-if="selected.workLocation">{{ selected.workLocation }}</strong>
                    <strong v-else class="msg-hub-missing">None on file</strong>
                  </li>
                </template>
                <template v-else>
                  <li v-if="selected.email"><span>Email</span><strong>{{ selected.email }}</strong></li>
                  <li v-else-if="talkingToGuardianEmail">
                    <span>Email</span>
                    <strong>{{ talkingToGuardianEmail }}</strong>
                    <em class="msg-hub-kv-hint"> (guardian)</em>
                  </li>
                  <li v-else-if="isClientSelection">
                    <span>Email</span>
                    <strong class="msg-hub-missing">None on client record</strong>
                  </li>
                  <li v-if="selected.phone"><span>Phone</span><strong>{{ selected.phone }}</strong></li>
                </template>
                <li>
                  <span>Preferred</span>
                  <strong>{{ methodLabel(selected.preferredMethod) || '—' }}</strong>
                </li>
              </ul>
              <div class="msg-hub-context-actions">
                <button
                  v-if="clientProfilePath"
                  type="button"
                  class="btn btn-secondary btn-xs"
                  @click="openClientProfile"
                >
                  Open client profile
                </button>
                <router-link
                  v-else-if="profilePath"
                  class="btn btn-secondary btn-xs"
                  :to="profilePath"
                >
                  View profile
                </router-link>
                <button type="button" class="btn btn-secondary btn-xs" @click="createReminderStub">
                  Create reminder
                </button>
              </div>
              <p v-if="reminderNotice" class="msg-hub-muted pad-top">{{ reminderNotice }}</p>
            </section>

            <section v-if="clientMessaging" class="msg-hub-panel">
              <h3>Client &amp; guardians</h3>
              <p v-if="sendMethod === 'secure'" class="msg-hub-muted">All guardians with access and the authorized care team share this secure conversation.</p>
              <div class="msg-hub-party-card">
                <router-link
                  v-if="clientProfilePath"
                  class="msg-hub-name-link"
                  :to="clientProfilePath"
                >
                  <strong>{{ clientMessaging.clientName }}</strong>
                </router-link>
                <strong v-else>{{ clientMessaging.clientName }}</strong>
                <span class="msg-hub-muted">Client</span>
                <span class="msg-hub-portal-flag" :class="{ on: clientMessaging.clientHasPortal }">
                  {{ clientMessaging.clientHasPortal ? 'Portal access' : 'No portal access' }}
                </span>
                <label v-if="clientMessaging.clientHasPortal && sendMethod !== 'secure'" class="msg-hub-party-check">
                  <input v-model="includeClientOnSend" type="checkbox" />
                  Include client on send
                </label>
              </div>
              <div
                v-for="g in clientMessaging.guardians"
                :key="g.userId"
                class="msg-hub-party-card"
                :class="{ active: Number(talkingToUserId) === Number(g.userId) }"
                @click="sendMethod !== 'secure' && (talkingToUserId = g.userId, onTalkingToChange())"
              >
                <strong>{{ g.displayName }}</strong>
                <span class="msg-hub-muted">{{ g.relationshipTitle || 'Guardian' }}</span>
                <span class="msg-hub-portal-flag" :class="{ on: g.portalAccess }">
                  {{ g.portalAccess ? 'Portal access' : 'No portal' }}
                </span>
                <button
                  v-if="!g.portalAccess && (g.canInviteToPortal || g.email)"
                  type="button"
                  class="btn btn-secondary btn-xs"
                  :disabled="portalInviteBusy"
                  @click.stop="sendPortalInviteForGuardian(g)"
                >
                  Invite to portal
                </button>
                <label v-if="sendMethod !== 'secure'" class="msg-hub-party-check" @click.stop>
                  <input
                    type="checkbox"
                    :checked="Number(talkingToUserId) === Number(g.userId) || participantExtraIds.includes(g.userId)"
                    @change="toggleGuardianParticipant(g, $event.target.checked)"
                  />
                  Participant
                </label>
              </div>
            </section>
            <section class="msg-hub-panel">
              <h3>Methods</h3>
              <ul class="msg-hub-methods">
                <li v-for="m in methodButtons" :key="m.id" :class="{ off: !m.available }">
                  <strong>{{ methodLabel(m.id) }}</strong>
                  <span>{{ m.available ? (m.recommended ? 'Recommended' : 'Available') : (m.reason || 'Not available yet') }}</span>
                </li>
              </ul>
              <button
                v-if="canSendPortalInvite"
                type="button"
                class="btn btn-primary btn-xs msg-hub-invite-side"
                :disabled="portalInviteBusy"
                @click="sendPortalInvite"
              >
                {{ portalInviteBusy ? 'Sending…' : 'Send portal invitation' }}
              </button>
            </section>
            <section class="msg-hub-panel">
              <h3>Recent files</h3>
              <p v-if="linkedSecureClientContext" class="msg-hub-muted">Open the selected client’s Documents to review files.</p>
              <div v-else-if="loadingContext" class="msg-hub-muted">Loading…</div>
              <ul v-else-if="recentFiles.length" class="msg-hub-side-list">
                <li v-for="f in recentFiles" :key="f.id">
                  <button v-if="f.downloadPath" class="btn btn-link" @click="downloadHubAttachment($event, f)">{{ f.name }}</button>
                  <a v-else-if="f.url" :href="f.url" target="_blank" rel="noopener">{{ f.name }}</a>
                  <span v-else>{{ f.name }}</span>
                  <time>{{ formatTime(f.createdAt) }}</time>
                </li>
              </ul>
              <p v-else class="msg-hub-muted">No recent files.</p>
            </section>
            <section class="msg-hub-panel">
              <h3>Recent activity</h3>
              <p v-if="linkedSecureClientContext" class="msg-hub-muted">Review activity from the selected client’s chart.</p>
              <div v-else-if="loadingContext" class="msg-hub-muted">Loading…</div>
              <ul v-else-if="recentActivity.length" class="msg-hub-side-list">
                <li v-for="a in recentActivity" :key="a.id">
                  <strong>{{ a.label }}</strong>
                  <span class="msg-hub-muted">{{ a.preview }}</span>
                  <time>{{ formatTime(a.createdAt) }}</time>
                </li>
              </ul>
              <p v-else class="msg-hub-muted">No recent activity.</p>
            </section>
          </template>
          <section v-else class="msg-hub-panel msg-hub-panel-muted">
            <p>Select a person to see contact details, files, and activity.</p>
          </section>
          <section class="msg-hub-panel msg-hub-banner">
            <p>Choose a channel above to focus your inbox. Each email subject opens its own conversation.</p>
          </section>
        </aside>
      </div>
    </div>

    <HubSmsComposer v-if="showSmsComposer" :agency-id="agencyId" :viewer-id="authStore.user?.id" @close="showSmsComposer = false" @sent="onNewSmsSent" />

    <StartConversationModal
      v-if="showNew"
      :agency-id="agencyId"
      :channel="newConversationChannel"
      all-client-agencies allow-caseload-email portaled :initial-client="emailEntryClient"
      @close="showNew = false; emailEntryClient = null"
      @pick="startConversationWithPerson"
      @email-caseload="emailMyClients"
      @open-group="onOpenGroupFromModal"
    />

    <ResolveUnknownSenderModal
      v-if="showResolveUnknown && selectedConversation?.id && agencyId"
      :agency-id="agencyId"
      :conversation-id="selectedConversation.id"
      :sender-email="selectedConversation.primary_participant_email || ''"
      :sender-name="selectedConversation.primary_participant_name || ''"
      @close="showResolveUnknown = false"
      @resolved="onUnknownResolved"
    />

    <div v-if="sendConfirmOpen" class="msg-hub-modal" @click.self="cancelSendConfirm">
      <div class="msg-hub-modal-card" role="dialog" aria-labelledby="msg-hub-confirm-title">
        <header>
          <h3 id="msg-hub-confirm-title">Confirm recipients</h3>
          <button type="button" class="msg-hub-modal-close" @click="cancelSendConfirm">×</button>
        </header>
        <p class="msg-hub-muted">
          Send to <strong>{{ talkingToLabel || selected?.displayName }}</strong> only, or the same message to all portal guardians
          <template v-if="clientMessaging?.clientHasPortal">
            (optionally include the client).
          </template>
        </p>
        <label v-if="clientMessaging?.clientHasPortal" class="msg-hub-party-check pad">
          <input v-model="includeClientOnSend" type="checkbox" />
          Also include client
        </label>
        <div class="msg-hub-confirm-actions">
          <button type="button" class="btn btn-secondary" @click="cancelSendConfirm">Cancel</button>
          <button type="button" class="btn btn-secondary" @click="confirmSendThisGuardianOnly">
            This guardian only
          </button>
          <button
            v-if="(clientMessaging?.portalGuardians || []).length > 1"
            type="button"
            class="btn btn-primary"
            @click="confirmSendAllPortalGuardians"
          >
            All portal guardians
          </button>
          <button
            v-else
            type="button"
            class="btn btn-primary"
            @click="confirmSendThisGuardianOnly"
          >
            Send
          </button>
        </div>
      </div>
    </div>

    <div v-if="showHubSettings" class="msg-hub-modal" @click.self="showHubSettings = false">
      <div class="msg-hub-modal-card msg-hub-settings-card" role="dialog" aria-labelledby="msg-hub-settings-title">
        <header>
          <h3 id="msg-hub-settings-title">Send delay settings</h3>
          <button type="button" class="msg-hub-modal-close" @click="showHubSettings = false">×</button>
        </header>
        <p class="msg-hub-muted">
          Every send waits this long so you can undo and edit. Default is 20 seconds; maximum is 10 minutes.
          Scheduled sends and availability holds also appear under Queued.
        </p>
        <div class="msg-hub-settings-grid">
          <label>
            Email
            <select v-model.number="sendDelayPrefs.email">
              <option v-for="opt in undoDelayOptions" :key="'e-' + opt.value" :value="opt.value">
                {{ opt.label }}
              </option>
            </select>
          </label>
          <label>
            Secure message
            <select v-model.number="sendDelayPrefs.secure">
              <option v-for="opt in undoDelayOptions" :key="'s-' + opt.value" :value="opt.value">
                {{ opt.label }}
              </option>
            </select>
          </label>
          <label>
            Direct message
            <select v-model.number="sendDelayPrefs.internal">
              <option v-for="opt in undoDelayOptions" :key="'i-' + opt.value" :value="opt.value">
                {{ opt.label }}
              </option>
            </select>
          </label>
          <label>
            SMS
            <select v-model.number="sendDelayPrefs.sms">
              <option v-for="opt in undoDelayOptions" :key="'m-' + opt.value" :value="opt.value">
                {{ opt.label }}
              </option>
            </select>
          </label>
        </div>
        <div class="msg-hub-confirm-actions">
          <button type="button" class="btn btn-secondary" @click="showHubSettings = false">Cancel</button>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="savingDelayPrefs"
            @click="saveSendDelayPrefs"
          >
            {{ savingDelayPrefs ? 'Saving…' : 'Save' }}
          </button>
        </div>
      </div>
    </div>
  </div>
  <PersonalChatArchive v-if="showPersonalChatArchive && authStore.user?.id" :viewer-id="authStore.user.id"
    @close="showPersonalChatArchive = false" @open="openArchivedChat" @updated="refreshAfterPersonalArchive" />
  <TicketDetailModal v-if="activeTicketId" :ticket-id="activeTicketId" :agency-id="activeTicketAgencyId" :has-next="hasNextReader && !readerNavigating" :fullscreen="readerFullscreen" @next="navigateReader(1)" @fullscreen="readerFullscreen = !readerFullscreen" @loaded="onTicketLoaded" @close="closeTicketModal" @updated="refreshMail({ quiet: true })" />
  <Teleport to="body"><aside v-if="hoverEmail" class="email-hover-preview" role="tooltip" :style="{top:hoverEmail.top+'px',left:hoverEmail.left+'px'}" @mouseenter="clearTimeout(hidePreviewTimer)" @mouseleave="scheduleHidePreview">
    <strong>{{ hoverEmail.subject || '(No subject)' }}</strong><pre>{{ hoverEmail.body || 'Loading message…' }}</pre>
  </aside></Teleport>
  </Teleport>
</template>

<script setup>
import { smsDeliveryLabel } from '../../utils/smsDeliveryPresentation.js';
import MessageLinkText from './MessageLinkText.vue';
import MessageLinkControl from './MessageLinkControl.vue';
import QaRecipientEmailInbox from './QaRecipientEmailInbox.vue';
import EmailDeliveryChoice from './EmailDeliveryChoice.vue';
import ConversaBrand from '../../components/conversa/ConversaBrand.vue';
import SecureMessageBanner from '../conversa/SecureMessageBanner.vue';
import SecureFamilyAudience from '../session-comments/SecureFamilyAudience.vue';
import ConversaIcon from '../../components/conversa/ConversaIcon.vue';
import ConversaBadge from '../../components/conversa/ConversaBadge.vue';
import ConversaMailbox from '../conversa/ConversaMailbox.vue';
import { downloadAttachment } from '../../utils/communicationAttachments';
import AuthorizedChatAttachment from './AuthorizedChatAttachment.vue';
import { groupEmailThreads, groupSecureTopics, emailComposeTarget, emailReplyRecipients } from '../../utils/messageThreads';
import { computed, nextTick, onMounted, onUnmounted, ref, useId, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import api, { messagingError } from '../../services/messagingApi';
import { useSessionLockStore } from '../../store/sessionLock';
import {openCommunicationPrint} from '../../utils/communicationPrint';
import EmailThreadReader from './EmailThreadReader.vue';
import { emailPreviewText } from '../../utils/emailReading';
import { clientContactSortOptions, sortClientContacts } from '../../utils/clientContactSorting';
import { openEmailComposer } from '../../utils/emailComposerWindow';
import { useEmailWorkspace } from '../../composables/useEmailWorkspace';
import { useAgencyStore } from '../../store/agency';
import { useCommunicationsCountsStore } from '../../store/communicationsCounts';
import { useAuthStore } from '../../store/auth';
import { canManageConversaTeam } from '../../constants/conversa';
import { toUploadsUrl } from '../../utils/uploadsUrl';
import { isTenantOrganizationType } from '../../utils/organizationTypes';
import { isClientRecipient, resolveClientEmail, composeClientEmail } from '../../utils/clientEmailComposer';
import StartConversationModal from './StartConversationModal.vue';
import HubSmsComposer from './HubSmsComposer.vue';
import { prepareConversaSubmission } from '../../utils/conversaSubmissionReview.js';
import { createConversaNativeDraftSync } from '../../utils/conversaNativeDraftSync.js';
import { beforeConversaDispatch, conversaDispatchFailure, createConversaSendRecovery, canRetryConversaSend, blocksConversaSend } from '../../utils/conversaSendRecovery.js';
import ResolveUnknownSenderModal from './ResolveUnknownSenderModal.vue';
import HubEmailBodyEditor from './HubEmailBodyEditor.vue';
import GroupEmailBadge from '../unifiedInbox/GroupEmailBadge.vue';
import { isGroupEmail, isTicketedGroup } from '../../utils/groupEmailPresentation';
import { canAccessTicketDesk } from '../../utils/ticketAccess';
import TicketDetailModal from '../tickets/TicketDetailModal.vue';
import EmailWorkPanel from './EmailWorkPanel.vue';
import PersonalChatArchive from './PersonalChatArchive.vue';
import { mergeInboxSummaries, uniqueMessageRows, groupMailboxes } from '../../utils/messageWorkspace';
import { activeMemberships, conversaCompanyIds, isStandalonePlotline } from '../../utils/workingOrganization.js';
import { createConversaReadLane } from '../../utils/conversaReadLane';
import { createConversaReadContext } from '../../utils/conversaReadContext.js';
import { conversationBodyReadReceipt, earliestReadEpoch, responseReadEpoch, validReadEpoch } from '../../utils/conversaMessageReceipt.js';
import { lockMessageScroll } from '../../utils/messageScrollLock';

const readerSmsInput = ref(null);
const inboxChannel = ref('all');
const newConversationChannel = ref('all');
const emailEntryClient = ref(null);
function addClientEmail(person) {
  emailEntryClient.value = person; newConversationChannel.value = 'email'; showNew.value = true;
}
const newMessageLabel = computed(() => ({email:'New email',internal:'New direct message',secure:'New secure message',sms:'New SMS',calls:'Calls / Voicemails',group:'New group'})[inboxChannel.value] || 'New conversation');
const channelNeedsActivation = computed(() => inboxChannel.value === 'calls');
const channelActivationMessage = computed(() => ({
  calls: 'Calling and voicemail capture are not connected yet. Saved conversation records remain available here.'
})[inboxChannel.value] || '');
const inboxChannels = [{id:'all',label:'All'},{id:'email',label:'Email'},{id:'group',label:'Groups'},{id:'internal',label:'Direct message'},{id:'secure',label:'Secure'},{id:'sms',label:'SMS'},{id:'calls',label:'Calls / Voicemails'},{id:'channel',label:'Channels'}];
const departmentInboxes = ref([]), internalGroups = ref([]), selectedGroupInboxId = ref(null);
const claimState = ref(''), ticketFolder = ref('inbox'), scopedInboxCounts = ref(null), scopedCountScope = ref('');
const scopedSummary = computed(() => scopedCountScope.value === currentCountScope() ? scopedInboxCounts.value : null);
const groupedDepartmentInboxes = computed(() => groupMailboxes(departmentInboxes.value));
const visibleDepartmentInboxes = computed(() => groupedDepartmentInboxes.value.filter(box => String(selectedGroupInboxId.value) === String(box.id) || groupMailboxCount(box, 'unreadByInbox') > 0 || box.mailboxes.some(mailbox => ![false, 0, '0'].includes(mailbox.has_communications))));
const visibleInternalGroups = computed(() => internalGroups.value.filter(group => group.hasMessages || Number(group.unreadCount) > 0));
const selectedDepartment = computed(() => groupedDepartmentInboxes.value.find(box => String(box.id) === String(selectedGroupInboxId.value) || box.mailboxes.some(mailbox => String(mailbox.id) === String(selectedGroupInboxId.value))));
const ticketUnreadCounts = ref({ mine: 0, total: 0 });
const isTicketQueue = computed(() => ['my_tickets', 'tickets'].includes(navId.value));
function groupMailboxCount(box, field) { return box.mailboxes.reduce((sum, mailbox) => sum + Number(inboxCounts.value[field]?.[mailbox.id] || 0), 0); }
function selectTicketFolder(folder) {
  if (!['inbox', 'unread', 'open', 'closed'].includes(folder)) return;
  ticketFolder.value = folder;
  selectNav('inbox', navId.value);
}
function selectTicketQueue(id) { ticketFolder.value = 'inbox'; inboxChannel.value = 'all'; selectedGroupInboxId.value = null; selectedReviewCategory.value = null; claimState.value = ''; selectNav('inbox', id); }
function changeMessageScope() { closePerson(); scopedInboxCounts.value = null; selectedMessageKeys.value = []; void loadConversations(); }
function scopeInboxId(aid) { return selectedDepartment.value?.mailboxes.find(box => Number(box.agency_id) === Number(aid))?.id || (selectedDepartment.value ? null : selectedGroupInboxId.value); }
function scopeAgencyIds() {
  if (!selectedDepartment.value) return messageAgencyIds.value;
  // Department mailboxes can grant additional reviewed scopes independently
  // of the selector's tenant list. Preserve them unless explicitly disabled.
  const unavailable = new Set((agencyStore.userAgencies || []).filter(org =>
    isStandalonePlotline(org) || !activeMemberships([org]).length).map(org => Number(org.id)));
  return [...new Set(selectedDepartment.value.mailboxes.map(box => Number(box.agency_id || agencyId.value))
    .filter(id => id > 0 && !unavailable.has(id)))];
}
const claimedTicketNoticeCategory = 'claimed_ticket_notices';
const claimedTicketNoticeLabel = 'Claimed ticket notices';
const fullscreenInboxFilters = [
  { id: 'inbox', label: 'Inbox' },
  { id: 'unread', label: 'Unread' },
  { id: claimedTicketNoticeCategory, label: claimedTicketNoticeLabel }
];
const isClaimedEmail = row => !row.is_review_notice && row.channel === 'email'
  && !!row.support_ticket_id && !!row.ticket_claimed_by_user_id;
const isClaimedTicketNotice = row => isClaimedEmail(row) && !!row.is_unread;
const needsNoticeReview = row => row.is_review_notice || isClaimedTicketNotice(row);
const claimedNoticeView = computed(() => navId.value === claimedTicketNoticeCategory);
const unreadListView = computed(() => navId.value === 'unread');
const availableFullscreenInboxFilters = computed(() => fullscreenInboxFilters.filter(item =>
  item.id !== claimedTicketNoticeCategory || ['all','email','group'].includes(inboxChannel.value)));
const fullscreenInboxFiltersVisible = computed(() => isConversationMode.value && !selectedReviewCategory.value
  && availableFullscreenInboxFilters.value.some(item => item.id === navId.value));

function openGroupClaimedTicketNotices() {
  selectedGroupInboxId.value = null;
  selectedReviewCategory.value = null;
  selectNav('inbox', claimedTicketNoticeCategory);
}

const selectedReviewCategory = ref(null), reviewingNotices = ref(false), closingPreviewTicket = ref(false);
const reviewCategories = [{ id: 'provider_assignments', label: 'Provider Assignments' }, { id: 'enrollment_packets', label: 'Submitted Enrollment Packets' }, { id: 'email_notifications', label: 'Email Notifications' }];
const groupFiltersId = useId();
const groupFilters = ref(null), groupFilterToggle = ref(null), groupFilterOptions = ref(null);
const groupFiltersCollapsed = ref(false);
const groupFilterSummary = computed(() =>
  reviewCategories.find(category => category.id === selectedReviewCategory.value)?.label
  || (claimedNoticeView.value ? claimedTicketNoticeLabel : selectedDepartment.value?.display_name || 'All groups')
);
let groupFiltersReopened = false;

function toggleGroupFilters() {
  groupFiltersReopened = groupFiltersCollapsed.value;
  groupFiltersCollapsed.value = !groupFiltersCollapsed.value;
}

function updateGroupFiltersOnScroll(pastFilters) {
  if (!pastFilters) {
    groupFiltersReopened = false;
  } else if (!groupFiltersReopened && !groupFiltersCollapsed.value) {
    if (groupFilterOptions.value?.contains(document.activeElement)) groupFilterToggle.value?.focus({ preventScroll: true });
    groupFiltersCollapsed.value = true;
  }
}

function onReadingPaneScroll(event) {
  if (!groupFilters.value || readerFullscreen.value || !event.target.matches?.('.msg-hub-list, .msg-hub-timeline, .msg-hub-thread-col')) return;
  updateGroupFiltersOnScroll(event.target.scrollTop > 32);
}

function onGroupPageScroll(event) {
  const section = groupFilters.value;
  if (!section || readerFullscreen.value) return;
  const scrollHost = event.target;
  if (scrollHost === document || scrollHost === window) {
    updateGroupFiltersOnScroll(section.getBoundingClientRect().bottom < 0);
  } else if (scrollHost.contains?.(section)) {
    updateGroupFiltersOnScroll(section.getBoundingClientRect().bottom < scrollHost.getBoundingClientRect().top);
  }
}

watch(inboxChannel, () => {
  groupFiltersCollapsed.value = false;
  groupFiltersReopened = false;
});

function selectGroupInbox(id) {
  listSearch.value = '';
  inboxChannel.value = 'group';
  selectedReviewCategory.value = null;
  selectedGroupInboxId.value = id;
  claimState.value = '';
  selectNav('inbox', 'inbox');
}
function selectReviewCategory(id) {
  listSearch.value = '';
  inboxChannel.value = 'group';
  selectedGroupInboxId.value = null;
  selectedReviewCategory.value = id;
  claimState.value = '';
  selectNav('inbox', 'unread');
}
async function reviewAllNotices() {
  reviewingNotices.value = true;
  try { await Promise.all(scopeAgencyIds().map(aid => api.post('/communications/review-notices', { agencyId: aid, category: selectedReviewCategory.value }))); await Promise.all([loadConversations(), loadInboxCounts({ fresh: true })]); }
  catch (e) { error.value = messagingError(e, 'Could not mark these notices reviewed.'); }
  finally { reviewingNotices.value = false; }
}
const previewArchiveReceipt = ref(null);
let previewArchiveTimer;
const isRelatedTicketFollowup = conversation => conversation?.ticket_relationship === 'related_followup';
const canArchivePreviewTicket = computed(() => {
  const conversation = conversationPreview.value?.conversation;
  const shared = isTicketedGroup(conversation);
  if (!conversation?.support_ticket_id || isRelatedTicketFollowup(conversation) || conversation.archived_at) return false;
  if (shared) return canUseTickets.value && ['admin', 'super_admin', 'support'].includes(authStore.user?.role);
  return !['closed', 'resolved', 'done'].includes(conversation.ticket_status);
});
const archivePreviewLabel = computed(() => ['closed', 'resolved', 'done'].includes(conversationPreview.value?.conversation?.ticket_status)
  ? 'Archive for everyone'
  : 'No reply needed · close and archive'
);
function clearPreviewArchiveReceipt() {
  clearTimeout(previewArchiveTimer);
  previewArchiveReceipt.value = null;
}
async function closePreviewTicketWithoutReply() {
  const conversation = conversationPreview.value?.conversation;
  if (!canArchivePreviewTicket.value || closingPreviewTicket.value) return;
  closingPreviewTicket.value = true;
  const expectedLastMessageId = conversationPreview.value.ticketThreadRevision;
  const revision = expectedLastMessageId == null ? {} : { expectedLastMessageId };
  try {
    const { data } = isTicketedGroup(conversation)
      ? await api.post(`/communications/conversations/${conversation.id}/close-and-archive`, revision, { skipGlobalLoading: true })
      : await api.post(`/support-tickets/${conversation.support_ticket_id}/close`, { reason: 'no_reply_needed', ...revision }, { skipGlobalLoading: true });
    if (data?.undoId) {
      clearPreviewArchiveReceipt();
      previewArchiveReceipt.value = data;
      previewArchiveTimer = setTimeout(clearPreviewArchiveReceipt, data.undoSeconds * 1000);
    }
    if (conversationPreview.value?.conversation?.id === conversation.id) {
      selectedConversation.value = null;
      conversationPreview.value = null;
    }
    await Promise.all([loadConversations(), loadInboxCounts({ fresh: true }), loadTicketUnreadCounts()]);
  } catch (e) { error.value = messagingError(e, 'Could not close and archive this ticket.'); }
  finally { closingPreviewTicket.value = false; }
}
async function undoPreviewTicketArchive() {
  const receipt = previewArchiveReceipt.value;
  if (!receipt || closingPreviewTicket.value) return;
  closingPreviewTicket.value = true;
  try {
    await api.post(`/communications/conversations/${receipt.conversationId}/close-and-archive`, { undoId: receipt.undoId }, { skipGlobalLoading: true });
    clearPreviewArchiveReceipt();
    await Promise.all([loadConversations(), loadInboxCounts({ fresh: true }), loadTicketUnreadCounts()]);
  } catch (e) { error.value = messagingError(e, 'Could not undo the archive.'); }
  finally { closingPreviewTicket.value = false; }
}
const activeTicketId = ref(null), activeTicketAgencyId = ref(null), claimingGroupTicket = ref(false);
const ticketedEmailPreview = computed(() => conversationPreview.value?.conversation?.channel === 'email'
  && !isRelatedTicketFollowup(conversationPreview.value.conversation)
  && !!(conversationPreview.value.conversation.support_ticket_id || isTicketedGroup(conversationPreview.value.conversation)));
const canUseTickets = computed(() => departmentInboxes.value.length > 0 || canAccessTicketDesk(authStore.user, agencyId.value));

function loadGroupMemberships() {
  const ids = [...messageAgencyIds.value];
  if (!ids.length || inboxReadsSuspended.value) return;
  return membershipReadLane.run(ids.join(','), async signal => {
    const results = [];
    for (let offset = 0; offset < ids.length && !signal.aborted; offset += 2) {
      const page = await Promise.allSettled(ids.slice(offset, offset + 2).map(async id => {
        const [boxes, directory] = await Promise.all([
          api.get('/communications/inboxes', { params: { agencyId: id }, signal }),
          api.get('/messages/hub/start-directory', { params: { agencyId: id, allAgencies: false, perSection: 40 }, signal })
        ]);
        return { boxes: (boxes.data?.inboxes || []).filter(isTicketedGroup).map(box => ({ ...box, agency_id: id })), groups: directory.data?.sections?.groups || [] };
      }));
      results.push(...page);
    }
    if (signal.aborted) return false;
    const successes = results.filter(result => result.status === 'fulfilled').map(result => result.value);
    departmentInboxes.value = [...new Map(successes.flatMap(result => result.boxes).map(box => [box.id, box])).values()];
    internalGroups.value = [...new Map(successes.flatMap(result => result.groups).map(group => [group.groupId, group])).values()];
    return successes.length === results.length;
  }, { recentMs: 30000 });
}

function openTicketDesk() {
  return router.push({ path: route.params.organizationSlug ? `/${route.params.organizationSlug}/tickets` : '/tickets', query: { agencyId: agencyId.value } });
}
function openPreviewTicket() {
  const conversation = conversationPreview.value?.conversation || selectedConversation.value;
  if (!conversation?.support_ticket_id || isRelatedTicketFollowup(conversation)) return;
  activeTicketAgencyId.value = conversation.agency_id || agencyId.value;
  activeTicketId.value = conversation.support_ticket_id;
}
async function refreshEmailWork() {
  // Passive reload preserves drafts and does not turn management review into a read receipt.
  await refreshMail({ quiet: true });
}
function closeTicketModal() { activeTicketId.value = null; closePerson(); selectedConversation.value = null; conversationPreview.value = null; void refreshMail({ quiet: true }); }
async function onTicketLoaded({ticketId,readBefore,lastReadMessageId,observedReadEpoch}) {
  if (observedReadEpoch == null || !Number.isSafeInteger(Number(lastReadMessageId))) return;
  const actorId=authStore.user?.id;
  try {
    const {data}=await api.post(`/support-tickets/${ticketId}/read`,{readBefore,lastReadMessageId,observedReadEpoch},{skipGlobalLoading:true});
    if(actorId!==authStore.user?.id || Number(activeTicketId.value)!==Number(ticketId) || data?.readAcknowledged!==true)return;
    markLocalMessageRead(readingSequence.value.find(row=>Number(row.support_ticket_id)===Number(ticketId)));
    void loadTicketUnreadCounts();
  } catch(e) {if(actorId===authStore.user?.id && Number(activeTicketId.value)===Number(ticketId))error.value=messagingError(e,'Could not confirm personal read status.');}
}
async function claimPreviewTicket() {
  const conversation = conversationPreview.value?.conversation;
  if (!conversation?.id || isRelatedTicketFollowup(conversation) || claimingGroupTicket.value) return;
  claimingGroupTicket.value = true;
  try {
    const { data } = await api.post(`/communications/conversations/${conversation.id}/claim`, {}, { skipGlobalLoading: true });
    const claimed = { ...conversation, ticket_claimed_by_user_id: data?.claimedByUserId || authStore.user?.id, can_claim_ticket: false };
    if (conversationPreview.value?.conversation?.id === conversation.id) {
      conversationPreview.value = { ...conversationPreview.value, conversation: claimed };
      selectedConversation.value = { ...selectedConversation.value, ...claimed };
    }
    conversations.value = conversations.value.filter(row => Number(row.conversationId || row.id) !== Number(conversation.id));
    emailReadRequest += 1;
    await Promise.all([loadConversations(), loadInboxCounts({ fresh: true })]);
  } catch (e) {
    await refreshMail({ quiet: true });
    error.value = messagingError(e, 'Could not claim this ticket.');
  } finally { claimingGroupTicket.value = false; }
}
const readerSmsText = ref('');
const smsReceiptNotice = ref('');
const readerSmsEligibility = ref(null);
function smsLineLabel(sms) {
  return [sms?.organizationName, sms?.fromNumber].filter(Boolean).join(' · ');
}
async function replyReaderSms() {
  const id = conversationPreview.value?.conversation?.id;
  const text = readerSmsText.value.trim();
  const viewer = authStore.user?.id;
  if (!id || !text || sending.value || !readerSmsEligibility.value?.eligible) return;
  sending.value = true;
  let submission;
  try {
    const payload = { text, mode: 'reply', numberId: readerSmsEligibility.value.numberId };
    submission = await prepareConversaSubmission({ actorId: authStore.user?.id, scope: `unified:${id}`, payload }, api);
    if (authStore.user?.id !== viewer || conversationPreview.value?.conversation?.id !== id || readerSmsText.value.trim() !== text) return;
    if (submission.closeWithoutSending) { readerSmsText.value = ''; submission.complete(); return; }
    const { data } = await api.post(`/communications/conversations/${id}/reply`, submission.payload, { skipGlobalLoading: true });
    if (authStore.user?.id !== viewer) return;
    if (conversationPreview.value?.conversation?.id === id) {
      if (readerSmsText.value.trim() === text) { readerSmsText.value = ''; submission.complete(); }
      if (data.refreshRequired) {
        selectedConversation.value = null;
        conversationPreview.value = null;
      } else if (data.conversation) conversationPreview.value = data;
    }
    smsReceiptNotice.value = data.refreshRequired || data.projectionPending
      ? 'Carrier accepted the text. Conversation history needs refreshing. Do not resend.' : '';
    try { await refreshMail(); }
    catch { smsReceiptNotice.value = 'Carrier accepted the text. Refresh Messages to see the latest history.'; }
  } catch (e) { error.value = submission?.failure(e) || messagingError(e, 'Could not send text.'); }
  finally { sending.value = false; }
}
function onNewSmsSent() {
  showSmsComposer.value = false;
  inboxChannel.value = 'sms';
  selectNav('inbox', 'sent');
}
const refreshing = ref(false), loadingEmailHistory = ref(false), hoverEmail = ref(null);
let inboxRequest=0,emailReadRequest=0,mailPollTimer=null,hoverTimer=null,hidePreviewTimer=null;
let inboxController=null,emailReadController=null;
let activeListRead = null;
let lastLoadedListScope = null;
const countReadLane = createConversaReadLane();
const queueReadLane = createConversaReadLane();
const ticketReadLane = createConversaReadLane();
const membershipReadLane = createConversaReadLane();
const loadingEmail = ref(false);
const openNewDrafts = ref([]);
const personNewDrafts = computed(() => openNewDrafts.value.filter(d => selected.value?.email && [Number(selected.value.agencyId), Number(agencyId.value)].includes(Number(d.agencyId)) && String(d.to || '').split(/[,;]/).some(address => address.trim().toLowerCase() === selected.value.email.toLowerCase())));
function selectInboxChannel(channel) {
  if (channel !== inboxChannel.value) {
    listSearch.value = '';
    selectedGroupInboxId.value = null;
    selectedReviewCategory.value = null;
    claimState.value = '';
  }
  inboxChannel.value = channel;
  const folder = !isTicketQueue.value && inboxNavItems.value.some(item => item.id === navId.value) ? navId.value : 'inbox';
  selectNav('inbox', folder);
}
function composeEmail(mode='new') {
  const preset=typeof mode==='object'?mode:null;
  if(preset)mode=preset.mode||'reply';
  if (mode === 'new') return openNewConversation('email');
  const conversation = conversationPreview.value?.conversation || selectedConversation.value;
  const supportTicketId = !isRelatedTicketFollowup(conversation) && conversation?.support_ticket_id;
  if (supportTicketId) return openPreviewTicket();
  const conversationId=conversationPreview.value?.conversation?.id || selectedConversation.value?.conversationId || selectedConversation.value?.id || emailSubjectThreads.value.find(t=>t.key===activeEmailThreadKey.value)?.conversationId;
  if(mode !== 'new' && !conversationId){error.value='Open an email conversation first.';return;}
  openEmailComposer(router,{mode,agencyId:conversationPreview.value?.conversation?.agency_id || selectedConversation.value?.agency_id || agencyId.value,conversationId:mode==='new'?undefined:conversationId,to:preset?.to ?? (mode==='new'?selected.value?.email:undefined),...(preset?{cc:preset.cc,forwardRecipient:preset.forwardRecipient}: {})});
}
const backgroundRefreshMs = 15000;
let hubMounted = false;
let workspaceStarted = false;
let backgroundFailures = 0;
let nextBackgroundReadAt = -Infinity;
async function refreshMail({ quiet = false } = {}) {
  if (refreshing.value || (quiet && (loadingList.value || loadingMoreList.value)) || inboxReadsSuspended.value || !agencyId.value) return;
  refreshing.value = true;
  const id = conversationPreview.value?.conversation?.id, request = emailReadRequest;
  try {
    const results = await Promise.allSettled([
      isQueuedMode.value ? loadQueued({ quiet }) : isConversationMode.value ? loadConversations({ quiet }) : null,
      loadInboxCounts(),
      loadTicketUnreadCounts({ passive: quiet }),
      !isQueuedMode.value ? refreshQueuedCount({ passive: quiet }) : null,
      // Lists and badges are not the active reader. Refresh its authorized
      // content independently, without turning passive polling into a read.
      !hasPendingReaderDelivery.value && !id && selected.value?.personKey && ['internal', 'secure'].includes(sendMethod.value) && !loadingTimeline.value
        ? loadTimeline(selected.value.personKey, { quiet: true, markRead: false }) : null
    ]);
    if (id && request === emailReadRequest && !inboxReadsSuspended.value && !loadingEmail.value) {
      try {
        emailReadController?.abort();
        emailReadController = new AbortController();
        const { data } = await api.get(`/communications/conversations/${id}`, {
          params: { markRead: '0' }, signal: emailReadController.signal
        });
        if (request === emailReadRequest && conversationPreview.value?.conversation?.id === id) {
          const merged = new Map(conversationPreview.value.messages.map(m => [m.id, m]));
          for (const m of data.messages || []) merged.set(m.id, m);
          conversationPreview.value = { ...data, messages: [...merged.values()].sort((a,b) => a.id-b.id), nextBeforeId: conversationPreview.value.nextBeforeId };
        }
      } catch (e) {
        if (!quiet && request === emailReadRequest) error.value = messagingError(e, 'Could not refresh this conversation.');
      }
    }
    const complete = results.every(result => result.status === 'fulfilled' && result.value !== false);
    if (complete && !quiet) {
      backgroundFailures = 0;
      nextBackgroundReadAt = Date.now() + backgroundRefreshMs;
      scheduleMailRefresh();
    }
    return complete;
  } finally {
    refreshing.value = false;
  }
}

function scheduleMailRefresh(delay = backgroundRefreshMs) {
  clearTimeout(mailPollTimer);
  if (!hubMounted || inboxReadsSuspended.value) return;
  mailPollTimer = setTimeout(() => {
    const read = refreshMailInBackground();
    if (!read) scheduleMailRefresh(Math.max(backgroundRefreshMs, nextBackgroundReadAt - Date.now()));
  }, delay);
}

function refreshMailInBackground() {
  const now = Date.now();
  if (document.hidden || refreshing.value || loadingList.value || loadingMoreList.value
      || inboxReadsSuspended.value || !agencyId.value || now < nextBackgroundReadAt) return;
  nextBackgroundReadAt = now + backgroundRefreshMs;
  return refreshMail({ quiet: true }).then(success => {
    backgroundFailures = success === false ? Math.min(backgroundFailures + 1, 3) : 0;
    const delay = backgroundRefreshMs * 2 ** backgroundFailures;
    nextBackgroundReadAt = Date.now() + delay;
    scheduleMailRefresh(delay);
  });
}

async function discardListedDraft(c){try{await api.delete(`/communications/drafts/${c.draftId}`,{skipGlobalLoading:true});await loadConversations({quiet:true});window.dispatchEvent(new CustomEvent('email-workspace-changed'));}catch(e){error.value=e.response?.data?.error?.message || 'Could not discard draft';}}
function onComposerMessage(event) {
  if (event.origin !== window.location.origin || event.data?.type !== 'email-drafts-changed') return;
  onWorkspaceChanged({detail:event.data});
}
function onWorkspaceChanged(event) {
  const draft = event.detail?.draft;
  if (draft?.id && draft.mode === 'new') {
    openNewDrafts.value = openNewDrafts.value.filter(d => d.id !== draft.id);
    if (draft.state === 'editing') openNewDrafts.value.unshift(draft);
  }
  // Keystroke autosaves only affect Drafts. They must not keep rebuilding the
  // inbox or a readable thread in the parent window.
  if (event.detail?.change === 'draft' && navId.value !== 'drafts') return;
  refreshMailInBackground();
}
function scheduleHidePreview(){clearTimeout(hoverTimer);hidePreviewTimer=setTimeout(()=>hoverEmail.value=null,200);}
function previewEmail(c,event){
 if(readerFullscreen.value && !hasOpenReader.value)return;
  clearTimeout(hidePreviewTimer);clearTimeout(hoverTimer);if(c.channel!=='email'||c.draftId)return;
  const rect=event.currentTarget.getBoundingClientRect();
  hoverTimer=setTimeout(async()=>{const item={id:c.id,subject:c.subject,body:emailPreviewText(c.last_message_preview),top:Math.min(rect.top,Math.max(8,window.innerHeight-350)),left:Math.max(8,Math.min(rect.right+8,window.innerWidth-440))};hoverEmail.value=item;
    try{const {data}=await api.get(`/communications/conversations/${c.conversationId||c.id}`,{params:{markRead:'0'},skipGlobalLoading:true});if(hoverEmail.value?.id===c.id){const last=(data.messages||[]).filter(m=>!m.is_internal_note).at(-1);hoverEmail.value={...item,subject:last?.subject||data.conversation?.subject||c.subject,body:emailPreviewText(last?.body_text||last?.body_html)||'(Empty message)'};}}catch{if(hoverEmail.value?.id===c.id)hoverEmail.value.body=item.body||'Open email to read the message.';}
  },350);
}
async function loadEarlierEmail(){
  const id=conversationPreview.value?.conversation?.id,beforeId=conversationPreview.value?.nextBeforeId;if(!id||!beforeId)return;loadingEmailHistory.value=true;
  try{const {data}=await api.get(`/communications/conversations/${id}/messages`,{params:{beforeId},skipGlobalLoading:true});if(conversationPreview.value?.conversation?.id===id){conversationPreview.value.messages=[...data.messages,...conversationPreview.value.messages];conversationPreview.value.nextBeforeId=data.nextBeforeId;}}catch(e){error.value='Could not load earlier emails';}finally{loadingEmailHistory.value=false;}
}
const threadFiling=ref(null);
async function openThreadFiling(){const id=conversationPreview.value?.conversation?.id;try{const {data}=await api.get(`/communications/conversations/${id}/client-filing`);if(conversationPreview.value?.conversation?.id===id)threadFiling.value={...data,conversationId:id};}catch{error.value='Could not load client filing options';}}
async function saveThreadFiling(){const filing=threadFiling.value;if(!filing)return;try{await api.post(`/communications/conversations/${filing.conversationId}/client-filing`,{clientIds:filing.clientIds});threadFiling.value=null;await loadInboxCounts({ fresh: true });}catch(e){error.value=e.response?.data?.error?.message || 'Could not save client filing';}}

async function printReaderThread(){
  try{await openCommunicationPrint(()=>api.get(`/communications/conversations/${conversationPreview.value.conversation.id}/export`,{responseType:'text'}));}
  catch{error.value='Could not load the printable conversation. Please try again.';}
}
async function downloadReaderAttachment(file){
  try{const {data}=await api.get(`/communications/conversations/${conversationPreview.value.conversation.id}/attachments/${file.id}`,{responseType:'blob',skipGlobalLoading:true});const url=URL.createObjectURL(data);const a=document.createElement('a');a.href=url;a.download=file.filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch{error.value='Could not download attachment';}
}
async function likeReaderMessage(message){
  try{const {data}=await api.post(`/communications/conversations/${conversationPreview.value.conversation.id}/messages/${message.id}/reaction`,{active:!message.reactions?.some(r=>r.reactedByMe)},{skipGlobalLoading:true});message.reactions=data.reactions||[];}catch{error.value='Could not update like';}
}

const props = defineProps({
  layout: { type: String, default: 'page' },
  active: { type: Boolean, default: true }
});

const emit = defineEmits(['open-team-chat', 'personal-read-change']);

const agencyStore = useAgencyStore();
const communicationsCountsStore = useCommunicationsCountsStore();
const authStore = useAuthStore();
const sessionLockStore = useSessionLockStore();
const sessionBlocked = computed(() => sessionLockStore.isLocked || sessionLockStore.warningActive);
const inboxReadsSuspended = computed(() => sessionBlocked.value || !props.active || !authStore.user?.id);
const route = useRoute();
const router = useRouter();

const loadingList = ref(false);
const loadingTimeline = ref(false);
const peopleLoading = ref(false);
const sending = ref(false);
const error = ref('');
const timelineError = ref('');
const listLoadError = ref(''), partialListNotice = ref('');
const sendError = ref('');
const availabilityPrompt = ref(null);
const people = ref([]);
const conversations = ref([]);
const listFilter = ref('unread');
const listSearch = ref('');
const clientSort = ref('name');
const unreadSort = ref('newest');
const inboxSort = ref('newest'), loadingMoreList = ref(false), hubPagesExpanded = ref(false);
let hubPageCursors = new Map();
let ticketPageCursors = new Map();
function changeInboxSort() {
  if (!['newest', 'oldest'].includes(inboxSort.value) || unreadSort.value === inboxSort.value) return;
  unreadSort.value = inboxSort.value;
  void loadConversations();
}
const selected = ref(null);
const listColCollapsed = ref(false);
const detailsCollapsed = ref(true);
const foldersCollapsed = ref(false);
const readerFullscreen = ref(false);
const fullscreenButton = ref(null);
const readingSequence = ref([]);
const activeReaderKey = ref('');
const readerNavigating = ref(false);
const hasOpenReader = computed(() => !!(selected.value || selectedConversation.value || conversationPreview.value));
const readerKey = c => `${c?.hubKind || c?.channel || 'email'}:${c?.conversationId || c?.threadId || c?.id}`;
const readingIndex = computed(() => readingSequence.value.findIndex(c => readerKey(c) === activeReaderKey.value));
const selectedMessageKeys = ref([]), bulkUpdating = ref(false), hasMoreConversations = ref(false);
const nextReader = computed(() => readingSequence.value.slice(readingIndex.value + 1).find(row => activeTicketId.value ? row.support_ticket_id && row.is_unread : !isTicketQueue.value || row.is_unread));
const hasNextReader = computed(() => !!nextReader.value || (hasMoreConversations.value && (unreadListView.value || isTicketQueue.value)));
function canSelectMessage(row) { return !row.draftId && !row.deliveryLabel && row.type !== 'cancellation_contact'; }
const selectableConversations = computed(() => filteredConversations.value.filter(canSelectMessage));
const selectedMessageRows = computed(() => selectableConversations.value.filter(row => selectedMessageKeys.value.includes(readerKey(row))));
const allVisibleSelected = computed(() => selectableConversations.value.length > 0 && selectableConversations.value.every(row => selectedMessageKeys.value.includes(readerKey(row))));
const selectionContainsTickets = computed(() => selectedMessageRows.value.some(row => row.support_ticket_id || isTicketedGroup(row) || row.threadId));
function selectAllVisible(checked) { selectedMessageKeys.value = checked ? selectableConversations.value.map(readerKey) : []; }
function toggleMessageSelection(row, checked) { selectedMessageKeys.value = checked ? [...new Set([...selectedMessageKeys.value, readerKey(row)])] : selectedMessageKeys.value.filter(key => key !== readerKey(row)); }
function markLocalMessageRead(row) {
  if (!row) return;
  for (const list of [conversations.value, readingSequence.value]) for (const item of list) if (readerKey(item) === readerKey(row)) { item.is_unread = false; item.unreadCount = 0; }
}
async function updateMessageRead(row, unread = false) {
  if (row.hubKind === 'ticket') await api.post(`/support-tickets/${row.support_ticket_id}/read`, { markUnread: unread }, { skipGlobalLoading: true });
  else if (row.threadId) await api.post(`/chat/threads/${row.threadId}/${unread ? 'unread' : 'read'}`, {}, { skipGlobalLoading: true });
  else await api.patch(`/communications/conversations/${row.conversationId || row.id}`, unread ? { markUnread: true } : { markRead: true }, { skipGlobalLoading: true });
  if (!unread) markLocalMessageRead(row);
  if (['sms', 'internal'].includes(row.channel)) emit('personal-read-change');
  if (row.support_ticket_id) void loadTicketUnreadCounts();
}
async function bulkUpdateMessages(action) {
  if (bulkUpdating.value || !selectedMessageRows.value.length || (action === 'archive' && selectionContainsTickets.value)) return;
  bulkUpdating.value = true;
  const failed = [];
  try {
    const rows = [...selectedMessageRows.value];
    // Keep requests bounded; each endpoint applies the existing access checks.
    for (const row of rows) {
      try {
        if (action === 'read') await updateMessageRead(row);
        else await api.patch(`/communications/conversations/${row.conversationId || row.id}`, { archive: true }, { skipGlobalLoading: true });
      } catch { failed.push(readerKey(row)); }
    }
    await Promise.all([loadConversations(), loadInboxCounts({ fresh: true })]);
    selectedMessageKeys.value = failed;
    if (failed.length) error.value = `${failed.length} messages could not be updated. They remain selected so you can retry.`;
  } finally { bulkUpdating.value = false; }
}

async function reviewAndNext(keepUnread) {
  const current = readingSequence.value[readingIndex.value];
  if (!current || readerNavigating.value || !nextReader.value) return;
  readerNavigating.value = true;
  try {
    const target = nextReader.value;
    await updateMessageRead(current, keepUnread);
    await pickConversation(target, { preserveSequence: true });
    readerFullscreen.value = true;
    await loadInboxCounts({ fresh: true });
  } catch (e) { error.value = messagingError(e, 'Could not update the message.'); }
  finally { readerNavigating.value = false; }
}
async function navigateReader(offset) {
  if (readingIndex.value < 0 || readerNavigating.value) return;
  readerNavigating.value = true;
  try {
    let target = offset > 0 ? nextReader.value : readingSequence.value[readingIndex.value - 1];
    while (!target && offset > 0 && hasMoreConversations.value) {
      const loaded = await loadConversations({ nextUnread: true, append: true });
      const known = new Set(readingSequence.value.map(readerKey));
      readingSequence.value.push(...filteredConversations.value.filter(row => !known.has(readerKey(row))));
      target = nextReader.value;
      if (!isTicketQueue.value || loaded !== true) break;
    }
    if (target) {
      const navigatingTicket = !!activeTicketId.value;
      await pickConversation(target, { preserveSequence: true });
      if (navigatingTicket && target.hubKind !== 'ticket' && target.support_ticket_id) openPreviewTicket();
    }
  } finally { readerNavigating.value = false; }
}

function exitReaderFullscreen() {
  readerFullscreen.value = false;
  nextTick(() => fullscreenButton.value?.focus());
}
function onReaderEscape(event) {
  if (activeTicketId.value) return;
  if (!readerFullscreen.value || sessionBlocked.value) return;
  if (event.key === 'Tab') {
    const root = document.querySelector('.reader-fullscreen');
    const controls = [...(root?.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex="0"]') || [])]
      .filter(element => element.getClientRects().length);
    const first = controls[0], last = controls.at(-1);
    if (first && ((!root.contains(document.activeElement)) || (event.shiftKey && document.activeElement === first) || (!event.shiftKey && document.activeElement === last))) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  }
  if (event.key === 'Escape' && readerFullscreen.value) {
    event.preventDefault();
    exitReaderFullscreen();
  }
}
let releaseReaderScroll = null;
watch(readerFullscreen, async active => {
  if (active) {
    releaseReaderScroll = lockMessageScroll();
    await nextTick();
    if (!activeTicketId.value) document.querySelector('.reader-fullscreen .msg-hub-reading-controls button')?.focus();
  } else {
    releaseReaderScroll?.();
    releaseReaderScroll = null;
  }
});

const talkingToUserId = ref(null);
const includeClientOnSend = ref(false);
const participantExtraIds = ref([]);
const sendConfirmOpen = ref(false);
const sendConfirmPending = ref(null);
const selectedConversation = ref(null);
const conversationPreview = ref(null);
watch(() => {
  const conversation = conversationPreview.value?.conversation;
  return conversation?.channel === 'sms' ? conversation.id : null;
}, async (id, previous, onCleanup) => {
  readerSmsText.value = '';
  readerSmsEligibility.value = null;
  if (!id) return;
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  try {
    const { data } = await api.get(`/communications/conversations/${id}/sms-reply-eligibility`, {
      signal: controller.signal, skipGlobalLoading: true
    });
    if (!controller.signal.aborted) readerSmsEligibility.value = data;
  } catch {
    if (!controller.signal.aborted) readerSmsEligibility.value = { eligible: false, message: 'Text eligibility could not be checked. Reopen the conversation to try again.' };
  }
});

const failedCountScope = ref(null);
const countsUnavailable = computed(() => failedCountScope.value !== null && failedCountScope.value === currentCountScope());
const inboxCounts = ref({ unread: 0, snoozed: 0, unknown: 0, queued: 0 });
const showResolveUnknown = ref(false);
const snoozeMenuFor = ref(null);
const timeline = ref([]);
const activeEmailThreadKey = ref(null);
const recentFiles = ref([]);
const recentActivity = ref([]);
const loadingContext = ref(false);
const navSection = ref('inbox'); // inbox | people | tools
const navId = ref('unread');
const railOpen = ref(false);
const mobileShowThread = ref(false);
const sharedFilesHint = ref(false);
const reminderNotice = ref('');
const sendMethod = ref('secure');
const composeBody = ref('');
const composeSubject = ref('');
const composeCc = ref('');
const composeBcc = ref('');
const showCcField = ref(false);
const showBccField = ref(false);
const emailEditorEl = ref(null);
const timelineEl = ref(null);
const draftSaveHint = ref('');
let draftSaveTimer = null;
let draftHintTimer = null;
let suppressDraftAutosave = false;
const composeAttachments = ref([]);
const chatStagedAttachments = ref([]);
const chatThreadId = ref(null);
const showPersonalChatArchive = ref(false), archivingPersonalChat = ref(false), personalArchiveNotice = ref('');
async function refreshAfterPersonalArchive() {
  await Promise.all([refreshMail({ quiet: true }), communicationsCountsStore.fetchUnread({ fresh: true })]);
}
async function archiveCurrentChat() {
  const threadId = Number(chatThreadId.value), viewerId = authStore.user?.id;
  if (!threadId || archivingPersonalChat.value || sendMethod.value !== 'internal') return;
  const ids = timeline.value.filter(item => Number(item.meta?.threadId) === threadId)
    .map(item => Number(item.meta?.messageId)).filter(id => Number.isSafeInteger(id) && id > 0);
  if (!ids.length) { personalArchiveNotice.value = 'Refresh this conversation before archiving it.'; return; }
  archivingPersonalChat.value = true;
  try {
    const { data } = await api.post(`/chat/threads/${threadId}/archive`, { archived: true, messageId: Math.max(...ids) }, { skipGlobalLoading: true });
    if (viewerId !== authStore.user?.id || threadId !== Number(chatThreadId.value)) return;
    personalArchiveNotice.value = data?.archived
      ? 'Archived for you. Your draft and the conversation history are retained.'
      : 'A new incoming message keeps this conversation in your inbox.';
    await refreshAfterPersonalArchive();
  } catch (e) {
    if (viewerId === authStore.user?.id && threadId === Number(chatThreadId.value)) personalArchiveNotice.value = messagingError(e, 'Could not archive this conversation.');
  } finally { if (viewerId === authStore.user?.id) archivingPersonalChat.value = false; }
}
async function openArchivedChat(item) {
  showPersonalChatArchive.value = false;
  const slug = String(route.params.organizationSlug || '').trim();
  await router.push({ path: slug ? `/${slug}/messages` : '/messages', query: {
    threadId: String(item.threadId), ...(item.messageId ? { messageId: String(item.messageId) } : {})
  } });
}
watch([() => authStore.user?.id, chatThreadId], () => { personalArchiveNotice.value = ''; archivingPersonalChat.value = false; });

const uploadingChatAttach = ref(false);
const emojiPickerOpen = ref(false);
const reactionPickerFor = ref(null);
const composeFromAliasId = ref(null);
const composeAgencyId = ref(null);
const sendAgencies = ref([]);
const emailAliases = ref([]);
const signaturePreview = ref(null);
const preparingEmailComposer = ref(false);
const emailComposeMode = ref('reply'); // reply | forward | new
const forwardToEmails = ref('');
const reactingId = ref(null);
const staffSuggest = ref([]);
let staffSuggestTimer = null;
const showNew = ref(false);
const showSmsComposer = ref(false);
const newTab = ref('caseload');
const peopleQuery = ref('');
const peopleResults = ref([]);
const newSearchEl = ref(null);
const composeEl = ref(null);
let peopleTimer = null;

const undoDelaySeconds = ref(20);
const schedulePreset = ref(null);
const showSchedule = ref(false);
const showSetTimePicker = ref(false);
const customScheduleLocal = ref('');
const customScheduleAt = ref(null);
const customSchedulePreviewLabel = ref('');
const customScheduleSnapped = ref(false);
const customSchedulePreviewLoading = ref(false);
let customSchedulePreviewTimer = null;
const undoBanner = ref(null);
const undoNow = ref(Date.now());
let undoBannerTimer = null;
let undoTickTimer = null;

const undoDelayOptions = [
  { value: 10, label: '10 seconds' },
  { value: 20, label: '20 seconds' },
  { value: 30, label: '30 seconds' },
  { value: 60, label: '1 minute' },
  { value: 120, label: '2 minutes' },
  { value: 300, label: '5 minutes' },
  { value: 600, label: '10 minutes (max)' }
];
const sendDelayPrefs = ref({
  email: 20,
  secure: 20,
  internal: 20,
  sms: 20
});
const showHubSettings = ref(false);
const savingDelayPrefs = ref(false);
const smartReply = ref('');
const smartReplyLoading = ref(false);
let smartReplyTimer = null;
const queuedItems = ref([]);
const loadingQueued = ref(false);

const agencyId = computed(()=>(route.query.secureClientId || (route.query.channel === 'email' && ['drafts', 'needs_attention'].includes(route.query.folder)))&&/^[1-9]\d*$/.test(String(route.query.agencyId||''))?Number(route.query.agencyId):agencyStore.currentAgency?.id||null);
const messageAgencyIds = computed(() => conversaCompanyIds(
  agencyStore.currentAgency, agencyStore.userAgencies, agencyId.value
));
const { summary: emailWorkspace, draftByConversation } = useEmailWorkspace(agencyId, () => props.active);

const baseInboxNavItems = [
  { id: 'inbox', label: 'Inbox' },
  { id: 'assigned', label: 'Assigned to me' },
  { id: 'unread', label: 'Unread' },
  { id: claimedTicketNoticeCategory, label: claimedTicketNoticeLabel },
  { id: 'unknown', label: 'Unknown Senders' },
  { id: 'mentions', label: 'Mentions' },
  { id: 'starred', label: 'Starred' },
  { id: 'queued', label: 'Queued' },
  { id: 'snoozed', label: 'Snoozed' },
  { id: 'sent', label: 'Sent' },
  { id: 'drafts', label: 'Drafts' },
  { id: 'needs_attention', label: 'Needs attention' }
];
const inboxNavItems = computed(() => {
  if (isTicketQueue.value) return [{ id: 'inbox', label: 'Inbox' }, { id: 'unread', label: 'Unread' }, { id: 'open', label: 'Open' }, { id: 'closed', label: 'Closed' }];
  if (inboxChannel.value === 'group' && selectedReviewCategory.value) return [{ id: 'unread', label: 'To review' }, { id: 'inbox', label: 'All notices' }];
  const allowed = inboxChannel.value === 'group' ? ['inbox', 'unread', claimedTicketNoticeCategory, 'unknown', 'sent']
    : inboxChannel.value === 'email' ? ['inbox', 'assigned', 'unread', claimedTicketNoticeCategory, 'unknown', 'starred', 'queued', 'snoozed', 'sent', 'drafts', 'needs_attention']
    : inboxChannel.value === 'all' ? baseInboxNavItems.map(item => item.id)
    : inboxChannel.value === 'sms' ? ['inbox', 'unread', 'sent'] : ['inbox', 'unread'];
  return baseInboxNavItems.filter(item => allowed.includes(item.id));
});

const basePeopleNavItems = [
  { id: 'contacts', label: 'Contacts' },
  { id: 'caseload', label: 'My clients' },
  { id: 'guardians', label: 'Guardians' },
  { id: 'staff', label: 'Staff' },
  { id: 'school_staff', label: 'School staff' },
  { id: 'recent', label: 'Recent' }
];

const peopleNavItems = computed(() => {
  if (isTicketQueue.value || selectedReviewCategory.value) return [];
  const allowed = {
    internal: ['staff', 'school_staff', 'recent'],
    channel: ['staff', 'school_staff', 'recent'],
    group: ['staff', 'school_staff', 'recent'],
    secure: ['caseload', 'guardians', 'recent']
  }[inboxChannel.value];
  return allowed ? basePeopleNavItems.filter(item => allowed.includes(item.id)) : basePeopleNavItems;
});

const baseToolsNavItems = [
  ...(canManageConversaTeam(authStore.user) ? [{ id: 'team_communications', label: 'Team texts & polls' }] : []),
  ...(['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'schedule_manager', 'provider', 'staff'].includes(authStore.user?.role) ? [{ id: 'calls', label: 'Calls & Voicemail' }] : []),
  { id: 'shared_files', label: 'Shared Files' },
  { id: 'channels', label: 'Channels' },
  { id: 'mentions_chat', label: 'Mentions' },
  { id: 'assistant', label: 'Assistant' },
  { id: 'team_chat', label: 'Team chat' },
  { id: 'settings', label: 'Settings' }
];

const toolsNavItems = computed(() => {
  if (isTicketQueue.value || selectedReviewCategory.value) return [];
  const allowed = {
    email: ['settings'],
    sms: ['team_communications', 'calls', 'settings'],
    calls: ['calls', 'settings'],
    secure: ['settings'],
    internal: ['shared_files', 'mentions_chat', 'team_chat', 'settings'],
    channel: ['channels', 'shared_files', 'mentions_chat', 'settings'],
    group: ['team_communications', 'settings']
  }[inboxChannel.value];
  return allowed ? baseToolsNavItems.filter(item => allowed.includes(item.id)) : baseToolsNavItems;
});

const isDrawerLayout = computed(() => props.layout === 'drawer');
const isPageLayout = computed(() => !isDrawerLayout.value);

const hubSubtitle = computed(() => {
  if (isTicketQueue.value) return navId.value === 'my_tickets'
    ? 'Tickets assigned to you across your authorized organizations. Inbox includes open and closed tickets.'
    : 'Agency tickets across your authorized organizations. Inbox includes open and closed tickets.';
  if (navSection.value === 'tools' && navId.value === 'calls') {
    return 'Calls and voicemail in Communications management.';
  }
  if (navSection.value === 'tools' && navId.value === 'shared_files') {
    return 'Files shared in conversations will appear here.';
  }
  if (navSection.value === 'inbox') {
    if (navId.value === 'unknown') {
      return 'Mail from senders who are not in your known contacts — treat like a spam review folder.';
    }
    if (navId.value === 'inbox') {
      return 'All your conversations in one list — email, groups, direct messages, secure messages, and SMS when enabled.';
    }
    if (navId.value === 'unread') {
      return 'Only conversations with messages you have not seen yet.';
    }
    return 'Conversations assigned to you or in your App inbox — not the shared agency mailbox.';
  }
  return 'Pick a person, choose how to send, then write in the box at the bottom.';
});

const listColumnTitle = computed(() => {
  if (isTicketQueue.value) return `${navId.value === 'my_tickets' ? 'My tickets' : 'Tickets'} · ${inboxNavItems.value.find(item => item.id === ticketFolder.value)?.label || 'Inbox'}`;
  if (claimedNoticeView.value) return claimedTicketNoticeLabel;
  if (inboxChannel.value === 'group' && selectedReviewCategory.value) return reviewCategories.find(item => item.id === selectedReviewCategory.value)?.label || 'To review';
  if (personFocus.value && isSubjectChannel.value) {
    return selected.value?.displayName || threadTitle.value || 'Conversations';
  }
  if (navSection.value === 'inbox') {
    return inboxNavItems.value.find((x) => x.id === navId.value)?.label || 'Inbox';
  }
  if (navSection.value === 'tools') {
    return toolsNavItems.value.find((x) => x.id === navId.value)?.label || 'Tools';
  }
  return peopleNavItems.value.find((x) => x.id === navId.value)?.label || 'People';
});

const emailSearchEnabled = computed(() => inboxChannel.value==='email' && isConversationMode.value && !['drafts','needs_attention','mentions'].includes(navId.value));
const hasMoreEmailResults=ref(false);
function moreEmailResults(){loadConversations({append:true});}
const listSearchPlaceholder = computed(() => {
  if(emailSearchEnabled.value)return 'Search email in this folder…';
  if (navSection.value === 'people' && isMyClientsList.value) return 'Search my clients…';
  if (navSection.value === 'people' && navId.value === 'contacts') {
    return 'Search contacts, staff, clients, guardians…';
  }
  return 'Filter this list…';
});

const isConversationMode = computed(() => {
  if (navSection.value !== 'inbox') return false;
  return ['inbox', 'assigned', 'unread', claimedTicketNoticeCategory, 'unknown', 'mentions', 'starred', 'snoozed', 'drafts', 'sent', 'needs_attention', 'tickets', 'my_tickets'].includes(navId.value);
});

const isQueuedMode = computed(() => navSection.value === 'inbox' && navId.value === 'queued');

const isPeopleBrowseMode = computed(() => {
  if (navSection.value === 'people') return true;
  if (navSection.value === 'inbox' && navId.value === 'sent') return true;
  return false;
});

const communicationsPath = computed(() => {
  const slug = String(route.params?.organizationSlug || '').trim();
  return slug ? `/${slug}/admin/communications` : '/admin/communications';
});

const profilePath = computed(() => {
  const uid = selected.value?.userId;
  if (!uid) return null;
  const slug = String(route.params?.organizationSlug || '').trim();
  return slug ? `/${slug}/admin/users/${uid}` : `/admin/users/${uid}`;
});

const selectedClientId = computed(() => {
  const p = selected.value;
  const ctx = clientMessaging.value;
  const direct =
    Number(p?.clientId || ctx?.clientId || 0) ||
    Number(p?.clientMessaging?.clientId || 0) ||
    0;
  if (direct || isClientRecipient(selected.value)) return direct;
  const pk = String(p?.personKey || '');
  const m = pk.match(/^client:(\d+)/i);
  if (m) return Number(m[1]) || 0;
  return 0;
});

const isClientSelection = computed(() => {
  const kinds = selected.value?.kinds || [];
  return kinds.includes('client') || !!clientMessaging.value || !!selectedClientId.value;
});

const isAgencyStaffSelection = computed(() => {
  const kinds = selected.value?.kinds || [];
  return (
    (kinds.includes('employee') || kinds.includes('staff') || kinds.includes('team')) &&
    !kinds.includes('client') &&
    !kinds.includes('guardian') &&
    !kinds.includes('school_staff')
  );
});

const staffWorkEmail = computed(() =>
  selected.value?.workEmail || selected.value?.email || ''
);

const personFocus = computed(() => !!selected.value);

const isChatLikeMethod = computed(() => {
  const m = String(sendMethod.value || '').toLowerCase();
  return m === 'internal' || m === 'sms';
});

const isSubjectChannel = computed(() => {
  const m = String(sendMethod.value || '').toLowerCase();
  return m === 'email' || m === 'secure';
});

function conversationOwnerName(c) {
  return [c?.owner_first_name, c?.owner_last_name].filter(Boolean).join(' ').trim();
}

function conversationThreadTitle(c) {
  if (c?.channel === 'sms') return c.sms?.recipientName || c.primary_participant_name || 'Text conversation';
  if (c?.channel === 'email' && (c.latestMessageDirection || c.last_message_direction) === 'outbound') {
    return String(c.primary_participant_name || c.primary_participant_email || '').trim() || 'Sent email';
  }
  if (c?.latestSenderName) return c.latestSenderName;
  const owner = conversationOwnerName(c);
  const other = String(c?.primary_participant_name || '').trim();
  if (owner && other && owner.toLowerCase() !== other.toLowerCase()) {
    return `${owner} → ${other}`;
  }
  return other || owner || c?.subject || 'Conversation';
}

const clientProfilePath = computed(() => {
  const id = selectedClientId.value;
  if (!id) return null;
  const slug = String(route.params?.organizationSlug || '').trim();
  return slug ? `/${slug}/admin/clients/${id}` : `/admin/clients/${id}`;
});

function openClientProfile() {
  const path = clientProfilePath.value;
  if (!path) return;
  router.push(path).catch(() => {
    window.location.assign(path);
  });
}

const talkingToGuardianEmail = computed(() => {
  const ctx = clientMessaging.value;
  if (!ctx?.guardians?.length) return null;
  const g =
    ctx.guardians.find((x) => Number(x.userId) === Number(talkingToUserId.value)) ||
    ctx.guardians.find((x) => x.email) ||
    null;
  return g?.email || null;
});

const composeToName = computed(() => {
  if (talkingToLabel.value) return talkingToLabel.value;
  return selected.value?.displayName || '';
});

const composeToEmail = computed(() => {
  if (sendMethod.value !== 'email') return '';
  const direct = String(selected.value?.email || '').trim();
  if (direct || isClientRecipient(selected.value)) return direct;
  return String(talkingToGuardianEmail.value || '').trim();
});

const newTabs = [
  { id: 'caseload', label: 'Clients' },
  { id: 'recent', label: 'Recent' },
  { id: 'staff', label: 'Staff' },
  { id: 'school_staff', label: 'School staff' },
  { id: 'guardians', label: 'Guardians' },
  { id: 'search', label: 'Search' }
];

const isMyClientsList = computed(() => ['caseload', 'my_clients', 'clients'].includes(listFilter.value));
function emailMyClients() {
  openEmailComposer(router, { audience: 'my_clients' });
}

const filteredPeople = computed(() => {
  let list = [...(people.value || [])];
  const f = listFilter.value;
  if (f === 'guardians') {
    list = list.filter((p) => (p.kinds || []).includes('guardian'));
  } else if (isMyClientsList.value) {
    list = list.filter((p) => (p.kinds || []).includes('client'));
  } else if (f === 'staff') {
    list = list.filter((p) =>
      (p.kinds || []).some((k) => ['employee', 'staff', 'team'].includes(k))
    );
  } else if (f === 'school_staff') {
    list = list.filter((p) => (p.kinds || []).includes('school_staff'));
  }
  const q = listSearch.value.trim().toLowerCase();
  if (q) {
    list = list.filter(p => fuzzyMatchPerson(p, q) || (isMyClientsList.value &&
      [p.agencyName, p.schoolName].some(name => String(name || '').toLowerCase().includes(q))));
  }
  return isMyClientsList.value ? sortClientContacts(list, clientSort.value) : list;
});

const filteredConversations = computed(() => {
  let list = [...(conversations.value || [])];
  const q = listSearch.value.trim().toLowerCase();
  if (!isTicketQueue.value && inboxChannel.value !== 'all') list = list.filter(c => inboxChannel.value === 'calls' ? ['call', 'voicemail'].includes(c.channel)
    : inboxChannel.value === 'group' ? claimedNoticeView.value ? isGroupEmail(c) : selectedReviewCategory.value ? c.message_category === selectedReviewCategory.value : isGroupEmail(c) || ['group', 'channel'].includes(c.channel)
    : inboxChannel.value === 'email' ? c.channel === 'email' && !isTicketedGroup(c) : c.channel === inboxChannel.value);
  if (claimedNoticeView.value) list = list.filter(isClaimedEmail);
  if (inboxChannel.value === 'group' && selectedGroupInboxId.value != null) list = list.filter(c => selectedDepartment.value ? selectedDepartment.value.mailboxes.some(box => String(box.id) === String(c.inbox_id)) : String(c.inbox_id) === String(selectedGroupInboxId.value));
  const field = inboxSort.value;
  if (hubPagesExpanded.value) {
    list.sort((a, b) => (new Date(b.last_message_at || 0) - new Date(a.last_message_at || 0)) * (unreadSort.value === 'oldest' ? -1 : 1));
  }
  if (field === 'unread') list.sort((a, b) => Number(!!b.is_unread) - Number(!!a.is_unread));
  if (field === 'sender') list.sort((a, b) => conversationThreadTitle(a).localeCompare(conversationThreadTitle(b)));
  if (field === 'subject') list.sort((a, b) => String(a.subject || '').localeCompare(String(b.subject || '')));
  if (!q || emailSearchEnabled.value) return list;
  return list.filter((c) => {
    const hay = `${conversationThreadTitle(c)} ${c.primary_participant_name || ''} ${c.primary_participant_email || ''} ${c.subject || ''} ${c.last_message_preview || ''} ${c.hubChannelLabel || ''}`.toLowerCase();
    return hay.includes(q);
  });
});

const emptyListCopy = computed(() => {
  if (claimedNoticeView.value) return 'No claimed tickets need review.';
  if (isTicketQueue.value) return ({ unread: 'No unread tickets in this queue.', open: 'No open tickets in this queue.', closed: 'No closed tickets in this queue.' }[ticketFolder.value] || 'No tickets in this inbox.');
  if (inboxChannel.value === 'group' && selectedReviewCategory.value) return 'No email notices in this category.';
  if (navSection.value === 'tools' && navId.value === 'calls') {
    return 'Calls and voicemail in Communications management.';
  }
  if (navSection.value === 'tools' && navId.value === 'shared_files') {
    return 'No shared files yet. Attachments from conversations will show here.';
  }
  if (isConversationMode.value) {
    if (navId.value === 'unknown') {
      return 'No unknown senders right now. New mail from addresses outside your known contacts will land here.';
    }
    if (navId.value === 'unread') {
      return inboxChannel.value === 'all' ? 'You’re caught up — no unread messages.' : `No unread ${inboxChannel.value === 'email' ? 'emails' : inboxChannel.value + ' messages'} in this view.`;
    }
    if (navId.value === 'inbox') {
      return 'No conversations yet. Send a message or wait for the first reply.';
    }
    return 'Nothing in this inbox view yet.';
  }
  if (listFilter.value === 'contacts') {
    return `No contacts yet. Use + ${newMessageLabel.value} to message someone, or save an external email/phone as a contact.`;
  }
  if (isMyClientsList.value) {
    return listSearch.value.trim() ? 'No assigned clients match your search.' : 'No clients are assigned to you.';
  }
  if (listFilter.value === 'recent') {
    return 'No recent people yet. Open New conversation and browse Clients.';
  }
  if (listFilter.value === 'sent') {
    return 'No sent messages yet. Emails and direct messages you send will show here.';
  }
  if (listFilter.value === 'staff') return 'No staff in this list. Try Search.';
  if (listFilter.value === 'school_staff' || (navSection.value === 'people' && navId.value === 'school_staff')) {
    return 'No school staff at your assigned schools yet.';
  }
  if (listFilter.value === 'guardians') {
    return 'No guardians linked to your caseload clients yet (including no-portal parents). Try Search or open a client.';
  }
  return 'Nothing in this filter. Try Clients or Search.';
});

const newTabHint = computed(() => {
  if (newTab.value === 'caseload') {
    return 'Your assigned clients across every agency you belong to — other agencies are labeled in the primary color.';
  }
  if (newTab.value === 'recent') {
    return 'People you recently messaged across every agency you belong to — each row shows the person and their agency.';
  }
  if (newTab.value === 'staff') return 'Active agency staff (not school staff).';
  if (newTab.value === 'school_staff') {
    return 'School staff at schools you are assigned to — each row shows their school.';
  }
  if (newTab.value === 'guardians') {
    return 'Guardians linked to clients on your caseload (portal access).';
  }
  return 'Type at least 2 characters — matches anywhere in the name (typos OK). Initials, code, email, or phone also work.';
});

const clientMessaging = computed(() => selected.value?.clientMessaging || null);
const secureFamilyAudience = ref(null);
const personalSecureRecipientId = computed(() => {
  if (route.query.secureRecipient === 'client' && Number(route.query.secureClientId) === Number(selected.value?.clientId)) {
    return Number(selected.value?.userId) || null;
  }
  return null;
});
const familySecureCompose = computed(() => sendMethod.value === 'secure' && (!!clientMessaging.value || !!selectedClientId.value || (selected.value?.kinds || []).some(k => ['guardian','client'].includes(k))));

const talkingToLabel = computed(() => {
  if (personalSecureRecipientId.value && sendMethod.value === 'secure') return selected.value.displayName;
  const ctx = clientMessaging.value;
  if (!ctx?.guardians?.length) return '';
  const id = Number(talkingToUserId.value || ctx.talkingToUserId || 0);
  const g = ctx.guardians.find((x) => Number(x.userId) === id);
  return g?.displayName || '';
});

const threadTitle = computed(() => {
  const ctx = clientMessaging.value;
  if (ctx?.clientName) return ctx.clientName;
  return selected.value?.displayName || '';
});

const clientNoPortalBanner = computed(() => {
  const ctx = clientMessaging.value;
  if (!ctx) return '';
  const talking = talkingToGuardian.value;
  const hasPortal = talking ? talking.portalAccess : ctx.clientHasPortal;
  if (hasPortal) return '';
  return 'No portal password yet. A secure message is their invitation — they will set a password and confirm the client’s date of birth from the link.';
});

const portalInviteBusy = ref(false);

const canSendPortalInvite = computed(() => {
  if (selected.value?.canInviteToPortal) return true;
  const talking = talkingToGuardian.value;
  if (talking && !talking.portalAccess && talking.email) return true;
  const ctx = clientMessaging.value;
  if (ctx && !ctx.clientHasPortal) {
    const g = (ctx.guardians || []).find((x) => !x.portalAccess && x.email);
    if (g) return true;
  }
  return false;
});

const talkingToGuardian = computed(() => {
  const ctx = clientMessaging.value;
  if (!ctx?.guardians?.length) return null;
  const tid = Number(talkingToUserId.value);
  return ctx.guardians.find((g) => Number(g.userId) === tid) || null;
});

function methodUnavailableShort(ch) {
  if (!ch || ch.available) return '';
  if (ch.id === 'sms') return 'Not activated';
  if (ch.id === 'secure') return 'Unavailable';
  return 'Unavailable';
}

async function sendPortalInvite() {
  const g = talkingToGuardian.value;
  if (g && !g.portalAccess) {
    await sendPortalInviteForGuardian(g);
    return;
  }
  await sendPortalInviteForGuardian({
    userId: selected.value?.userId || null,
    personKey: selected.value?.personKey || null,
    email: selected.value?.email || null,
    clientId: selected.value?.clientId || clientMessaging.value?.clientId || null
  });
}

async function sendPortalInviteForGuardian(g) {
  if (!agencyId.value || portalInviteBusy.value) return;
  portalInviteBusy.value = true;
  sendError.value = '';
  try {
    const { data } = await api.post(
      '/messages/hub/portal-invite',
      {
        agencyId: agencyId.value,
        personKey: g.personKey || selected.value?.personKey || null,
        guardianUserId: g.userId || null,
        clientId: g.clientId || selected.value?.clientId || clientMessaging.value?.clientId || null
      },
      { skipGlobalLoading: true }
    );
    reminderNotice.value = data?.emailed
      ? `Portal invitation sent to ${data.emailed}.`
      : 'Portal invitation sent.';
    setTimeout(() => {
      reminderNotice.value = '';
    }, 5000);
    if (selected.value?.personKey) {
      await pickPerson({ ...selected.value, personKey: data?.personKey || selected.value.personKey });
    } else if (data?.personKey) {
      await pickPerson({ personKey: data.personKey, agencyId: agencyId.value });
    }
  } catch (e) {
    sendError.value = e?.response?.data?.error?.message || 'Could not send portal invitation';
  } finally {
    portalInviteBusy.value = false;
  }
}

function peopleRowTitle(p) {
  if (p?.guardianClientNames?.length) return p.guardianClientNames.join(', ');
  if (p?.clientMessaging?.clientName) return p.clientMessaging.clientName;
  if ((p?.kinds || []).includes('client')) return p.displayName;
  if ((p?.kinds || []).includes('guardian') && p.relationshipMeta) {
    const m = String(p.relationshipMeta);
    const of = m.match(/Guardian of (.+)/i);
    if (of?.[1]) return of[1];
  }
  return p?.displayName || '';
}

function peopleTalkingTo(p) {
  if (isClientRecipient(p)) return p.displayName;
  if (p?.talkingToName) return p.talkingToName;
  if (p?.clientMessaging?.talkingToName) return p.clientMessaging.talkingToName;
  if ((p?.kinds || []).includes('guardian')) return p.displayName || '';
  const tid = p?.clientMessaging?.talkingToUserId;
  if (tid && p?.clientMessaging?.guardians?.length) {
    const g = p.clientMessaging.guardians.find((x) => Number(x.userId) === Number(tid));
    if (g?.displayName) return g.displayName;
  }
  return p?.clientMessaging?.guardians?.[0]?.displayName || '';
}

function peopleChannelChips() {
  return [];
}

function isPersonRowActive(p) {
  if (!selected.value || !p) return false;
  if (selected.value.personKey === p.personKey) return true;
  const selectedClientId =
    Number(selected.value.clientId || selected.value.clientMessaging?.clientId || 0) || 0;
  const rowClientId = Number(p.clientId || p.clientMessaging?.clientId || 0) || 0;
  return !!(selectedClientId && rowClientId && selectedClientId === rowClientId);
}

function talkingToPersonKey() {
  const ctx = clientMessaging.value;
  const id = Number(talkingToUserId.value || ctx?.talkingToUserId || 0);
  const g = ctx?.guardians?.find((x) => Number(x.userId) === id);
  if (g?.personKey) return g.personKey;
  if (ctx?.defaultTalkingToPersonKey) return ctx.defaultTalkingToPersonKey;
  return selected.value?.personKey || null;
}

function toggleGuardianParticipant(g, checked) {
  const id = Number(g.userId);
  if (!id) return;
  if (checked) {
    if (Number(talkingToUserId.value) !== id && !participantExtraIds.value.includes(id)) {
      participantExtraIds.value = [...participantExtraIds.value, id];
    }
  } else {
    if (Number(talkingToUserId.value) === id) {
      // Keep talking-to selected; unchecking just removes extras
      return;
    }
    participantExtraIds.value = participantExtraIds.value.filter((x) => x !== id);
  }
}

async function onTalkingToChange() {
  const ctx = clientMessaging.value;
  const g = ctx?.guardians?.find((x) => Number(x.userId) === Number(talkingToUserId.value));
  if (!g?.personKey) return;
  const priorMessaging = ctx;
  try {
    const aid = selected.value?.agencyId || agencyId.value;
    const { data } = await api.get(`/messages/hub/people/${encodeURIComponent(g.personKey)}`, {
      params: { agencyId: aid },
      skipGlobalLoading: true
    });
    if (data?.person) {
      selected.value = {
        ...data.person,
        clientId: selected.value?.clientId || data.person.clientId,
        clientMessaging: data.person.clientMessaging || priorMessaging
      };
      talkingToUserId.value = g.userId;
      sendMethod.value =
        data.person.preferredMethod ||
        data.person.methods?.find((m) => m.available && m.id !== 'internal')?.id ||
        sendMethod.value;
      await loadTimeline(data.person.personKey);
      await loadPersonContext(data.person.personKey);
    }
  } catch (e) {
    sendError.value = e?.response?.data?.error?.message || 'Could not switch guardian';
  }
}

function needsGuardianSendConfirm() {
  const ctx = clientMessaging.value;
  if (!ctx) return false;
  if (sendMethod.value !== 'email') return false;
  const portalCount = (ctx.portalGuardians || []).length;
  return portalCount > 1 || !!ctx.clientHasPortal;
}

const senderOutsideHours = computed(() => {
  if (sendMethod.value !== 'email') return false;
  const gate = selected.value?.senderGate;
  return !!(gate && gate.availableNow === false && gate.sendAt);
});

const myWorkSchedulePath = computed(() => {
  const uid = authStore.user?.id;
  if (!uid) return null;
  const slug = String(route.params?.organizationSlug || '').trim();
  return slug ? `/${slug}/admin/users/${uid}` : `/admin/users/${uid}`;
});

const sendButtonLabel = computed(() => {
  if (sending.value) return 'Sending…';
  if (schedulePreset.value || customScheduleAt.value) return 'Queue send';
  const delay = Number(undoDelaySeconds.value) || 0;
  if (delay > 0) return `Send (${delay}s undo)`;
  return 'Send now';
});

const sendQueueReason = computed(() => {
  if (sending.value) return '';
  if (schedulePreset.value === 'next_available') return 'During your availability hours';
  if (schedulePreset.value === 'in_1_hour') return 'Scheduled in 1 hour';
  if (schedulePreset.value === 'tomorrow_9am') return 'Scheduled tomorrow 9am';
  if (schedulePreset.value === 'monday_9am') return 'Scheduled next Monday 9am';
  if (schedulePreset.value === 'set_time' || customScheduleAt.value) {
    return customSchedulePreviewLabel.value
      ? `Sends ${customSchedulePreviewLabel.value}`
      : 'Scheduled for set time';
  }
  if (schedulePreset.value) return scheduleLabel(schedulePreset.value);
  return '';
});

const sendSplitEl = ref(null);

function toggleSendMenu() {
  showSchedule.value = !showSchedule.value;
}

function queueAndSend(preset) {
  pickSchedule(preset);
  send();
}

function rowAvatarIcon(p) {
  if (!p) return null;
  return p.agencyIconUrl || null;
}

const undoBannerLabel = computed(() => {
  if (!undoBanner.value) return '';
  if (undoBanner.value.kind === 'scheduled') {
    const when = undoBanner.value.scheduledLabel;
    return when
      ? `Queued — sends ${when}. You can recall it until then.`
      : 'Queued — you can recall it until it sends.';
  }
  return 'Queued — undo to edit before it sends.';
});

const activeDelaySeconds = computed(() => {
  const m = sendMethod.value;
  if (m === 'email') return sendDelayPrefs.value.email;
  if (m === 'secure') return sendDelayPrefs.value.secure;
  if (m === 'internal') return sendDelayPrefs.value.internal;
  if (m === 'sms') return sendDelayPrefs.value.sms;
  return undoDelaySeconds.value;
});

const privateDrafts = new Map();
const lastSecureDraftTopics = new Map();
let privateDraftOwner = null;
function privateDraftScope(method = sendMethod.value) {
  if (!authStore.user?.id || !selected.value?.personKey || method === 'email') return null;
  const actorId = Number(authStore.user.id);
  const scope = { actorId, role: authStore.user.role, visit:authStore.loginVisitId || null, scopedAgencyId: authStore.user.scopedAgencyId || null,
    agencyId: Number(selected.value.agencyId || agencyId.value),
    personKey: selected.value.personKey, method,
    clientId: clientMessaging.value?.clientId || selectedClientId.value || '',
    topic: method === 'secure' ? activeEmailThreadKey.value || 'new' : '' };
  return { ...scope, key: JSON.stringify(scope) };
}
const hubDraftTarget = ref(null);
const nativeHubOwners = new Map();
const hubDraftState = ref(null);
const hubDraftReceipt = ref(null);
watch(hubDraftState, value=>{if(value!=='review')hubDraftReceipt.value=null;},{flush:'sync'});
const hubDraftLookupPending = ref(false);
const hubSendRecovery = createConversaSendRecovery();
const hubSendStatus = ref(null);
const hubDraftIdentity = () => JSON.stringify([authStore.user?.id,authStore.loginVisitId,authStore.user?.role,authStore.user?.scopedAgencyId,agencyId.value]);
let restoringHubDraft = false;
const hubDraftSync = createConversaNativeDraftSync({ api,
  canUse: scope => scope.identity===hubDraftIdentity() && !inboxReadsSuspended.value,
  onChange: state => {
    if (!hubDraftTarget.value || hubDraftTarget.value.ownerKey!==privateDraftScope()?.key) return;
    hubDraftState.value=state.state;
    hubDraftReceipt.value=state.state==='review'?{available:state.receiptCheck,evidence:state.sendEvidence}:null;
    restoringHubDraft=true;
    composeBody.value=state.body;
    restoringHubDraft=false;
    if (privateDraftOwner?.key===hubDraftTarget.value.ownerKey) rememberPrivateDraft();
  }
});
function leaveHubDraft() {
  hubDraftSync.deactivate(); hubDraftTarget.value=null; hubDraftState.value=null; hubDraftLookupPending.value=false;
}
function setHubSendStatus(key,status) { hubSendRecovery.set(key,status); if(key===privateDraftScope()?.key)hubSendStatus.value=status; }
function hubChatSendBlocked() {
  return ['internal','secure'].includes(sendMethod.value) && (blocksConversaSend(hubSendStatus.value) || (sendMethod.value==='internal' && (hubDraftLookupPending.value || ['loading','error','target_changed','conflict','review'].includes(hubDraftState.value))));
}
function applyHubDraftTarget(target,requestedKey) {
  const owner=privateDraftScope();
  if(!owner||owner.key!==requestedKey||owner.method!=='internal')return;
  if(target===undefined||target===null){
    // An existing bound draft must not silently downgrade after a changed
    // server target/flag. Leave the writing in place for explicit review.
    if(hubDraftTarget.value||nativeHubOwners.has(owner.key)){hubDraftSync.deactivate();hubDraftState.value='target_changed';return;}
    hubDraftState.value=target===null?'unsupported':null;
    return;
  }
  if(Number(target.actorId)!==owner.actorId || Number(target.agencyId)!==owner.agencyId || target.personKey!==owner.personKey || Number(target.recipientId)!==Number(selected.value?.userId) || !Number.isSafeInteger(Number(target.threadId)) || Number(target.threadId)<1){hubDraftState.value='error';return;}
  if((hubDraftTarget.value&&Number(hubDraftTarget.value.threadId)!==Number(target.threadId))||(nativeHubOwners.has(owner.key)&&nativeHubOwners.get(owner.key)!==Number(target.threadId))){hubDraftSync.deactivate();hubDraftState.value='target_changed';return;}
  const scope={actorId:owner.actorId,agencyId:owner.agencyId,threadId:Number(target.threadId),ownerKey:owner.key,personKey:target.personKey,identity:hubDraftIdentity()};
  hubDraftTarget.value=scope;nativeHubOwners.set(owner.key,scope.threadId);
  void hubDraftSync.open(scope,composeBody.value);
}
function warnUnsavedHubDraft(event){if(hubDraftSync.hasUnsaved()){event.preventDefault();event.returnValue='';}}
watch(hubDraftIdentity,()=>{hubDraftSync.reset();nativeHubOwners.clear();hubDraftTarget.value=null;hubDraftState.value=null;hubDraftLookupPending.value=false;hubSendRecovery.clear();hubSendStatus.value=null;},{flush:'sync'});
watch(()=>privateDraftScope()?.key, key=>{leaveHubDraft();hubSendStatus.value=hubSendRecovery.get(key);},{flush:'sync'});
watch(composeBody,body=>{if(!restoringHubDraft&&hubDraftTarget.value&&hubDraftTarget.value.ownerKey===privateDraftScope()?.key&&privateDraftOwner?.key===hubDraftTarget.value?.ownerKey)hubDraftSync.edit(body);},{flush:'sync'});
async function resolveHubDraft(choice){if(sending.value||!hubDraftTarget.value)return;if(window.confirm(choice==='local'?'Replace the saved draft with your current writing?':'Use the saved draft for this conversation?'))await hubDraftSync.resolve(choice);}
async function retryHubDraft(){if(sending.value)return;if(hubDraftState.value==='target_changed')return;if(hubDraftTarget.value&&hubDraftState.value==='error'&&hubDraftSync.active())await hubDraftSync.retry();else if(selected.value?.personKey)await loadTimeline(selected.value.personKey,{markRead:false});}
async function resolveHubSendReview(discard){
  if(sending.value)return;
  const key=privateDraftScope()?.key;
  if(!key||!window.confirm(discard?'Confirm you reviewed the original submission and want to discard this draft.':'Confirm from the original conversation, queue or authorized support evidence that the prior send did not occur. If uncertain, do not unlock or resend. This does not send a message.'))return;
  if(hubDraftSync.active()&&!await hubDraftSync.resolveReview(discard))return;
  if(key!==privateDraftScope()?.key)return;
  if(discard){composeBody.value='';composeSubject.value='';chatStagedAttachments.value=[];privateDrafts.delete(key);}
  setHubSendStatus(key,null);
}
watch(() => JSON.stringify([authStore.user?.id,authStore.loginVisitId,authStore.user?.role,authStore.user?.scopedAgencyId]),()=>{privateDrafts.clear();lastSecureDraftTopics.clear();privateDraftOwner=null;},{flush:'sync'});
const privateDraftKey = method => privateDraftScope(method)?.key || '';
function secureDraftContext(scope){if(!scope||scope.method!=='secure')return null;const {topic,key,...context}=scope;return JSON.stringify(context);}
function rememberSecureDraftTopic(){
  const scope=privateDraftScope();
  if(scope?.method==='secure'&&scope.key===privateDraftOwner?.key&&loadedTimelineScope===personReadScope())lastSecureDraftTopics.set(secureDraftContext(scope),scope.topic);
}

function rememberPrivateDraft() {
  // The owner was captured before navigation; never derive the outgoing key
  // from a recipient, organization or account that has already changed.
  if (privateDraftOwner?.actorId !== Number(authStore.user?.id) || privateDraftOwner?.visit !== (authStore.loginVisitId || null) || privateDraftOwner?.role !== authStore.user?.role || privateDraftOwner?.scopedAgencyId !== (authStore.user?.scopedAgencyId || null)) return;
  privateDrafts.set(privateDraftOwner.key, { body: nativeHubOwners.has(privateDraftOwner.key)?'':composeBody.value, subject: composeSubject.value,
    attachments: [...chatStagedAttachments.value] });
}
function activatePrivateDraft(method = sendMethod.value) {
  const scope = privateDraftScope(method);
  if (scope?.key && scope.key === privateDraftOwner?.key) return;
  rememberPrivateDraft();
  privateDraftOwner = scope;
  uploadingChatAttach.value = false;
  const draft = scope ? privateDrafts.get(scope.key) : null;
  composeBody.value = draft?.body || '';
  composeSubject.value = draft?.subject || '';
  chatStagedAttachments.value = [...(draft?.attachments || [])];
}
watch(() => privateDraftScope()?.key, () => {
  if (!suppressDraftAutosave) activatePrivateDraft();
}, { flush: 'sync' });
function capturePrivateComposer() {
  const scope = privateDraftScope();
  const selection = personSelectionRequest;
  return { scope, current: () => !!scope && selection === personSelectionRequest
    && privateDraftScope()?.key === scope.key && Number(authStore.user?.id) === scope.actorId };
}
watch(sendMethod, (m, previous) => {
  if (previous && m !== previous) {
    clearTimeout(draftSaveTimer);
    if (!suppressDraftAutosave) activatePrivateDraft(m);
    composeAttachments.value = []; composeCc.value = ''; composeBcc.value = '';
    activeEmailThreadKey.value = null; chatThreadId.value = null;
    if (m !== 'secure') timeline.value = timeline.value.map((item) => item.channel === 'secure' ? { ...item, bodyPreview: 'Secure message — open to read', attachments: [], meta: { ...item.meta, subject: 'Secure message', secureContentHidden: true } } : item);
    if (selected.value?.personKey && loadedTimelinePersonKey === selected.value.personKey) loadTimeline(selected.value.personKey);
  }
  undoDelaySeconds.value = activeDelaySeconds.value;
  if ((m === 'email' || m === 'secure') && !activeEmailThreadKey.value) {
    const threads = m === 'secure' ? secureSubjectThreads.value : emailSubjectThreads.value;
    if (threads.length === 1) {
      if (m === 'email') { void openEmailSubjectThread(threads[0]); return; }
      activeEmailThreadKey.value = threads[0].key;
    }
  }
  scheduleSmartReply();
});

watch(
  () => selected.value?.personKey,
  () => {
    activeEmailThreadKey.value = null;
    scheduleSmartReply();
  }
);

watch(
  () => timeline.value?.length,
  () => scheduleSmartReply()
);

watch(
  [composeBody, composeSubject, sendMethod],
  () => {
    scheduleDraftAutosave();
  }
);

function parseStoredDraft(raw) {
  const text = String(raw || '');
  if (!text.trim()) return { body: '', subject: null, method: null };
  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && (parsed.body != null || parsed.subject != null)) {
        return {
          body: String(parsed.body || ''),
          subject: parsed.subject != null ? String(parsed.subject) : null,
          method: parsed.method ? String(parsed.method) : null
        };
      }
    } catch {
      /* plain body */
    }
  }
  return { body: text, subject: null, method: null };
}

function buildStoredDraft() {
  return JSON.stringify({
    v: 1,
    body: composeBody.value || '',
    subject: composeSubject.value || '',
    method: sendMethod.value || null
  });
}

function scheduleDraftAutosave() {
  clearTimeout(draftSaveTimer);
  if (suppressDraftAutosave || sendMethod.value === 'email' || !selected.value?.personKey) return;
  if (privateDraftOwner?.key === privateDraftScope()?.key) rememberPrivateDraft();
}

async function hydrateComposeFromConversation(conv) {
  if (!conv?.id) return;
  const personKey = selected.value?.personKey;
  let raw = conv.draft_body;
  if (raw == null) {
    try {
      const { data } = await api.get(`/communications/conversations/${conv.id}`, {
        params: { agencyId: agencyId.value, markRead: '0' },
        skipGlobalLoading: true
      });
      if (selected.value?.personKey !== personKey) return;
      raw = data?.conversation?.draft_body;
      if (data?.conversation) {
        selectedConversation.value = {
          ...(selectedConversation.value || conv),
          ...data.conversation,
          primary_participant_email:
            conv.primary_participant_email || data.conversation.primary_participant_email,
          primary_participant_name:
            conv.primary_participant_name || data.conversation.primary_participant_name
        };
      }
    } catch {
      /* ignore */
    }
  }
  const parsed = parseStoredDraft(raw);
  if (parsed.method && parsed.method !== 'email') return;
  suppressDraftAutosave = true;
  if (parsed.body) composeBody.value = parsed.body;
  if (parsed.subject) composeSubject.value = parsed.subject;
  else if (!composeSubject.value && conv.subject) {
    const bare = String(conv.subject || '').trim();
    composeSubject.value = bare.startsWith('Re:') ? bare : `Re: ${bare}`;
  }
  if (parsed.method && ['email', 'secure', 'internal', 'sms'].includes(parsed.method)) {
    sendMethod.value = parsed.method;
  }
  await nextTick();
  suppressDraftAutosave = false;
  if (parsed.body || parsed.subject) {
    draftSaveHint.value = 'Draft restored';
    clearTimeout(draftHintTimer);
    draftHintTimer = setTimeout(() => {
      draftSaveHint.value = '';
    }, 2500);
  }
}

async function clearConversationDraft() {
  const convId = emailComposeMode.value === 'new' ? null :
    emailSubjectThreads.value.find((t) => t.key === activeEmailThreadKey.value)?.conversationId ||
    selectedConversation.value?.conversationId || selectedConversation.value?.id;
  clearTimeout(draftSaveTimer);
  draftSaveHint.value = '';
  if (!convId) return true;
  try {
    await api.patch(
      `/communications/conversations/${convId}`,
      { draftBody: null },
      { skipGlobalLoading: true }
    );
    if (selectedConversation.value?.id === convId) {
      selectedConversation.value = { ...selectedConversation.value, draft_body: null };
    }
    return true;
  } catch {
    return false;
  }
}

function normalizeEmailSubjectKey(subject) {
  let s = String(subject || '').trim().toLowerCase();
  s = s.replace(/^(re|fw|fwd)\s*:\s*/gi, '');
  while (/^(re|fw|fwd)\s*:/i.test(s)) {
    s = s.replace(/^(re|fw|fwd)\s*:\s*/i, '');
  }
  return s || '(no subject)';
}

function personThreadSnippet(thread) {
  const last = thread?.messages?.[thread.messages.length - 1];
  if (!last) return '';
  const dir = String(last.direction || '').toLowerCase() === 'outbound' ? 'You' : 'Them';
  const text = String(last.bodyPreview || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return dir;
  const clip = text.length > 88 ? `${text.slice(0, 88)}…` : text;
  return `${dir}: ${clip}`;
}

const emailSubjectThreads = computed(() => groupEmailThreads(timeline.value || []));

const secureSubjectThreads = computed(() => groupSecureTopics(timeline.value || []));

const personSubjectThreads = computed(() =>
  sendMethod.value === 'secure' ? secureSubjectThreads.value : emailSubjectThreads.value
);

const filteredPersonThreads = computed(() => {
  const q = String(listSearch.value || '').trim().toLowerCase();
  const rows = personSubjectThreads.value || [];
  if (!q) return rows;
  return rows.filter((t) => {
    const hay = `${t.subject || ''} ${t.messages[t.messages.length - 1]?.bodyPreview || ''}`.toLowerCase();
    return hay.includes(q);
  });
});

const activePersonThreadKey = computed({
  get: () => activeEmailThreadKey.value,
  set: (v) => {
    activeEmailThreadKey.value = v;
  }
});

const replyMailboxEmail = computed(() => {
  if (!['reply', 'reply_all'].includes(emailComposeMode.value)) return '';
  const thread = emailSubjectThreads.value.find((t) => t.key === activeEmailThreadKey.value);
  return thread?.messages?.at(-1)?.meta?.inboxEmail || (selectedConversation.value?.id && !activeEmailThreadKey.value ? selectedConversation.value.inbox_from_email : '') || '';
});
const composeSenderAlias = computed(() => replyMailboxEmail.value
  ? emailAliases.value.find(a => a.email?.toLowerCase() === replyMailboxEmail.value.toLowerCase())
  : emailAliases.value.find(a => Number(a.id) === Number(composeFromAliasId.value)));

const activeEmailThreadSubject = computed(() => {
  const t = emailSubjectThreads.value.find((x) => x.key === activeEmailThreadKey.value);
  return t?.subject || '';
});

async function downloadHubAttachment(event, attachment) {
  if (!attachment.downloadPath) return;
  event.preventDefault();
  try { await downloadAttachment(attachment.downloadPath, attachment.original_filename || attachment.name); }
  catch (e) { sendError.value = e?.response?.data?.error?.message || 'Could not download attachment'; }
}
const selectedSmsThreadKey = ref(null);
const visibleInboundSms = computed(() => {
  if(!selected.value || sendMethod.value!=='sms' || !selectedSmsThreadKey.value || inboxReadsSuspended.value)return null;
  return timeline.value.filter(message=>message.channel==='sms' && message.direction==='inbound'
    && message.meta?.smsThreadKey===selectedSmsThreadKey.value && message.meta?.conversationId)
    .reduce((latest,message)=>Number(message.meta?.messageLogId)>Number(latest?.meta?.messageLogId||0)?message:latest,null);
});
watch(() => visibleInboundSms.value?.id, async id => {
  if(!id || document.visibilityState!=='visible' || !document.hasFocus())return;
  const scope=personReadScope();
  const {conversationId,messageLogId,observedReadEpoch}=visibleInboundSms.value.meta;
  if(validReadEpoch(observedReadEpoch)==null)return;
  try {
    const {data}=await api.patch(`/communications/conversations/${conversationId}`,{markRead:true,smsMessageLogId:messageLogId,observedReadEpoch},{skipGlobalLoading:true});
    if(scope!==personReadScope() || data?.readAcknowledged!==true)return;
    emit('personal-read-change');void loadInboxCounts({fresh:true});
  } catch(e) {if(scope===personReadScope() && id===visibleInboundSms.value?.id)error.value=messagingError(e,'Could not confirm read status for this text conversation.');}
},{flush:'post'});
const smsConversationChoiceExplicit = ref(false);
const smsThreads = computed(() => [...new Set((timeline.value || []).filter((m) => m.channel === 'sms').map((m) => m.meta?.smsThreadKey).filter(Boolean))]);
watch(() => selected.value?.personKey, () => { selectedSmsThreadKey.value = null; smsConversationChoiceExplicit.value = false; });
const visibleTimeline = computed(() => {
  const method = String(sendMethod.value || '').toLowerCase();
  const items = Array.isArray(timeline.value) ? timeline.value : [];
  if (method === 'email' || method === 'secure') {
    if (!activeEmailThreadKey.value) return [];
    const thread = personSubjectThreads.value.find((t) => t.key === activeEmailThreadKey.value);
    return thread?.messages || [];
  }
  if (method === 'sms') {
    return selectedSmsThreadKey.value ? items.filter((m) => m.channel === 'sms' && m.meta?.smsThreadKey === selectedSmsThreadKey.value) : [];
  }
  if (method === 'internal') {
    return items.filter((m) => String(m.channel || '').toLowerCase() === method);
  }
  return items;
});

const emailDrafts = new Map();
function rememberEmailDraft() {
  if (sendMethod.value !== 'email') return;
  const key = activeEmailThreadKey.value || `new:${selected.value?.personKey}`;
  emailDrafts.set(key, { body: composeBody.value, subject: composeSubject.value, cc: composeCc.value, bcc: composeBcc.value });
}

function startNewEmailCompose() {
  startNewSubjectCompose();
}

function startNewSubjectCompose() {
  if (sendMethod.value === 'email') return composeEmail('new');
  rememberEmailDraft();
  rememberPrivateDraft();
  activeEmailThreadKey.value = null;
  selectedConversation.value = null;
  emailComposeMode.value = 'new';
  forwardToEmails.value = '';
  const draft = sendMethod.value === 'email' ? emailDrafts.get(`new:${selected.value?.personKey}`) : privateDrafts.get(privateDraftKey(sendMethod.value));
  composeSubject.value = draft?.subject || '';
  composeBody.value = draft?.body || '';
  composeCc.value = draft?.cc || '';
  composeBcc.value = draft?.bcc || '';
  mobileShowThread.value = true;
}

function openPersonSubjectThread(thread) {
  return openEmailSubjectThread(thread);
}

async function openEmailSubjectThread(thread) {
  if (sendMethod.value === 'email' && thread?.conversationId) return pickConversation({ id: thread.conversationId, channel: 'email', subject: thread.subject });
  if (!thread?.key) return;
  if (thread.key !== activeEmailThreadKey.value) {
    rememberEmailDraft();
    if (sendMethod.value === 'email') {
      const storedId = Number(selectedConversation.value?.conversationId || selectedConversation.value?.id);
      const draft = emailDrafts.get(thread.key) || (storedId === thread.conversationId ? parseStoredDraft(selectedConversation.value?.draft_body) : null);
      composeBody.value = draft?.body || '';
    }
  }
  activeEmailThreadKey.value = thread.key;
  const threadAgencyId = thread.messages.at(-1)?.meta?.agencyId;
  if (sendMethod.value === 'email' && threadAgencyId) composeAgencyId.value = Number(threadAgencyId);
  emailComposeMode.value = 'reply';
  composeCc.value = emailDrafts.get(thread.key)?.cc || '';
  composeBcc.value = emailDrafts.get(thread.key)?.bcc || '';
  forwardToEmails.value = '';
  mobileShowThread.value = true;
  if (sendMethod.value === 'email' && thread.conversationId) {
    api.get(`/communications/conversations/${thread.conversationId}`, { skipGlobalLoading: true })
      .then(({data}) => {
        if(data?.readAcknowledged!==true)return;
        dropOpenedFromUnread({ conversationId: thread.conversationId });
        refreshUnreadAfterOpen();
      }).catch(() => {});
  }
  const sub = String(thread.subject || '').trim();
  if (sub && sub !== '(No subject)' && (sendMethod.value!=='secure'||!composeSubject.value)) {
    const bare = sub.replace(/^(re|fw|fwd)\s*:\s*/gi, '').trim();
    composeSubject.value = bare.startsWith('Re:') ? bare : `Re: ${bare}`;
  }
  if (sendMethod.value === 'secure') {
    const scope = personReadScope(), key = thread.key;
    const messages = [...(thread.messages || [])];
    const observedReadEpoch = earliestReadEpoch(messages.map(message => message.meta?.observedReadEpoch));
    await nextTick();
    if (scope === personReadScope() && key === activeEmailThreadKey.value && document.visibilityState === 'visible' && document.hasFocus()) {
      const threadId = Number(thread.threadId || messages[0]?.meta?.threadId);
      void markChatThreadOpened(threadId, messages, observedReadEpoch).then(acknowledged => {
        if (acknowledged && scope === personReadScope() && key === activeEmailThreadKey.value) void refreshUnreadAfterOpen();
      });
    }
  }
}

function setEmailReplyMode(mode) { composeEmail(mode); }
function startForwardFromActiveThread() { composeEmail('forward'); }

const undoCountdownLabel = computed(() => {
  if (!undoBanner.value?.expiresAt) return '';
  const ms = Math.max(0, undoBanner.value.expiresAt - undoNow.value);
  if (ms <= 0) return '';
  const totalSec = Math.ceil(ms / 1000);
  if (totalSec >= 60) {
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `(${m}m ${String(s).padStart(2, '0')}s)`;
  }
  return `(${totalSec}s)`;
});

function scheduleLabel(preset) {
  const map = {
    next_available: 'During my availability hours',
    in_1_hour: 'In 1 hour',
    tomorrow_9am: 'Tomorrow 9am',
    monday_9am: 'Next Monday 9am',
    set_time: 'Set time'
  };
  return map[preset] || preset;
}

function defaultSetTimeLocalValue() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function openSetTimePicker() {
  showSetTimePicker.value = true;
  if (!customScheduleLocal.value) customScheduleLocal.value = defaultSetTimeLocalValue();
  previewCustomSchedule();
}

function pickSchedule(preset) {
  schedulePreset.value = preset;
  if (preset !== 'set_time') {
    customScheduleAt.value = null;
    customSchedulePreviewLabel.value = '';
    customScheduleSnapped.value = false;
    showSetTimePicker.value = false;
  }
  showSchedule.value = false;
}

async function previewCustomSchedule() {
  const raw = String(customScheduleLocal.value || '').trim();
  if (!raw || !selected.value?.personKey) {
    customSchedulePreviewLabel.value = '';
    customScheduleSnapped.value = false;
    return;
  }
  const requested = new Date(raw);
  if (Number.isNaN(requested.getTime())) return;
  customSchedulePreviewLoading.value = true;
  try {
    const { data } = await api.post(
      '/messages/hub/preview-schedule',
      {
        agencyId: agencyId.value || selected.value?.agencyId,
        personKey: selected.value.personKey,
        scheduledSendAt: requested.toISOString()
      },
      { skipGlobalLoading: true }
    );
    customScheduleAt.value = data?.scheduledSendAt || requested.toISOString();
    customSchedulePreviewLabel.value = data?.scheduledSendAtLabel || formatScheduleLabel(customScheduleAt.value);
    customScheduleSnapped.value = !!data?.snapped;
  } catch {
    customScheduleAt.value = requested.toISOString();
    customSchedulePreviewLabel.value = formatScheduleLabel(requested);
    customScheduleSnapped.value = false;
  } finally {
    customSchedulePreviewLoading.value = false;
  }
}

function formatScheduleLabel(isoOrDate) {
  try {
    const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    return new Intl.DateTimeFormat(undefined, {
      timeZone: 'America/Denver',
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short'
    }).format(d);
  } catch {
    return String(isoOrDate || '');
  }
}

async function confirmSetTimeAndSend() {
  await previewCustomSchedule();
  if (!customScheduleAt.value) return;
  schedulePreset.value = 'set_time';
  showSetTimePicker.value = false;
  showSchedule.value = false;
  send();
}

watch(customScheduleLocal, () => {
  if (!showSetTimePicker.value) return;
  if (customSchedulePreviewTimer) clearTimeout(customSchedulePreviewTimer);
  customSchedulePreviewTimer = setTimeout(() => {
    previewCustomSchedule();
  }, 350);
});

function clearUndoBanner() {
  if (undoBannerTimer) {
    clearTimeout(undoBannerTimer);
    undoBannerTimer = null;
  }
  if (undoTickTimer) {
    clearInterval(undoTickTimer);
    undoTickTimer = null;
  }
  undoBanner.value = null;
}

function startUndoBanner({
  conversationId,
  messageId,
  queueId,
  expiresAt,
  kind,
  body,
  subject,
  method,
  delaySeconds,
  scheduledLabel
} = {}) {
  clearUndoBanner();
  const delayMs = Math.max(1000, Number(delaySeconds || undoDelaySeconds.value || 20) * 1000);
  const exp = expiresAt ? new Date(expiresAt).getTime() : Date.now() + delayMs;
  undoBanner.value = {
    conversationId: conversationId || null,
    messageId: messageId || null,
    queueId: queueId || null,
    expiresAt: exp,
    kind: kind || 'undo',
    body: body != null ? String(body) : '',
    subject: subject != null ? String(subject) : '',
    method: method || sendMethod.value,
    scheduledLabel: scheduledLabel || null
  };
  undoNow.value = Date.now();
  const ownerScope = personReadScope();
  let expiredHandled = false;
  const onExpired = async () => {
    if (expiredHandled) return;
    expiredHandled = true;
    clearUndoBanner();
    if (!hubMounted || inboxReadsSuspended.value || personReadScope() !== ownerScope) return;
    const personKey = selected.value?.personKey;
    if (personKey) await loadTimeline(personKey, { quiet: true, markRead: false });
    if (!hubMounted || inboxReadsSuspended.value || personReadScope() !== ownerScope) return;
    if (navId.value === 'queued') await loadQueued();
    else await refreshQueuedCount();

  };
  undoTickTimer = setInterval(() => {
    undoNow.value = Date.now();
    if (undoBanner.value && undoNow.value >= undoBanner.value.expiresAt) {
      onExpired();
    }
  }, 500);
  // Keep the sticky banner for at most 10 minutes; long schedules stay undoable in Queued.
  const displayMs = Math.min(Math.max(1000, exp - Date.now()), 10 * 60 * 1000);
  undoBannerTimer = setTimeout(() => {
    onExpired();
  }, displayMs);
}

async function undoBannerSend() {
  if (!undoBanner.value) return;
  const fallback = undoBanner.value;
  try {
    let data = null;
    if (fallback.queueId) {
      const res = await api.post(
        `/messages/hub/queued/hubq-${fallback.queueId}/undo`,
        {},
        { skipGlobalLoading: true }
      );
      data = res.data;
    } else if (fallback.conversationId && fallback.messageId) {
      const res = await api.post(
        `/communications/conversations/${fallback.conversationId}/messages/${fallback.messageId}/undo`,
        {},
        { skipGlobalLoading: true }
      );
      data = res.data;
    }
    composeBody.value = String(data?.body ?? fallback.body ?? '');
    if (data?.subject != null || fallback.subject) {
      composeSubject.value = String(data?.subject ?? fallback.subject ?? '');
    }
    const channel = data?.channel || fallback.method;
    if (channel && ['email', 'sms', 'secure', 'internal'].includes(channel)) {
      sendMethod.value = channel;
    }
    clearUndoBanner();
    if (selected.value?.personKey) await loadTimeline(selected.value.personKey);
    if (navId.value === 'queued') await loadQueued();
    await refreshQueuedCount();
    await focusComposer();
  } catch (e) {
    sendError.value = e?.response?.data?.error?.message || 'Could not undo';
  }
}

async function undoScheduledMessage(msg) {
  const conversationId = msg?.meta?.conversationId;
  const messageId = msg?.meta?.messageId;
  const queueId = msg?.meta?.queueId;
  try {
    let data = null;
    if (queueId) {
      const res = await api.post(
        `/messages/hub/queued/hubq-${queueId}/undo`,
        {},
        { skipGlobalLoading: true }
      );
      data = res.data;
    } else if (conversationId && messageId) {
      const res = await api.post(
        `/communications/conversations/${conversationId}/messages/${messageId}/undo`,
        {},
        { skipGlobalLoading: true }
      );
      data = res.data;
    } else {
      return;
    }
    if (data?.body != null) composeBody.value = String(data.body);
    if (data?.subject != null) composeSubject.value = String(data.subject);
    clearUndoBanner();
    await loadTimeline(selected.value?.personKey);
    if (navId.value === 'queued') await loadQueued();
    await focusComposer();
  } catch (e) {
    sendError.value = e?.response?.data?.error?.message || 'Could not undo';
  }
}

function scheduleSmartReply() {
  clearTimeout(smartReplyTimer);
  smartReply.value = '';
  smartReplyLoading.value = false;
  if (!selected.value?.personKey || !agencyId.value) return;
  // Only suggest when the other person sent the latest message (in the visible channel thread).
  const list = visibleTimeline.value;
  const last = list?.length ? list[list.length - 1] : null;
  if (!last || String(last.direction || '').toLowerCase() !== 'inbound') return;
  smartReplyTimer = setTimeout(() => loadSmartReply(), 450);
}

async function loadSmartReply() {
  if (!selected.value?.personKey || !agencyId.value) return;
  const list = visibleTimeline.value;
  const last = list?.length ? list[list.length - 1] : null;
  if (!last || String(last.direction || '').toLowerCase() !== 'inbound') {
    smartReply.value = '';
    smartReplyLoading.value = false;
    return;
  }
  smartReplyLoading.value = true;
  try {
    const { data } = await api.get('/messages/hub/smart-reply', {
      params: {
        agencyId: agencyId.value,
        personKey: selected.value.personKey,
        channel: sendMethod.value || 'secure'
      },
      skipGlobalLoading: true
    });
    const stillList = visibleTimeline.value;
    const stillLast = stillList?.length ? stillList[stillList.length - 1] : null;
    if (!stillLast || String(stillLast.direction || '').toLowerCase() !== 'inbound') {
      smartReply.value = '';
      return;
    }
    smartReply.value = String(data?.suggestion || '').trim();
  } catch {
    smartReply.value = '';
  } finally {
    smartReplyLoading.value = false;
  }
}

function applySmartReply() {
  if (!smartReply.value) return;
  if (sendMethod.value === 'email') {
    const safe = String(smartReply.value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n/g, '<br/>');
    composeBody.value = `<p>${safe}</p>`;
  } else {
    composeBody.value = smartReply.value;
  }
  focusComposer();
}

async function loadSendDelayPrefs() {
  try {
    const { data } = await api.get('/communications/prefs', {
      params: { agencyId: agencyId.value },
      skipGlobalLoading: true
    });
    const p = data?.prefs || {};
    sendDelayPrefs.value = {
      email: Number(p.sendDelayEmailSeconds) || 20,
      secure: Number(p.sendDelaySecureSeconds) || 20,
      internal: Number(p.sendDelayInternalSeconds) || 20,
      sms: Number(p.sendDelaySmsSeconds) || 20
    };
    undoDelaySeconds.value = activeDelaySeconds.value;
  } catch {
    /* keep defaults */
  }
}

async function saveSendDelayPrefs() {
  savingDelayPrefs.value = true;
  try {
    const clamp = (n) => Math.min(600, Math.max(1, Number(n) || 20));
    const { data } = await api.patch(
      '/communications/prefs',
      {
        sendDelayEmailSeconds: clamp(sendDelayPrefs.value.email),
        sendDelaySecureSeconds: clamp(sendDelayPrefs.value.secure),
        sendDelayInternalSeconds: clamp(sendDelayPrefs.value.internal),
        sendDelaySmsSeconds: clamp(sendDelayPrefs.value.sms)
      },
      { skipGlobalLoading: true }
    );
    const p = data?.prefs || {};
    sendDelayPrefs.value = {
      email: Number(p.sendDelayEmailSeconds) || sendDelayPrefs.value.email,
      secure: Number(p.sendDelaySecureSeconds) || sendDelayPrefs.value.secure,
      internal: Number(p.sendDelayInternalSeconds) || sendDelayPrefs.value.internal,
      sms: Number(p.sendDelaySmsSeconds) || sendDelayPrefs.value.sms
    };
    undoDelaySeconds.value = activeDelaySeconds.value;
    showHubSettings.value = false;
  } catch (e) {
    sendError.value = e?.response?.data?.error?.message || 'Could not save delay settings';
  } finally {
    savingDelayPrefs.value = false;
  }
}

function readQueuedItems({ passive = false } = {}) {
  if (!agencyId.value || inboxReadsSuspended.value) return;
  const scope = currentCountScope();
  const channel = inboxChannel.value;
  return queueReadLane.run(scope, async signal => {
    try {
      const items = await scopedGet('/messages/hub/queued', {}, { signal }, 'items');
      if (signal.aborted || scope !== currentCountScope()) return false;
      queuedItems.value = items.filter(item => channel === 'all' || item.channel === channel);
      inboxCounts.value = { ...inboxCounts.value, queued: queuedItems.value.length };
      if (isQueuedMode.value) listLoadError.value = '';
      return true;
    } catch (e) {
      if (!signal.aborted && scope === currentCountScope() && isQueuedMode.value) {
        listLoadError.value = messagingError(e, 'Could not load queued messages. Please try Refresh.');
      }
      return false;
    }
  }, { recentMs: passive ? 30000 : 0 });
}
async function loadQueued({ quiet = false } = {}) {
  if (!quiet) loadingQueued.value = !queuedItems.value.length;
  try { return await readQueuedItems(); }
  finally { loadingQueued.value = false; }
}
function refreshQueuedCount(options = {}) {
  if (['all', 'email'].includes(inboxChannel.value) && !selectedReviewCategory.value) return readQueuedItems(options);
}

async function undoQueuedItem(item) {
  try {
    let data = null;
    if (item.source === 'hub_queue' && item.queueId) {
      const res = await api.post(
        `/messages/hub/queued/hubq-${item.queueId}/undo`,
        {},
        { skipGlobalLoading: true }
      );
      data = res.data;
    } else if (item.conversationId && item.messageId) {
      const res = await api.post(
        `/messages/hub/queued/email-${item.messageId}/undo`,
        { conversationId: item.conversationId, messageId: item.messageId },
        { skipGlobalLoading: true }
      );
      data = res.data;
    }
    if (data?.body != null) composeBody.value = String(data.body);
    if (data?.subject != null) composeSubject.value = String(data.subject);
    if (data?.channel) sendMethod.value = data.channel;
    if (data?.personKey) {
      const person = await resolvePerson(data.personKey).catch(() => null);
      if (person) await pickPerson(person);
    }
    await loadQueued();
    await focusComposer();
  } catch (e) {
    sendError.value = e?.response?.data?.error?.message || 'Could not undo queued message';
  }
}

async function resolvePerson(personKey) {
  const { data } = await api.get(`/messages/hub/people/${encodeURIComponent(personKey)}`, {
    params: { agencyId: agencyId.value },
    skipGlobalLoading: true
  });
  return data?.person || null;
}

function fuzzyMatchPerson(p, q) {
  const hay = `${p.displayName || ''} ${p.relationshipMeta || ''} ${p.agencyName || ''} ${p.email || ''} ${p.phone || ''}`
    .toLowerCase()
    .replace(/[^a-z0-9@+.\s]/g, ' ');
  const needle = String(q || '')
    .toLowerCase()
    .replace(/[^a-z0-9@+.\s]/g, ' ')
    .trim();
  if (!needle) return true;
  if (hay.includes(needle)) return true;
  const tokens = needle.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && tokens.every((t) => hay.includes(t))) return true;
  // light typo tolerance: consecutive chars appear in order
  const compact = hay.replace(/\s+/g, '');
  const n = needle.replace(/\s+/g, '');
  if (n.length >= 2) {
    let i = 0;
    for (const ch of compact) {
      if (ch === n[i]) i += 1;
      if (i >= n.length) return true;
    }
  }
  return false;
}

const emptyPickerCopy = computed(() => {
  if (newTab.value === 'search' && peopleQuery.value.trim().length >= 2) return 'No matches.';
  if (newTab.value === 'search') return 'Start typing to search.';
  return 'No people in this list yet.';
});

const methodButtons = computed(() => {
  const methods = selected.value?.methods || [];
  const kinds = selected.value?.kinds || [];
  const isClientish = kinds.includes('client') || kinds.includes('guardian');
  const isPureStaff =
    (kinds.includes('employee') || kinds.includes('staff') || kinds.includes('team')) &&
    !kinds.includes('school_staff') &&
    !isClientish;
  let next = methods;
  if (isClientish || ['client', 'client_guardian'].includes(authStore.user?.role)) next = next.filter((m) => m.id !== 'internal');
  return next;
});

const methodUnavailableHint = computed(() => {
  const kinds = selected.value?.kinds || [];
  const isPureStaff =
    (kinds.includes('employee') || kinds.includes('staff') || kinds.includes('team')) &&
    !kinds.includes('school_staff') &&
    !kinds.includes('client') &&
    !kinds.includes('guardian');
  if (isPureStaff) return '';
  const secure = (selected.value?.methods || []).find((m) => m.id === 'secure');
  if (secure && !secure.available) return secure.reason || '';
  return '';
});
const activeMethod = computed(() =>
  (selected.value?.methods || []).find((m) => m.id === sendMethod.value)
);

const showSecureEmailToggle = computed(() => {
  if (!selected.value?.isActiveClient && !selected.value?.secureDefault) return false;
  const secure = (selected.value?.methods || []).find((m) => m.id === 'secure');
  const email = (selected.value?.methods || []).find((m) => m.id === 'email');
  return !!(secure?.available && email?.available);
});

const secureHint = computed(() => {
  if (!selected.value) return '';
  if (sendMethod.value === 'secure' && !selected.value.portalReady) {
    return 'This is their in-app channel. If they do not have a password yet, the message link starts portal setup.';
  }
  if (sendMethod.value === 'email') {
    return 'Regular email via messages@ — looks like normal email in and out.';
  }
  return '';
});

const composerPlaceholder = computed(() => {
  if (sendMethod.value === 'sms') return 'Write a text message…';
  if (sendMethod.value === 'email') return 'Write an email…';
  if (sendMethod.value === 'internal') return 'Write a direct message…';
  return 'Write a secure message…';
});

const newSecureSubject = computed(() => sendMethod.value === 'secure' && (emailComposeMode.value === 'new' || !secureSubjectThreads.value.some(t => t.key === activeEmailThreadKey.value)));
const newSecureReviewed = ref(false);
watch(() => [selected.value?.personKey, selectedClientId.value, activeEmailThreadKey.value, emailComposeMode.value, sendMethod.value], () => { newSecureReviewed.value = false; });
const canSendCompose = computed(() => {
  if (hubChatSendBlocked()) return false;
  if (sendMethod.value === 'email' && preparingEmailComposer.value) return false;
  if(sendMethod.value==='secure' && loadingTimeline.value)return false;
  if (newSecureSubject.value && (!composeSubject.value.trim() || Array.from(composeSubject.value.trim()).length > 200 || /[\r\n]/.test(composeSubject.value) || familySecureCompose.value && !newSecureReviewed.value)) return false;
  if (familySecureCompose.value && !secureFamilyAudience.value?.canSend) return false;
  if (sendMethod.value === 'internal' || sendMethod.value === 'secure') {
    return !!(composeBody.value.trim() || chatStagedAttachments.value.length);
  }
  if (sendMethod.value === 'email') {
    const html = String(composeBody.value || '');
    const text = html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
    return !!(text || composeAttachments.value.length);
  }
  return !!composeBody.value.trim();
});

const QUICK_REACTIONS = ['👍', '❤️', '😂', '🎉', '👀', '🙏', '✅', '🔥'];
const EMOJI_GRID = [
  { label: 'Smileys', emojis: ['😊', '😂', '🥹', '😍', '🤩', '😎', '🥳', '😅', '😢', '😡', '🤔', '🙄', '🫠', '🥰', '😇', '🤦'] },
  { label: 'Gestures', emojis: ['👍', '👎', '👏', '🙌', '🤝', '✌️', '💪', '🤜', '🫶', '🤞', '🙏', '🫡'] },
  { label: 'Hearts', emojis: ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '💔', '❤️‍🔥', '✅', '💯'] },
  { label: 'Celebration', emojis: ['🎉', '🎊', '🎈', '🏆', '🥂', '🎯', '🚀', '🔥', '⭐', '💥', '👑', '💎'] }
];

function isChatChannel(channel) {
  return channel === 'internal' || channel === 'secure';
}

function isImageAttachment(att) {
  const kind = String(att?.file_kind || att?.kind || '').toLowerCase();
  const mime = String(att?.mime_type || att?.mimeType || '').toLowerCase();
  return kind === 'image' || kind === 'gif' || mime.startsWith('image/');
}

function insertEmoji(emoji) {
  if (sendMethod.value === 'email' && emailEditorEl.value?.insertEmoji) {
    emailEditorEl.value.insertEmoji(emoji);
    emojiPickerOpen.value = false;
    return;
  }
  const el = composeEl.value;
  if (!el || typeof el.selectionStart !== 'number') {
    composeBody.value += emoji;
    emojiPickerOpen.value = false;
    return;
  }
  const start = el.selectionStart;
  const end = el.selectionEnd;
  composeBody.value = composeBody.value.slice(0, start) + emoji + composeBody.value.slice(end);
  emojiPickerOpen.value = false;
  requestAnimationFrame(() => {
    const pos = start + [...emoji].length;
    el.focus();
    el.setSelectionRange(pos, pos);
  });
}

function htmlToPlainText(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

async function ensureChatThread() {
  if (familySecureCompose.value && secureFamilyAudience.value?.threadId) return secureFamilyAudience.value.threadId;
  if (chatThreadId.value) return chatThreadId.value;
  if (!selected.value?.personKey) return null;
  const sendAgencyId = selected.value.agencyId || agencyId.value;
  const composer = capturePrivateComposer();
  const { data } = await api.post(
    '/messages/hub/ensure-thread',
    { agencyId: sendAgencyId, personKey: selected.value.personKey, method: sendMethod.value, clientId: clientMessaging.value?.clientId || selectedClientId.value || selected.value.clientId },
    { skipGlobalLoading: true }
  );
  if (!composer.current()) return null;
  chatThreadId.value = data?.threadId || null;
  return chatThreadId.value;
}

async function onChatAttachFiles(ev) {
  const files = Array.from(ev.target?.files || []);
  ev.target.value = '';
  if (!files.length) return;
  const composer = capturePrivateComposer();
  if (!composer.scope) return;
  uploadingChatAttach.value = true;
  sendError.value = '';
  try {
    const threadId = await ensureChatThread();
    if (!composer.current()) return;
    if (!threadId) {
      sendError.value = 'Could not open chat thread for attachments';
      return;
    }
    for (const file of files.slice(0, 10)) {
      if (!composer.current()) break;
      if (file.size > 20 * 1024 * 1024) {
        sendError.value = `${file.name} is too large (max 20MB)`;
        continue;
      }
      const fd = new FormData();
      fd.append('file', file);
      const resp = await api.post(`/chat/threads/${threadId}/attachments`, fd, {
        skipGlobalLoading: true,
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      const data = resp.data || {};
      if (data.filePath) {
        const attachment = {
          filePath: data.filePath,
          mimeType: data.mimeType || null,
          kind: data.kind || 'file',
          originalFilename: data.originalFilename || file.name || null,
          byteSize: data.byteSize || file.size || null
        };
        if (composer.current()) {
          chatStagedAttachments.value.push(attachment);
          rememberPrivateDraft();
        } else if (composer.scope.actorId === Number(authStore.user?.id)) {
          const draft = privateDrafts.get(composer.scope.key) || { body: '', subject: '', attachments: [] };
          privateDrafts.set(composer.scope.key, { ...draft, attachments: [...draft.attachments, attachment] });
        }
      }
    }
  } catch (e) {
    if (composer.current()) sendError.value = e?.response?.data?.error?.message || 'Could not attach file';
  } finally {
    if (composer.current()) uploadingChatAttach.value = false;
  }
}

async function toggleChatReaction(msg, code) {
  const messageId = msg?.meta?.messageId;
  if (!messageId || !code) return;
  const existing = (msg.reactions || []).find((r) => r.code === code);
  try {
    if (existing?.mineActive) {
      await api.delete(`/chat/messages/${messageId}/reactions/${encodeURIComponent(code)}`, {
        skipGlobalLoading: true
      });
    } else {
      await api.post(
        `/chat/messages/${messageId}/reactions`,
        { code },
        { skipGlobalLoading: true }
      );
    }
    await loadTimeline(selected.value?.personKey);
  } catch (e) {
    sendError.value = e?.response?.data?.error?.message || 'Could not update reaction';
  }
}

function onSecureToggle(ev) {
  const on = !!ev?.target?.checked;
  if (on) selectMethod('secure');
  else selectMethod('email');
}

function methodLabel(id) {
  const map = {
    secure: 'Secure',
    sms: 'SMS',
    email: 'Email',
    internal: 'Direct message',
    channel: 'Channel',
    group: 'Group',
    call: 'Call',
    voicemail: 'Voicemail'
  };
  return map[id] || '';
}

function hubUnreadChannelLabel(item) {
  const kind = String(item?.kind || '').toLowerCase();
  const ch = String(item?.channel || '').toLowerCase();
  const tType = String(item?.threadType || '').toLowerCase();
  if (ch === 'secure') return 'Secure';
  if (ch === 'internal') return 'Direct message';
  if (kind === 'group' || ch === 'group' || tType === 'group' || tType === 'team' || tType === 'club') {
    return 'Group';
  }
  if (tType === 'skill_builders_event') return 'Event';
  if (ch === 'channel' || kind === 'channel') return 'Channel';
  if (kind === 'chat' && ch !== 'secure') return 'Direct message';
  if (ch === 'sms' || kind === 'sms') return 'SMS';
  if (ch === 'call' || ch === 'voicemail') return methodLabel(ch);
  return 'Email';
}

function hubChannelTitle(c) {
  return c?.hubChannelLabel || hubUnreadChannelLabel(c) || 'Conversation';
}

function queueReasonLabel(reason) {
  const map = {
    undo_delay: 'Undo delay',
    schedule: 'Scheduled',
    availability: 'Availability hold'
  };
  return map[reason] || 'Queued';
}

/** Row badge: person kind, not the preferred send channel. */
function personBadgeLabel(person) {
  return kindFromKinds(person?.kinds);
}

function personBadgeClass(person) {
  const kinds = person?.kinds || [];
  if (kinds.includes('school_staff')) return 'kind-school-staff';
  if (kinds.includes('guardian')) return 'kind-guardian';
  if (kinds.includes('client')) return 'kind-client';
  if (kinds.some((k) => ['employee', 'staff', 'team'].includes(k))) return 'kind-staff';
  return 'kind-person';
}

function photoSrc(url) {
  return toUploadsUrl(url) || url;
}

function hubMsgName(msg) {
  const fromSender = String(msg?.sender?.displayName || msg?.from?.name || (msg?.direction === 'inbound' ? msg?.from?.email : '') || '').trim();
  if (fromSender) return fromSender;
  if (msg?.direction === 'outbound') {
    const u = authStore.user;
    const me = [u?.first_name || u?.firstName, u?.last_name || u?.lastName]
      .filter(Boolean)
      .join(' ')
      .trim();
    if (me) return me;
    return 'You';
  }
  return String(selected.value?.displayName || 'Them').trim() || 'Them';
}

function hubMsgPhoto(msg) {
  if (msg?.sender?.photoPath) return msg.sender.photoPath;
  if (msg?.direction === 'outbound') {
    return authStore.user?.profile_photo_path || authStore.user?.profilePhotoPath || null;
  }
  return selected.value?.photoUrl || null;
}

function hubReadByTitle(msg) {
  const names = (msg?.readBy || [])
    .map((r) => r.displayName)
    .filter(Boolean);
  if (!names.length) return 'Read';
  return `Read by ${names.join(', ')}`;
}

function isOtherAgency(person) {
  const current = Number(agencyId.value);
  const theirs = Number(person?.agencyId);
  return !!(current && theirs && current !== theirs);
}

function onCcBccInput() {
  clearTimeout(staffSuggestTimer);
  const raw = `${composeCc.value} ${composeBcc.value}`;
  const parts = raw.split(/[,;]/).map((s) => s.trim()).filter(Boolean);
  const q = parts[parts.length - 1] || '';
  if (q.length < 2) {
    staffSuggest.value = [];
    return;
  }
  staffSuggestTimer = setTimeout(async () => {
    try {
      const results = await fetchPeople({ q, limit: 20 });
      staffSuggest.value = (results || [])
        .filter((p) =>
          p.email &&
          (p.kinds || []).some((k) => ['employee', 'staff', 'team', 'school_staff'].includes(k))
        )
        .map((p) => ({
          email: p.email,
          displayName: p.displayName,
          agencyName: p.agencyName || null
        }));
    } catch {
      staffSuggest.value = [];
    }
  }, 200);
}

function formatRoleLabel(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const key = s.toLowerCase().replace(/\s+/g, '_');
  const map = {
    school_staff: 'School Staff',
    provider: 'Provider',
    provider_plus: 'Provider Plus',
    admin: 'Admin',
    super_admin: 'Super Admin',
    staff: 'Staff',
    employee: 'Employee',
    team: 'Team',
    guardian: 'Guardian',
    client: 'Client',
    client_guardian: 'Guardian',
    contact: 'Contact',
    external: 'External',
    facilitator: 'Facilitator',
    supervisor: 'Supervisor',
    intern: 'Intern',
    support: 'Support',
    schedule_manager: 'Schedule Manager',
    clinical_practice_assistant: 'Clinical Practice Assistant'
  };
  if (map[key]) return map[key];
  // Title-case words; turn underscores into spaces
  return s
    .replace(/_/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function kindsLabel(kinds) {
  if (!kinds?.length) return '';
  return kinds.map((k) => formatRoleLabel(k)).join(' · ');
}

function personRoleLabel(person) {
  if (!person) return '';
  if (person.schoolNames?.length) return [person.title || 'School staff', ...person.schoolNames].join(' · ');
  if (person.title) return formatRoleLabel(person.title);
  if (person.relationshipMeta) {
    const meta = String(person.relationshipMeta);
    // Role-like meta (provider, school_staff) vs free text ("Guardian of …")
    if (/^[a-z0-9_]+$/i.test(meta) || meta.includes('_')) return formatRoleLabel(meta);
    return meta;
  }
  return kindsLabel(person.kinds);
}

function agencyLabel(person) {
  if (!person) return '';
  const names = [...new Set([...(person.agencyNames || []), person.agencyName].filter(Boolean))];
  if (!names.length) return '';
  if (names.length === 1) return names[0];
  return names.join(' · ');
}

function kindFromKinds(kinds) {
  if ((kinds || []).includes('guardian') && !(kinds || []).includes('client')) return 'Guardian';
  if ((kinds || []).includes('client')) return 'Client';
  if ((kinds || []).includes('school_staff')) return 'School Staff';
  if ((kinds || []).some((k) => ['employee', 'staff', 'team'].includes(k))) return 'Staff';
  return 'Person';
}

function initials(label) {
  const parts = String(label || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

function formatTime(v) {
  if (!v) return '';
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone: 'America/Denver',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short'
    }).format(new Date(v));
  } catch {
    return '';
  }
}

async function focusComposer() {
  await nextTick();
  composeEl.value?.focus?.();
}

function scrollTimelineToBottom({ smooth = false } = {}) {
  const el = timelineEl.value;
  if (!el) return;
  const run = () => {
    el.scrollTop = el.scrollHeight;
  };
  run();
  requestAnimationFrame(run);
  setTimeout(run, 50);
  setTimeout(run, 200);
  if (smooth) {
    try {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    } catch {
      run();
    }
  }
}

function selectMethod(id) {
  sendMethod.value = id;
  if (selected.value?.personKey && loadedTimelinePersonKey !== selected.value.personKey) {
    void loadTimeline(selected.value.personKey);
  }
  if (id === 'email' || id === 'secure') {
    if (!personFocus.value) {
      const threads = id === 'secure' ? secureSubjectThreads.value : emailSubjectThreads.value;
      if (id === 'email' && threads[0]?.conversationId) return openEmailSubjectThread(threads[0]);
      activeEmailThreadKey.value = threads[0]?.key || null;
      if (threads[0]?.subject && threads[0].subject !== '(No subject)') {
        const bare = String(threads[0].subject || '').replace(/^(re|fw|fwd)\s*:\s*/gi, '').trim();
        composeSubject.value = bare.startsWith('Re:') ? bare : `Re: ${bare}`;
        emailComposeMode.value = 'reply';
      } else {
        composeSubject.value = '';
        emailComposeMode.value = 'new';
      }
    }
    if (id === 'email') {
      const aid = composeAgencyId.value || selected.value?.agencyId || agencyId.value;
      if (!composeAgencyId.value && aid) composeAgencyId.value = Number(aid);
      void prepareEmailComposer();
    }
  }
  focusComposer();
}

async function fetchPeople({ browse, q, limit = 40 } = {}) {
  const params = { allAgencies: true, limit };
  if (agencyId.value) params.agencyId = agencyId.value;
  if (browse) params.browse = browse;
  if (q) params.q = q;
  const { data } = await api.get('/messages/hub/people', { params, skipGlobalLoading: true });
  return Array.isArray(data?.results) ? data.results : [];
}


function mailboxPreferenceKey() { return `messaging-view:${authStore.user?.id}:${agencyId.value}`; }
function restoreMailboxView() {
  let saved={}; try { saved=JSON.parse(localStorage.getItem(mailboxPreferenceKey()) || '{}'); } catch { /* unavailable storage */ }
  const folder=route.query.folder || saved.folder || 'inbox';
  const channel=route.query.channel || saved.channel || 'all';
  inboxChannel.value=inboxChannels.some(item=>item.id===channel)?channel:'all';
  selectNav('inbox',inboxNavItems.value.some(item=>item.id===folder)?folder:'inbox');
}
function selectNav(section, id, { keepFullscreen = false } = {}) {
  if (id === claimedTicketNoticeCategory) claimState.value = '';
  selectedMessageKeys.value = [];
  scopedInboxCounts.value = null;
  closePerson({ keepFullscreen });
  if (section !== navSection.value || id !== navId.value) {
    ++inboxRequest;
    inboxController?.abort();
    loadingList.value = false;
    loadingMoreList.value = false;
  }
  navSection.value = section;
  navId.value = id;
  if(route.query.folder && route.query.folder!==id){const query={...route.query};delete query.folder;delete query.channel;Promise.resolve(router.replace({query})).catch(()=>{});}
  railOpen.value = false;
  sharedFilesHint.value = false;
  reminderNotice.value = '';
  selectedConversation.value = null;
  conversationPreview.value = null;

  if (section === 'tools') {
    if (id === 'team_communications' && canManageConversaTeam(authStore.user)) {
      router.push({ path: communicationsPath.value, query: { mode: 'team' } });
      return;
    }
    if (id === 'team_chat') {
      openTeamChat();
      return;
    }
    if (id === 'channels') {
      openTeamChat('channels');
      return;
    }
    if (id === 'mentions_chat') {
      openTeamChat('mentions');
      return;
    }
    if (id === 'assistant') {
      openTeamChat('assistant');
      return;
    }
    if (id === 'settings') {
      showHubSettings.value = true;
      return;
    }
    if (id === 'shared_files') {
      sharedFilesHint.value = true;
      people.value = [];
      conversations.value = [];
      return;
    }
    if (id === 'calls') {
      const slug = String(route.params?.organizationSlug || '').trim();
      router.push({ path: `${slug ? '/' + slug : ''}/admin/communications/feed`, query: { tab: 'calls' } });
      return;
    }
  }

  if (section === 'people') {
    listFilter.value = id === 'sent' ? 'sent' : id;
    loadList();
    return;
  }

  if (section === 'inbox') {
    if (id === 'drafts' || id === 'needs_attention') inboxChannel.value='email';
    try {localStorage.setItem(mailboxPreferenceKey(),JSON.stringify({folder:id,channel:inboxChannel.value}));} catch { /* unavailable storage */ }
    if (id === 'queued') {
      loadQueued();
      return;
    }
    loadConversations();
  }
}

async function openTeamChat(tab = null) {
  const chatTab = tab ? String(tab).toLowerCase() : null;
  emit('open-team-chat', chatTab);
  if (isDrawerLayout.value) return;
  const slug = String(route.params?.organizationSlug || '').trim();
  const path = route.path.includes('/messages')
    ? route.path
    : slug
      ? `/${slug}/messages`
      : '/messages';
  const q = { ...route.query, view: 'workspace' };
  if (chatTab) q.tab = chatTab;
  await router.push({ path, query: q }).catch(() => {});
}

async function scopedGet(path, params, config = {}, responseKey = 'conversations') {
  const { append = false, paged = false, ...requestConfig } = config;
  const nextCursors = new Map();
  const unavailable = new Set(), inaccessible = new Set();
  const scopes = scopeAgencyIds().map((aid, index) => ({
    agencyId: aid,
    includeGlobal: index === 0 ? '1' : '0',
    offset: append
      ? conversations.value.filter(row => Number(row.agency_id || agencyId.value) === aid).length
      : Number(params.offset || 0),
    groupInboxId: inboxChannel.value === 'group' ? scopeInboxId(aid) : undefined
  })).filter(scope => !paged || !append || hubPageCursors.has(scope.agencyId));
  const filters = { ...params };
  if (inboxChannel.value === 'group') filters.claimState = claimState.value || undefined;

  let results;
  if (path === '/communications/conversations' && scopes.length > 1) {
    const agencyScopes = scopes.map(({ agencyId, offset, groupInboxId }) => ({
      agencyId, offset, groupInboxId: Number(groupInboxId) || undefined
    }));
    const { data } = await api.get(path, {
      ...requestConfig,
      params: { ...filters, ...scopes[0], agencyScopes: JSON.stringify(agencyScopes) }
    });
    results = [data?.[responseKey] || []];
  } else if (scopes.length > 1 && ['/messages/hub/inbox', '/messages/hub/unread', '/messages/hub/queued'].includes(path)) {
    const agencyScopes = scopes.map(scope => ({
      agencyId: scope.agencyId, inboxId: Number(scope.groupInboxId) || undefined,
      cursor: paged && append ? hubPageCursors.get(scope.agencyId) : undefined,
      includeGlobal: scope.includeGlobal === '1'
    }));
    const { data } = await api.get(path, {
      ...requestConfig, params: { ...filters, agencyId: scopes[0].agencyId, agencyScopes: JSON.stringify(agencyScopes) }
    });
    const batchPages = Array.isArray(data?.pages) ? data.pages
      : Array.isArray(data?.[responseKey]) ? [{ ...data, agencyId: scopes[0].agencyId }] : [];
    const pages = new Map(batchPages.map(page => [Number(page.agencyId), page]));
    results = scopes.map(({ agencyId }) => {
      const page = pages.get(agencyId);
      if (page?.inaccessible) {
        inaccessible.add(agencyId);
        return [];
      }
      if (!page || page.unavailable) {
        unavailable.add(agencyId);
        if (append && hubPageCursors.has(agencyId)) nextCursors.set(agencyId, hubPageCursors.get(agencyId));
        return [];
      }
      if (paged && page.nextCursor) nextCursors.set(agencyId, page.nextCursor);
      return (page[responseKey] || []).map(row => ({
        ...row, agency_id: row.agency_id || agencyId, agencyId: row.agencyId || agencyId
      }));
    });
    if (inaccessible.size && inaccessible.size + unavailable.size === scopes.length) {
      throw Object.assign(new Error('Messages organization access required.'), { response: { status: 403 } });
    }
    if (unavailable.size + inaccessible.size === scopes.length || (!paged && unavailable.size)) {
      throw new Error('The message list is unavailable.');
    }
  } else {
    results = await Promise.all(scopes.map(async ({ groupInboxId, ...scope }) => {
      const inboxFilter = inboxChannel.value === 'group'
        ? { [path.startsWith('/messages/hub/') ? 'inboxId' : 'groupInboxId']: groupInboxId }
        : {};
      const { data } = await api.get(path, {
        ...requestConfig,
        params: { ...filters, ...scope, ...inboxFilter, ...(paged && append ? { cursor: hubPageCursors.get(scope.agencyId) } : {}) }
      });
      if (paged && data?.nextCursor) nextCursors.set(scope.agencyId, data.nextCursor);
      return (data?.[responseKey] || []).map(row => ({
        ...row, agency_id: row.agency_id || scope.agencyId, agencyId: row.agencyId || scope.agencyId
      }));
    }));
  }
  const rows = uniqueMessageRows(results.flat());
  rows.sort((a, b) => (new Date(b.sortAt || b.last_message_at || b.created_at || 0) - new Date(a.sortAt || a.last_message_at || a.created_at || 0)) * (unreadSort.value === 'oldest' ? -1 : 1));
  return paged ? { rows, nextCursors, unavailable, inaccessible } : rows;
}
function loadConversations(options = {}) {
  if (inboxReadsSuspended.value) return;
  const { quiet = false, append = false, nextUnread = false } = options;
  const scope = JSON.stringify([currentCountScope(), scopeAgencyIds(), navId.value, unreadSort.value,
    emailSearchEnabled.value ? listSearch.value.trim() : '', ticketFolder.value]);
  const key = JSON.stringify([scope, append, nextUnread]);
  if (activeListRead?.key === key && !inboxController?.signal.aborted) return activeListRead.promise;
  if ((quiet || append) && (loadingList.value || loadingMoreList.value)) return;
  if (quiet && hubPagesExpanded.value) return loadInboxCounts({ passive: true });
  const entry = { key, promise: null };
  activeListRead = entry;
  entry.promise = fetchConversations({ ...options, scope }).finally(() => {
    if (activeListRead === entry) activeListRead = null;
  });
  return entry.promise;
}
async function fetchConversations({ quiet = false, append = false, nextUnread = false, scope }) {
  if (!append) {
    hubPagesExpanded.value = false;
    hasMoreConversations.value = false;
  } else {
    loadingMoreList.value = true;
  }
  const request = ++inboxRequest;
  inboxController?.abort();
  const controller = new AbortController();
  inboxController = controller;
  if (!quiet) {
    loadingList.value = !append;
    error.value = '';
    if (!append && lastLoadedListScope !== scope) {
      conversations.value = [];
      partialListNotice.value = '';
      listLoadError.value = '';
    }
  }
  people.value = [];
  let failed = false;
  partialListNotice.value = '';
  try {
    if (!agencyId.value) {
      conversations.value = [];
      return;
    }
    const id = navId.value;
    if (isTicketQueue.value) {
      const ids = [...ticketAgencyIds.value].filter(id => !append || ticketPageCursors.has(id));
      if (!append) ticketPageCursors = new Map();
      let pages = [];
      if (ids.length) {
        const { data } = await api.get('/support-tickets', {
          params: { agencyId: ids[0], agencyScopes: JSON.stringify(ids.map(agencyId => ({ agencyId, cursor: append ? ticketPageCursors.get(agencyId) : undefined }))),
            mine: id === 'my_tickets' ? '1' : undefined, includeReadState: '1',
            unread: ticketFolder.value === 'unread' ? '1' : undefined,
            status: ticketFolder.value === 'closed' ? 'closed' : undefined,
            excludeClosed: ticketFolder.value === 'open' ? '1' : undefined, limit: 200 },
          signal: controller.signal
        });
        pages = Array.isArray(data?.pages) ? data.pages : [{ agencyId: ids[0], tickets: Array.isArray(data) ? data : [] }];
      }
      if (request !== inboxRequest) return;
      const deniedIds = new Set(pages.filter(page => page.inaccessible).map(page => page.agencyId));
      const failedIds = new Set(ids.filter(aid => !deniedIds.has(aid) && !pages.some(page => page.agencyId === aid && !page.unavailable)));
      if (ids.length && failedIds.size === ids.length) throw new Error('The ticket list is unavailable.');
      const retained = append ? conversations.value : lastLoadedListScope === scope
        ? conversations.value.filter(row => failedIds.has(Number(row.agency_id))) : [];
      const rows = pages.flatMap(page => (page.tickets || []).map(ticket => ({
        ...ticket, id: `ticket-${ticket.id}`, hubKind: 'ticket', channel: 'email', support_ticket_id: ticket.id, ticket_status: ticket.status,
        ticket_claimed_by_user_id: ticket.claimed_by_user_id, primary_participant_name: ticket.created_by_first_name || ticket.source_email_from || `Ticket #${ticket.id}`,
        last_message_at: ticket.updated_at || ticket.created_at, is_unread: !!Number(ticket.is_unread), agency_id: ticket.agency_id || page.agencyId
      })));
      conversations.value = uniqueMessageRows([...retained, ...rows]);
      for (const page of pages) {
        if (page.unavailable) continue;
        if (page.nextCursor) ticketPageCursors.set(page.agencyId, page.nextCursor);
        else ticketPageCursors.delete(page.agencyId);
      }
      hasMoreConversations.value = ticketPageCursors.size > 0;
      if (append) hubPagesExpanded.value = true;
      partialListNotice.value = failedIds.size ? 'Some organizations could not refresh. Available tickets are shown.' : '';
      return failedIds.size === 0;
    }
    if (id === 'assigned') {
      const rows = await scopedGet('/communications/conversations', { agencyId: agencyId.value, hubScope: 1, inboxId: 'assigned', filter: 'all', limit: 80,
        channel: inboxChannel.value === 'all' ? undefined : inboxChannel.value,
        groupInboxId: inboxChannel.value === 'group' ? selectedGroupInboxId.value : undefined,
        category: inboxChannel.value === 'group' ? selectedReviewCategory.value : undefined, sort: unreadSort.value }, { signal: controller.signal });
      if (request !== inboxRequest) return;
      conversations.value = rows; hasMoreConversations.value = rows.length >= 80;
      void loadInboxCounts({ passive: true });
      return;
    }
    if (id === 'needs_attention') {
      const {data} = await api.get('/communications/drafts/attention', {params:{agencyId:agencyId.value},signal:controller.signal});
      if(request !== inboxRequest) return;
      conversations.value=(data.items || []).map(item=>({...item,id:item.id || item.draftId || `failed-${item.messageId}`,channel:'email',primary_participant_name:item.deliveryLabel,last_message_at:item.updatedAt}));
      return;
    }
    if (id === 'drafts') {
      const { data } = await api.get('/communications/drafts', { params: { agencyId: agencyId.value }, signal: controller.signal });
      if (request !== inboxRequest) return;
      conversations.value = (data.drafts || []).map(d => ({ id:d.id,draftId:d.id,channel:'email',subject:d.subject,
        primary_participant_name:d.recipient || 'Draft',last_message_preview:d.preview,last_message_at:d.updated_at }));
      return;
    }

    if (emailSearchEnabled.value && listSearch.value.trim()) {
      const rows = await scopedGet('/communications/conversations', {hubScope:1,channel:'email',filter:claimedNoticeView.value?'all':id==='inbox'?'all':id,category:claimedNoticeView.value?claimedTicketNoticeCategory:undefined,q:listSearch.value.trim(),limit:80}, {signal:controller.signal, append});
      if(request!==inboxRequest)return;
      conversations.value=append?[...conversations.value,...rows.filter(row=>!conversations.value.some(existing=>existing.id===row.id))]:rows;
      hasMoreEmailResults.value=rows.length===80;
      return;
    }
    hasMoreEmailResults.value=false;
    // Unified Inbox / Unread: email + secure + internal + SMS + groups
    if (unreadListView.value || claimedNoticeView.value || id === 'inbox') {
      const { rows: items, nextCursors, unavailable, inaccessible } = await scopedGet(unreadListView.value ? '/messages/hub/unread' : '/messages/hub/inbox', {
          agencyId: agencyId.value,
          sort: unreadSort.value,
          channel: inboxChannel.value,
          inboxId: inboxChannel.value === 'group' ? selectedGroupInboxId.value : undefined,
          category: claimedNoticeView.value ? claimedTicketNoticeCategory : inboxChannel.value === 'group' ? selectedReviewCategory.value : undefined,
          limit: 80
        }, { signal: controller.signal, append, paged: true }, 'items');
      if (request !== inboxRequest) return;
      hubPageCursors = nextCursors;
      hasMoreConversations.value = Boolean(nextCursors.size);
      if (append) hubPagesExpanded.value = true;
      const rows = items.map((item) => ({
        ...item,
        id: item.conversationId || item.id,
        hubKind: item.kind,
        hubChannelLabel: hubUnreadChannelLabel(item),
        conversationId: item.conversationId || null,
        threadId: item.threadId || null, clientId: item.clientId || null,
        threadType: item.threadType || null,
        personKey: item.personKey || null,
        channel: item.channel,
        primary_participant_name: item.displayName,
        latestSenderName: item.latestSenderName || null,
        latestMessageDirection: item.latestMessageDirection || null,
        primary_participant_email: item.primaryEmail,
        subject: item.subject,
        last_message_preview: item.preview,
        last_message_at: item.sortAt,
        is_unread: !!item.is_unread,
        unreadCount: Number(item.unreadCount || 0),
        starred: !!item.starred,
        snoozed_until: item.snoozedUntil || null,
        sender_trust: item.senderTrust || null,
        is_unknown_sender: !!item.isUnknownSender,
        photoUrl: item.photoUrl || null
      }));
      const retained = lastLoadedListScope === scope ? conversations.value.filter(row => {
        const scopeId = Number(row.agency_id || row.agencyId);
        return append ? !inaccessible.has(scopeId) : unavailable.has(scopeId);
      }) : [];
      conversations.value = uniqueMessageRows([...retained, ...rows]).sort((a, b) =>
        (new Date(b.last_message_at || 0) - new Date(a.last_message_at || 0)) * (unreadSort.value === 'oldest' ? -1 : 1));
      partialListNotice.value = unavailable.size
        ? 'Some organizations could not refresh. Available messages are shown.' : '';
      if (!append) void loadInboxCounts({ passive: true });
      return unavailable.size === 0;
    }

    const params = { agencyId: agencyId.value, limit: 80, hubScope: 1, channel: inboxChannel.value === 'calls' ? 'call' : inboxChannel.value,
      groupInboxId: inboxChannel.value === 'group' ? selectedGroupInboxId.value : undefined,
      category: inboxChannel.value === 'group' ? selectedReviewCategory.value : undefined, sort: unreadSort.value };
    if (id === 'mentions') {
      params.channel = 'mention';
      params.filter = 'all';
    } else if (id === 'drafts') {
      params.filter = 'drafts';
    } else if (id === 'unknown') {
      params.filter = 'unknown';
    } else {
      params.filter = id; // starred, snoozed
    }
    const rows = await scopedGet('/communications/conversations', params, { signal: controller.signal, append });
    if (request !== inboxRequest) return;
    conversations.value = append ? uniqueMessageRows([...conversations.value, ...rows]) : rows; hasMoreConversations.value = rows.length >= 80;
    void loadInboxCounts({ passive: true });
  } catch (e) {
    if (request !== inboxRequest || e?.code === 'ERR_CANCELED') return false;
    failed = true;
    if (e?.response?.status === 403) conversations.value = [];
    if (e?.response?.status !== 403 && lastLoadedListScope === scope && conversations.value.length) {
      listLoadError.value = '';
      partialListNotice.value = 'Could not refresh. Showing the last loaded messages.';
      return false;
    }
    listLoadError.value = e?.response?.status === 403
      ? 'Inbox views need Communications access. Use People filters, or open Communications Center.'
      : messagingError(e, 'Could not load conversations. Please try Refresh.');
    return false;
  } finally {
    if (request === inboxRequest) {
      loadingList.value = false;
      loadingMoreList.value = false;
      if (!failed && !controller.signal.aborted) {
        listLoadError.value = '';
        lastLoadedListScope = scope;
      }
    }
  }
}

function currentCountScope() {
  return JSON.stringify([authStore.user?.id, authStore.user?.role, messageAgencyIds.value, inboxChannel.value,
    selectedGroupInboxId.value, selectedReviewCategory.value, claimState.value,
    inboxChannel.value === 'group' ? scopeAgencyIds().map(id => [id, scopeInboxId(id)]) : null]);
}
const ticketAgencyIds = computed(() => messageAgencyIds.value.filter(aid =>
  canAccessTicketDesk(authStore.user, aid) || departmentInboxes.value.some(box => Number(box.agency_id) === aid)
));
function loadTicketUnreadCounts({ passive = false } = {}) {
  if (inboxReadsSuspended.value) return;
  const ids = [...ticketAgencyIds.value];
  return ticketReadLane.run(ids.join(','), async signal => {
    if (!ids.length) {
      ticketUnreadCounts.value = { mine: 0, total: 0 };
      return true;
    }
    try {
      const { data } = await api.get('/support-tickets', {
        params: { agencyId: ids[0], unread: '1', countOnly: '1',
          agencyScopes: ids.length > 1 ? JSON.stringify(ids.map(agencyId => ({ agencyId }))) : undefined },
        signal
      });
      if (signal.aborted || inboxReadsSuspended.value) return false;
      ticketUnreadCounts.value = { mine: Number(data?.mine || 0), total: Number(data?.total || 0) };
      return true;
    } catch { return false; }
  }, { recentMs: passive ? 30000 : 0 });
}
watch(() => ticketAgencyIds.value.join(','), () => { void loadTicketUnreadCounts({ passive: true }); }, { immediate: true });

async function readAttentionSummaries(ids, params, signal) {
  if (!ids.length) return [];
  const scopes = ids.map(agencyId => ({
    agencyId, inboxId: params.channel === 'group' ? Number(scopeInboxId(agencyId)) || undefined : undefined
  }));
  const { data } = await api.get('/communications/attention-summary', {
    params: { ...params, ...scopes[0], hubScope: 1, includeGlobal: '1',
      agencyScopes: scopes.length > 1 ? JSON.stringify(scopes) : undefined },
    signal
  });
  if (scopes.length === 1) {
    if (!data?.summary) throw new Error('Message counts are unavailable.');
    return [data.summary];
  }
  if (!Array.isArray(data?.pages) || data.pages.some(page => page?.unavailable || (!page?.inaccessible && !page?.summary))) throw new Error('Some message counts are unavailable.');
  return data.pages.filter(page => !page.inaccessible).map(page => page.summary || {});
}

function loadInboxCounts({ passive = false, fresh = false } = {}) {
  if (inboxReadsSuspended.value || authStore.user?.role === 'school_staff') return;
  void communicationsCountsStore.fetchUnread?.({ fresh });
  const countScope = currentCountScope();
  const ids = [...messageAgencyIds.value];
  const channel = inboxChannel.value;
  const useScopedCounts = !selectedReviewCategory.value && (channel === 'email' || (channel === 'group' && (selectedGroupInboxId.value != null || claimState.value)));
  const claim = claimState.value;
  const scopedIds = [...scopeAgencyIds()];
  return countReadLane.run(countScope, async signal => {
    if (!ids.length) {
      inboxCounts.value = { unread: 0, snoozed: 0, unknown: 0, queued: 0 };
      return true;
    }
    try {
      const summaries = await readAttentionSummaries(ids, {}, signal);
      if (signal.aborted || countScope !== currentCountScope()) return false;
      const s = mergeInboxSummaries(summaries);
      inboxCounts.value = {
        ...inboxCounts.value,
        unread: Number(s.unread || 0),
        unreadByChannel: s.unreadByChannel || null,
        unreadByInbox: s.unreadByInbox || {}, reviewByCategory: s.reviewByCategory || {},
        claimedTicketNoticesByInbox: s.claimedTicketNoticesByInbox || {}, claimedTicketNoticesByChannel: s.claimedTicketNoticesByChannel || {},
        snoozed: Number(s.snoozed || 0),
        unknown: Number(s.unknownSenders || 0), unknownByInbox: s.unknownByInbox || {}, unknownByChannel: s.unknownByChannel || {}
      };
      if (useScopedCounts) {
        const scoped = await readAttentionSummaries(scopedIds, { channel, claimState: channel === 'group' ? claim || undefined : undefined }, signal);
        if (signal.aborted || countScope !== currentCountScope()) return false;
        scopedCountScope.value = countScope;
        scopedInboxCounts.value = mergeInboxSummaries(scoped);
      } else scopedInboxCounts.value = null;
      failedCountScope.value = null;
      return true;
    } catch {
      if (!signal.aborted && countScope === currentCountScope()) failedCountScope.value = countScope;
      return false;
    }
  }, { recentMs: passive ? backgroundRefreshMs : 0, fresh });
}

function inboxBadgeCount(id) {
  if (isTicketQueue.value) return id === 'unread' ? ticketUnreadCounts.value[navId.value === 'my_tickets' ? 'mine' : 'total'] : 0;
  if (id === 'drafts') return emailWorkspace.value?.draftCount || 0;
  if (id === 'needs_attention') return emailWorkspace.value?.attentionCount || 0;
  if (countsUnavailable.value) return null;
  if (id === claimedTicketNoticeCategory) {
    if (inboxChannel.value === 'group' && selectedDepartment.value) return groupMailboxCount(selectedDepartment.value, 'claimedTicketNoticesByInbox');
    const counts = inboxCounts.value.claimedTicketNoticesByChannel || {};
    return inboxChannel.value === 'all' ? Object.values(counts).reduce((sum,n) => sum + Number(n || 0), 0) : Number(counts[inboxChannel.value] || 0);
  }
  if (id === 'unread') {
    if (inboxChannel.value === 'group' && selectedReviewCategory.value) return Number(inboxCounts.value.reviewByCategory?.[selectedReviewCategory.value] || 0);
    if (scopedSummary.value && inboxChannel.value === 'group' && (selectedGroupInboxId.value != null || claimState.value)) return Number(scopedSummary.value.unread || 0);
    if (inboxChannel.value === 'group' && selectedDepartment.value) return groupMailboxCount(selectedDepartment.value, 'unreadByInbox');
    return channelUnreadCount(inboxChannel.value);
  }
  if (id === 'snoozed') return Number(scopedSummary.value?.snoozed ?? inboxCounts.value.snoozed ?? 0);
  if (id === 'unknown') {
    if (scopedSummary.value) return Number(scopedSummary.value.unknownSenders || 0);
    if (inboxChannel.value === 'group' && selectedDepartment.value) return groupMailboxCount(selectedDepartment.value, 'unknownByInbox');
    return inboxChannel.value === 'all' ? Number(inboxCounts.value.unknown || 0) : Number(inboxCounts.value.unknownByChannel?.[inboxChannel.value] || 0);
  }
  if (id === 'queued') return inboxCounts.value.queued > 0 ? inboxCounts.value.queued : 0;
  return 0;
}

function channelUnreadCount(channel) {
  if (channel === 'all') return communicationsCountsStore.unreadCountStatus === 'complete'
    ? Number(communicationsCountsStore.unreadMessagesCount || 0) : null;
  if (countsUnavailable.value) return null;
  const count = value => Number.isFinite(Number(value)) ? Math.max(0, Math.floor(Number(value))) : 0;
  const counts = inboxCounts.value.unreadByChannel || {};
  if (channel === 'calls') return count(counts.call) + count(counts.voicemail);
  if (channel === 'group') return count(counts.group) + count(counts.channel);
  return count(counts[channel]);
}

function channelBadgeText(channel) {
  return channel === 'all' ? communicationsCountsStore.unreadBadge?.text || '' : channelUnreadCount(channel);
}

const isUnknownConversation = computed(() => {
  const c = selectedConversation.value;
  if (!c) return false;
  return !!(c.is_unknown_sender || c.sender_trust === 'unknown' || navId.value === 'unknown');
});

function openResolveUnknown() {
  if (!selectedConversation.value?.id) return;
  showResolveUnknown.value = true;
}

async function onUnknownResolved() {
  showResolveUnknown.value = false;
  const id = selectedConversation.value?.id;
  if (selectedConversation.value) {
    selectedConversation.value = {
      ...selectedConversation.value,
      is_unknown_sender: 0,
      sender_trust: 'contact',
      is_unread: true
    };
  }
  reminderNotice.value = 'Sender marked known — conversation moved to Unread.';
  setTimeout(() => {
    reminderNotice.value = '';
  }, 4000);
  await loadConversations();
  if (navId.value === 'unknown' && id) {
    conversations.value = conversations.value.filter((c) => Number(c.id) !== Number(id));
  }
}

function isConversationSnoozed(c) {
  if (!c) return false;
  if (c.is_snoozed) return true;
  if (!c.snoozed_until) return false;
  return new Date(c.snoozed_until).getTime() > Date.now();
}

function toggleSnoozeMenu(key) {
  snoozeMenuFor.value = snoozeMenuFor.value === key ? null : key;
}

async function snoozeConversation(conv, preset) {
  if (!conv?.id) return;
  snoozeMenuFor.value = null;
  try {
    const body = preset ? { snoozePreset: preset } : { clearSnooze: true };
    await api.patch(`/communications/conversations/${conv.id}`, body, { skipGlobalLoading: true });
    const until =
      preset === '1h'
        ? new Date(Date.now() + 60 * 60 * 1000).toISOString()
        : preset === 'later_today'
          ? new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString()
          : preset === 'tomorrow'
            ? (() => {
                const d = new Date();
                d.setDate(d.getDate() + 1);
                d.setHours(9, 0, 0, 0);
                return d.toISOString();
              })()
            : preset === 'next_week'
              ? (() => {
                  const d = new Date();
                  d.setDate(d.getDate() + 7);
                  d.setHours(9, 0, 0, 0);
                  return d.toISOString();
                })()
              : null;
    conv.snoozed_until = until;
    conv.is_snoozed = !!until;
    if (until) conv.is_unread = false;
    if (selectedConversation.value?.id === conv.id) {
      selectedConversation.value = {
        ...selectedConversation.value,
        snoozed_until: until,
        is_snoozed: !!until,
        is_unread: until ? false : selectedConversation.value.is_unread
      };
    }
    // Refresh list so Unread/Snoozed/Inbox match server filters + badges.
    if (isConversationMode.value) await loadConversations();
    else await loadInboxCounts({ fresh: true });
  } catch (e) {
    error.value = e?.response?.data?.error?.message || 'Could not update snooze';
  }
}

async function toggleConversationStar(conv) {
  if (!conv?.id) return;
  const next = !conv.starred;
  try {
    await api.patch(
      `/communications/conversations/${conv.id}`,
      { starred: next },
      { skipGlobalLoading: true }
    );
    conv.starred = next;
    const idx = conversations.value.findIndex((c) => Number(c.id) === Number(conv.id));
    if (idx >= 0) conversations.value[idx] = { ...conversations.value[idx], starred: next };
    if (selectedConversation.value?.id === conv.id) {
      selectedConversation.value = { ...selectedConversation.value, starred: next };
    }
    // If viewing Starred and unstarred, refresh list
    if (navId.value === 'starred' && !next) {
      await loadConversations();
    }
  } catch (e) {
    error.value = e?.response?.data?.error?.message || 'Could not update star';
  }
}

async function toggleStarByConversationId(conversationId, currentlyStarred, msg = null) {
  const next = !currentlyStarred;
  try {
    await api.patch(
      `/communications/conversations/${conversationId}`,
      { starred: next },
      { skipGlobalLoading: true }
    );
    if (msg?.meta) msg.meta.starred = next;
    const idx = conversations.value.findIndex((c) => Number(c.id) === Number(conversationId));
    if (idx >= 0) {
      conversations.value[idx] = { ...conversations.value[idx], starred: next };
    }
  } catch (e) {
    error.value = e?.response?.data?.error?.message || 'Could not update star';
  }
}

async function pickConversation(conv, { preserveSequence = false } = {}) {
  activeReaderKey.value = readerKey(conv);
  if (conv.type === 'cancellation_contact') { const slug=String(route.params?.organizationSlug || ''); return router.push({path:slug ? `/${slug}/my-schedule` : '/my-schedule',query:{cancelDay:conv.cancellationReview.date,reviewToken:conv.cancellationReview.token,providerId:String(conv.cancellationReview.providerId),agencyId:String(conv.cancellationReview.agencyId)}}); }
  if (!preserveSequence && !conv.draftId) {
    const rows = filteredConversations.value.filter(row => !row.draftId);
    readingSequence.value = rows.some(row => readerKey(row) === readerKey(conv)) ? [...rows] : [conv];
  }
  hoverEmail.value = null;
  if (conv.draftId) return openEmailComposer(router, { draftId: conv.draftId });
  if (conv.hubKind === 'ticket') { selected.value = null; selectedConversation.value = conv; conversationPreview.value = null; activeTicketId.value = conv.support_ticket_id; activeTicketAgencyId.value = conv.agency_id || agencyId.value; return; }
  const request = ++emailReadRequest;
  emailReadController?.abort();
  const controller = new AbortController();
  emailReadController = controller;
  loadingEmail.value = false;
  error.value = '';
  selectedConversation.value = conv;
  conversationPreview.value = null;
  mobileShowThread.value = true;

  // Unified Unread: open chat person timeline, group, or channel
  if (conv?.hubKind === 'chat' || conv?.hubKind === 'channel' || conv?.hubKind === 'group') {
    if (conv.hubKind === 'chat' && conv.personKey) {
      try {
        await pickPerson({
          personKey: conv.personKey,
          displayName: conv.primary_participant_name,
          photoUrl: conv.photoUrl,
          preferredMethod: conv.channel || 'internal', clientId: conv.clientId || null
        });
        return;
      } catch {
        /* fall through */
      }
    }
    if (conv.threadId) {
      // The workspace marks read only after messages load successfully.
      await onOpenGroupFromModal({
        groupId: conv.threadId,
        threadId: conv.threadId,
        displayName: conv.primary_participant_name || 'Chat',
        threadType: conv.hubKind,
        agencyId: conv.agencyId || agencyId.value
      });
      return;
    }
  }

  const emailConvId = conv?.conversationId || (Number(conv?.id) > 0 ? Number(conv.id) : null);
  const unknown =
    !!(conv?.is_unknown_sender || conv?.sender_trust === 'unknown') || navId.value === 'unknown';
  // Preview conversation messages when person cannot be resolved
  selected.value = null;
  timeline.value = [];
  if (!emailConvId) {
    error.value = 'Could not open this conversation';
    return;
  }
  loadingEmail.value = true;
  const actorScope = () => JSON.stringify([authStore.user?.id, authStore.user?.role,
    authStore.user?.scopedAgencyId, agencyId.value]);
  const capturedActorScope = actorScope(), openedReaderKey = activeReaderKey.value;
  const isCurrent = () => request === emailReadRequest && capturedActorScope === actorScope()
    && activeReaderKey.value === openedReaderKey && !selected.value && !inboxReadsSuspended.value;
  try {
    const { data } = await api.get(`/communications/conversations/${emailConvId}`, {
      params: { agencyId: conv.agency_id || conv.agencyId || agencyId.value, markRead: '0' },
      signal: controller.signal
    });
    if (!isCurrent()) return;
    conversationPreview.value = data;
    const detailConv = data?.conversation;
    if (detailConv) {
      selectedConversation.value = {
        ...conv,
        ...detailConv,
        id: detailConv.id,
        primary_participant_email:
          conv.primary_participant_email || detailConv.primary_participant_email,
        primary_participant_name:
          conv.primary_participant_name || detailConv.primary_participant_name
      };

    }
    loadingEmail.value = false;
    await nextTick();
    const receipt = conversationBodyReadReceipt(data);
    if (receipt && isCurrent() && document.visibilityState === 'visible' && document.hasFocus()) {
      // The body is visible before its read receipt starts. A lost body GET or
      // a reader closed during its request must leave personal unread intact.
      void api.patch(`/communications/conversations/${emailConvId}`, receipt, { skipGlobalLoading: true })
        .then(({ data: acknowledged }) => {
          if (!isCurrent() || acknowledged?.readAcknowledged !== true) return;
          dropOpenedFromUnread({ ...conv, conversationId: emailConvId });
          emit('personal-read-change');
          if (detailConv?.support_ticket_id) void loadTicketUnreadCounts();
          void refreshUnreadAfterOpen();
        }).catch(() => {});
    }
  } catch (e) {
    if (isCurrent() && e?.code !== 'ERR_CANCELED') {
      error.value = messagingError(e, 'Could not open conversation. Please try again.');
    }
  } finally {
    if (request === emailReadRequest) loadingEmail.value = false;
  }
}

async function loadPersonContext(personKey) {
  const request = personContextReads.begin();
  recentFiles.value = [];
  recentActivity.value = [];
  if (!personKey || detailsCollapsed.value || inboxReadsSuspended.value) { loadingContext.value = false; return; }
  if(linkedSecureClientContext.value){loadingContext.value=false;return;}
  loadingContext.value = true;
  try {
    const aid = selected.value?.agencyId || agencyId.value;
    const params = {};
    if (aid) params.agencyId = aid;
    const [filesRes, actRes] = await Promise.all([
      api.get(`/messages/hub/people/${encodeURIComponent(personKey)}/files`, { params, signal: request.signal, skipGlobalLoading: true }),
      api.get(`/messages/hub/people/${encodeURIComponent(personKey)}/activity`, { params, signal: request.signal, skipGlobalLoading: true })
    ]);
    if (!request.isCurrent()) return;
    recentFiles.value = Array.isArray(filesRes.data?.files) ? filesRes.data.files : [];
    recentActivity.value = Array.isArray(actRes.data?.activity) ? actRes.data.activity : [];
  } catch {
    if (!request.isCurrent()) return;
    recentFiles.value = [];
    recentActivity.value = [];
  } finally {
    if (request.isLatest()) loadingContext.value = false;
  }
}

watch(detailsCollapsed, collapsed => {
  if (collapsed) { personContextReads.cancel(); loadingContext.value = false; }
  else if (selected.value?.personKey) void loadPersonContext(selected.value.personKey);
});

function closePerson({ keepFullscreen = false } = {}) {
  leaveHubDraft();
  rememberSecureDraftTopic();
  rememberEmailDraft();
  rememberPrivateDraft();
  privateDraftOwner = null;
  suppressDraftAutosave = true;
  composeBody.value = ''; composeSubject.value = '';
  chatStagedAttachments.value = []; composeAttachments.value = [];
  composeCc.value = ''; composeBcc.value = ''; uploadingChatAttach.value = false;
  personSelectionRequest++;
  cancelPersonReads();
  if (!keepFullscreen) readerFullscreen.value = false;
  activeReaderKey.value = null;
  readingSequence.value = [];
  ++emailReadRequest;
  emailReadController?.abort();
  loadingEmail.value = false;
  selected.value = null;
  selectedConversation.value = null;
  conversationPreview.value = null;
  mobileShowThread.value = false;
  timeline.value = [];
  listColCollapsed.value = false;
  activeEmailThreadKey.value = null;
  suppressDraftAutosave = false;
}

function backToList() {
  if (selected.value) {
    closePerson();
    return;
  }
  closePerson();
}

async function markSelectedUnread() {
  try {
    if (selected.value?.personKey) {
      const params = {};
      const aid = selected.value?.agencyId || agencyId.value;
      if (aid) params.agencyId = aid;
      await api.post(
        `/messages/hub/people/${encodeURIComponent(selected.value.personKey)}/unread`,
        {},
        { params, skipGlobalLoading: true }
      );
    } else if (selectedConversation.value?.conversationId || Number(selectedConversation.value?.id) > 0) {
      const cid = selectedConversation.value.conversationId || selectedConversation.value.id;
      if (selectedConversation.value.hubKind === 'chat' || selectedConversation.value.hubKind === 'channel' || selectedConversation.value.hubKind === 'group') {
        if (selectedConversation.value.threadId) {
          await api.post(`/chat/threads/${selectedConversation.value.threadId}/unread`, {}, { skipGlobalLoading: true });
        }
      } else {
        await api.patch(
          `/communications/conversations/${cid}`,
          { markUnread: true },
          { skipGlobalLoading: true }
        );
      }
    } else if (chatThreadId.value) {
      await api.post(`/chat/threads/${chatThreadId.value}/unread`, {}, { skipGlobalLoading: true });
    }
  } catch (e) {
    error.value = e?.response?.data?.error?.message || 'Could not mark unread';
    return;
  }
  selected.value = null;
  selectedConversation.value = null;
  conversationPreview.value = null;
  timeline.value = [];
  mobileShowThread.value = false;
  navSection.value = 'inbox';
  navId.value = 'unread';
  await loadConversations();
}

function createReminderStub() {
  reminderNotice.value = 'Reminders coming soon — use Tasks for now.';
  setTimeout(() => { reminderNotice.value = ''; }, 4000);
}

let peopleListRequest = 0;
async function loadList() {
  if (inboxReadsSuspended.value) return;
  const request = ++peopleListRequest;
  const current = () => request === peopleListRequest && !inboxReadsSuspended.value;
  loadingList.value = true;
  error.value = '';
  try {
    const f = listFilter.value;
    const q = listSearch.value.trim();

    if (f === 'contacts') {
      const params = {
        agencyId: agencyId.value,
        allAgencies: true,
        limit: 60
      };
      if (q.length >= 2) params.q = q;
      const { data } = await api.get('/messages/hub/contacts', { params, skipGlobalLoading: true });
      if (!current()) return;
      people.value = Array.isArray(data?.results) ? data.results : [];
      return;
    }

    const browse =
      isMyClientsList.value
        ? 'my_clients'
        : f === 'recent'
          ? 'recent'
          : f === 'sent'
            ? 'sent'
            : f === 'staff' || f === 'school_staff' || f === 'guardians'
              ? f
              : 'suggested';
    const rows = await fetchPeople({
      browse,
      q: q.length >= 2 && ['staff', 'school_staff', 'guardians'].includes(browse) ? q : undefined
    });
    if (current()) people.value = rows;
  } catch (e) {
    if (!current()) return;
    people.value = [];
    error.value = e?.response?.data?.error?.message || 'Could not load people';
  } finally {
    if (request === peopleListRequest) loadingList.value = false;
  }
}

function setListFilter(id) {
  listFilter.value = id;
  loadList();
}

function openGroupPicker() { return openNewConversation('group'); }

function openPeopleRow(person) {
  if (isClientRecipient(person) && ['clients','caseload','my_clients'].includes(listFilter.value)) {
    const channel = person.userId ? 'secure' : person.email ? 'email' : null;
    if (channel) return startConversationWithPerson({...person,composeChannel:channel});
    if (person.canEditClientEmail) return addClientEmail(person);
    error.value = 'This client needs a personal messaging account or a client email. An authorized chart editor can add their contact address.';
    return;
  }
  return pickPerson(person);
}

async function startConversationWithPerson(person) {
  showNew.value = false;
  const requested = newConversationChannel.value !== 'all' ? newConversationChannel.value : inboxChannel.value;
  const method = person.composeChannel || (['email','internal','secure','sms'].includes(requested) ? requested : person.preferredMethod);
  if (method === 'secure' && isClientRecipient(person)) {
    const slug = route.params?.organizationSlug;
    return router.push({path:slug ? `/${slug}/messages` : '/messages',query:{view:'hub',channel:'secure',secureRecipient:'client',secureClientId:String(person.clientId),agencyId:String(person.agencyId)}});
  }
  if (method === 'email' && person.email) {
    if (isClientRecipient(person)) {
      try {
        const recipient = await resolveClientEmail(api,person.clientId,person.agencyId);
        if (sessionBlocked.value) return;
        composeClientEmail(router,recipient);
        people.value = people.value.map(row => row.personKey === recipient.personKey ? recipient : row);
      } catch (e) { error.value = e.response?.data?.error?.message || e.message; }
      return;
    }
    openEmailComposer(router, { mode: 'new', agencyId: person.agencyId || agencyId.value, to: person.email });
    void pickPerson(person, { method: 'email' });
    return;
  }
  await pickPerson(person, { method });
  if (selected.value?.personKey !== person.personKey) return;
  if (method !== 'internal') startNewSubjectCompose();
  mobileShowThread.value = true;
}

async function openNewConversation(channel = inboxChannel.value) {
  if (channel === 'calls') return;
  if (channel === 'sms') { showSmsComposer.value = true; return; }
  newConversationChannel.value = channel;
  showNew.value = true;
}

async function onOpenGroupFromModal(group) {
  showNew.value = false;
  const threadId = Number(group?.groupId || group?.threadId || 0) || null;
  const slug = String(route.params?.organizationSlug || '').trim();
  const path = route.path.includes('/messages')
    ? route.path
    : slug
      ? `/${slug}/messages`
      : '/messages';
  // Groups / channels open in the full Team chat workspace (multi-person internal chat).
  const q = {
    ...route.query,
    view: 'workspace',
    tab: group?.kinds?.includes?.('channel') || group?.threadType === 'channel' || String(group?.tab || '') === 'channels'
      ? 'channels'
      : 'dms'
  };
  if (threadId) q.threadId = String(threadId);
  if (group?.agencyId) q.agencyId = String(group.agencyId);
  emit('open-team-chat', q.tab);
  if (isDrawerLayout.value) {
    if (group?.displayName) {
      reminderNotice.value = threadId
        ? `Opening “${group.displayName}” in Team chat…`
        : `Open Team chat to continue in “${group.displayName}”.`;
      setTimeout(() => {
        reminderNotice.value = '';
      }, 5000);
    }
    return;
  }
  try { await router.push({ path, query: q }); }
  catch { error.value = 'Could not open this conversation. Please try again.'; }
}

function dropOpenedFromUnread(match = {}) {
  if (!unreadListView.value) return;
  const personKey = match.personKey || null;
  const threadId = match.threadId != null ? Number(match.threadId) : null;
  const conversationId = match.conversationId != null ? Number(match.conversationId) : null;
  const rowId = match.id != null ? String(match.id) : null;
  conversations.value = conversations.value.filter((c) => {
    if (!conversationId && !threadId && personKey && c.personKey === personKey) return false;
    if (threadId && Number(c.threadId) === threadId) return false;
    if (conversationId && Number(c.conversationId || c.id) === conversationId) return false;
    if (rowId && String(c.id) === rowId) return false;
    return true;
  });
}

async function markChatThreadOpened(threadId, messages, observedReadEpoch) {
  const id = Number(threadId || 0);
  const positions = (messages || []).filter(item => Number(item.meta?.threadId) === id)
    .map(item => Number(item.meta?.messageId)).filter(value => Number.isSafeInteger(value) && value > 0);
  observedReadEpoch = validReadEpoch(observedReadEpoch);
  if (!id || !positions.length || observedReadEpoch == null) return false;
  const lastReadMessageId = Math.max(...positions);
  try {
    const secure = messages.some(item => item.channel === 'secure');
    const batches = secure ? Array.from({ length: Math.ceil(positions.length / 200) }, (_, index) => positions.slice(index * 200, (index + 1) * 200)) : [null];
    for (const batch of batches) {
      const { data } = await api.post(`/chat/threads/${id}/${secure ? 'read-messages' : 'read'}`,
        secure ? { messageIds: batch, observedReadEpoch } : { lastReadMessageId, observedReadEpoch }, { skipGlobalLoading: true });
      if (data?.readAcknowledged !== true) return false;
    }
    emit('personal-read-change');
    return true;
  } catch {
    // Read receipts remain best-effort; a failure must not hide readable content.
    return false;
  }
}

async function refreshUnreadAfterOpen() {
  await loadInboxCounts({ fresh: true });
}

async function pickPerson(person, opts = {}) {
  leaveHubDraft();
  rememberSecureDraftTopic();
  rememberPrivateDraft();
  privateDraftOwner = null;
  suppressDraftAutosave = true;
  uploadingChatAttach.value = false;
  const selection = ++personSelectionRequest;
  cancelPersonReads();
  const actorId = authStore.user?.id, visit = authStore.loginVisitId;
  const current = () => selection === personSelectionRequest && authStore.user?.id === actorId && authStore.loginVisitId === visit
    && selected.value?.personKey === person.personKey && !inboxReadsSuspended.value;
  rememberEmailDraft();
  const fromConversation = opts?.fromConversation || null;
  showNew.value = false;
  if (selected.value?.personKey !== person.personKey) timeline.value = [];
  selected.value = person;
  selectedConversation.value = fromConversation || null;
  conversationPreview.value = null;
  activeEmailThreadKey.value = null;
  const kinds = person.kinds || [];
  const isClientish = kinds.includes('client') || kinds.includes('guardian');
  const available = (person.methods || []).find((m) => m.available);
  sendMethod.value =
    opts.method ||
    person.preferredMethod ||
    (isClientish
      ? (person.methods || []).find((m) => m.available && (m.id === 'secure' || m.id === 'email'))?.id
      : available?.id) ||
    (isClientish || ['client', 'client_guardian'].includes(authStore.user?.role) ? 'secure' : 'internal');
  mobileShowThread.value = !['email', 'secure'].includes(String(sendMethod.value || ''));
  suppressDraftAutosave = true;
  composeBody.value = '';
  composeSubject.value = '';
  composeCc.value = '';
  composeBcc.value = '';
  composeAttachments.value = [];
  chatStagedAttachments.value = [];
  emailComposeMode.value = ['email', 'secure'].includes(String(sendMethod.value)) ? 'new' : 'reply';
  forwardToEmails.value = '';
  chatThreadId.value = null;
  emojiPickerOpen.value = false;
  reactionPickerFor.value = null;
  includeClientOnSend.value = false;
  participantExtraIds.value = [];
  sendConfirmOpen.value = false;
  sendConfirmPending.value = null;
  draftSaveHint.value = '';
  talkingToUserId.value =
    person?.clientMessaging?.talkingToUserId ||
    person?.userId ||
    null;
  const defaultAid = person?.agencyId || agencyId.value || null;
  composeAgencyId.value = defaultAid ? Number(defaultAid) : null;
  emailAliases.value = [];
  composeFromAliasId.value = null;
  signaturePreview.value = null;
  sendError.value = '';
  if(sendMethod.value!=='secure')activatePrivateDraft();
  if (!people.value.some((p) => p.personKey === person.personKey)) {
    people.value = [person, ...people.value];
  }
  // Begin the authorized body request first. Email setup controls composer
  // readiness only; other channels do not need sender aliases or signatures.
  const content = loadTimeline(person.personKey);
  if (sendMethod.value === 'email') void prepareEmailComposer();
  if (!detailsCollapsed.value) void loadPersonContext(person.personKey);
  const loaded = await content;
  if (!current()) return;
  if (!loaded) { suppressDraftAutosave = false; return; }
  // Loading a person includes secure subject summaries. A successful body
  // fetch is not a personal read receipt and must not remove that inbox row.
  const ctx = selected.value?.clientMessaging;
  if (ctx?.talkingToUserId) {
    talkingToUserId.value = ctx.talkingToUserId;
  }
  // Client-centric: after resolving a client row, switch timeline/methods to the talking-to guardian
  const pickedClient = (person.kinds || []).includes('client');
  const talkingGuardian = ctx?.guardians?.find(
    (g) => Number(g.userId) === Number(talkingToUserId.value)
  );
  if (pickedClient && !opts.keepClientContext && talkingGuardian?.personKey && talkingGuardian.personKey !== selected.value?.personKey) {
    await onTalkingToChange();
  }
  if (fromConversation && sendMethod.value==='email') {
    await hydrateComposeFromConversation(fromConversation);
    if(current())suppressDraftAutosave=false;
  } else {
    await nextTick();
    if (!current()) return;
    suppressDraftAutosave = false;
    if(sendMethod.value==='secure'){
      const scope=privateDraftScope();
      const remembered=lastSecureDraftTopics.get(secureDraftContext(scope));
      const topic=remembered&&remembered!=='new'?secureSubjectThreads.value.find(t=>t.key===remembered):null;
      // Reopen only a subject in the currently authorized timeline. A missing
      // old subject must never be rebound to another child or new audience.
      if(topic && !opts.keepClientContext && !fromConversation){await openEmailSubjectThread(topic);if(current())activatePrivateDraft();}
      else activatePrivateDraft();
      if(!current())return;
    }else activatePrivateDraft();
  }

  // Inbox / conversation click: open the matching email thread (not blank "New email").
  const fromEmail =
    fromConversation && sendMethod.value!=='secure' &&
    (String(fromConversation.channel || fromConversation.hubKind || '').toLowerCase() === 'email' ||
      (!fromConversation.channel && fromConversation.subject) ||
      fromConversation.conversationId ||
      fromConversation.primary_participant_email);
  if (fromEmail) {
    const needsEmailSetup = sendMethod.value !== 'email';
    sendMethod.value = 'email';
    if (needsEmailSetup) void prepareEmailComposer();
    if (!current()) return;
    await nextTick();
    const sub = String(fromConversation.subject || '').trim();
    const conversationId = Number(fromConversation.conversationId || fromConversation.id);
    const thread = emailSubjectThreads.value.find((t) => t.conversationId === conversationId);
    if (thread) {
      openEmailSubjectThread(thread);
    } else {
      activeEmailThreadKey.value = null;
      sendError.value = 'Could not load this conversation. Reopen it to try again.';
    }
    await nextTick();
    scrollTimelineToBottom({ smooth: true });
    // Images / late layout — pin again to most recent
    setTimeout(() => scrollTimelineToBottom(), 250);
  }

  if (current()) await focusComposer();
}

const linkedSecureClientContext=computed(()=>sendMethod.value==='secure'&&Number(route.query.secureClientId)>0&&Number(selected.value?.clientId)===Number(route.query.secureClientId)&&Number(clientMessaging.value?.clientId)===Number(route.query.secureClientId));
const historyLoading = ref(false);
const exhaustedHistory = ref(new Set());
const historyKey = computed(() => `${selected.value?.personKey}:${selectedClientId.value || ''}:${sendMethod.value}:${sendMethod.value === 'email' ? activeEmailThreadKey.value || 'all' : ''}`);
const historyAvailable = computed(() => !exhaustedHistory.value.has(historyKey.value) && timeline.value.some((m) => m.channel === sendMethod.value && !m.meta?.queueId));
async function loadOlderHistory() {
  const personKey = selected.value?.personKey;
  const key = historyKey.value;
  const channel = sendMethod.value;
  const cid = channel === 'email' ? emailSubjectThreads.value.find((t) => t.key === activeEmailThreadKey.value)?.conversationId : null;
  const items = timeline.value.filter((m) => m.channel === channel && !m.meta?.queueId && (!cid || Number(m.meta?.conversationId) === Number(cid)));
  const ids = items.map((m) => Number(m.meta?.messageId || m.meta?.messageLogId)).filter((n) => n > 0);
  if (!ids.length) return;
  historyLoading.value = true;
  try {
    const { data } = await api.get(`/messages/hub/people/${encodeURIComponent(personKey)}/timeline`, {
      params: { agencyId: selected.value?.agencyId || agencyId.value, clientId: selectedClientId.value || undefined, channel, conversationId: cid || undefined, beforeId: Math.min(...ids), markRead: '0' }, skipGlobalLoading: true
    });
    if (historyKey.value !== key) return;
    timeline.value = [...new Map([...(data.items || []), ...timeline.value].map((m) => [m.id, m])).values()].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    if (!data.hasMore) exhaustedHistory.value = new Set([...exhaustedHistory.value, key]);
  } catch (e) { sendError.value = 'Could not load older messages'; }
  finally { historyLoading.value = false; }
}
let personSelectionRequest = 0;
const personReadScope = () => JSON.stringify([
  authStore.user?.id, authStore.loginVisitId, authStore.user?.role, authStore.user?.scopedAgencyId,
  agencyId.value, selected.value?.agencyId || agencyId.value, selected.value?.personKey,
  selectedClientId.value, sendMethod.value,
  selectedConversation.value?.conversationId || selectedConversation.value?.id,
  inboxReadsSuspended.value
]);
const emailSetupScope = () => JSON.stringify([
  authStore.user?.id, authStore.user?.role, selected.value?.personKey,
  selected.value?.agencyId || agencyId.value, sendMethod.value, inboxReadsSuspended.value
]);
const timelineReads = createConversaReadContext(personReadScope);
watch(personReadScope, () => { timelineError.value = ''; }, { flush: 'sync' });
const personContextReads = createConversaReadContext(() => `${personReadScope()}:${detailsCollapsed.value}`);
const sendAgencyReads = createConversaReadContext(emailSetupScope);
const aliasReads = createConversaReadContext(() => `${emailSetupScope()}:${composeAgencyId.value}`);
const signatureReads = createConversaReadContext(() => `${emailSetupScope()}:${composeAgencyId.value}`);
const emailPreparationReads = createConversaReadContext(emailSetupScope);
function cancelPersonReads() {
  for (const lane of [timelineReads, personContextReads, sendAgencyReads, aliasReads, signatureReads, emailPreparationReads]) lane.cancel();
  loadingTimeline.value = false;
  loadingContext.value = false;
  preparingEmailComposer.value = false;
}
// A new queued bubble is a receipt for future work. Re-read only the active
// authorized timeline while that receipt is pending, independently of list reads.
const hasPendingReaderDelivery = computed(() => !!selected.value?.personKey && !inboxReadsSuspended.value
  && timeline.value.some(row => row.direction === 'outbound' && row.meta?.sendStatus === 'scheduled'
    && Date.parse(row.meta.scheduledSendAt || row.createdAt) <= Date.now() + 30000
    && Date.parse(row.meta.scheduledSendAt || row.createdAt) > Date.now() - 15 * 60 * 1000));
watch([hasPendingReaderDelivery, personReadScope], ([pending], _, onCleanup) => {
  if (!pending) return;
  let stopped = false, timer;
  const personKey = selected.value.personKey;
  const poll = async () => {
    if (stopped) return;
    if (!document.hidden && !loadingTimeline.value) await loadTimeline(personKey, { quiet: true, markRead: false });
    if (!stopped) timer = setTimeout(poll, 5000);
  };
  timer = setTimeout(poll, 5000);
  onCleanup(() => { stopped = true; clearTimeout(timer); });
});
let loadedTimelinePersonKey = null;
let loadedTimelineScope = null;
async function loadTimeline(personKey, { quiet = false, markRead = true } = {}) {
  if (personKey && selected.value?.personKey !== personKey) return false;
  if(quiet && hubDraftLookupPending.value)return false;
  const request = timelineReads.begin();
  const requestedDraftKey=privateDraftScope()?.key;
  const draftLookup = !quiet && sendMethod.value==='internal';
  if (!personKey) {
    timeline.value = [];
    return false;
  }
  if (inboxReadsSuspended.value || selected.value?.personKey !== personKey) return false;
  const samePerson = loadedTimelineScope === request.scope && (timeline.value || []).length > 0;
  if (!quiet && !samePerson) loadingTimeline.value = true;
  if(draftLookup)hubDraftLookupPending.value=true;
  try {
    const aid = selected.value?.agencyId || agencyId.value;
    const reqParams = { markRead: '0', channel: sendMethod.value, clientId: clientMessaging.value?.clientId || selectedClientId.value || selected.value?.clientId || undefined };
    const conversationId = Number(selectedConversation.value?.conversationId || selectedConversation.value?.id);
    if (conversationId > 0) reqParams.conversationId = conversationId;
    if (aid) reqParams.agencyId = aid;
    if(draftLookup)reqParams.nativeDraftTarget='1';
    const { data } = await api.get(`/messages/hub/people/${encodeURIComponent(personKey)}/timeline`, {
      params: reqParams,
      signal: request.signal,
      skipGlobalLoading: true
    });
    if (!request.isCurrent()) return false;
    timelineError.value = '';
    // A passive secure refresh updates the authorized messages, not the
    // recipient/client audience the user selected for their pending reply.
    if (data?.person && !linkedSecureClientContext.value && !(quiet && sendMethod.value === 'secure')) {
      const priorMessaging = selected.value?.clientMessaging;
      selected.value = {
        ...data.person,
        clientId: selected.value?.clientId || data.person.clientId,
        clientMessaging: data.person.clientMessaging || priorMessaging || null
      };
    }
    const incoming = (Array.isArray(data?.items) ? data.items : []).map(item => ['secure','sms'].includes(item.channel)
      ? { ...item, meta: { ...item.meta, observedReadEpoch: validReadEpoch(data.readEpoch) } } : item);
    const older = samePerson ? timeline.value.filter((m) => {
      if (m.meta?.queueId || m.meta?.sendStatus === 'scheduled') return false;
      const batch = incoming.filter((n) => n.channel === m.channel);
      return batch.length && new Date(m.createdAt) < Math.min(...batch.map((n) => new Date(n.createdAt).getTime()));
    }) : [];
    timeline.value = [...new Map([...older, ...incoming].map((m) => [m.id, m])).values()].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    loadedTimelinePersonKey = personKey;
    loadedTimelineScope = request.scope;
    if (!smsConversationChoiceExplicit.value && !selectedSmsThreadKey.value && sendMethod.value === 'sms') selectedSmsThreadKey.value = [...incoming].reverse().find((m) => m.channel === 'sms')?.meta?.smsThreadKey || null;
    const chatMsg = [...timeline.value].reverse().find((m) => m.channel === sendMethod.value && m?.meta?.threadId);
    chatThreadId.value = chatMsg?.meta?.threadId || null;

    // Don't yank the composer channel on refresh — only set when unset / unavailable.
    const current = String(sendMethod.value || '').toLowerCase();
    const availableIds = new Set(
      (selected.value?.methods || []).filter((m) => m.available).map((m) => m.id)
    );
    if (!current || (availableIds.size && !availableIds.has(current) && current !== 'internal')) {
      const preferred = selected.value?.preferredMethod;
      const kinds = selected.value?.kinds || [];
      const isClientish = kinds.includes('client') || kinds.includes('guardian');
      if (preferred && (availableIds.has(preferred) || (!isClientish && preferred === 'internal'))) {
        sendMethod.value = preferred;
      } else if (isClientish && availableIds.has('secure')) {
        sendMethod.value = 'secure';
      } else if (availableIds.has('email')) {
        sendMethod.value = 'email';
      } else if (availableIds.has('internal')) {
        sendMethod.value = 'internal';
      }
    }
    // Display the authorized body before acknowledging it; a slow receipt
    // must not leave the reader behind its loading state.
    if (request.isLatest()) loadingTimeline.value = false;
    await nextTick();
    if(request.isCurrent() && draftLookup && sendMethod.value==='internal'){
      applyHubDraftTarget(data?.nativeDraftTarget,requestedDraftKey);
      hubDraftLookupPending.value=false;
    }
    if (request.isCurrent() && markRead && typeof document !== 'undefined'
        && document.visibilityState === 'visible' && document.hasFocus()
        && sendMethod.value === 'internal' && chatThreadId.value) {
      const openedThreadId = chatThreadId.value;
      void markChatThreadOpened(openedThreadId, incoming, data.readEpoch).then(acknowledged => {
        // Counts must observe the completed receipt, without delaying the body
        // or refreshing a different person/tenant after this reader was left.
        if (acknowledged && request.isCurrent()) {
          dropOpenedFromUnread({ threadId: openedThreadId });
          void refreshUnreadAfterOpen();
        }
      });
    }
    // Person-focus email/secure: stay on the summary list until they click a thread.
    return true;
  } catch (e) {
    if (!request.isCurrent()) return false;
    if (!quiet || [401, 403, 404].includes(e?.response?.status)) timeline.value = [];
    if(sendMethod.value==='internal' && [401,403,404].includes(e?.response?.status)){
      hubDraftSync.reset();hubDraftTarget.value=null;hubDraftState.value='error';
      privateDrafts.delete(privateDraftScope()?.key);composeBody.value='';chatStagedAttachments.value=[];
    }else if(draftLookup)hubDraftState.value='error';
    timelineError.value = e?.response?.data?.error?.message || 'Could not load timeline';
    return false;
  } finally {
    if (request.isLatest()) {loadingTimeline.value = false;if(draftLookup)hubDraftLookupPending.value=false;}
    if (!quiet && request.isCurrent()) {
      await nextTick();
      if (request.isCurrent()) scrollTimelineToBottom();
    }
  }
}

async function prepareEmailComposer({ refreshAgencies = true } = {}) {
  const request = emailPreparationReads.begin();
  sendAgencyReads.cancel();
  if (sendMethod.value !== 'email' || inboxReadsSuspended.value) { preparingEmailComposer.value = false; return; }
  preparingEmailComposer.value = true;
  try {
    if (refreshAgencies) await loadSendAgencies();
    if (!request.isCurrent()) return;
    await Promise.all([loadEmailAliases(composeAgencyId.value), loadSignaturePreview(composeAgencyId.value)]);
  } finally {
    if (request.isLatest()) preparingEmailComposer.value = false;
  }
}

async function loadSendAgencies() {
  const request = sendAgencyReads.begin();
  try {
    const { data } = await api.get('/messages/hub/send-agencies', { signal: request.signal, skipGlobalLoading: true });
    if (!request.isCurrent()) return;
    sendAgencies.value = Array.isArray(data?.agencies) ? data.agencies : [];
  } catch {
    if (!request.isCurrent()) return;
    // Fallback to store memberships / catalog — tenant agencies only.
    const role = String(authStore.user?.role || '').toLowerCase();
    const list =
      role === 'super_admin'
        ? agencyStore.agencies || []
        : agencyStore.userAgencies?.length
          ? agencyStore.userAgencies
          : agencyStore.agencies || [];
    sendAgencies.value = (list || [])
      .filter((a) => isTenantOrganizationType(a))
      .map((a) => ({
        id: Number(a.id),
        name: a.name || a.official_name || `Agency ${a.id}`
      }));
  }
  const ids = new Set((sendAgencies.value || []).map((a) => Number(a.id)));
  const preferred = Number(selected.value?.agencyId || agencyId.value || sendAgencies.value[0]?.id || 0);
  if (!composeAgencyId.value || !ids.has(Number(composeAgencyId.value))) {
    composeAgencyId.value = ids.has(preferred)
      ? preferred
      : sendAgencies.value[0]?.id
        ? Number(sendAgencies.value[0].id)
        : null;
  }
}

async function onComposeAgencyChange() {
  await prepareEmailComposer({ refreshAgencies: false });
}

async function loadEmailAliases(aid) {
  const request = aliasReads.begin();
  emailAliases.value = [];
  composeFromAliasId.value = null;
  if (!aid) return;
  try {
    const { data } = await api.get('/messages/hub/aliases', {
      params: { agencyId: aid },
      signal: request.signal,
      skipGlobalLoading: true
    });
    if (!request.isCurrent() || Number(aid) !== Number(composeAgencyId.value)) return;
    emailAliases.value = Array.isArray(data?.aliases) ? data.aliases : [];
    // New mail defaults to the staff work Group. Replies retain their original mailbox.
    const messages = emailAliases.value.find((a) => a.kind === 'messages');
    const personal = emailAliases.value.find((a) => a.kind === 'personal');
    composeFromAliasId.value = emailAliases.value.find((a) => a.email?.toLowerCase() === replyMailboxEmail.value?.toLowerCase())?.id || personal?.id || messages?.id || emailAliases.value[0]?.id || null;
  } catch {
    if (request.isCurrent()) emailAliases.value = [];
  }
}

async function loadSignaturePreview(aid) {
  const request = signatureReads.begin();
  signaturePreview.value = null;
  const agency = aid || composeAgencyId.value || selected.value?.agencyId || agencyId.value;
  try {
    const { data } = await api.get('/messages/hub/signature-preview', {
      params: agency ? { agencyId: agency } : {},
      signal: request.signal,
      skipGlobalLoading: true
    });
    if (request.isCurrent() && Number(agency) === Number(composeAgencyId.value)) signaturePreview.value = data || null;
  } catch {
    if (request.isCurrent()) signaturePreview.value = null;
  }
}

function readFileAsAttachment(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve({
        filename: file.name,
        contentType: file.type || 'application/octet-stream',
        contentBase64: base64
      });
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function onAttachFiles(ev) {
  const files = Array.from(ev.target?.files || []);
  ev.target.value = '';
  for (const file of files) {
    if (file.size > 8 * 1024 * 1024) {
      sendError.value = `${file.name} is too large (max 8MB)`;
      continue;
    }
    try {
      const att = await readFileAsAttachment(file);
      composeAttachments.value.push(att);
    } catch {
      sendError.value = `Could not attach ${file.name}`;
    }
  }
}

async function reactToMessage(msg) {
  const conversationId = msg?.meta?.conversationId;
  if (!conversationId || !msg?.meta?.messageId || reactingId.value) return;
  reactingId.value = msg.id;
  try {
    const { data } = await api.post('/messages/hub/react', {
      agencyId: msg.meta?.agencyId || selected.value?.agencyId || agencyId.value,
      conversationId,
      messageId: msg.meta.messageId,
      active: !(msg.reactions || []).some((r) => r.emoji === '❤️' && r.reactedByMe),
      emoji: '❤️'
    });
    msg.reactions = data?.reactions || [];
  } catch (e) {
    sendError.value = e?.response?.data?.error?.message || 'Could not react';
  } finally {
    reactingId.value = null;
  }
}

async function send({ deliveryChoice = null } = {}) {
  if (sending.value) return;
  if (!selected.value?.personKey) return;
  if (!canSendCompose.value) return;
  if (['internal', 'secure'].includes(sendMethod.value)) {
    const offline = beforeConversaDispatch();
    if (offline) { setHubSendStatus(privateDraftScope()?.key, offline); return; }
  }
  const sendAgencyId =
    (sendMethod.value === 'email' && composeAgencyId.value
      ? Number(composeAgencyId.value)
      : null) ||
    selected.value.agencyId ||
    agencyId.value;
  if (!sendAgencyId) {
    sendError.value = 'Missing agency for this conversation';
    return;
  }
  if (familySecureCompose.value) { const context = selected.value?.personKey; if (!await secureFamilyAudience.value?.prepareSend() || context !== selected.value?.personKey) return; }
  if (!activeMethod.value?.available) {
    sendError.value = activeMethod.value?.reason || 'That method is not available';
    return;
  }
  if (
    (sendMethod.value === 'secure' || sendMethod.value === 'email') &&
    needsGuardianSendConfirm() &&
    !sendConfirmPending.value && !deliveryChoice
  ) {
    sendConfirmOpen.value = true;
    return;
  }
  await executeSend({
    deliveryChoice,
    sendToAllPortalGuardians: sendMethod.value === 'email' && !!sendConfirmPending.value?.sendToAll,
    includeClient: sendMethod.value === 'email' && !!(includeClientOnSend.value || sendConfirmPending.value?.includeClient)
  });
  if (!availabilityPrompt.value) sendConfirmPending.value = null;
  sendConfirmOpen.value = false;
}

function confirmSendThisGuardianOnly() {
  sendConfirmPending.value = { sendToAll: false, includeClient: includeClientOnSend.value };
  sendConfirmOpen.value = false;
  send();
}

function confirmSendAllPortalGuardians() {
  sendConfirmPending.value = { sendToAll: true, includeClient: includeClientOnSend.value };
  sendConfirmOpen.value = false;
  send();
}

function cancelSendConfirm() {
  sendConfirmOpen.value = false;
  sendConfirmPending.value = null;
}

async function executeSend({ deliveryChoice = null, sendToAllPortalGuardians = false, includeClient = false } = {}) {
  availabilityPrompt.value = null;
  if (sending.value) return;
  const sendingPersonKey = selected.value?.personKey;
  const viewer = authStore.user?.id;
  const selection = personSelectionRequest;
  const composerScope = privateDraftScope()?.key;
  const draft = buildStoredDraft();
  const sentText = composeBody.value, sentTitle = composeSubject.value, methodAtSend = sendMethod.value;
  const sentAttachments=[...chatStagedAttachments.value];
  const identity = hubDraftIdentity();
  const sameSession = () => identity===hubDraftIdentity()&&!inboxReadsSuspended.value;
  const sameComposer = () => sameSession() && selection===personSelectionRequest && privateDraftScope()?.key===composerScope && selected.value?.personKey===sendingPersonKey && authStore.user?.id===viewer;
  let nativeCleared=false, draftTicket=null, dispatched=false, accepted=false, preflightRefusal=false;
  const currentDraft = () => sameComposer() && (buildStoredDraft()===draft || nativeCleared && composeBody.value==='' && composeSubject.value===sentTitle) && (!nativeChannel || (sentAttachments.length===chatStagedAttachments.value.length && sentAttachments.every((item,i)=>item===chatStagedAttachments.value[i])));
  const nativeChannel = ['internal','secure'].includes(methodAtSend);
  if(nativeChannel && hubChatSendBlocked())return;
  const offline = nativeChannel && beforeConversaDispatch();
  if(offline){setHubSendStatus(composerScope,offline);return;}
  let performedSend = false;
  const sendAgencyId =
    (sendMethod.value === 'email' && composeAgencyId.value
      ? Number(composeAgencyId.value)
      : null) ||
    selected.value.agencyId ||
    agencyId.value;
  sending.value = true;
  sendError.value = '';
  let currentSubmission=null, submitted=false;
  const recordedSubmissions=[];
  try {
    const ctx = clientMessaging.value;
    const targets = [];
    let emailCcExtra = '';

    if (sendMethod.value === 'sms' && ctx?.clientId) {
      const smsKey =
        ctx.clientPersonKey ||
        (sendAgencyId ? `client:${ctx.clientId}@${sendAgencyId}` : `client:${ctx.clientId}`);
      targets.push(smsKey);
    } else {
      const primaryKey = personalSecureRecipientId.value && sendMethod.value === 'secure'
        ? selected.value.personKey
        : talkingToPersonKey() || selected.value.personKey;
      targets.push(primaryKey);

      if (sendToAllPortalGuardians && ctx?.portalGuardians?.length) {
        for (const g of ctx.portalGuardians) {
          if (g.personKey && !targets.includes(g.personKey)) targets.push(g.personKey);
        }
      } else {
        for (const id of participantExtraIds.value) {
          const g = ctx?.guardians?.find((x) => Number(x.userId) === Number(id));
          if (g?.personKey && !targets.includes(g.personKey)) targets.push(g.personKey);
        }
      }

      if (includeClient && ctx) {
        if (sendMethod.value === 'email' && ctx.clientEmail) {
          emailCcExtra = String(ctx.clientEmail).trim();
        } else if (ctx.clientPersonKey || ctx.clientUserId) {
          const clientKey =
            ctx.clientPersonKey ||
            (sendAgencyId
              ? `user:${ctx.clientUserId}@${sendAgencyId}`
              : `user:${ctx.clientUserId}`);
          if (clientKey && !targets.includes(clientKey)) targets.push(clientKey);
        }
      }
    }

    // One group email keeps every selected guardian on the same conversation.
    if (sendMethod.value === 'email' && targets.length > 1) {
      const extraEmails = targets.slice(1).map((key) => {
        const guardian = [...(ctx?.guardians || []), ...(ctx?.portalGuardians || [])].find((g) => g.personKey === key);
        if (!guardian?.email) throw new Error('A selected recipient has no email address. Update their contact before sending.');
        return guardian.email;
      });
      emailCcExtra = [...extraEmails, emailCcExtra].filter(Boolean).join(', ');
      targets.splice(1);
    }
    // Secure clinical messages go once to the shared client conversation, including every authorized guardian.
    if (sendMethod.value === 'secure' && (ctx?.clientId || selected.value?.clientId)) targets.splice(1);
    const primaryKey = targets[0];
    let lastData = null;
    for (const personKey of targets) {
      const payload = {
        agencyId: sendAgencyId,
        personKey,
        method: sendMethod.value,
        clientId: clientMessaging.value?.clientId || selected.value?.clientId || null,
        body:
          sendMethod.value === 'email'
            ? htmlToPlainText(composeBody.value)
            : composeBody.value.trim(),
        subject: composeSubject.value.trim() || undefined
      };
      if (sendMethod.value === 'internal' && deliveryChoice) payload.deliveryChoice = deliveryChoice;
      if (sendMethod.value === 'email') {
        payload.deliveryChoice = deliveryChoice;
        payload.bodyHtml = String(composeBody.value || '').trim() || null;
        let cc = composeCc.value.trim();
        if (personKey === primaryKey && emailCcExtra) {
          const parts = cc ? cc.split(/[,;]/).map((s) => s.trim()).filter(Boolean) : [];
          if (!parts.some((p) => p.toLowerCase() === emailCcExtra.toLowerCase())) {
            parts.push(emailCcExtra);
          }
          cc = parts.join(', ');
        }
        if (cc) payload.cc = cc;
        if (composeBcc.value.trim()) payload.bcc = composeBcc.value.trim();
        if (composeAttachments.value.length) payload.attachments = composeAttachments.value;
        if (composeFromAliasId.value && !replyMailboxEmail.value) payload.fromAliasIdentityId = composeFromAliasId.value;
        Object.assign(payload, emailComposeTarget({
          mode: emailComposeMode.value,
          activeThread: emailSubjectThreads.value.find((t) => t.key === activeEmailThreadKey.value)
        }));
        if (payload.mode === 'reply' || payload.mode === 'reply_all') {
          const thread = emailSubjectThreads.value.find((t) => t.key === activeEmailThreadKey.value);
          const recipients = emailReplyRecipients(thread?.messages, {
            mode: payload.mode, inboxEmail: thread?.messages.at(-1)?.meta?.inboxEmail,
            fallbackEmail: selected.value?.email
          });
          payload.to = recipients.to.join(', ');
          // The visible CC field is authoritative, including when cleared.
          payload.cc = cc;
        }
        if (emailComposeMode.value === 'forward') {
          payload.mode = 'forward';
          const fwd = String(forwardToEmails.value || '').trim();
          if (!fwd) {
            throw Object.assign(new Error('Enter at least one Forward to address'), {
              response: { data: { error: { message: 'Enter at least one Forward to address' } } }
            });
          }
          payload.to = fwd;
        }
      }
      if (sendMethod.value === 'secure') {
        const topic = secureSubjectThreads.value.find((t) => t.key === activeEmailThreadKey.value);
        payload.newTopic = emailComposeMode.value === 'new' || !topic || personKey !== primaryKey;
        if (!payload.newTopic) { payload.topicId = topic.topicId; payload.legacyRootMessageId = topic.legacyRootMessageId; }
      }
      if (sendMethod.value === 'sms' && selectedSmsThreadKey.value) payload.smsThreadKey = selectedSmsThreadKey.value;
      if (sendMethod.value === 'internal' || sendMethod.value === 'secure') {
        if (chatStagedAttachments.value.length) {
          payload.attachments = [...chatStagedAttachments.value];
        }
      }
      const useNextAvailable = schedulePreset.value === 'next_available';
      if (useNextAvailable) {
        payload.sendDuringNextAvailable = true;
        payload.schedulePreset = 'next_available';
      } else if (schedulePreset.value === 'set_time' && customScheduleAt.value) {
        payload.scheduledSendAt = customScheduleAt.value;
        payload.schedulePreset = 'set_time';
      } else if (schedulePreset.value) {
        payload.schedulePreset = schedulePreset.value;
      } else {
        payload.undoDelaySeconds = Number(undoDelaySeconds.value) || 20;
      }
      if (familySecureCompose.value) { payload.expectedRecipientUserIds = [...(secureFamilyAudience.value?.recipientUserIds || [])]; payload.serviceId = secureFamilyAudience.value?.serviceId || undefined; }
      currentSubmission=['email','sms'].includes(payload.method) ? await prepareConversaSubmission({actorId:authStore.user?.id,scope:'hub/send',payload},api,{multiple:targets.length>1}) : null;
      if (!currentDraft()) return;
      if (nativeChannel && hubDraftTarget.value) {
        if(targets.length!==1 || personKey!==hubDraftTarget.value.personKey || Number(sendAgencyId)!==hubDraftTarget.value.agencyId){sendError.value='The saved draft destination changed. Reopen the intended conversation before sending.';return;}
        draftTicket=await hubDraftSync.prepareSend();
        if(!currentDraft())return;
        if(draftTicket===false){setHubSendStatus(composerScope,{kind:'not_sent',message:'Not sent — resolve the saved draft first.'});return;}
        if(draftTicket && !draftTicket.dispatch){setHubSendStatus(composerScope,{kind:'not_sent',message:'Not sent — the draft dispatch service is unavailable. Check the saved draft.'});return;}
        if(draftTicket?.dispatch)payload.nativeDraftDispatch=draftTicket.dispatch;
      }
      if(nativeChannel){
        const lateOffline=beforeConversaDispatch();if(lateOffline){setHubSendStatus(composerScope,lateOffline);return;}
        dispatched=true;setHubSendStatus(composerScope,{kind:'sending',message:'Sending — waiting for confirmation…'});
      }
      if (currentSubmission?.closeWithoutSending) {
        recordedSubmissions.push(currentSubmission);
        currentSubmission=null;
        continue;
      }
      const { data } = await api.post('/messages/hub/send', currentSubmission?.payload || payload, { skipGlobalLoading: true });
      if (data?.error?.message) {
        throw Object.assign(new Error(data.error.message), { response: { data } });
      }
      if(nativeChannel){
        const receipt=Number(data?.queueId || data?.chat?.id);
        if(data?.ok!==true || !Number.isSafeInteger(receipt) || receipt<1)throw new Error('No confirmed message or queue receipt');
        accepted=true;
        if(!sameSession())return;
        if(draftTicket){
          if(!await hubDraftSync.clearSent(draftTicket)){setHubSendStatus(composerScope,{kind:'recorded',message:'Submission recorded. Saved draft could not be cleared. Do not send the same writing again.'});return;}
          nativeCleared=true;
          if(privateDrafts.get(composerScope)?.body===sentText)privateDrafts.delete(composerScope);
        }
        if(!currentDraft()){setHubSendStatus(composerScope,{kind:'recorded',message:'Submission recorded. Check the original conversation before composing again.'});return;}
        setHubSendStatus(composerScope,null);
      }
      performedSend = true;
      if(currentSubmission)recordedSubmissions.push(currentSubmission);
      currentSubmission=null;
      if (personKey === primaryKey) lastData = data;
      if (selected.value?.personKey !== sendingPersonKey) {
        await loadInboxCounts({ fresh: true });
        return;
      }
    }
    submitted=recordedSubmissions.length>0;
    if (!currentDraft()) return;
    const data = lastData || {};
    const wasScheduledPreset = !!schedulePreset.value;
    const sentBody = sentText.trim();
    const sentSubject = sentTitle.trim();
    const sentMethod = methodAtSend;
    // Native sends must never clear the selected email conversation's draft.
    const draftCleared = nativeChannel ? true : await clearConversationDraft();
    if (!currentDraft()) return;
    if (!draftCleared && recordedSubmissions.length) {
      sendError.value = 'Check the recorded submission. Your saved draft could not be cleared.';
      return;
    }
    emailDrafts.delete(activeEmailThreadKey.value || `new:${sendingPersonKey}`);
    privateDrafts.delete(privateDraftKey(sentMethod));
    suppressDraftAutosave = true;
    composeBody.value = '';
    if(draftCleared)for(const submission of recordedSubmissions)submission.complete();
    composeSubject.value = '';
    composeCc.value = '';
    composeBcc.value = '';
    composeAttachments.value = [];
    chatStagedAttachments.value = [];
    emailComposeMode.value = 'reply';
    forwardToEmails.value = '';
    await nextTick();
    suppressDraftAutosave = false;
    if (!performedSend) { await refreshMail(); return; }
    if (sentMethod === 'email' && data?.threadRef?.conversationId) {
      selectedConversation.value = { conversationId: data.threadRef.conversationId };
    }
    if (sentMethod === 'email' && data?.threadRef?.conversationId) {
      activeEmailThreadKey.value = data?.threadRef?.conversationId ? `email:${data.threadRef.conversationId}` : null;
      composeSubject.value = /^fwd:/i.test(sentSubject)
        ? sentSubject
        : sentSubject.startsWith('Re:')
          ? sentSubject
          : `Re: ${sentSubject}`;
      emailComposeMode.value = 'reply';
    } else if (sentMethod === 'secure') {
      activeEmailThreadKey.value = data?.threadRef?.topicId ? `topic:${data.threadRef.topicId}`
        : data?.chat?.id && data?.threadRef?.threadId
          ? `legacy:${data.threadRef.threadId}:${data.chat.parent_message_id || data.chat.id}` : null;
      composeSubject.value = sentSubject;
    } else if (sentMethod === 'email') {
      activeEmailThreadKey.value = null;
    }
    if (data?.threadRef?.threadId) chatThreadId.value = data.threadRef.threadId;
    schedulePreset.value = null;
    customScheduleAt.value = null;
    customSchedulePreviewLabel.value = '';
    customScheduleSnapped.value = false;
    showSetTimePicker.value = false;
    showSchedule.value = false;
    emojiPickerOpen.value = false;
    const isQueuedSend = !!(data?.queued || data?.scheduled || data?.queueId);
    if (
      !isQueuedSend &&
      (sentMethod === 'internal' || sentMethod === 'secure') &&
      (sentBody || data?.chat?.id)
    ) {
      const optimisticId = data?.chat?.id
        ? `chat-${data.chat.id}`
        : `local-${Date.now()}`;
      if (!timeline.value.some((m) => m.id === optimisticId)) {
        timeline.value = [
          ...timeline.value,
          {
            id: optimisticId,
            channel: sentMethod,
            bodyPreview: sentBody || data?.chat?.body || '[attachment]',
            createdAt: data?.chat?.created_at || new Date().toISOString(),
            direction: 'outbound',
            attachments: data?.chat?.attachments || [],
            reactions: [],
            sender: {
              userId: Number(authStore.user?.id) || null,
              firstName: authStore.user?.first_name || authStore.user?.firstName || '',
              lastName: authStore.user?.last_name || authStore.user?.lastName || '',
              displayName: hubMsgName({ direction: 'outbound' }),
              photoPath:
                authStore.user?.profile_photo_path || authStore.user?.profilePhotoPath || null
            },
            readBy: [],
            meta: {
              threadId: data?.threadRef?.threadId || chatThreadId.value,
              topicId: data?.threadRef?.topicId || null,
              messageId: data?.chat?.id || null,
              legacyRootMessageId: data?.chat?.parent_message_id || data?.chat?.id || null,
              subject: sentSubject || null
            }
          }
        ];
      }
    }
    if (isQueuedSend) {
      const delaySec =
        Number(data?.undoDelaySeconds ?? undoDelaySeconds.value) ||
        Math.max(
          1,
          Math.round(
            (new Date(data.undoExpiresAt || data.scheduledSendAt).getTime() - Date.now()) / 1000
          )
        ) ||
        20;
      startUndoBanner({
        conversationId: data?.threadRef?.conversationId || null,
        messageId: data?.messageId || null,
        queueId: data?.queueId || null,
        expiresAt: data.undoExpiresAt || data.scheduledSendAt,
        delaySeconds: delaySec,
        body: sentBody,
        subject: sentSubject,
        method: sentMethod,
        scheduledLabel:
          data?.scheduledSendAtLabel ||
          (data?.scheduledSendAt ? formatScheduleLabel(data.scheduledSendAt) : null),
        kind:
          wasScheduledPreset ||
          data.queueReason === 'schedule' ||
          data.queueReason === 'availability' ||
          data.deliveryGate?.receiveAt ||
          data.senderGate?.sendAt
            ? 'scheduled'
            : 'undo'
      });
      if (navId.value === 'queued') loadQueued();
      else refreshQueuedCount();
    }
    if (sentMethod === 'sms') smsConversationChoiceExplicit.value = false;
    await loadTimeline(selected.value.personKey);
    if(sentMethod==='secure' && !activeEmailThreadKey.value && !isQueuedSend){
      const sentId=Number(data?.chat?.id||0);
      const sentThread=secureSubjectThreads.value.find(thread=>thread.messages.some(message=>sentId&&Number(message.meta?.messageId)===sentId));
      if(sentThread)activeEmailThreadKey.value=sentThread.key;
    }
    await loadPersonContext(selected.value.personKey);
    dropOpenedFromUnread({ personKey: selected.value.personKey, conversationId: data?.threadRef?.conversationId || null });
    await refreshUnreadAfterOpen();
    scrollTimelineToBottom();
    scheduleSmartReply();
    if (selected.value && !people.value.some((p) => p.personKey === selected.value.personKey)) {
      people.value = [selected.value, ...people.value];
    } else if (selected.value) {
      people.value = [
        selected.value,
        ...people.value.filter((p) => p.personKey !== selected.value.personKey)
      ];
    }
  } catch (e) {
    const submissionError=currentSubmission?.failure(e);
    if(nativeChannel && sameSession()){
      // This one exact server guard runs before queue/dispatch; all other
      // post-request failures are uncertain and must remain reviewable.
      preflightRefusal=!accepted && e?.response?.status===409 && e?.response?.data?.error?.code==='RECIPIENT_AVAILABILITY_CHOICE_REQUIRED';
      setHubSendStatus(composerScope,preflightRefusal?null:conversaDispatchFailure(e,{dispatched,accepted}));
    }
    if(!sameComposer())return;
    if (['FAMILY_SHARED_AUDIENCE_REVIEW_REQUIRED','FAMILY_SHARED_AUDIENCE_CHANGED'].includes(e.response?.data?.error?.code)) await secureFamilyAudience.value?.refreshAfterAudienceChange();
    if (e?.response?.data?.error?.code === 'RECIPIENT_AVAILABILITY_CHOICE_REQUIRED') { availabilityPrompt.value=e.response.data.error.availability; return; }
    sendError.value = submitted ? 'Submission recorded. Refresh to see its status.' : submissionError || e?.response?.data?.error?.message || e?.message || 'Send failed';
  } finally {
    if(draftTicket && (!dispatched||preflightRefusal) && sameSession())await hubDraftSync.cancelPrepared(draftTicket);
    sending.value = false;
  }
}

let listSearchTimer = null;
watch(listSearch, () => {
  clearTimeout(listSearchTimer);hasMoreEmailResults.value=false;
  if(emailSearchEnabled.value){listSearchTimer=setTimeout(()=>loadConversations(),300);return;}
  const f = listFilter.value;
  if (!['staff', 'school_staff', 'guardians'].includes(f)) return;
  clearTimeout(listSearchTimer);
  listSearchTimer = setTimeout(() => loadList(), 280);
});

let linkedSecureRequest=0;
const linkedSecureScope=()=>JSON.stringify([route.query.secureRecipient,route.query.secureGuardianUserId,route.query.secureClientId,route.query.agencyId,route.query.threadId,route.query.messageId,authStore.user?.id,authStore.user?.role,inboxReadsSuspended.value]);
function clearLinkedSecureComposer(){
 personSelectionRequest++;cancelPersonReads();selected.value=null;selectedConversation.value=null;conversationPreview.value=null;timeline.value=[];recentFiles.value=[];recentActivity.value=[];composeBody.value='';composeSubject.value='';composeCc.value='';composeBcc.value='';composeAttachments.value=[];chatStagedAttachments.value=[];chatThreadId.value=null;sendError.value='';
}
async function openLinkedSecureClient(){
 const request=++linkedSecureRequest,scope=linkedSecureScope(),raw=String(route.query.secureClientId||'');
 if(!raw)return;
 clearLinkedSecureComposer();error.value='';
 const clientId=Number(raw),aid=Number(route.query.agencyId),current=()=>request===linkedSecureRequest&&scope===linkedSecureScope();
 if(inboxReadsSuspended.value)return;
 if(!['super_admin','admin','support','staff','clinical_practice_assistant','provider','provider_plus','supervisor'].includes(String(authStore.user?.role||'').toLowerCase())){error.value='Secure client messaging is not available from this account.';return;}
 if(!/^[1-9]\d*$/.test(raw)||!Number.isSafeInteger(clientId)||!Number.isSafeInteger(aid)||aid<1){error.value='Choose a client and agency to open the secure composer.';return;}
 try{
  const {data}=await api.get(`/messages/hub/people/${encodeURIComponent(`client:${clientId}@${aid}`)}`,{params:{agencyId:aid},skipGlobalLoading:true});
  if(!current())return;
  let person=data?.person;const context=person?.clientMessaging;
  if(!person||Number(person.clientId)!==clientId||Number(person.agencyId)!==aid||(context&&Number(context.clientId)!==clientId))throw Error('This client is not available for secure messaging in this agency.');
  if(route.query.secureRecipient==='guardian' || !person.userId||!person.methods?.some(method=>method.id==='secure'&&method.available)){
   if (route.query.secureRecipient === 'client') throw Error(!person.userId ? 'The client has no active personal messaging account. Review portal access on the chart or choose an authorized guardian in Messages.' : person.methods?.find(m => m.id === 'secure')?.reason || 'Secure messaging is unavailable for this client.');
   const guardians=context?.guardians||[],preferred=guardians.find(g=>Number(g.userId)===Number(context?.talkingToUserId));
   const guardian=[preferred,...guardians].find(g=>(route.query.secureRecipient!=='guardian' || Number(g?.userId)===Number(route.query.secureGuardianUserId)) && g?.personKey&&g.methods?.some(method=>method.id==='secure'&&method.available));
   if(!guardian)throw Error(person.methods?.find(method=>method.id==='secure')?.reason||'No eligible secure recipient is available for this client. Review their linked portal contacts.');
   const result=await api.get(`/messages/hub/people/${encodeURIComponent(guardian.personKey)}`,{params:{agencyId:aid},skipGlobalLoading:true});
   if(!current())return;const resolved=result.data?.person;
   if(!resolved||Number(resolved.userId)!==Number(guardian.userId)||Number(resolved.agencyId)!==aid||!resolved.methods?.some(method=>method.id==='secure'&&method.available))throw Error('This linked guardian is not available for secure messaging.');
   person={...resolved,clientId,clientMessaging:context,relationshipMeta:guardian.relationshipTitle||'Linked guardian'};
  }
  if(!current())return;
  inboxChannel.value='secure';await pickPerson(person,{method:'secure',keepClientContext:true});
  if(!current())return;
  if(Number(selectedClientId.value)!==clientId||Number(selected.value?.agencyId)!==aid||(clientMessaging.value&&Number(clientMessaging.value.clientId)!==clientId))throw Error('The selected secure recipient no longer matches this client.');
  sendMethod.value='secure';
  if (route.query.threadId) {
   const tid=Number(route.query.threadId),mid=Number(route.query.messageId);
   if(!Number.isSafeInteger(tid)||tid<1 || route.query.messageId && (!Number.isSafeInteger(mid)||mid<1))throw Error('Invalid secure conversation link.');
   let rootId=null;
   if(mid){
    const located=await api.get(`/chat/threads/${tid}/locate/${mid}`,{skipGlobalLoading:true});
    if(!current())return;rootId=Number(located.data.rootMessageId);
   }
   let topic=secureSubjectThreads.value.find(t=>Number(t.threadId)===tid&&(!rootId||Number(t.legacyRootMessageId)===rootId));
   if(rootId){
    const root=await api.get(`/chat/threads/${tid}/messages`,{params:{messageId:rootId},skipGlobalLoading:true});
    const replies=await api.get(`/chat/threads/${tid}/messages`,{params:{parentMessageId:rootId},skipGlobalLoading:true});
    const bodyEpochs=[responseReadEpoch(root),responseReadEpoch(replies)];
    let records=[...(Array.isArray(root.data)?root.data:root.data.messages||[]),...(Array.isArray(replies.data)?replies.data:replies.data.messages||[])];
    if(mid!==rootId&&!records.some(m=>Number(m.id)===mid)){
     const exact=await api.get(`/chat/threads/${tid}/messages`,{params:{parentMessageId:rootId,replyMessageId:mid},skipGlobalLoading:true});
     bodyEpochs.push(responseReadEpoch(exact));
     records.push(...(Array.isArray(exact.data)?exact.data:exact.data.messages||[]));
    }
    if(!current())return;
    const incoming=records.map(m=>({id:`chat-${m.id}`,channel:'secure',bodyPreview:m.body,createdAt:m.created_at,direction:Number(m.sender_user_id)===Number(authStore.user.id)?'outbound':'inbound',from:{displayName:[m.sender_first_name,m.sender_last_name].filter(Boolean).join(' ')},attachments:m.attachments||[],meta:{threadId:tid,messageId:Number(m.id),legacyRootMessageId:Number(m.parent_message_id||m.id),topicId:m.topic_id||null,subject:m.subject,observedReadEpoch:earliestReadEpoch(bodyEpochs)}}));
    timeline.value=[...timeline.value.filter(m=>!incoming.some(i=>i.id===m.id)),...incoming];
    topic=secureSubjectThreads.value.find(t=>Number(t.threadId)===tid&&t.messages.some(m=>Number(m.meta?.messageId)===rootId));
   }
   if (!topic) throw Error('The linked secure conversation is not available in this client’s history.');
   await openPersonSubjectThread(topic);
  } else { startNewSubjectCompose(); await focusComposer(); }
 }catch(e){if(current()){clearLinkedSecureComposer();error.value=e.response?.data?.error?.message||e.message||'The secure composer could not be opened. Review this client’s messaging access.';}}
}
watch(()=>[route.query.secureRecipient,route.query.secureGuardianUserId,route.query.secureClientId,route.query.agencyId,route.query.threadId,route.query.messageId,authStore.user?.id,authStore.user?.role,sessionBlocked.value],()=>openLinkedSecureClient());


let linkedThreadRequest=0;
async function openLinkedSecureThread() {
 const request=++linkedThreadRequest, raw=String(route.query.threadId||''), actorId=authStore.user?.id;
 const linkedMessage=String(route.query.messageId || '');
 const current=()=>request===linkedThreadRequest && String(route.query.threadId)===raw
   && String(route.query.messageId || '')===linkedMessage && authStore.user?.id===actorId && !inboxReadsSuspended.value;
 if(!raw || route.query.secureClientId || inboxReadsSuspended.value)return;
 if(!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw)) || linkedMessage && (!/^[1-9]\d*$/.test(linkedMessage) || !Number.isSafeInteger(Number(linkedMessage)))){error.value='Invalid conversation link.';return;}
 try {
  const {data}=await api.get(`/chat/threads/${Number(raw)}/meta`,{skipGlobalLoading:true});
  if(!current())return;
  if(Number(data.thread_id)!==Number(raw) || !['internal','secure'].includes(data.message_channel))throw Error('This conversation is unavailable to your account.');
  if(data.message_channel==='secure' && Number(data.client_id) && Number(data.agency_id)) {
   await router.replace({path:route.path,query:{...route.query,secureClientId:String(data.client_id),agencyId:String(data.agency_id),channel:'secure'}});
  } else {
   // The existing Team chat reader opens the exact authorized thread. Do not
   // select a person and accidentally reuse a different organization's DM.
   await router.replace({path:route.path,query:{...route.query,view:'workspace',
    tab:data.thread_type==='channel'?'channels':'dms',
    ...(Number(data.agency_id)>0?{agencyId:String(data.agency_id)}:{})}});
  }
 } catch(e){if(current())error.value=[401,403,404].includes(Number(e.response?.status))
   ?'This conversation is no longer available to your account.'
   :e.response?.data?.error?.message||e.message||'The linked conversation could not be opened.';}
}
watch(()=>[route.query.threadId,route.query.messageId,authStore.user?.id,sessionBlocked.value],()=>openLinkedSecureThread());

let linkedConversationRequest = 0;
async function openLinkedConversation() {
  const request = ++linkedConversationRequest;
  let id = Number(route.query.conversationId);
  const notificationId = Number(route.query.smsNotificationId);
  if (inboxReadsSuspended.value) return;
  try {
    if (Number.isSafeInteger(notificationId) && notificationId > 0) {
      const { data } = await api.get(`/communications/sms-notifications/${notificationId}/conversation`, { skipGlobalLoading: true });
      id = Number(data.conversationId);
    }
    if (!Number.isSafeInteger(id) || id <= 0 || request !== linkedConversationRequest) return;
    const { data } = await api.get(`/communications/conversations/${id}`, { params: { markRead: '0' }, skipGlobalLoading: true });
    if (request === linkedConversationRequest && !inboxReadsSuspended.value && data?.conversation) await pickConversation(data.conversation);
  } catch (e) {
    if (request === linkedConversationRequest) error.value = e?.response?.data?.error?.message || 'This conversation is unavailable to your account';
  }
}
watch(() => [route.query.conversationId, route.query.smsNotificationId, sessionBlocked.value], () => openLinkedConversation());

watch(inboxReadsSuspended, (blocked, wasBlocked) => {
  if (blocked) {
    if(hubDraftTarget.value){leaveHubDraft();composeBody.value='';chatStagedAttachments.value=[];}
    personSelectionRequest++;
    cancelPersonReads();
    if (sessionBlocked.value) readerFullscreen.value = false;
    clearTimeout(mailPollTimer);
    inboxController?.abort();
    emailReadController?.abort();
    [countReadLane, queueReadLane, ticketReadLane, membershipReadLane].forEach(lane => lane.cancel());
  }
  if (!blocked && wasBlocked) {
    nextBackgroundReadAt = -Infinity;
    if (!workspaceStarted) void nextTick(initializeMessagesWorkspace);
    else {
      if(selected.value?.personKey&&sendMethod.value==='internal')void loadTimeline(selected.value.personKey,{markRead:false});
      else if (selectedConversation.value && !conversationPreview.value && !loadingEmail.value) void pickConversation(selectedConversation.value);
      void loadGroupMemberships();
      if (!refreshMailInBackground()) scheduleMailRefresh();
    }
  }
});

watch([() => route.query.folder, () => route.query.channel], () => {
  if (!inboxReadsSuspended.value && (route.query.folder || route.query.channel)) restoreMailboxView();
});
watch([() => authStore.user?.id, agencyId, () => messageAgencyIds.value.join(',')], ([viewer, aid], [oldViewer, oldAgency]) => {
  const switchedContext = viewer !== oldViewer || aid !== oldAgency;
  if (switchedContext) {
    closePerson();
    if (viewer !== oldViewer) { privateDrafts.clear(); lastSecureDraftTopics.clear(); emailDrafts.clear(); }
    selectedConversation.value = null;
    conversationPreview.value = null;
    selectedGroupInboxId.value = null;
    selectedReviewCategory.value = null;
    activeTicketId.value = null;
    listSearch.value = '';
  }
  departmentInboxes.value = [];
  internalGroups.value = [];
  inboxController?.abort();
  ++inboxRequest;
  loadingList.value = false;
  loadingMoreList.value = false;
  conversations.value = [];
  queuedItems.value = [];
  inboxCounts.value = { unread: 0, snoozed: 0, unknown: 0, queued: 0 };
  ticketUnreadCounts.value = { mine: 0, total: 0 };
  lastLoadedListScope = null;
  listLoadError.value = '';
  partialListNotice.value = '';
  [countReadLane, queueReadLane, ticketReadLane, membershipReadLane].forEach(lane => lane.cancel());
  if (hubMounted && !inboxReadsSuspended.value) {
    if (!workspaceStarted) {
      initializeMessagesWorkspace();
      return;
    }
    void loadGroupMemberships();
    if (switchedContext) restoreMailboxView();
    else if (isConversationMode.value) void loadConversations();
    else if (isQueuedMode.value) void loadQueued();
    void loadInboxCounts({ passive: true });
    void loadTicketUnreadCounts({ passive: true });
    if (!isQueuedMode.value) void refreshQueuedCount();
  } else if (switchedContext) workspaceStarted = false;
});
function initializeMessagesWorkspace() {
  if (workspaceStarted || !hubMounted || inboxReadsSuspended.value || !agencyId.value) return;
  workspaceStarted = true;
  restoreMailboxView();
  scheduleMailRefresh();
  if (route.query.secureClientId) openLinkedSecureClient();
  else if (route.query.threadId) openLinkedSecureThread();
  else openLinkedConversation();
  loadInboxCounts({ passive: true });
  loadTicketUnreadCounts({ passive: true });
  if (!isQueuedMode.value) refreshQueuedCount();
  loadGroupMemberships();
  loadSendDelayPrefs();
}
onMounted(() => {
  window.addEventListener('beforeunload',warnUnsavedHubDraft);
  window.addEventListener('keydown', onReaderEscape);
  window.addEventListener('scroll', onGroupPageScroll, { capture: true, passive: true });
  hubMounted = true;
  window.addEventListener('focus', refreshMailInBackground);
  window.addEventListener('online', refreshMailInBackground);
  window.addEventListener('message', onComposerMessage);
  window.addEventListener('email-workspace-changed', onWorkspaceChanged);
  document.addEventListener('click', onDocClickClosePickers);
  initializeMessagesWorkspace();
});
onUnmounted(() => {
  leaveHubDraft();window.removeEventListener('beforeunload',warnUnsavedHubDraft);
  personSelectionRequest++;
  cancelPersonReads();
  linkedSecureRequest++;
  window.removeEventListener('keydown', onReaderEscape);
  window.removeEventListener('scroll', onGroupPageScroll, true);
  releaseReaderScroll?.();
  hubMounted = false;
  clearTimeout(mailPollTimer);
  [countReadLane, queueReadLane, ticketReadLane, membershipReadLane].forEach(lane => lane.cancel());
  clearTimeout(hoverTimer); clearTimeout(hidePreviewTimer);
  window.removeEventListener('focus', refreshMailInBackground);
  window.removeEventListener('online', refreshMailInBackground);
  ++inboxRequest; ++emailReadRequest;
  inboxController?.abort(); emailReadController?.abort();
  window.removeEventListener('message', onComposerMessage);
  window.removeEventListener('email-workspace-changed', onWorkspaceChanged);
  clearUndoBanner();
  clearPreviewArchiveReceipt();
  clearTimeout(staffSuggestTimer);
  clearTimeout(peopleTimer);
  clearTimeout(listSearchTimer);
  clearTimeout(smartReplyTimer);
  clearTimeout(draftSaveTimer);
  clearTimeout(draftHintTimer);
  document.removeEventListener('click', onDocClickClosePickers);
});

function onDocClickClosePickers(ev) {
  const el = ev?.target;
  if (emojiPickerOpen.value && !el?.closest?.('.msg-hub-emoji-wrap')) {
    emojiPickerOpen.value = false;
  }
  if (reactionPickerFor.value != null && !el?.closest?.('.msg-hub-rx-add-wrap')) {
    reactionPickerFor.value = null;
  }
  if (snoozeMenuFor.value != null && !el?.closest?.('.msg-hub-snooze-wrap')) {
    snoozeMenuFor.value = null;
  }
  if (showSchedule.value && !el?.closest?.('.msg-hub-send-split')) {
    showSchedule.value = false;
  }
}

const hasActiveChat = computed(
  () => !!selected.value || !!selectedConversation.value || !!conversationPreview.value
);

defineExpose({
  reload: () => (isConversationMode.value ? loadConversations() : loadList()),
  openTeamChat,
  hasActiveChat
});
watch([composeBody, composeSubject, composeCc, composeBcc, sendMethod, () => selected.value?.personKey], () => { availabilityPrompt.value = null; });
</script>

<style scoped>
.msg-hub-memberships, .msg-hub-ticket-label { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.msg-hub-memberships { padding: 4px 16px 12px; }
.msg-hub-group-filters { flex-shrink: 0; }
.msg-hub-group-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding: 4px 16px; font-size: 13px; }
.msg-hub-group-label { flex-basis: 100%; margin-top: 6px; font-size: 12px; font-weight: 600; color: var(--text-secondary); }
.msg-hub-memberships > button { display: inline-flex; align-items: center; gap: 6px; padding: 6px 8px; border: 1px solid var(--conversa-border); background: var(--conversa-surface); color: inherit; border-radius: 8px; cursor: pointer; }
.msg-hub-memberships > button[aria-pressed=true] { outline: 2px solid var(--conversa-blue); outline-offset: 1px; }
.msg-hub-ticket-label { margin-top: 6px; font-size: 12px; }
.msg-hub-ticket-panel { margin: 12px 16px; padding: 12px; border: 1px solid var(--conversa-border); border-radius: 8px; background: var(--conversa-wash); font-size: 14px; }
.msg-hub-ticket-panel > span, .msg-hub-ticket-panel > strong { margin-right: 8px; }
.msg-hub-ticket-panel > button { margin: 0 8px 0 0; }
.msg-hub-sender-school { display: block; font-size: .8rem; font-weight: normal; }
.msg-hub-group-help { display:flex; align-items:center; flex-wrap:wrap; gap:12px; padding:8px 16px; font-size:13px; }
.msg-hub-email-recipients { margin: 4px 0 8px; font-size: 0.75rem; color: #64748b; overflow-wrap: anywhere; }
.msg-hub {
  --mh-primary: var(--primary, var(--agency-primary-color, #1f6b4a));
  --mh-ink: #0f172a;
  --mh-muted: #64748b;
  --mh-line: #e2e8f0;
  --mh-surface: #ffffff;
  --mh-surface-2: #f8fafc;
  --mh-row-line: #f1f5f9;
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: 100%;
  min-height: 0;
  max-height: 100%;
  overflow: hidden;
  color: var(--mh-ink);
  width: 100%;
}
.msg-hub-head {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  align-items: flex-start;
  flex-shrink: 0;
}
.msg-hub-title {
  margin: 0;
  font-size: clamp(1.35rem, 2vw, 1.75rem);
  font-weight: 800;
  letter-spacing: -0.03em;
  color: color-mix(in srgb, var(--mh-primary) 45%, var(--mh-ink));
}
.msg-hub-sub { margin: 4px 0 0; color: var(--mh-muted); font-size: 13px; max-width: 42rem; }
.msg-hub-error {
  color: #b91c1c;
  background: #fef2f2;
  padding: 10px 12px;
  border-radius: 10px;
  flex-shrink: 0;
}
.msg-hub-error.inline { margin: 0; padding: 8px 10px; }
.msg-hub-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(280px, 360px) minmax(0, 1fr) minmax(200px, 260px);
  gap: 10px;
  overflow: hidden;
}
.msg-hub-grid.list-collapsed {
  grid-template-columns: 52px minmax(0, 1fr) minmax(200px, 260px);
}
.msg-hub-grid.list-collapsed .msg-hub-list-col .msg-hub-list-head h3,
.msg-hub-grid.list-collapsed .msg-hub-list-col .msg-hub-search,
.msg-hub-grid.list-collapsed .msg-hub-list-col .msg-hub-list,
.msg-hub-grid.list-collapsed .msg-hub-list-col .msg-hub-sort,
.msg-hub-grid.list-collapsed .msg-hub-list-col .msg-hub-muted {
  display: none;
}
.msg-hub-list-col,
.msg-hub-thread-col,
.msg-hub-context {
  background: var(--mh-surface);
  border: 1px solid var(--mh-line);
  border-radius: 14px;
  min-height: 0;
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.msg-hub-thread-col {
  /* Keep both reading and replying accessible on short screens. */
  overflow-y: auto;
}
.msg-hub-filters,
.msg-hub-modal-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 12px 12px 0;
}
.msg-hub-modal-tabs { padding: 0 0 8px; }
.msg-hub-chip {
  border: 1px solid var(--mh-line);
  background: var(--mh-surface-2);
  border-radius: 999px;
  padding: 5px 10px;
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
  color: var(--mh-ink);
}
.msg-hub-chip.active {
  background: color-mix(in srgb, var(--mh-primary) 14%, #fff);
  border-color: color-mix(in srgb, var(--mh-primary) 40%, var(--mh-line));
  color: var(--mh-primary);
}
.msg-hub-search { display: block; padding: 10px 12px; }
.msg-hub-search input,
.msg-hub-modal-input,
.msg-hub-subject {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid var(--mh-line);
  border-radius: 8px;
  padding: 8px 10px;
  font: inherit;
}
.msg-hub-list {
  list-style: none;
  margin: 0;
  padding: 0 0 12px;
  overflow: auto;
  flex: 1;
}
.msg-hub-row {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr) auto;
  gap: 10px;
  padding: 10px 12px;
  cursor: pointer;
  border-top: 1px solid #f1f5f9;
  align-items: center;
}
.msg-hub-row.selectable-list-row { grid-template-columns: 18px 36px minmax(0, 1fr) auto; gap: 8px; }
.msg-hub-row.sms-list-row { align-items: start; grid-template-columns: 36px minmax(0, 1fr); }
.msg-hub-row.sms-list-row.selectable-list-row { grid-template-columns: 18px 36px minmax(0, 1fr); }
.msg-hub-row.sms-list-row .msg-hub-select-message { margin-top: 7px; }
.msg-hub-row.sms-list-row .msg-hub-row-top { flex-wrap: wrap; }
.msg-hub-row.sms-list-row .msg-hub-row-top strong { flex: 1 1 100%; max-width: 100%; }
.msg-hub-sms-meta { margin: 3px 0; color: var(--mh-muted); font-size: 11px; overflow-wrap: anywhere; }
.msg-hub-row--compact {
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: start;
}
.msg-hub-row-body {
  min-width: 0;
}
.msg-hub-row:hover,
.msg-hub-row.active { background: color-mix(in srgb, var(--mh-primary) 6%, #fff); }
.msg-hub-row.unread {
  background: color-mix(in srgb, var(--mh-primary) 10%, #fff);
  box-shadow: inset 3px 0 0 var(--mh-primary);
}
.msg-hub-row.unread.claimed-ticket-notice {
  background: #edf8f0;
  box-shadow: inset 3px 0 0 #2b8451;
}
.msg-hub-fullscreen-filters { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.msg-hub-fullscreen-filters button[aria-pressed='true'] {
  background: #e8f0fc;
  border-color: #96b6e9;
}
.msg-hub-row.unread strong {
  font-weight: 800;
  color: var(--mh-ink, #0f172a);
}
.msg-hub-row:not(.unread) .msg-hub-row-body strong {
  font-weight: 600;
  color: #475569;
}
.msg-hub-avatar-wrap {
  position: relative;
  width: 40px;
  height: 40px;
}
.msg-hub-ch-badge {
  position: absolute;
  left: -2px;
  bottom: -2px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  border: 2px solid #fff;
  background: #e2e8f0;
  color: #475569;
  z-index: 1;
}
.msg-hub-ch-badge.ch-email {
  background: #fff7ed;
  color: #c2410c;
}
.msg-hub-ch-badge.ch-secure {
  background: #eff6ff;
  color: #1d4ed8;
}
.msg-hub-ch-badge.ch-internal {
  background: #f5f3ff;
  color: #6d28d9;
}
.msg-hub-ch-badge.ch-sms {
  background: #ecfdf5;
  color: #047857;
}
.msg-hub-ch-badge.ch-group,
.msg-hub-ch-badge.ch-channel {
  background: #f1f5f9;
  color: #334155;
}
.msg-hub-avatar {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--mh-primary) 18%, #e2e8f0);
  color: var(--mh-primary);
  display: grid;
  place-items: center;
  font-size: 12px;
  font-weight: 800;
  overflow: hidden;
  flex-shrink: 0;
}
.msg-hub-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.msg-hub-avatar-tenant {
  object-fit: contain !important;
  padding: 5px;
  box-sizing: border-box;
  background: #fff;
}
.msg-hub-avatar.lg { width: 48px; height: 48px; font-size: 14px; }
.msg-hub-row-top { display: flex; align-items: center; gap: 6px; min-width: 0; }
.msg-hub-row-top strong {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
}
.msg-hub-row-top .msg-hub-time { margin-left: auto; flex-shrink: 0; }
.msg-hub-channel-pill {
  flex-shrink: 0;
  font-size: 9px;
  font-weight: 800;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  padding: 2px 6px;
  border-radius: 4px;
  background: #f1f5f9;
  color: #475569;
  max-width: 72px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.msg-hub-time,
.msg-hub-muted,
.msg-hub-snippet { margin: 0; font-size: 12px; color: var(--mh-muted); }
.msg-hub-snippet { margin-top: 4px; color: #475569; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msg-hub-agency {
  font-weight: 700;
  color: var(--mh-muted);
}
.msg-hub-agency-other {
  color: var(--mh-primary);
  font-weight: 800;
}
.msg-hub-sent-tag,
.msg-hub-open-tag {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--mh-primary);
}
.msg-hub-open-tag.pending {
  color: var(--mh-muted);
  font-weight: 600;
}
.msg-hub-delivery-note {
  margin: 0 0 8px;
  padding: 10px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--mh-primary) 12%, #fff);
  border: 1px solid color-mix(in srgb, var(--mh-primary) 28%, #e2e8f0);
  color: var(--mh-ink);
  font-size: 13px;
  line-height: 1.45;
}
.msg-hub-delivery-note.sidebar {
  margin-top: 10px;
}
.msg-hub-undo {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 0 0 8px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #0f172a;
  color: #f8fafc;
  font-size: 13px;
}
.msg-hub-undo button {
  border: 0;
  border-radius: 8px;
  background: #fff;
  color: #0f172a;
  font-weight: 700;
  padding: 6px 10px;
  cursor: pointer;
}
.msg-hub-smart-reply {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 8px 12px;
  margin: 0 0 8px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
}
.msg-hub-smart-label {
  flex: 0 0 auto;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--mh-muted);
}
.msg-hub-smart-text {
  flex: 1 1 180px;
  margin: 0;
  font-size: 1rem;
  line-height: 1.5;
  color: var(--mh-ink);
  white-space: pre-wrap;
}
.msg-hub-smart-text.loading {
  font-style: italic;
  color: #94a3b8;
}
.msg-hub-settings-card {
  max-width: 420px;
}
.msg-hub-settings-grid {
  display: grid;
  gap: 12px;
  margin: 14px 0 18px;
}
.msg-hub-settings-grid label {
  display: grid;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--mh-ink);
}
.msg-hub-settings-grid select {
  border: 1px solid var(--mh-line);
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 13px;
  font-weight: 500;
  background: #fff;
}
.msg-hub-delay-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--mh-muted);
}
.msg-hub-delay-select {
  border: 1px solid var(--mh-line);
  border-radius: 8px;
  padding: 4px 8px;
  font-size: 12px;
  background: #fff;
}
.msg-hub-schedule-wrap {
  position: relative;
}
.msg-hub-send-split {
  position: relative;
  display: inline-flex;
  align-items: stretch;
  border-radius: 8px;
  margin-left: auto;
}
.msg-hub-send-main {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  border-top-right-radius: 0 !important;
  border-bottom-right-radius: 0 !important;
  border-right: none !important;
  padding: 6px 12px !important;
  line-height: 1.15;
  min-height: 36px;
}
.msg-hub-send-main-label {
  font-weight: 700;
  font-size: 13px;
}
.msg-hub-send-main-why {
  font-size: 10px;
  font-weight: 600;
  opacity: 0.9;
  max-width: 220px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.msg-hub-send-caret {
  border-top-left-radius: 0 !important;
  border-bottom-left-radius: 0 !important;
  padding-left: 8px !important;
  padding-right: 8px !important;
  min-width: 28px;
  border-left: 1px solid rgba(255, 255, 255, 0.28) !important;
}
.msg-hub-schedule-menu {
  position: absolute;
  right: 0;
  bottom: calc(100% + 6px);
  min-width: 240px;
  background: #fff;
  border: 1px solid var(--mh-line);
  border-radius: 10px;
  box-shadow: 0 10px 28px rgba(15, 23, 42, 0.12);
  padding: 6px;
  z-index: 20;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.msg-hub-schedule-menu button {
  border: 0;
  background: transparent;
  text-align: left;
  padding: 8px 10px;
  border-radius: 8px;
  cursor: pointer;
  font-size: 13px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.msg-hub-schedule-menu button:hover {
  background: #f1f5f9;
}
.msg-hub-menu-title {
  font-weight: 750;
  color: var(--mh-ink, #0b1f3a);
}
.msg-hub-menu-sub {
  font-size: 11px;
  color: var(--mh-muted, #64748b);
  font-weight: 550;
}
.msg-hub-set-time {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 10px 10px;
  border-top: 1px solid var(--mh-line, #e2e8f0);
  margin-top: 4px;
}
.msg-hub-set-time-label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  font-weight: 650;
  color: var(--mh-ink, #0b1f3a);
}
.msg-hub-set-time-input {
  font: inherit;
  font-weight: 500;
  padding: 6px 8px;
  border: 1px solid var(--mh-line, #cbd5e1);
  border-radius: 8px;
}
.msg-hub-set-time-preview {
  margin: 0;
  line-height: 1.35;
}
.msg-hub-set-time-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}
.msg-hub-compose-actions .btn-ghost {
  border: 1px solid var(--mh-line);
  background: #fff;
  color: var(--mh-ink);
  font-size: 12px;
  padding: 6px 10px;
  border-radius: 8px;
  cursor: pointer;
}
.msg-hub-kind {
  font-size: 10px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding: 2px 6px;
  border-radius: 6px;
  background: #f1f5f9;
  color: #475569;
  white-space: nowrap;
}
.kind-sms { background: #ecfdf5; color: #047857; }
.kind-secure { background: #eff6ff; color: #1d4ed8; }
.kind-internal { background: #f5f3ff; color: #6d28d9; }
.kind-email { background: #fff7ed; color: #c2410c; }
.kind-school-staff { background: #ecfdf5; color: #047857; }
.kind-client { background: #eff6ff; color: #1d4ed8; }
.kind-guardian { background: #f0fdf4; color: #166534; }
.kind-staff { background: #f5f3ff; color: #6d28d9; }
.kind-person { background: #f1f5f9; color: #475569; }
.msg-hub-empty,
.msg-hub-thread-empty {
  padding: 28px 20px;
  text-align: center;
  color: var(--mh-muted);
  display: flex;
  flex-direction: column;
  gap: 12px;
  align-items: center;
}
.msg-hub-empty.soft { padding: 16px; }
.msg-hub-empty p { margin: 0; max-width: 22rem; }
.pad { padding: 12px; }
.msg-hub-thread-empty h3 { margin: 0; color: var(--mh-ink); }
.msg-hub-thread-head {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 14px 16px;
  border-bottom: 1px solid var(--mh-line);
  flex-shrink: 0;
}
.msg-hub-thread-head h3 { margin: 0; font-size: 1.05rem; }
.msg-hub-mark-unread { margin-left: auto; }
.msg-hub-name-link {
  appearance: none;
  border: none;
  background: none;
  padding: 0;
  margin: 0;
  font: inherit;
  color: #1d4ed8;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
  font-weight: inherit;
  text-align: left;
}
.msg-hub-name-link:hover {
  color: #1e40af;
}
.msg-hub-missing { color: #b45309; font-weight: 600; }
.msg-hub-kv-hint { font-style: normal; color: #64748b; font-weight: 500; font-size: 0.85em; }
.msg-hub-to-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.msg-hub-to-value {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}
.msg-hub-to-email {
  color: #334155;
  font-size: 0.9rem;
  word-break: break-all;
}
.msg-hub-to-missing {
  color: #b45309;
  font-size: 0.85rem;
}
.msg-hub-inline-link-btn {
  appearance: none;
  border: none;
  background: none;
  padding: 0;
  margin: 0 2px;
  color: var(--mh-primary, #2e9a43);
  text-decoration: underline;
  cursor: pointer;
  font: inherit;
}
.msg-hub-channel-toggles {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--mh-line);
  flex-shrink: 0;
}
.msg-hub-channel {
  border: 1px solid var(--mh-line);
  background: #fff;
  border-radius: 8px;
  padding: 6px 10px;
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.msg-hub-channel.active {
  border-color: var(--mh-primary);
  background: color-mix(in srgb, var(--mh-primary) 12%, #fff);
  color: var(--mh-primary);
}
.msg-hub-channel:disabled { opacity: 0.55; cursor: not-allowed; }
.msg-hub-channel.unavailable {
  background: #f1f5f9;
  color: #94a3b8;
  border-color: #e2e8f0;
}
.msg-hub-not-yet {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 0.65rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  background: #e2e8f0;
  color: #64748b;
}
.msg-hub-method-hint {
  margin: 0.35rem 0 0;
  font-size: 0.82rem;
  color: #64748b;
  line-height: 1.35;
}
.msg-hub-invite-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.65rem;
  margin: 0.55rem 0 0.25rem;
}
.msg-hub-invite-inline {
  margin-left: 0.5rem;
  border: none;
  background: transparent;
  color: #0f766e;
  font-weight: 700;
  text-decoration: underline;
  cursor: pointer;
  font-size: inherit;
}
.msg-hub-invite-inline:disabled {
  opacity: 0.6;
  cursor: wait;
}
.msg-hub-invite-side {
  margin-top: 0.65rem;
}
.msg-hub-secure-hint {
  margin: 0;
  padding: 0 16px 8px;
  font-size: 12px;
  color: var(--mh-muted);
  line-height: 1.4;
}
.msg-hub-secure-toggle {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0;
  padding: 0 16px 10px;
  font-size: 12px;
  font-weight: 600;
  color: var(--mh-ink);
  cursor: pointer;
}
.msg-hub-secure-toggle input {
  margin-top: 2px;
}
.msg-hub-rec {
  font-size: 9px;
  text-transform: uppercase;
  background: var(--mh-primary);
  color: #fff;
  border-radius: 4px;
  padding: 1px 4px;
}
.msg-hub-timeline {
  flex: 1 1 auto;
  min-height: min(12rem, 30dvh);
  overflow: auto;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: #f8fafc;
}
.msg-hub-bubble {
  flex-shrink: 0;
  width: 100%;
  max-width: 100%;
  box-sizing: border-box;
  padding: 12px 16px;
  border-radius: 10px;
  background: #fff;
  border: 1px solid var(--mh-line);
  align-self: stretch;
}
.msg-hub-bubble.outbound {
  background: color-mix(in srgb, var(--mh-primary) 10%, #fff);
}
.msg-hub-bubble-top {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 2px;
}
.msg-hub-bubble-who {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  min-width: 0;
}
.msg-hub-bubble-avatar {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  overflow: hidden;
  background: #e2e8f0;
  color: #334155;
  font-size: 9px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.msg-hub-bubble-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.msg-hub-bubble-name {
  font-size: 1rem;
  font-weight: 650;
  color: var(--mh-ink, #0f172a);
  min-width: 0;
}
.msg-hub-bubble-time {
  font-size: 0.875rem;
  color: var(--mh-muted);
  margin-left: auto;
}
.msg-hub-bubble p { margin: 4px 0; white-space: pre-wrap; }
.msg-hub-bubble .msg-hub-bubble-body {
  margin: 8px 0 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
  font-size: max(1.125rem, 1em);
  line-height: 1.6;
  font-weight: 400;
  min-width: 0;
}
.msg-hub-bubble time { font-size: 0.875rem; color: var(--mh-muted); }
.msg-hub-bubble-ch {
  font-size: 10px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--mh-primary);
}
.msg-hub-read-faces {
  display: inline-flex;
  align-items: center;
  margin-left: 2px;
}
.msg-hub-read-face {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  overflow: hidden;
  background: #cbd5e1;
  color: #1e293b;
  font-size: 8px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1.5px solid #fff;
  margin-left: -4px;
  box-sizing: border-box;
}
.msg-hub-read-face:first-child { margin-left: 0; }
.msg-hub-read-face img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.msg-hub-composer {
  padding: 8px 14px 12px;
  border-top: 1px solid var(--mh-line);
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 0 0 auto;
  min-height: 0;
  max-height: min(36vh, 280px);
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  background: #fff;
}
.msg-hub-composer.is-email {
  max-height: min(52vh, 480px);
  padding-bottom: 16px;
}
.msg-hub-composer textarea {
  width: 100%;
  box-sizing: border-box;
  min-height: 72px;
  max-height: 140px;
  flex: 0 0 auto;
  resize: vertical;
  border: 1px solid var(--mh-line);
  border-radius: 8px;
  padding: 10px 12px;
  font: inherit;
  font-size: max(1rem, 1em);
  line-height: 1.6;
  color: var(--mh-ink);
}
.msg-hub-cc-bcc-btns {
  display: inline-flex;
  gap: 6px;
  margin-left: auto;
}
.msg-hub-inline-add {
  border: 1px solid var(--mh-line);
  background: #fff;
  color: var(--mh-primary);
  border-radius: 999px;
  padding: 3px 10px;
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
}
.msg-hub-emoji-picker.email {
  position: relative;
  bottom: auto;
  left: auto;
  width: 100%;
  max-width: none;
  margin-bottom: 4px;
}
.msg-hub-email-thread-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  margin-bottom: 4px;
}
.msg-hub-email-thread-list {
  flex-direction: column;
  flex-wrap: nowrap;
  align-items: stretch;
  max-height: 168px;
  overflow: auto;
  border: 1px solid var(--mh-line);
  border-radius: 10px;
  padding: 6px;
  background: #fff;
  gap: 2px;
}
.msg-hub-email-thread-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  text-align: left;
  border: 0;
  background: transparent;
  border-radius: 8px;
  padding: 8px 10px;
  cursor: pointer;
  width: 100%;
  color: inherit;
}
.msg-hub-email-thread-row:hover,
.msg-hub-email-thread-row.active {
  background: color-mix(in srgb, var(--mh-primary) 10%, #fff);
}
.msg-hub-email-thread-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 11px;
  color: var(--mh-muted);
}
.msg-hub-email-thread-preview {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.msg-hub-email-new-btn,
.msg-hub-email-thread-chip {
  border: 1px solid var(--mh-line);
  background: #fff;
  border-radius: 8px;
  padding: 4px 10px;
  font-size: 12px;
  cursor: pointer;
  color: var(--mh-ink);
  max-width: 100%;
}
.msg-hub-email-new-btn.active,
.msg-hub-email-thread-chip.active {
  border-color: var(--mh-primary);
  background: color-mix(in srgb, var(--mh-primary) 10%, #fff);
  color: var(--mh-primary);
  font-weight: 650;
}
.msg-hub-email-thread-sub {
  display: inline-block;
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: bottom;
}
.msg-hub-email-thread-count {
  margin-left: 6px;
  font-size: 10px;
  font-weight: 700;
  color: var(--mh-muted);
}
.msg-hub-email-thread-head {
  font-size: 12px;
  color: var(--mh-muted);
  margin: 2px 0 6px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.msg-hub-forward-btn {
  flex: 0 0 auto;
  border: 1px solid var(--mh-line);
  background: #fff;
  color: var(--mh-text, #0f172a);
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}
.msg-hub-forward-btn:hover {
  border-color: var(--mh-accent, #669878);
  color: var(--mh-accent, #669878);
}
.msg-hub-subject {
  width: 100%;
  border: 1px solid var(--mh-line);
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 13px;
}
.msg-hub-email-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--mh-muted);
}
.msg-hub-alias {
  flex: 1;
  border: 1px solid var(--mh-line);
  border-radius: 8px;
  padding: 6px 8px;
  font-size: 12px;
}
.msg-hub-attach-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}
.msg-hub-attach-btn {
  cursor: pointer;
  color: var(--mh-primary);
  font-weight: 650;
}
.msg-hub-attach-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.msg-hub-attach-list li {
  background: #f1f5f9;
  border-radius: 6px;
  padding: 2px 8px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.msg-hub-attach-list button {
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: 14px;
  line-height: 1;
}
.msg-hub-bubble-atts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 6px 0;
}
.msg-hub-att-link {
  display: block;
  max-width: 220px;
  font-size: 12px;
  color: var(--mh-primary);
  text-decoration: none;
}
.msg-hub-att-img {
  display: block;
  max-width: 200px;
  max-height: 160px;
  border-radius: 8px;
  object-fit: cover;
}
.msg-hub-reactions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
  margin-top: 6px;
}
.msg-hub-rx-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  border: 1px solid #e2e8f0;
  background: #fff;
  border-radius: 999px;
  padding: 1px 7px;
  font-size: 13px;
  cursor: pointer;
}
.msg-hub-rx-chip.mine {
  border-color: color-mix(in srgb, var(--mh-primary) 50%, #e2e8f0);
  background: color-mix(in srgb, var(--mh-primary) 10%, #fff);
}
.msg-hub-rx-count {
  font-size: 11px;
  font-weight: 700;
  color: #475569;
}
.msg-hub-rx-add-wrap {
  position: relative;
}
.msg-hub-rx-add {
  border: 1px dashed #cbd5e1;
  background: transparent;
  border-radius: 999px;
  padding: 1px 6px;
  font-size: 11px;
  cursor: pointer;
  color: #64748b;
}
.msg-hub-rx-picker {
  position: absolute;
  bottom: calc(100% + 4px);
  left: 0;
  z-index: 5;
  display: flex;
  gap: 2px;
  padding: 6px;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
}
.msg-hub-rx-picker button {
  border: 0;
  background: transparent;
  font-size: 18px;
  cursor: pointer;
  padding: 2px 4px;
  border-radius: 6px;
}
.msg-hub-rx-picker button:hover {
  background: #f1f5f9;
}
.msg-hub-chat-tools {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 2px;
}
.msg-hub-chat-tool-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.msg-hub-tool-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: 1px solid var(--mh-line);
  border-radius: 8px;
  background: #fff;
  cursor: pointer;
  font-size: 16px;
  padding: 0;
}
.msg-hub-tool-btn.active {
  border-color: var(--mh-primary);
  background: color-mix(in srgb, var(--mh-primary) 10%, #fff);
}
.msg-hub-emoji-wrap {
  position: relative;
}
.msg-hub-emoji-picker {
  position: absolute;
  bottom: calc(100% + 6px);
  left: 0;
  z-index: 8;
  width: min(280px, 70vw);
  max-height: 220px;
  overflow: auto;
  padding: 10px;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  box-shadow: 0 12px 28px rgba(15, 23, 42, 0.14);
}
.msg-hub-emoji-group + .msg-hub-emoji-group {
  margin-top: 8px;
}
.msg-hub-emoji-group-label {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #94a3b8;
  margin-bottom: 4px;
}
.msg-hub-emoji-row {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
}
.msg-hub-emoji-btn {
  border: 0;
  background: transparent;
  font-size: 18px;
  cursor: pointer;
  padding: 2px 4px;
  border-radius: 6px;
}
.msg-hub-emoji-btn:hover {
  background: #f1f5f9;
}
.msg-hub-bubble-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
}
.msg-hub-like {
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: 12px;
  padding: 0;
  opacity: 0.75;
}
.msg-hub-like:hover { opacity: 1; }
.msg-hub-compose-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.msg-hub-draft-hint {
  font-size: 12px;
  color: var(--mh-primary, #0f766e);
  font-weight: 650;
}
.msg-hub-sender-avail {
  margin: 6px 0 0;
  font-size: 0.85rem;
  line-height: 1.35;
}
.msg-hub-inline-link {
  color: var(--mh-primary);
  text-decoration: underline;
  margin-left: 4px;
}
.msg-hub-talking {
  color: var(--mh-ink-muted, #64748b);
}
.msg-hub-chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 4px;
}
.msg-hub-mini-chip {
  font-size: 0.7rem;
  padding: 2px 6px;
  border-radius: 999px;
  border: 1px solid var(--mh-line);
  color: var(--mh-ink-muted, #64748b);
  background: var(--mh-surface-2, #f8fafc);
}
.msg-hub-chip {
  font-size: 0.7rem;
  padding: 2px 6px;
  border-radius: 999px;
  border: 1px solid var(--mh-line);
  color: var(--mh-ink-muted, #64748b);
}
.msg-hub-banner-warn {
  margin: 0 12px 8px;
  padding: 8px 10px;
  border-radius: 8px;
  background: #fff7ed;
  color: #9a3412;
  font-size: 0.85rem;
}
.msg-hub-talking-bar {
  padding: 0 12px 8px;
}
.msg-hub-talking-select {
  margin-left: 6px;
  max-width: 100%;
}
.msg-hub-party-card {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px;
  border: 1px solid var(--mh-line);
  border-radius: 8px;
  margin-bottom: 8px;
  cursor: pointer;
}
.msg-hub-party-card.active {
  border-color: var(--mh-primary);
}
.msg-hub-portal-flag {
  font-size: 0.75rem;
  color: #94a3b8;
}
.msg-hub-portal-flag.on {
  color: #047857;
}
.msg-hub-party-check {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.82rem;
  margin-top: 4px;
}
.msg-hub-party-check.pad {
  margin: 10px 0;
}
.msg-hub-confirm-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: flex-end;
  margin-top: 12px;
}
.msg-hub-sig-preview {
  margin-top: 4px;
  margin-bottom: 0;
  padding: 4px 6px 0;
  border: 1px solid var(--mh-line);
  border-radius: 10px;
  background: #fff;
  flex-shrink: 0;
  overflow: visible;
}
.msg-hub-sig-preview-head {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 0.78rem;
  color: var(--mh-ink-muted, #64748b);
  margin-bottom: 2px;
}
.msg-hub-sig-preview-note {
  margin: 0 0 6px;
  font-size: 0.75rem;
  line-height: 1.35;
}
.msg-hub-sig-preview-body {
  overflow: visible;
  max-width: 100%;
  line-height: 0;
}
.msg-hub-sig-preview-body :deep(table) {
  margin: 0 !important;
  margin-bottom: 0 !important;
}
.msg-hub-sig-preview-body :deep(td),
.msg-hub-sig-preview-body :deep(div) {
  line-height: normal;
}
.msg-hub-sig-preview-body :deep(img) {
  max-width: 100%;
  height: auto;
}
.msg-hub-context { padding: 12px; gap: 10px; overflow: auto; }
.msg-hub-panel {
  border: 1px solid var(--mh-line);
  border-radius: 12px;
  padding: 12px;
  background: var(--mh-surface);
}
.msg-hub-panel h3 { margin: 0 0 6px; font-size: 0.92rem; color: var(--mh-primary); }
.msg-hub-profile-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 4px;
}
.msg-hub-profile-name { margin: 0 0 4px; font-weight: 750; }
.msg-hub-kv { list-style: none; margin: 10px 0 0; padding: 0; }
.msg-hub-kv li {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  padding: 4px 0;
  border-top: 1px solid #f1f5f9;
}
.msg-hub-kv span { color: var(--mh-muted); }
.msg-hub-methods { list-style: none; margin: 0; padding: 0; }
.msg-hub-methods li {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 12px;
  padding: 6px 0;
  border-top: 1px solid #f1f5f9;
}
.msg-hub-methods li.off { opacity: 0.55; }
.msg-hub-banner {
  background: color-mix(in srgb, var(--mh-primary) 10%, #fff);
  font-size: 13px;
  color: #334155;
}
.msg-hub-banner p { margin: 0; }
.msg-hub-modal {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.45);
  z-index: 1400;
  display: grid;
  place-items: center;
  padding: 16px;
}
.msg-hub-modal-card {
  width: min(520px, 100%);
  max-height: min(80vh, 640px);
  overflow: auto;
  background: #fff;
  border-radius: 16px;
  padding: 16px;
  box-shadow: 0 20px 50px rgba(15, 23, 42, 0.25);
}
.msg-hub-modal-card header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}
.msg-hub-modal-card h3 { margin: 0; }
.msg-hub-modal-close {
  border: 0;
  background: transparent;
  font-size: 22px;
  cursor: pointer;
  line-height: 1;
}
.msg-hub-modal-input { margin: 10px 0; }
.msg-hub-people { list-style: none; margin: 0; padding: 0; }
.msg-hub-people li {
  display: grid;
  grid-template-columns: 40px 1fr;
  gap: 10px;
  padding: 10px 4px;
  border-top: 1px solid #f1f5f9;
  cursor: pointer;
}
.msg-hub-people li:hover { background: #f8fafc; }
.msg-hub-methods-inline { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
}
@media (max-width: 1100px) {
  .msg-hub-grid { grid-template-columns: minmax(260px, 340px) minmax(0, 1fr); }
  .msg-hub-grid.list-collapsed { grid-template-columns: 52px minmax(0, 1fr); }
  .msg-hub-context { display: none; }
  .msg-hub.person-focus .msg-hub-grid {
    grid-template-columns: minmax(240px, 300px) minmax(0, 1fr);
  }
}
@media (max-width: 800px) {
  .msg-hub-thread-head { flex-wrap: wrap; }
  .msg-hub-thread-head .msg-hub-thread-head-main { flex-basis: 100%; overflow-wrap: anywhere; }
  .msg-hub:not(.msg-hub--drawer) .msg-hub-rail-toggle { display: inline-flex; }
  .msg-hub:not(.msg-hub--drawer) .msg-hub-rail {
    display: none;
    position: absolute;
    z-index: 5;
    left: 0;
    top: 0;
    bottom: 0;
    width: min(220px, 78vw);
    border-radius: 0 14px 14px 0;
  }
  .msg-hub:not(.msg-hub--drawer) .msg-hub-rail.open { display: flex; }
  .msg-hub:not(.msg-hub--drawer) .msg-hub-rail-backdrop {
    display: block;
    position: absolute;
    inset: 0;
    background: rgba(15, 23, 42, 0.35);
    z-index: 4;
  }
  .msg-hub-grid { grid-template-columns: 1fr; }
  .msg-hub.person-focus .msg-hub-grid { grid-template-columns: 1fr; }
  .msg-hub-list-col { display: flex; }
  .msg-hub-thread-col { display: none; }
  .msg-hub--mobile-thread .msg-hub-list-col { display: none; }
  .msg-hub--mobile-thread .msg-hub-thread-col { display: flex; }
  .msg-hub-back-list { display: inline-flex; }
}


.msg-hub-head-main {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.msg-hub-head-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
}
.msg-hub-rail-toggle {
  display: none;
  border: 1px solid var(--mh-line);
  background: var(--mh-surface-2);
  border-radius: 8px;
  padding: 6px 10px;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  color: var(--mh-ink);
}
.msg-hub-body {
  flex: 1;
  min-height: 0;
  display: flex;
  gap: 10px;
  overflow: hidden;
  position: relative;
}
/* Page hosts can grow when toolbars wrap. Keep a usable reading area instead
   of spending the entire height on controls. Overlays must still fit the screen. */
.msg-hub:not(.msg-hub--drawer):not(.reader-fullscreen) {
  flex: 1;
  height: auto;
  max-height: none;
}
.msg-hub:not(.msg-hub--drawer):not(.reader-fullscreen) > .msg-hub-body {
  min-height: 24rem;
  /* Long inboxes scroll inside their panes instead of stretching the page. */
  contain: size;
}
.msg-hub.person-focus .msg-hub-rail,
.msg-hub.person-focus .msg-hub-rail-backdrop {
  display: none;
}
.msg-hub.person-focus .msg-hub-body {
  gap: 8px;
}
@media (min-width: 1101px) {
  .msg-hub.person-focus .msg-hub-grid {
    grid-template-columns: minmax(240px, 300px) minmax(0, 1fr) minmax(180px, 220px);
  }
}
.msg-hub.person-focus.chat-like .msg-hub-grid {
  grid-template-columns: minmax(0, 1fr) minmax(180px, 220px);
}
@media (max-width: 1100px) {
  .msg-hub.person-focus.chat-like .msg-hub-grid { grid-template-columns: minmax(0, 1fr); }
}
.msg-hub.person-focus.chat-like .msg-hub-list-col {
  display: none;
}
.msg-hub-rail {
  width: 132px;
  flex-shrink: 0;
  background: var(--mh-surface);
  color: var(--mh-ink);
  border: 1px solid var(--mh-line);
  border-radius: 14px;
  padding: 10px 6px;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
@media (min-width: 801px) {
  .msg-hub:not(.msg-hub--drawer) .msg-hub-rail { display: flex; }
  .msg-hub:not(.msg-hub--drawer) .msg-hub-rail-backdrop { display: none; }
}
.msg-hub-rail-section { display: flex; flex-direction: column; gap: 2px; }
.msg-hub-rail-label {
  margin: 0 8px 4px;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--mh-muted);
}
.msg-hub-rail-item {
  border: 0;
  background: transparent;
  color: var(--mh-ink);
  text-align: left;
  padding: 7px 10px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.msg-hub-rail-item:hover {
  background: var(--mh-surface-2);
}
.msg-hub-rail-item.active {
  background: color-mix(in srgb, var(--mh-primary) 14%, #fff);
  color: var(--mh-primary);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--mh-primary) 28%, var(--mh-line));
}
.msg-hub-rail-soon {
  font-size: 9px;
  text-transform: uppercase;
  font-weight: 800;
  color: var(--mh-muted);
  background: var(--mh-surface-2);
  border: 1px solid var(--mh-line);
  border-radius: 999px;
  padding: 1px 5px;
}
.msg-hub-rail-backdrop {
  display: none;
}
.msg-hub-list-head {
  padding: 12px 12px 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.msg-hub-list-collapse {
  border: 1px solid var(--mh-line);
  background: #fff;
  border-radius: 6px;
  width: 28px;
  height: 28px;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  color: var(--mh-muted);
  flex-shrink: 0;
}
.msg-hub-list-collapse:hover {
  color: var(--mh-primary);
  border-color: var(--mh-primary);
}
.msg-hub-list-head h3 {
  margin: 0;
  font-size: 0.95rem;
  color: var(--mh-primary);
}
.msg-hub-sort select {
  font-size: 12px;
  border: 1px solid var(--mh-line);
  border-radius: 6px;
  background: var(--mh-surface);
  color: var(--mh-muted);
  padding: 3px 6px;
}
.msg-hub-channel-pill {
  flex-shrink: 0;
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.02em;
  color: var(--mh-muted);
  background: var(--mh-surface-2);
  border: 1px solid var(--mh-line);
  border-radius: 999px;
  padding: 1px 6px;
}
.msg-hub-unread-dot {
  position: absolute;
  top: 0;
  right: 0;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: var(--mh-primary);
  border: 2px solid #fff;
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--mh-primary) 35%, transparent);
}
.msg-hub-review-count { display: inline-flex; align-items: center; border-radius: 999px; padding: 2px 8px; background: #dff3e6; color: #17623c; font-size: 12px; font-weight: 700; }
.msg-hub-review-dot { background: #27834f; }
.msg-hub-unread-pill {
  flex-shrink: 0;
  font-size: 10px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: #fff;
  background: var(--mh-primary);
  border-radius: 999px;
  padding: 1px 7px;
  line-height: 1.4;
}
.msg-hub-star-btn {
  border: none;
  background: transparent;
  color: #94a3b8;
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
  padding: 4px;
  flex-shrink: 0;
}
.msg-hub-star-btn.on { color: #d97706; }
.msg-hub-star-btn.lg { font-size: 20px; padding: 6px 8px; }
.msg-hub-star-btn:hover { color: #d97706; }
.msg-hub-rail-badge {
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--mh-primary);
  color: #fff;
  font-size: 10px;
  font-weight: 800;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
}
.msg-hub-channel-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 22px;
  padding: 2px 6px;
  margin-left: 6px;
  border-radius: 999px;
  background: var(--mh-primary);
  color: #fff;
  font-size: 12px;
  font-weight: 700;
  line-height: 1.4;
}
.email-channel-filters button[aria-pressed=true] .msg-hub-channel-count {
  background: #fff;
  color: var(--mh-primary);
}
.msg-hub-channel-status {
  padding: 8px 16px;
  color: var(--text-secondary);
  font-size: 14px;
}
.msg-hub-row-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}
.msg-hub-snooze-wrap {
  position: relative;
}
.msg-hub-snooze-btn {
  border: none;
  background: transparent;
  color: #94a3b8;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  padding: 4px;
  border-radius: 6px;
}
.msg-hub-snooze-btn.on,
.msg-hub-snooze-btn:hover {
  color: #0369a1;
  background: #e0f2fe;
}
.msg-hub-snooze-btn.lg {
  font-size: 12px;
  font-weight: 700;
  padding: 6px 8px;
  border: 1px solid var(--mh-line);
  background: #fff;
}
.msg-hub-snooze-menu {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 8;
  min-width: 150px;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  box-shadow: 0 10px 24px rgba(15, 23, 42, 0.12);
  padding: 4px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.msg-hub-snooze-menu.end {
  right: 0;
  left: auto;
}
.msg-hub-snooze-menu button {
  border: 0;
  background: transparent;
  text-align: left;
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 12px;
  cursor: pointer;
  color: var(--mh-ink);
}
.msg-hub-snooze-menu button:hover {
  background: #f1f5f9;
}
.msg-hub-snooze-tag {
  margin-right: 4px;
}
.msg-hub-unknown-tag {
  display: inline-block;
  margin-right: 6px;
  padding: 0 6px;
  border-radius: 4px;
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  color: #9a3412;
  background: #ffedd5;
  vertical-align: middle;
}
.msg-hub-unknown-banner {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.85rem;
  margin: 0 0 0.75rem;
  padding: 0.75rem 0.9rem;
  border: 1px solid #fdba74;
  border-radius: 10px;
  background: #fff7ed;
}
.msg-hub-unknown-banner strong {
  display: block;
  color: #9a3412;
  font-size: 0.92rem;
}
.msg-hub-unknown-banner p {
  margin: 0.2rem 0 0;
  font-size: 0.84rem;
  color: #7c2d12;
  line-height: 1.35;
}
.msg-hub-unknown-banner .btn {
  flex-shrink: 0;
  white-space: nowrap;
}
.msg-hub-snooze-until {
  color: #0369a1;
}
.msg-hub-thread-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.msg-hub-thread-head-main { min-width: 0; flex: 1; }
.msg-hub-back-list {
  display: none;
  border: 1px solid var(--mh-line);
  background: #fff;
  border-radius: 8px;
  padding: 4px 8px;
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
  margin-right: 4px;
}
.msg-hub-context-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
}
.msg-hub-side-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.msg-hub-side-list li {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 0;
  border-top: 1px solid var(--mh-row-line);
  font-size: 12px;
}
.msg-hub-side-list time {
  color: var(--mh-muted);
  font-size: 11px;
}
.pad-top { padding-top: 8px; margin: 0; }
.msg-hub--drawer .msg-hub-rail-toggle {
  display: inline-flex;
}
.msg-hub--drawer .msg-hub-rail {
  display: none;
  position: absolute;
  z-index: 5;
  left: 0;
  top: 0;
  bottom: 0;
  width: min(200px, 78%);
  border-radius: 0 12px 12px 0;
  padding: 8px 6px;
}
.msg-hub--drawer .msg-hub-rail.open {
  display: flex;
}
.msg-hub--drawer .msg-hub-rail-backdrop {
  display: block;
  position: absolute;
  inset: 0;
  background: rgba(15, 23, 42, 0.35);
  z-index: 4;
}
.msg-hub--drawer .msg-hub-title {
  font-size: 1.15rem;
}
.msg-hub--drawer .msg-hub-context {
  display: none;
}
.msg-hub--drawer .msg-hub-sub {
  display: none;
}
.msg-hub--drawer .msg-hub-grid,
.msg-hub--drawer.person-focus.chat-like .msg-hub-grid {
  grid-template-columns: 1fr;
}
.msg-hub--drawer .msg-hub-list-col { display: flex; }
.msg-hub--drawer .msg-hub-thread-col { display: none; }
.msg-hub--drawer.msg-hub--mobile-thread .msg-hub-list-col { display: none; }
.msg-hub--drawer.msg-hub--mobile-thread .msg-hub-thread-col { display: flex; }
.msg-hub--drawer .msg-hub-back-list { display: inline-flex; }

[data-theme='dark'] .msg-hub {
  --mh-ink: #e2e8f0;
  --mh-muted: #94a3b8;
  --mh-line: #334155;
  --mh-surface: #0f172a;
  --mh-surface-2: #1e293b;
  --mh-row-line: #1e293b;
}
[data-theme='dark'] .msg-hub-row {
  border-top-color: var(--mh-row-line);
}
[data-theme='dark'] .msg-hub-row:hover,
[data-theme='dark'] .msg-hub-row.active {
  background: color-mix(in srgb, var(--mh-primary) 18%, #0f172a);
}
[data-theme='dark'] .msg-hub-chip.active {
  background: color-mix(in srgb, var(--mh-primary) 22%, #0f172a);
  color: #e2e8f0;
}
[data-theme='dark'] .msg-hub-search input,
[data-theme='dark'] .msg-hub-modal-input,
[data-theme='dark'] .msg-hub-subject,
[data-theme='dark'] .msg-hub-composer textarea,
[data-theme='dark'] .msg-hub-alias,
[data-theme='dark'] .msg-hub-delay-select,
[data-theme='dark'] .msg-hub-settings-grid select {
  background: #0b1220;
  color: #e2e8f0;
  border-color: #334155;
}
[data-theme='dark'] .msg-hub-smart-reply {
  background: #1e293b;
  border-color: #334155;
}
[data-theme='dark'] .msg-hub-smart-text {
  color: #94a3b8;
}
[data-theme='dark'] .msg-hub-bubble {
  background: #1e293b;
  color: #e2e8f0;
}
[data-theme='dark'] .msg-hub-bubble.outbound {
  background: color-mix(in srgb, var(--mh-primary) 28%, #0f172a);
}
[data-theme='dark'] .msg-hub-modal-card {
  background: #0f172a;
  color: #e2e8f0;
  border-color: #334155;
}
[data-theme='dark'] .msg-hub-people li {
  border-top-color: #1e293b;
}
[data-theme='dark'] .msg-hub-people li:hover {
  background: #1e293b;
}
[data-theme='dark'] .msg-hub-kv li {
  border-top-color: #1e293b;
}
[data-theme='dark'] .msg-hub-delivery-note {
  background: color-mix(in srgb, var(--mh-primary) 18%, #0f172a);
  border-color: color-mix(in srgb, var(--mh-primary) 35%, #334155);
  color: #e2e8f0;
}
[data-theme='dark'] .msg-hub-schedule-menu {
  background: #0f172a;
  border-color: #334155;
}
[data-theme='dark'] .msg-hub-schedule-menu button {
  color: #e2e8f0;
}
[data-theme='dark'] .msg-hub-schedule-menu button:hover {
  background: #1e293b;
}
[data-theme='dark'] .msg-hub-compose-actions .btn-ghost {
  background: #1e293b;
  color: #e2e8f0;
  border-color: #334155;
}
[data-theme='dark'] .msg-hub-error {
  background: #450a0a;
  color: #fecaca;
}
[data-theme='dark'] .chats-view {
  color: #e2e8f0;
}

.msg-hub-sms-timeline .msg-hub-bubble { max-width: min(36rem, 88%); align-self: flex-start; }
.msg-hub-sms-timeline .msg-hub-sms-outbound { align-self: flex-end; background: color-mix(in srgb, var(--mh-primary) 8%, var(--mh-surface, #fff)); }
.msg-hub-sms-timeline time { font-size: 11px; color: var(--mh-muted); }
.msg-hub-sms-reply { display: grid; flex-shrink: 0; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--mh-line); background: var(--mh-surface, #fff); }
.msg-hub-sms-route { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 12px; color: var(--mh-muted); }
.msg-hub-sms-reply p { margin: 0; font-size: 13px; color: var(--mh-muted); }
.msg-hub-sms-reply-input { display: grid; gap: 4px; font-size: 13px; font-weight: 600; }
.msg-hub-sms-reply textarea { font: inherit; font-weight: 400; width: 100%; box-sizing: border-box; border: 1px solid var(--mh-line); border-radius: 8px; padding: 8px 10px; background: var(--mh-surface, #fff); color: inherit; resize: vertical; }
.msg-hub-sms-reply-actions { display: flex; justify-content: flex-end; }
</style>

<style>
.email-channel-filters{display:flex;flex-wrap:wrap;gap:8px;padding:8px 16px}.email-channel-filters button{font:inherit;border:1px solid #8ba69c;background:transparent;color:inherit;border-radius:7px;padding:6px 15px;cursor:pointer}.email-channel-filters button[aria-pressed=true]{background:#17654c;color:white}.email-hover-preview{position:fixed;z-index:3000;width:min(420px,90vw);max-height:340px;overflow:auto;background:var(--bg-card,#fff);color:var(--text-primary,#24352e);border:1px solid #8ba69c;border-radius:9px;padding:16px;box-shadow:0 8px 24px #0003}.email-hover-preview pre{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5}.msg-hub-snooze-btn{position:relative}.msg-hub-snooze-btn:hover::after,.msg-hub-snooze-btn:focus-visible::after{content:attr(data-tooltip);position:absolute;bottom:100%;right:0;white-space:nowrap;background:#203c30;color:white;padding:6px;border-radius:4px;z-index:10}
</style>

<style scoped>
.email-list-row .msg-hub-row-top{flex-wrap:wrap}.email-list-row .msg-hub-row-top strong{flex:1 0 100%;max-width:100%}.email-list-row .msg-hub-time{font-size:10px}

.msg-hub-reading-controls, .msg-hub-panel-controls, .msg-hub-message-navigation {
  display: flex; align-items: center; flex-wrap: wrap; gap: 8px;
}
.msg-hub-reading-controls { flex-shrink: 0; }
.msg-hub-reading-controls .btn { padding: 6px 10px; font-size: 13px; }
.msg-hub-message-navigation { margin-left: auto; }
.msg-hub-message-navigation [role="status"] { font-size: 13px; color: var(--mh-muted); }
.msg-hub.folders-collapsed .msg-hub-rail,
.msg-hub .reader-layout.list-collapsed .msg-hub-list-col,
.msg-hub .reader-layout.context-collapsed .msg-hub-context { display: none; }
.msg-hub .msg-hub-grid.reader-layout.context-collapsed { grid-template-columns: minmax(240px, 320px) minmax(0, 1fr); }
.msg-hub .msg-hub-grid.reader-layout.list-collapsed { grid-template-columns: minmax(0, 1fr) minmax(200px, 260px); }
.msg-hub .msg-hub-grid.reader-layout.list-collapsed.context-collapsed,
.msg-hub.person-focus.chat-like .msg-hub-grid.reader-layout.context-collapsed { grid-template-columns: minmax(0, 1fr); }
.msg-hub.reader-fullscreen {
  position: fixed; inset: 0; z-index: 2100; width: 100%; height: 100dvh;
  max-height: none; padding: 12px; box-sizing: border-box; background: var(--mh-surface);
}
.reader-fullscreen > .msg-hub-group-filters,
.reader-fullscreen > .msg-hub-head,
.reader-fullscreen > .email-channel-filters,
.reader-fullscreen > .msg-hub-group-help,
.reader-fullscreen .msg-hub-rail,
.reader-fullscreen .msg-hub-rail-backdrop,
.reader-fullscreen:not(.list-fullscreen) .msg-hub-list-col,
.reader-fullscreen .msg-hub-context { display: none !important; }
.msg-hub.reader-fullscreen .msg-hub-grid { grid-template-columns: minmax(0, 1fr) !important; }
.msg-hub.reader-fullscreen .msg-hub-thread-col { display: flex; }
.msg-hub.list-fullscreen .msg-hub-list-col { display: flex !important; }
.msg-hub.list-fullscreen .msg-hub-thread-col { display: none !important; }
.msg-hub.list-fullscreen .msg-hub-row.compact-inbox-row {
  display: grid; grid-template-columns: 20px minmax(0, 1fr); min-height: 40px;
  align-items: center; gap: 8px; padding: 5px 12px;
}
.msg-hub.list-fullscreen .compact-inbox-row .msg-hub-select-message { margin: 0; }
.msg-hub-compact-fields {
  grid-column: 2; display: grid; grid-template-columns: minmax(100px, .9fr) minmax(120px, 1.2fr) minmax(115px, 1.3fr) max-content 9rem;
  align-items: center; gap: 10px; min-width: 0; font-size: .83rem;
}
.msg-hub-compact-sender, .msg-hub-compact-subject, .msg-hub-compact-preview {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.msg-hub-compact-preview, .msg-hub-compact-fields time { color: var(--mh-muted); }
.msg-hub-compact-fields time { text-align: right; font-size: .75rem; }
.msg-hub-compact-status { display: flex; align-items: center; gap: 4px; }
@media (max-width: 920px) {
  .msg-hub-compact-fields { grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr) max-content 7rem; }
  .msg-hub-compact-preview { display: none; }
}
@media (max-width: 540px) {
  .msg-hub-compact-fields { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto; }
  .msg-hub-compact-fields time, .msg-hub-compact-status .msg-hub-claim-pill { display: none; }
}
.msg-hub-bulk-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px; border-bottom: 1px solid var(--conversa-border); }
.msg-hub-claim-pill { font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--mh-muted); }
.msg-hub-select-message { flex-shrink: 0; width: 18px; height: 18px; cursor: pointer; }
@media (min-width: 801px) {
  .msg-hub .reader-layout:not(.context-collapsed) .msg-hub-context { display: flex; }
  .msg-hub .reader-layout:not(.context-collapsed):not(.list-collapsed) { grid-template-columns: minmax(200px, 280px) minmax(0, 1fr) minmax(180px, 240px); }
}
@media (max-width: 800px) {
  .msg-hub-panel-controls { display: none; }
  .msg-hub .msg-hub-grid.reader-layout { grid-template-columns: minmax(0, 1fr) !important; }
  .msg-hub.reader-fullscreen { padding: 8px; }
}
</style>
