<template>
  <aside class="side-panel" role="dialog" aria-label="Task details">
    <header class="side-panel__head">
      <div class="side-panel__tabs">
        <button type="button" :class="{ active: tab === 'details' }" @click="tab = 'details'">Details</button>
        <button type="button" :class="{ active: tab === 'subtasks' }" @click="tab = 'subtasks'">
          Subtasks <span v-if="localSubtasks.length">({{ localSubtasks.length }})</span>
        </button>
        <button type="button" :class="{ active: tab === 'activity' }" @click="tab = 'activity'">Activity</button>
      </div>
      <button type="button" class="btn-close" @click="$emit('close')">Close</button>
    </header>

    <div v-if="loading" class="side-panel__state">Loading…</div>
    <div v-else class="side-panel__body">
      <template v-if="tab === 'details'">
        <h2 class="side-panel__title">{{ draft.title }}</h2>
        <div class="chips">
          <span v-if="draft.due_date" class="chip">{{ formatDate(draft.due_date) }}</span>
          <span class="chip chip--priority" :class="`prio-${draft.urgency || 'medium'}`">
            {{ (draft.urgency || 'medium') }}
          </span>
          <span v-if="Number(draft.is_private)" class="chip chip--private">Private</span>
          <template v-if="!isActionItem">
            <span v-for="c in displayDraftCategories" :key="c" class="chip chip--category">
              {{ taskCategoryLabel(c) }}
            </span>
          </template>
          <span v-if="schoolTag" class="chip chip--school">{{ schoolTag }}</span>
        </div>

        <section v-if="!isActionItem" class="client-action-banner">
          <button type="button" class="btn btn-secondary btn-sm" @click="showReport=!showReport">⚑ Report a weird task</button>
          <form v-if="showReport" @submit.prevent="submitTaskReport">
            <p>This sends Technology the task ID, assignee, creation time and available source details. Tell us why the task seems incorrect or should already be resolved.</p>
            <label>What seems wrong?<textarea v-model="reportQuestion" class="form-control" minlength="5" maxlength="8000" required /></label>
            <button type="submit" class="btn btn-primary btn-sm" :disabled="reporting||!!reportTicket">{{reporting?'Submitting…':'Create Technology ticket'}}</button>
          </form>
          <p v-if="reportTicket" role="status">Technology ticket #{{reportTicket}} is open. The task itself has not been changed.</p>
          <p v-if="reportError" role="alert">{{reportError}}</p>
        </section>
        <TaskClaimButton :task="item" @claimed="onTaskClaimed" />
        <section v-if="followUpClientLocation" class="client-action-banner">
          <p>Follow up with this client using the note and due date on this task.</p>
          <router-link class="btn btn-primary btn-sm" :to="followUpClientLocation">Open client profile</router-link>
        </section>
        <section v-if="item.source_ref_type === 'treatment_plan_achievement'" class="client-action-banner">
          <p>Update the achieved goal or objective. This task closes after the updated plan has the required signatures.</p>
          <router-link class="btn btn-primary" :to="{path:'/note-aid',query:{agencyId:parseTaskMetadata(item).agencyId,clientId:parseTaskMetadata(item).clientId,planId:parseTaskMetadata(item).treatmentPlanId,launchIntent:'update_treatment_plan',revision:'1'}}">Review and update treatment plan</router-link>
        </section>
        <section v-if="item.source_ref_type === 'intake_section_amendment'" class="client-action-banner">
          <router-link class="btn btn-primary" :to="{path:`${route.params.organizationSlug ? '/'+route.params.organizationSlug : ''}/admin/clients/${parseTaskMetadata(item).clientId}`,query:{tab:'intake-note',intakeDraftId:parseTaskMetadata(item).intakeDraftId}}">Review intake amendment</router-link>
        </section>
        <PaperPacketTaskAction :key="item.source_ref_id" v-if="item.source_ref_type === 'paper_packet_processing'" :draft-id="item.source_ref_id" :metadata="parseTaskMetadata(item)" :client-record-url="parseTaskMetadata(item).clientId ? `${route.params.organizationSlug ? '/' + route.params.organizationSlug : ''}/admin/clients/${parseTaskMetadata(item).clientId}?tab=records` : ''" />
        <section v-if="item.document_action_type === 'countersignature'" class="client-action-banner">
          <p>Review the employee’s signed document and add your agency signature. This task closes automatically after countersigning.</p>
          <router-link class="btn btn-primary" :to="{path:`${route.params.organizationSlug ? '/' + route.params.organizationSlug : ''}/tasks/documents/${item.reference_id}/sign`,query:{returnTo:route.fullPath}}">Review &amp; countersign</router-link>
        </section>
        <section v-if="item.source_ref_type === 'assistant_proposal'" class="client-action-banner"><p>Review the assistant's source-linked recommendation before recording a human decision. The source record remains authoritative.</p><router-link class="btn btn-primary" :to="{path:'/assistant-reviews',query:{agencyId:props.agencyId || item.assigned_to_agency_id,ref:item.source_ref_id}}">Review assistant recommendation</router-link></section>
        <section v-if="item.source_ref_type === 'provider_update'" class="client-action-banner">
          <p>Complete and submit your Provider Update from its overview. This task updates automatically after submission.</p>
          <a v-if="providerUpdateLink" :href="providerUpdateLink" class="btn btn-primary">Open my Provider Update →</a>
        </section>
        <section v-if="item.source_ref_type === 'billing_claim_followup'" class="client-action-banner">
          <p>The daily billing worker found an issue. Review the current claim and its documentation, then submit once all required checks pass.</p>
          <router-link :to="{ path: `${route.params.organizationSlug ? '/' + route.params.organizationSlug : ''}/admin/medical-billing`, query: { agencyId: item.assigned_to_agency_id, claimId: parseTaskMetadata(item).claimId } }">Review held claim</router-link>
        </section>
        <section v-if="item.source_ref_type === 'insurance_verification'" class="client-action-banner">
          <p>Claim this task, verify the member identity and coverage, then update the secure insurance record. Keep claims on hold until the verification is documented.</p>
          <router-link :to="{ path: `${route.params.organizationSlug ? '/' + route.params.organizationSlug : ''}/admin/medical-billing`, query: { billingSection: 'insurance', agencyId: item.assigned_to_agency_id, clientId: parseTaskMetadata(item).clientId } }">Open insurance verification</router-link>
          <a href="https://colorado-hcp-portal.coxix.gainwelltechnologies.com/hcp/provider/Home/tabid/135/Default.aspx" target="_blank" rel="noopener noreferrer">Colorado Medicaid provider portal</a>
        </section>
        <section v-if="exchangeSetup" class="client-action-banner">
          <p>Complete this client's record from the EHR. Paste patient info, the intake, and the latest treatment plan here, or review records the provider already supplied.</p>
          <button type="button" class="btn btn-primary btn-sm" @click="showExchangeImport = true">Import patient info, intake and treatment plan</button>
          <router-link :to="{ path: `${route.params.organizationSlug ? '/' + route.params.organizationSlug : ''}/admin/clients`, query: { clientId: exchangeSetup.clientId } }">Review client record</router-link>
          <p v-if="exchangeEhrReference">EHR reference: {{ exchangeEhrReference }}</p>
          <p v-if="exchangeRecordsImported">Records saved. Review the imported information, then mark this task done.</p>
          <button type="button" class="btn btn-secondary btn-sm" :disabled="item.status === 'completed'" @click="emit('complete', item)">Mark task done</button>
        </section>
        <div v-if="clientLifecycleAction" class="client-action-banner">
          <p>
            This is a client action item — complete it the same way you would from Clients.
          </p>
          <button type="button" class="btn btn-primary btn-sm" @click="$emit('open-client-action', item)">
            {{ clientLifecycleAction.buttonLabel }}
          </button>
        </div>

        <div class="detail-fields">
          <div class="detail-fields__pair">
            <label class="field field--inline">
              <span>Status</span>
              <select v-model="draft.status" class="form-control" :disabled="item.source_ref_type === 'provider_update' || item.document_action_type === 'countersignature'" @change="saveStatus">
                <option value="pending">Open</option>
                <option value="in_progress">In Progress</option>
                <option value="waiting">Waiting</option>
                <option value="completed">Completed</option>
              </select>
            </label>

            <div v-if="!isActionItem" class="field field--inline field--category">
              <span>Category</span>
              <div class="category-picker">
                <button type="button" class="form-control category-picker__btn" @click="categoryMenuOpen = !categoryMenuOpen">
                  {{ formatTaskCategoriesShort(categoryDraftTask, 2) }}
                </button>
                <div v-if="categoryMenuOpen" class="category-picker__menu">
                  <label
                    v-for="c in taskCategories"
                    :key="c.value"
                    class="category-picker__option"
                    :class="{ on: draftCategories.includes(c.value) }"
                  >
                    <input
                      type="checkbox"
                      :checked="draftCategories.includes(c.value)"
                      @change="toggleDraftCategory(c.value)"
                    />
                    {{ c.label }}
                  </label>
                </div>
              </div>
            </div>
          </div>

          <div v-if="draft.status === 'waiting'" class="waiting-notice">
            <span class="waiting-notice__icon">⏳</span>
            <div class="waiting-notice__body">
              <strong>This task is waiting</strong>
              <p v-if="blockers.length">
                It will become active when the following task{{ blockers.length > 1 ? 's are' : ' is' }} completed:
              </p>
              <ul v-if="blockers.length" class="blockers-list">
                <li v-for="b in blockers" :key="b.id" :class="{ 'blocker--done': b.status === 'completed' || b.status === 'overridden' }">
                  <span class="blocker-status">{{ b.status === 'completed' || b.status === 'overridden' ? '✓' : '○' }}</span>
                  {{ b.title }}
                </li>
              </ul>
              <p v-else class="muted">No blockers set — you can edit or complete this task at any time.</p>
            </div>
          </div>

          <label class="field field--inline">
            <span>Title</span>
            <input v-model="draft.title" class="form-control" @change="saveCore" />
          </label>

          <div class="detail-fields__pair">
            <label class="field field--inline">
              <span>Assigned to</span>
              <select
                v-model="assigneeUserId"
                class="form-control"
                :disabled="isActionItem"
                @change="saveAssignee"
              >
                <option value="">Unassigned</option>
                <option v-for="u in assigneeOptions" :key="u.id" :value="String(u.id)">
                  {{ u.first_name }} {{ u.last_name }}
                </option>
              </select>
            </label>

            <label v-if="!isActionItem" class="field field--inline">
              <span>Type</span>
              <select v-model="draft.work_type_id" class="form-control" @change="saveCore">
                <option value="">{{ draft.task_type || 'General' }}</option>
                <option v-for="t in typeDefs" :key="t.id" :value="String(t.id)">{{ t.label }}</option>
              </select>
            </label>
          </div>

          <span v-if="!assigneeOptions.length" class="hint field-hint">No teammates loaded for this tenant</span>
          <span v-if="assigneeError" class="error field-hint">{{ assigneeError }}</span>
        </div>

        <label v-if="showCollaborators" class="field field--stack">
          <span>Collaborators</span>
          <p class="hint collaborator-hint">
            Optional — must be {{ collaboratorScopeLabel }} members (not the assignee).
          </p>
          <div class="assignee-chips">
            <label
              v-for="u in collaboratorOptions"
              :key="`col-${u.id}`"
              class="assignee-chip"
              :class="{ on: collaboratorIds.includes(String(u.id)) }"
            >
              <input
                type="checkbox"
                :value="String(u.id)"
                :checked="collaboratorIds.includes(String(u.id))"
                @change="toggleCollaborator(u.id, $event)"
              />
              {{ u.first_name }} {{ u.last_name }}
            </label>
            <span v-if="!collaboratorOptions.length" class="hint">No eligible collaborators</span>
          </div>
          <span v-if="collaboratorError" class="error">{{ collaboratorError }}</span>
        </label>

        <div v-if="needsPhiConfirm && !phiRevealed" class="phi-confirm">
          <p>
            This task contains protected health information. Confirm you are authorized to view it
            for this task.
          </p>
          <button type="button" class="btn btn-primary" :disabled="revealingPhi" @click="confirmPhiView">
            {{ revealingPhi ? 'Opening…' : 'I confirm — show client details' }}
          </button>
          <span v-if="phiError" class="error">{{ phiError }}</span>
        </div>
        <label v-else class="field field--stack">
          <span>Description / Notes</span>
          <textarea
            v-model="draft.description"
            class="form-control"
            :rows="needsPhiConfirm ? 16 : 3"
            @change="saveCore"
          />
        </label>

        <section v-if="isScreeningTask && (!needsPhiConfirm || phiRevealed)" aria-label="H0002 task actions">
          <p>H0002 screening is performed only for Medicaid clients. Opening verifies the assignment, source and current coverage.</p>
          <button type="button" class="btn btn-primary" :disabled="screeningOpening" @click="openScreeningTask">{{ screeningOpening ? 'Opening screening…' : 'Open H0002 review' }}</button>
          <p v-if="screeningError" role="alert" class="error">{{ screeningError }}</p>
          <details v-if="item.status !== 'completed'"><summary>Cannot perform this screening?</summary>
            <p>Close an ineligible or incomplete task without a clinical signature or billing. The source and saved work stay on file.</p>
            <label>Reason<select v-model="screeningCloseReason"><option value="">Choose a reason</option><option value="medicaid_not_confirmed">Medicaid coverage is not confirmed</option><option value="roi_only">The source is only a Release of Information</option><option value="incomplete_source">The source screening answers are incomplete</option></select></label>
            <button type="button" :disabled="!screeningCloseReason || screeningOpening" @click="closeScreeningTask">Close task without screening</button>
          </details>
        </section>
        <H0002ScreeningReview v-if="showScreeningReview" :key="item.id" :session-id="screeningSessionId" :agency-id="Number(item.assigned_to_agency_id || agencyId)" @close="showScreeningReview = false" @saved="onScreeningSaved" @forwarded="$emit('changed')" @signed="showScreeningReview = false; $emit('changed')" />

        <div class="assoc-box">
          <TaskListProjectFields
            v-model:task-list-id="draft.task_list_id"
            v-model:project-id="draft.project_id"
            :lists="lists"
            :projects="projects"
            :agency-id="agencyId"
            @list-created="onInlineListCreated"
            @update:task-list-id="onAssocChange"
            @update:project-id="onAssocChange"
          />
          <p v-if="assocError" class="error">{{ assocError }}</p>
          <div v-if="draft.project_id" class="assoc-actions">
            <button type="button" class="linkish" @click="$emit('view-project', Number(draft.project_id))">
              View Project
            </button>
            <button type="button" class="linkish" @click="$emit('open-project', Number(draft.project_id))">
              Open Project Workspace
            </button>
          </div>
        </div>

        <label class="private-toggle">
          <input v-model="draft.is_private" type="checkbox" true-value="1" false-value="0" @change="saveCore" />
          Private — only you can see this (hidden from lists, projects, and team)
        </label>

        <section class="block">
          <header class="block__head">
            <strong>Attachments</strong>
            <label class="linkish">
              + Add
              <input type="file" hidden @change="uploadFile" />
            </label>
          </header>
          <ul class="simple-list">
            <li v-for="a in attachments" :key="a.id" class="attach-row">
              <a
                v-if="attachmentUrl(a)"
                :href="attachmentUrl(a)"
                target="_blank"
                rel="noopener"
                class="attach-link"
              >{{ a.filename || 'Attachment' }}</a>
              <span v-else>{{ a.filename || 'Attachment' }}</span>
              <button type="button" class="btn-x" title="Remove" @click="removeAttachment(a)">×</button>
            </li>
            <li v-if="!attachments.length" class="muted">No attachments</li>
          </ul>
        </section>

        <section class="block">
          <header class="block__head">
            <strong>Links</strong>
            <button v-if="item?.metadata?.kind === 'day_cancellation_notice'" type="button" class="btn btn-secondary btn-sm" @click="reviewingCancellationEmails = true">Review cancellation emails</button>
            <DayCancellationDialog v-if="reviewingCancellationEmails && item?.metadata?.kind === 'day_cancellation_notice'" :provider-id="Number(item.metadata.providerId)" :agency-id="Number(item.metadata.agencyId)" :date="item.metadata.date" :deferred-token="item.metadata.cancellationToken" @close="reviewingCancellationEmails = false" />
            <router-link v-if="item?.metadata?.kind==='provider_availability' && Number(item.metadata.providerId)>0" :to="{path:`/admin/users/${Number(item.metadata.providerId)}`,query:{agencyId:Number(item.metadata.agencyId),section:'public-profile'}}">Review availability →</router-link>
          </header>
          <div class="link-add">
            <input v-model="newLinkUrl" class="form-control" placeholder="https://…" />
            <button type="button" class="btn btn-secondary btn-sm" :disabled="!newLinkUrl.trim()" @click="addLink">
              Add
            </button>
          </div>
          <ul class="simple-list">
            <li v-for="l in links" :key="l.id">
              <a :href="l.url" target="_blank" rel="noopener">{{ l.label || l.url }}</a>
              <button v-if="item.source_ref_type !== 'provider_update' || l.label !== 'Open my Provider Update'" type="button" class="btn-x" @click="removeLink(l)">×</button>
            </li>
            <li v-if="!links.length" class="muted">No links</li>
          </ul>
        </section>

        <section class="block">
          <header class="block__head"><strong>Comments</strong></header>
          <ul class="simple-list comments">
            <li v-for="c in comments" :key="c.id">
              <strong>{{ commentAuthor(c) }}</strong>
              <span class="muted"> · {{ formatDate(c.created_at) }}</span>
              <div class="comment-body" v-html="renderMentions(c.body)" />
            </li>
            <li v-if="!comments.length" class="muted">No comments yet</li>
          </ul>
          <div class="comment-compose">
            <textarea
              v-model="newComment"
              class="form-control"
              rows="2"
              placeholder="Add a note… use @ to mention"
              @input="onCommentInput"
              @keydown.enter.meta.prevent="postComment"
            />
            <ul v-if="mentionSuggestions.length" class="mention-menu">
              <li
                v-for="u in mentionSuggestions"
                :key="u.id"
                @mousedown.prevent="insertMention(u)"
              >
                {{ u.first_name }} {{ u.last_name }}
              </li>
            </ul>
            <div class="link-add">
              <button type="button" class="btn btn-secondary btn-sm" :disabled="!newComment.trim() || postingComment" @click="postComment">
                {{ postingComment ? '…' : 'Post' }}
              </button>
            </div>
            <p v-if="commentError" class="error">{{ commentError }}</p>
          </div>
        </section>

        <footer class="meta-foot">
          <span class="meta-foot__autosave">
            <svg viewBox="0 0 16 16"><path d="M13 2H3a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V3a1 1 0 0 0-1-1z" stroke="currentColor" stroke-width="1.2" fill="none"/><path d="M5 8l2 2 4-4" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
            Changes saved automatically
          </span>
          <div class="meta-foot__dates">
            <span v-if="draft.created_at">Created {{ formatDate(draft.created_at) }}</span>
            <span v-if="draft.updated_at">Updated {{ formatDate(draft.updated_at) }}</span>
          </div>
        </footer>

        <div class="side-panel__actions">
          <button type="button" class="btn-pin" @click="pinToDock">
            <svg viewBox="0 0 24 24"><path d="M12 17v5M8 13h8l-1-7H9l-1 7z" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M9 6h6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
            Keep open in footer
          </button>
        </div>
      </template>

      <template v-else-if="tab === 'subtasks'">
        <p class="subtask-disclaimer">
          Subtasks stay on this task only — they do not appear in your task list or timeline.
          Use them as a private checklist to finish this item. They are not assignable.
        </p>
        <ul class="simple-list subtask-list">
          <li v-for="(s, i) in localSubtasks" :key="i">
            <label class="subtask-row">
              <input type="checkbox" :checked="!!s.done" @change="toggleSubtask(i)" />
              <span :class="{ done: s.done }">{{ s.title }}</span>
            </label>
            <button type="button" class="btn-x" @click="removeSubtask(i)">×</button>
          </li>
          <li v-if="!localSubtasks.length" class="muted">No subtasks yet</li>
        </ul>
        <div class="link-add">
          <input v-model="newSubtask" class="form-control" placeholder="Add a subtask…" @keydown.enter.prevent="addSubtask" />
          <button type="button" class="btn btn-secondary btn-sm" :disabled="!newSubtask.trim()" @click="addSubtask">
            Add
          </button>
        </div>
      </template>

      <template v-else>
        <ul class="simple-list">
          <li v-for="row in activityFeed" :key="row.key">
            <strong>{{ row.label }}</strong>
            <span class="muted"> · {{ formatDate(row.at) }}</span>
            <div v-if="row.detail">{{ row.detail }}</div>
          </li>
          <li v-if="!activityFeed.length" class="muted">No activity yet</li>
        </ul>
      </template>
    </div>
    <ClientEhrBringUpToDatePanel v-if="exchangeSetup" :open="showExchangeImport" :client-id="exchangeSetup.clientId" :agency-id="exchangeSetup.agencyId" creation-flow @close="showExchangeImport = false" @imported="onExchangeRecordsImported" />
  </aside>
</template>

<script setup>
import PaperPacketTaskAction from './PaperPacketTaskAction.vue';
import DayCancellationDialog from '../schedule/DayCancellationDialog.vue';
const reviewingCancellationEmails = ref(false);
import H0002ScreeningReview from '../clinical/H0002ScreeningReview.vue';

import { computed, reactive, ref, watch } from 'vue';
import api from '../../services/api';
import { useRoute } from 'vue-router';
import { clientFollowUpLocation } from '../../utils/clientFollowUpTask.js';
import TaskClaimButton from './TaskClaimButton.vue';
import ClientEhrBringUpToDatePanel from '../admin/clientChart/ClientEhrBringUpToDatePanel.vue';
import { formatDate } from '../../utils/formatDate';
import { TASK_CATEGORIES, formatTaskCategoriesShort, getTaskCategories, normalizeTaskCategories, taskCategoryLabel } from '../../utils/taskCategories';
import { taskSchoolTag } from '../../utils/taskSchoolTag.js';
import { toUploadsUrl } from '../../utils/uploadsUrl';
import TaskListProjectFields from './TaskListProjectFields.vue';
import { useActiveTaskDockStore } from '../../store/activeTaskDock';

const props = defineProps({
  item: { type: Object, required: true },
  agencyId: { type: Number, default: null },
  typeDefs: { type: Array, default: () => [] },
  lists: { type: Array, default: () => [] },
  projects: { type: Array, default: () => [] },
  agencyUsers: { type: Array, default: () => [] }
});

const emit = defineEmits(['close', 'complete', 'incomplete', 'changed', 'view-project', 'open-project', 'list-created', 'open-client-action']);

const activeTaskDock = useActiveTaskDockStore();
const taskCategories = TASK_CATEGORIES;
const schoolTag = computed(() => taskSchoolTag(props.item));

function pinToDock() {
  const projectMatch = props.projects.find((p) => Number(p.id) === Number(draft.project_id));
  const listMatch = props.lists.find((l) => Number(l.id) === Number(draft.task_list_id));
  activeTaskDock.pinTask({
    ...draft,
    id: props.item?.id,
    project_name: projectMatch?.name || props.item?.project_name || null,
    task_list_name: listMatch?.name || props.item?.task_list_name || null
  });
  emit('close');
}

const showReport=ref(false),reportQuestion=ref(''),reportError=ref(''),reportTicket=ref(null),reporting=ref(false);
watch(()=>props.item.id,()=>{showReport.value=false;reportQuestion.value='';reportError.value='';reportTicket.value=null;});
async function submitTaskReport(){
 if(reporting.value)return;reporting.value=true;reportError.value='';
 try{const {data}=await api.post(`/tasks/${props.item.id}/report`,{question:reportQuestion.value,agencyId:props.agencyId});reportTicket.value=data.ticketId;}
 catch(e){reportError.value=e.response?.data?.error?.message||'Unable to submit. Please try again.';}
 finally{reporting.value=false;}
}
const tab = ref('details');
const loading = ref(false);
const phiRevealed = ref(false);
const showScreeningReview = ref(false),screeningOpening=ref(false),screeningError=ref(''),screeningCloseReason=ref(''),screeningSessionId=ref(null);
const isScreeningTask=computed(()=>props.item.source_ref_type==='school_intake_review' || [true,1,'true','1'].includes(parseTaskMetadata(props.item).screeningWorkflow));
watch(() => props.item.id, () => { showScreeningReview.value=false;screeningOpening.value=false;screeningError.value='';screeningCloseReason.value='';screeningSessionId.value=null; });
function onScreeningSaved(result) {emit('changed');if(result?.disposition)emit('close');}
async function openScreeningTask() {
  const taskId=props.item.id;
  screeningOpening.value=true;screeningError.value='';
  try {
    const existing=Number(parseTaskMetadata(props.item).clinicalSessionId);
    const sessionId=existing || Number((await api.post(`/medical-billing/screening-tasks/${taskId}/open`,{},{skipGlobalLoading:true})).data?.sessionId);
    if(props.item.id!==taskId) return;
    if(!sessionId) throw new Error('The server did not confirm a screening review. Retry opening this task.');
    screeningSessionId.value=sessionId;showScreeningReview.value=true;
    if(!existing) emit('changed');
  } catch(error) {if(props.item.id===taskId)screeningError.value=error.response?.data?.error?.message || error.message || 'The screening could not be opened. Retry this task.';}
  finally {if(props.item.id===taskId)screeningOpening.value=false;}
}
async function closeScreeningTask() {
  if(!screeningCloseReason.value || screeningOpening.value) return;
  const taskId=props.item.id;screeningOpening.value=true;screeningError.value='';
  try {
    await api.post(`/medical-billing/screening-tasks/${taskId}/close`,{reason:screeningCloseReason.value},{skipGlobalLoading:true});
    if(props.item.id!==taskId) return;
    emit('changed');emit('close');
  } catch(error) {if(props.item.id===taskId)screeningError.value=error.response?.data?.error?.message || 'The task could not be closed. Refresh its source and retry.';}
  finally {if(props.item.id===taskId)screeningOpening.value=false;}
}

const revealingPhi = ref(false);
const phiError = ref('');
const needsPhiConfirm = computed(() =>
  !!props.item?.has_encrypted_description
  || Number(props.item?.metadata?.requiresPhiConfirm) === 1
  || String(props.item?.source_ref_type || '') === 'school_intake_review'
);
const attachments = ref([]);
const comments = ref([]);
const links = ref([]);
const providerUpdateLink = computed(() => links.value.find(link => link.label === 'Open my Provider Update')?.url || '');
const assigneeUserId = ref('');
const collaboratorIds = ref([]);
const memberPool = ref([]);
const localSubtasks = ref([]);
const newLinkUrl = ref('');
const newComment = ref('');
const newSubtask = ref('');
const mentionSuggestions = ref([]);
const commentError = ref('');
const assigneeError = ref('');
const collaboratorError = ref('');
const assocError = ref('');
const postingComment = ref(false);
const blockers = ref([]);
const categoryMenuOpen = ref(false);
const draftCategories = ref(['general']);

const isActionItem = computed(() => !!props.item?._isActionItem);

function parseTaskMetadata(item) {
  let meta = item?.metadata;
  if (typeof meta === 'string') {
    try { meta = JSON.parse(meta); } catch { meta = {}; }
  }
  return meta && typeof meta === 'object' ? meta : {};
}

const route = useRoute();
const followUpClientLocation = computed(() => clientFollowUpLocation(props.item, route.params.organizationSlug));
const showExchangeImport = ref(false);
const exchangeRecordsImported = ref(false);
const exchangeEhrReference = ref('');
const exchangeSetup = computed(() => {
  const meta = parseTaskMetadata(props.item);
  return meta.source === 'client_exchange_setup' && meta.clientId && meta.agencyId ? meta : null;
});
function onTaskClaimed(task) {
  assigneeUserId.value = String(task.assigned_to_user_id || '');
  if (exchangeSetup.value) showExchangeImport.value = true;
  emit('changed');
}
function onExchangeRecordsImported() { exchangeRecordsImported.value = true; showExchangeImport.value = false; emit('changed'); }
watch(() => props.item.id, async () => {
  exchangeEhrReference.value = '';
  exchangeRecordsImported.value = false;
  showExchangeImport.value = !!props.item._justClaimed && !!exchangeSetup.value;
  const meta = exchangeSetup.value;
  if (meta) {
    const id = props.item.id;
    try {
      const { data } = await api.get(`/clients/${meta.clientId}`, { skipGlobalLoading: true });
      const prefs = typeof data.intake_preferences_json === 'string' ? JSON.parse(data.intake_preferences_json) : data.intake_preferences_json;
      if (props.item.id === id) exchangeEhrReference.value = prefs?.exchangeReferral?.ehrReference || '';
    } catch { /* The chart link remains available for authorized staff. */ }
  }
}, { immediate: true });

const clientLifecycleAction = computed(() => {
  const meta = parseTaskMetadata(props.item);
  const clientId = Number(meta.clientId || meta.client_id || 0);
  if (!clientId) return null;
  const source = String(meta.source || '');
  const actionKey = String(meta.actionKey || '').trim();
  const title = String(props.item?.title || '');
  const isLifecycle = source === 'client_assignment'
    || source === 'client_lifecycle'
    || !!actionKey
    || /^New client on your caseload/i.test(title)
    || /^Fall confirmation/i.test(title)
    || /^Assign day/i.test(title);
  if (!isLifecycle) return null;
  const key = actionKey || 'provider_intake';
  const labels = {
    provider_intake: 'Open new-client steps',
    fall_confirmation: 'Open fall confirmation',
    assign_day: 'Assign day',
    confirm_services_started: 'Mark Being Seen',
    spring_update: 'Open spring update'
  };
  return { actionKey: key, buttonLabel: labels[key] || 'Open client action' };
});

const showCollaborators = computed(() => !!(draft.task_list_id || draft.project_id));

const collaboratorScopeLabel = computed(() => {
  if (draft.task_list_id && draft.project_id) return 'shared list and project';
  if (draft.task_list_id) return 'shared list';
  return 'project';
});

const displayDraftCategories = computed(() =>
  draftCategories.value.filter((c) => c && c !== 'general')
);

const categoryDraftTask = computed(() => ({
  categories: draftCategories.value,
  category: draftCategories.value[0] || 'general'
}));

const assigneeOptions = computed(() => {
  const scoped = showCollaborators.value;
  const base = scoped ? memberPool.value : props.agencyUsers;
  const id = assigneeUserId.value;
  if (id && !base.some((u) => String(u.id) === String(id))) {
    const extra = props.agencyUsers.find((u) => String(u.id) === String(id));
    if (extra) return [extra, ...base];
  }
  return base;
});

const collaboratorOptions = computed(() => {
  const assignee = assigneeUserId.value;
  return (memberPool.value || []).filter((u) => !assignee || String(u.id) !== String(assignee));
});

const draft = reactive({
  title: '',
  description: '',
  urgency: 'medium',
  due_date: null,
  task_list_id: null,
  project_id: null,
  is_private: 0,
  work_type_id: '',
  task_type: '',
  status: 'pending',
  created_at: null,
  updated_at: null
});

const activityFeed = computed(() => {
  const rows = [];
  for (const c of comments.value) {
    rows.push({
      key: `c-${c.id}`,
      label: `${commentAuthor(c)} commented`,
      detail: c.body,
      at: c.created_at
    });
  }
  for (const a of attachments.value) {
    rows.push({
      key: `a-${a.id}`,
      label: 'Attachment added',
      detail: a.filename,
      at: a.created_at || a.uploaded_at || draft.updated_at
    });
  }
  for (const l of links.value) {
    rows.push({
      key: `l-${l.id}`,
      label: 'Link added',
      detail: l.label || l.url,
      at: l.created_at || draft.updated_at
    });
  }
  rows.sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
  return rows;
});

function syncDraft() {
  const t = props.item || {};
  draft.title = t.title || '';
  draft.description = t.description || t.notes || '';
  draft.urgency = t.urgency || 'medium';
  draft.due_date = t.due_date || null;
  draft.task_list_id = t.task_list_id ?? null;
  draft.project_id = t.project_id ?? null;
  draft.is_private = Number(t.is_private) ? 1 : 0;
  draft.work_type_id = t.work_type_id != null ? String(t.work_type_id) : '';
  draft.task_type = t.task_type || '';
  draftCategories.value = getTaskCategories(t);
  categoryMenuOpen.value = false;
  draft.status = ['completed', 'in_progress', 'waiting', 'pending'].includes(t.status) ? t.status : 'pending';
  draft.created_at = t.created_at || null;
  draft.updated_at = t.updated_at || null;
  const meta = t.metadata && typeof t.metadata === 'object' ? t.metadata : {};
  localSubtasks.value = Array.isArray(meta.subtasks)
    ? meta.subtasks.map((s) => (typeof s === 'string' ? { title: s, done: false } : { title: s.title || '', done: !!s.done }))
    : [];
  if (t.assigned_to_user_id || t.assignee_user_id) {
    assigneeUserId.value = String(t.assigned_to_user_id || t.assignee_user_id);
  } else {
    assigneeUserId.value = '';
  }
}

function normalizeMember(u) {
  return {
    id: u.user_id ?? u.id,
    first_name: u.first_name,
    last_name: u.last_name
  };
}

async function loadMemberPool() {
  const listId = draft.task_list_id;
  const projectId = draft.project_id;
  if (!listId && !projectId) {
    memberPool.value = [];
    return;
  }
  const pools = [];
  try {
    if (listId) {
      const { data } = await api.get(`/task-lists/${listId}`, { skipGlobalLoading: true });
      const members = (data?.members || []).map(normalizeMember).filter((u) => u.id);
      pools.push(members);
    }
    if (projectId) {
      const { data } = await api.get(`/task-projects/${projectId}`, { skipGlobalLoading: true });
      const members = (data?.overview?.members || []).map(normalizeMember).filter((u) => u.id);
      pools.push(members);
    }
    if (pools.length === 2) {
      const ids = new Set(pools[1].map((u) => Number(u.id)));
      memberPool.value = pools[0].filter((u) => ids.has(Number(u.id)));
    } else {
      memberPool.value = pools[0] || [];
    }
  } catch {
    memberPool.value = [];
  }
}

async function reloadCollaborators() {
  if (!props.item?.id || isActionItem.value) {
    collaboratorIds.value = [];
    return;
  }
  try {
    const { data } = await api.get(`/me/tasks/${props.item.id}/collaborators`, { skipGlobalLoading: true });
    collaboratorIds.value = Array.isArray(data) ? data.map((c) => String(c.user_id)) : [];
  } catch {
    collaboratorIds.value = [];
  }
}

function attachmentUrl(a) {
  return toUploadsUrl(a?.url || a?.storage_path || a?.file_path || '');
}

function commentAuthor(c) {
  return c.author_name || [c.first_name, c.last_name].filter(Boolean).join(' ') || 'User';
}

function renderMentions(body) {
  const escaped = String(body || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return escaped.replace(/@\[([^\]]*)\]\((\d+)\)/g, '<span class="mention">@$1</span>');
}

async function loadBlockers() {
  if (!props.item?.id || isActionItem.value) { blockers.value = []; return; }
  try {
    const { data } = await api.get(`/me/tasks/${props.item.id}/dependencies`, { skipGlobalLoading: true });
    blockers.value = Array.isArray(data?.blockers) ? data.blockers : [];
  } catch {
    blockers.value = [];
  }
}

async function loadExtras() {
  if (!props.item?.id || isActionItem.value) {
    attachments.value = [];
    comments.value = [];
    links.value = [];
    blockers.value = [];
    return;
  }
  loading.value = true;
  try {
    const id = props.item.id;
    const [a, c, l] = await Promise.all([
      api.get(`/me/tasks/${id}/attachments`, { skipGlobalLoading: true }).catch(() => ({ data: [] })),
      api.get(`/me/tasks/${id}/comments`, { skipGlobalLoading: true }).catch(() => ({ data: [] })),
      api.get(`/me/tasks/${id}/links`, { skipGlobalLoading: true }).catch(() => ({ data: [] }))
    ]);
    attachments.value = Array.isArray(a.data) ? a.data : [];
    comments.value = Array.isArray(c.data) ? c.data : [];
    links.value = Array.isArray(l.data) ? l.data : [];
    await Promise.all([loadMemberPool(), reloadCollaborators(), loadBlockers()]);
  } finally {
    loading.value = false;
  }
}

async function toggleDraftCategory(value) {
  let next = [...draftCategories.value];
  const idx = next.indexOf(value);
  if (idx >= 0) next.splice(idx, 1);
  else next.push(value);
  draftCategories.value = normalizeTaskCategories(next);
  await saveCore();
}

async function saveCore() {
  assocError.value = '';
  try {
    if (isActionItem.value) {
      await api.put(`/task-action-items/${props.item.id}`, {
        title: draft.title,
        notes: draft.description,
        taskListId: draft.task_list_id || null,
        projectId: draft.project_id || null,
        isPrivate: !!Number(draft.is_private)
      }, { skipGlobalLoading: true });
    } else {
      await api.put(`/me/tasks/${props.item.id}`, {
        title: draft.title,
        description: draft.description,
        task_list_id: draft.task_list_id || null,
        projectId: draft.project_id || null,
        isPrivate: !!Number(draft.is_private),
        urgency: draft.urgency,
        work_type_id: draft.work_type_id || null,
        categories: draftCategories.value
      }, { skipGlobalLoading: true });
    }
    emit('changed');
  } catch (e) {
    assocError.value = e?.response?.data?.error?.message || 'Could not save changes';
    console.error(e);
  }
}

function onAssocChange() {
  saveCore().then(async () => {
    await loadMemberPool();
    await reloadCollaborators();
  });
}

function onInlineListCreated(list) {
  emit('list-created', list);
}

async function saveStatus() {
  try {
    if (draft.status === 'completed' && props.item.status !== 'completed') {
      emit('complete', props.item);
    } else if (draft.status !== 'completed' && props.item.status === 'completed') {
      emit('incomplete', props.item);
    } else if (draft.status === 'waiting' || draft.status === 'in_progress') {
      await api.put(`/me/tasks/${props.item.id}`, { status: draft.status }, { skipGlobalLoading: true });
      emit('changed');
    }
  } catch (e) {
    console.error(e);
  }
}

async function saveAssignee() {
  if (isActionItem.value) return;
  assigneeError.value = '';
  try {
    const userId = assigneeUserId.value ? parseInt(assigneeUserId.value, 10) : null;
    await api.put(`/me/tasks/${props.item.id}/assignees`, { userId }, { skipGlobalLoading: true });
    if (userId && collaboratorIds.value.includes(String(userId))) {
      collaboratorIds.value = collaboratorIds.value.filter((id) => id !== String(userId));
      await saveCollaborators();
    }
    emit('changed');
  } catch (e) {
    assigneeError.value = e?.response?.data?.error?.message || 'Could not update assignee';
  }
}

function toggleCollaborator(userId, ev) {
  const id = String(userId);
  const on = !!ev?.target?.checked;
  const next = new Set(collaboratorIds.value);
  if (on) next.add(id);
  else next.delete(id);
  collaboratorIds.value = [...next];
  saveCollaborators();
}

async function saveCollaborators() {
  if (isActionItem.value || !showCollaborators.value) return;
  collaboratorError.value = '';
  try {
    await api.put(`/me/tasks/${props.item.id}/collaborators`, {
      userIds: collaboratorIds.value.map((n) => parseInt(n, 10)).filter((n) => n > 0)
    }, { skipGlobalLoading: true });
    emit('changed');
  } catch (e) {
    collaboratorError.value = e?.response?.data?.error?.message || 'Could not update collaborators';
  }
}

async function uploadFile(ev) {
  const file = ev.target?.files?.[0];
  if (!file || isActionItem.value) return;
  const fd = new FormData();
  fd.append('file', file);
  try {
    await api.post(`/me/tasks/${props.item.id}/attachments`, fd, {
      skipGlobalLoading: true,
      headers: { 'Content-Type': 'multipart/form-data' }
    });
    await loadExtras();
    emit('changed');
  } catch (e) {
    console.error(e);
  }
  ev.target.value = '';
}

async function removeAttachment(a) {
  try {
    await api.delete(`/me/tasks/${props.item.id}/attachments/${a.id}`, { skipGlobalLoading: true });
    await loadExtras();
    emit('changed');
  } catch (e) {
    console.error(e);
  }
}

async function addLink() {
  const url = newLinkUrl.value.trim();
  if (!url || isActionItem.value) return;
  try {
    await api.post(`/me/tasks/${props.item.id}/links`, { url }, { skipGlobalLoading: true });
    newLinkUrl.value = '';
    await loadExtras();
    emit('changed');
  } catch (e) {
    console.error(e);
  }
}

async function removeLink(l) {
  try {
    await api.delete(`/me/tasks/${props.item.id}/links/${l.id}`, { skipGlobalLoading: true });
    await loadExtras();
    emit('changed');
  } catch (e) {
    console.error(e);
  }
}

function onCommentInput() {
  const m = /(^|\s)@([a-zA-Z]*)$/.exec(newComment.value);
  if (!m) {
    mentionSuggestions.value = [];
    return;
  }
  const q = m[2].toLowerCase();
  mentionSuggestions.value = (props.agencyUsers || [])
    .filter((u) => {
      const name = `${u.first_name || ''} ${u.last_name || ''}`.toLowerCase();
      return !q || name.includes(q);
    })
    .slice(0, 6);
}

function insertMention(u) {
  const name = `${u.first_name || ''} ${u.last_name || ''}`.trim();
  newComment.value = newComment.value.replace(/(^|\s)@([a-zA-Z]*)$/, `$1@[${name}](${u.id}) `);
  mentionSuggestions.value = [];
}

async function postComment() {
  const body = newComment.value.trim();
  if (!body || isActionItem.value) return;
  postingComment.value = true;
  commentError.value = '';
  try {
    await api.post(`/me/tasks/${props.item.id}/comments`, { body }, { skipGlobalLoading: true });
    newComment.value = '';
    await loadExtras();
  } catch (e) {
    commentError.value = e?.response?.data?.error?.message || 'Could not post comment';
  } finally {
    postingComment.value = false;
  }
}

async function persistSubtasks() {
  if (isActionItem.value) return;
  try {
    await api.put(`/me/tasks/${props.item.id}`, {
      subtasks: localSubtasks.value
    }, { skipGlobalLoading: true });
    emit('changed');
  } catch (e) {
    console.error(e);
  }
}

function addSubtask() {
  const title = newSubtask.value.trim();
  if (!title) return;
  localSubtasks.value = [...localSubtasks.value, { title, done: false }];
  newSubtask.value = '';
  persistSubtasks();
}

function toggleSubtask(i) {
  localSubtasks.value = localSubtasks.value.map((s, idx) =>
    idx === i ? { ...s, done: !s.done } : s
  );
  persistSubtasks();
}

function removeSubtask(i) {
  localSubtasks.value = localSubtasks.value.filter((_, idx) => idx !== i);
  persistSubtasks();
}

async function confirmPhiView() {
  if (!props.item?.id) return;
  revealingPhi.value = true;
  phiError.value = '';
  try {
    const { data } = await api.post(`/me/tasks/${props.item.id}/reveal-phi`, {}, { skipGlobalLoading: true });
    draft.description = data?.description || '';
    phiRevealed.value = true;
  } catch (e) {
    phiError.value = e?.response?.data?.error?.message || e?.message || 'Could not open PHI';
  } finally {
    revealingPhi.value = false;
  }
}

watch(
  () => props.item?.id,
  () => {
    phiRevealed.value = false;
    phiError.value = '';
    syncDraft();
    loadExtras();
  },
  { immediate: true }
);
</script>

<style scoped>
.side-panel {
  width: 400px;
  flex: 0 0 400px;
  max-width: 100%;
  height: calc(100vh - 140px);
  border: 1px solid var(--app-line, #e2e8f0);
  border-radius: 12px;
  background: var(--app-surface, #fff);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-shadow: -4px 0 24px rgba(15, 23, 42, 0.06);
  font-size: 13px;
}
.phi-confirm {
  margin: 8px 0 12px;
  padding: 12px;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 10px;
  background: var(--bg-alt, #f8fafc);
  display: grid;
  gap: 10px;
}
.phi-confirm p { margin: 0; color: var(--text-secondary); line-height: 1.4; }
.side-panel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--app-line, #e2e8f0);
}
.side-panel__tabs { display: flex; gap: 2px; }
.side-panel__tabs button {
  border: 0;
  background: transparent;
  padding: 5px 8px;
  font-size: 11px;
  font-weight: 700;
  color: var(--app-muted, #64748b);
  cursor: pointer;
  border-radius: 6px;
}
.side-panel__tabs button.active {
  background: var(--app-surface-muted, #ecfdf5);
  color: var(--app-ink, #14532d);
}
.btn-close {
  border: 0;
  background: transparent;
  color: var(--app-muted, #64748b);
  font-weight: 600;
  cursor: pointer;
  font-size: 12px;
}
.side-panel__body {
  padding: 12px 14px 20px;
  overflow-y: auto;
  flex: 1;
}
.side-panel__title {
  margin: 0 0 6px;
  font-size: 1rem;
  font-weight: 700;
  color: var(--app-ink, #14532d);
  line-height: 1.3;
}
.chips { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 10px; }
.client-action-banner {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0 0 12px;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--app-surface-muted, #eff6ff);
  border: 1px solid var(--app-line, #bfdbfe);
}
.client-action-banner p {
  margin: 0;
  font-size: 13px;
  color: var(--app-text-blue, #1e3a8a);
  line-height: 1.35;
}
.chip {
  font-size: 10px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--app-surface-muted, #f1f5f9);
  color: var(--app-muted, #475569);
  text-transform: capitalize;
}
.chip--private { background: var(--app-tint-amber, #fef3c7); color: var(--app-text-red, #92400e); }
.chip--category { background: var(--app-tint-blue, #e0e7ff); color: var(--app-text-blue, #3730a3); }
.chip--school { background: var(--app-surface-muted, #ecfdf5); color: var(--app-text-green, #166534); }
.prio-high { background: var(--app-tint-red, #fee2e2); color: var(--app-text-red, #b91c1c); }
.prio-medium { background: var(--app-tint-red, #ffedd5); color: var(--app-text-red, #c2410c); }
.field { display: block; margin-bottom: 10px; }
.field--inline {
  display: grid;
  grid-template-columns: minmax(72px, 96px) minmax(0, 1fr);
  gap: 8px 10px;
  align-items: center;
  margin-bottom: 8px;
}
.field--stack { display: block; }
.field--stack > span {
  display: block;
  margin-bottom: 3px;
}
.detail-fields { margin-bottom: 4px; }
.detail-fields__pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px 12px;
  margin-bottom: 2px;
}
.field--category { position: relative; min-width: 0; }
.field-hint {
  display: block;
  margin: -2px 0 8px;
  padding-left: 106px;
}
.category-picker { position: relative; min-width: 0; }
.category-picker__btn {
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.category-picker__menu {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 20;
  min-width: 200px;
  max-height: 240px;
  overflow: auto;
  padding: 6px;
  border: 1px solid var(--app-line, #e2e8f0);
  border-radius: 10px;
  background: var(--app-surface, #fff);
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
}
.category-picker__option {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 8px;
  font-size: 12px;
  cursor: pointer;
}
.category-picker__option:hover,
.category-picker__option.on { background: var(--app-surface-muted, #eef2ff); color: var(--app-text-blue, #3730a3); }
.category-picker__option input { margin: 0; }
@media (max-width: 520px) {
  .detail-fields__pair { grid-template-columns: 1fr; }
  .field-hint { padding-left: 0; }
}
.field--inline > span {
  margin-bottom: 0;
}
.field > span {
  display: block;
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--app-muted, #94a3b8);
  margin-bottom: 3px;
}
.form-control {
  width: 100%;
  padding: 6px 9px;
  border: 1px solid var(--app-line, #e2e8f0);
  border-radius: 8px;
  font: inherit;
  font-size: 13px;
}
.hint { font-size: 11px; color: var(--app-muted, #94a3b8); }
.collaborator-hint { margin: 0 0 6px; }
.error { font-size: 11px; color: var(--app-text-red, #b91c1c); margin-top: 4px; }
.assignee-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.assignee-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  padding: 4px 8px;
  border: 1px solid var(--app-line, #e2e8f0);
  border-radius: 999px;
  cursor: pointer;
  background: var(--app-surface, #fff);
}
.assignee-chip.on {
  background: var(--app-surface-muted, #ecfdf5);
  border-color: var(--app-line, #86efac);
  color: var(--app-ink, #14532d);
}
.assignee-chip input { margin: 0; }
.assoc-box {
  background: var(--app-surface-muted, #f5f3ff);
  border: 1px solid var(--app-line, #ddd6fe);
  border-radius: 10px;
  padding: 8px;
  margin-bottom: 10px;
}
.assoc-actions { display: flex; gap: 12px; flex-wrap: wrap; }
.linkish {
  border: 0;
  background: transparent;
  color: var(--app-text-violet, #5b21b6);
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  padding: 0;
}
.private-toggle {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  font-size: 12px;
  margin: 10px 0;
  cursor: pointer;
}
.block { margin: 12px 0; }
.block__head {
  display: flex;
  justify-content: space-between;
  margin-bottom: 4px;
  font-size: 12px;
}
.simple-list {
  list-style: none;
  margin: 0;
  padding: 0;
  font-size: 12px;
}
.simple-list li {
  padding: 5px 0;
  border-bottom: 1px solid var(--app-line, #f1f5f9);
  display: flex;
  justify-content: space-between;
  gap: 8px;
  align-items: flex-start;
}
.simple-list.comments li { flex-direction: column; gap: 2px; }
.attach-row { align-items: center; }
.attach-link { color: var(--app-text-green, #166534); font-weight: 600; word-break: break-all; }
.muted { color: var(--app-muted, #94a3b8); }
.link-add { display: flex; gap: 6px; margin-top: 6px; }
.btn-x {
  border: 0;
  background: transparent;
  cursor: pointer;
  color: var(--app-muted, #94a3b8);
  flex: 0 0 auto;
}
.comment-compose { position: relative; margin-top: 6px; }
.mention-menu {
  position: absolute;
  left: 0;
  right: 48px;
  bottom: 100%;
  list-style: none;
  margin: 0 0 4px;
  padding: 4px;
  background: var(--app-surface, #fff);
  border: 1px solid var(--app-line, #e2e8f0);
  border-radius: 8px;
  box-shadow: 0 8px 20px rgba(15, 23, 42, 0.08);
  z-index: 5;
}
.mention-menu li {
  padding: 6px 8px;
  cursor: pointer;
  border: 0;
  font-size: 12px;
}
.mention-menu li:hover { background: var(--app-surface-muted, #f0fdf4); }
.comment-body :deep(.mention) {
  color: var(--app-text-green, #166534);
  font-weight: 700;
  background: var(--app-surface-muted, #ecfdf5);
  border-radius: 4px;
  padding: 0 3px;
}
.subtask-disclaimer {
  font-size: 12px;
  color: var(--app-muted, #64748b);
  background: var(--app-surface-muted, #fffbeb);
  border: 1px solid var(--app-line, #fde68a);
  border-radius: 8px;
  padding: 8px 10px;
  margin: 0 0 10px;
  line-height: 1.4;
}
.subtask-list li { align-items: center; }
.subtask-row {
  display: flex;
  gap: 8px;
  align-items: center;
  flex: 1;
  cursor: pointer;
}
.subtask-row .done { text-decoration: line-through; color: var(--app-muted, #94a3b8); }
/* Waiting notice block */
.waiting-notice {
  display: flex;
  gap: 10px;
  background: var(--app-surface-muted, #faf5ff);
  border: 1px solid var(--app-line, #e9d5ff);
  border-radius: 8px;
  padding: 12px;
  margin-bottom: 12px;
}
.waiting-notice__icon { font-size: 18px; flex-shrink: 0; line-height: 1.3; }
.waiting-notice__body { flex: 1; min-width: 0; }
.waiting-notice__body strong { color: var(--app-text-violet, #7e22ce); font-size: 13px; display: block; margin-bottom: 4px; }
.waiting-notice__body p { font-size: 12px; color: var(--app-text-violet, #6b21a8); margin: 0 0 6px; }
.blockers-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.blockers-list li {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--app-ink, #334155);
}
.blocker-status { font-size: 13px; width: 14px; text-align: center; color: var(--app-muted, #94a3b8); }
.blocker--done .blocker-status { color: var(--app-text-green, #16a34a); }
.blocker--done { text-decoration: line-through; color: var(--app-muted, #94a3b8); }

.meta-foot {
  font-size: 11px;
  color: var(--app-muted, #94a3b8);
  margin-top: 12px;
}
.side-panel__actions {
  display: flex;
  gap: 8px;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--app-line, #f1f5f9);
}
.side-panel__state { padding: 24px; text-align: center; color: var(--app-muted, #64748b); }

.btn-pin {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--app-ink, #14532d);
  background: var(--app-surface-muted, #ecfdf5);
  border: 1px solid var(--app-line, #bbf7d0);
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}
.btn-pin svg { width: 14px; height: 14px; flex-shrink: 0; }
.btn-pin:hover { background: var(--app-tint-green, #dcfce7); border-color: var(--app-line, #86efac); }

.btn-secondary {
  border: 1px solid var(--app-line, #e2e8f0);
  background: var(--app-surface, #fff);
  border-radius: 8px;
  padding: 5px 10px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

/* Footer auto-save indicator */
.meta-foot {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 16px;
}
.meta-foot__autosave {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: var(--app-text-green, #16a34a);
  font-weight: 500;
}
.meta-foot__autosave svg { width: 13px; height: 13px; }
.meta-foot__dates {
  display: flex;
  gap: 12px;
  font-size: 11px;
  color: var(--app-muted, #94a3b8);
}
@media (max-width: 1100px) {
  .side-panel { width: 100%; flex-basis: auto; height: auto; max-height: 70vh; }
}
</style>
