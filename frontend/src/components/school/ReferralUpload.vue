<template>
  <div class="modal-overlay" :class="{ 'school-intake-workspace scb-intake-workspace': schoolCareBridgeReview }" @click.self="requestClose">
    <div class="modal-content" data-tour="school-upload-packet-panel">
      <div class="modal-header">
        <div>
          <SchoolCareBridgeBrand v-if="schoolCareBridgeReview" compact />
          <h2>{{ schoolCareBridgeReview ? 'Review Referral Packet' : 'Upload Referral Packet' }}</h2>
        </div>
        <button type="button" @click="requestClose" class="btn-close" aria-label="Close">×</button>
      </div>
      
      <div class="modal-body">
        <p v-if="draftResumeLoading" role="status">Checking saved packet drafts…</p>
        <div v-if="draftResumeError" class="error-message" role="alert">
          {{ draftResumeError }} <button type="button" class="btn btn-secondary" @click="loadLatestDraft">Retry</button>
        </div>
        <div v-if="uploadComplete && !clientSubmitted" class="pending-packet-message" role="status">
          <strong>{{ existingClientId ? 'Saved draft — packet not attached.' : 'Saved draft — referral not submitted.' }}</strong>
          <p>Review the client details, then select {{ existingClientId ? 'Attach packet to this client' : 'Submit Client' }} to finish saving this packet to intake. Closing this window leaves the packet unfinished.</p>
        </div>
        <form class="upload-form" @submit.prevent>
          <label v-if="organizationOptions.length && !existingClientId" class="form-group">School<select v-model="uploadOrganizationSlug" :disabled="uploading || uploadComplete || submittingClient"><option v-for="school in organizationOptions" :key="school.slug" :value="school.slug">{{ school.name }}</option></select></label>
          <div v-if="resumableDraft && !uploadComplete && !selectedFile && !selectedImages.length && !firstName && !lastName" class="form-group">
            <label v-if="openDrafts.length" for="saved-packet-draft">Your unfinished packets ({{ openDrafts.length }})
              <select id="saved-packet-draft" :value="resumableDraft.id" @change="selectSavedDraft">
                <option v-for="draft in openDrafts" :key="draft.id" :value="draft.id">#{{ draft.id }} · {{ draft.initials || 'Initials not set' }} · {{ String(draft.submissionDate || '').slice(0, 10) }} · {{ draft.status }}</option>
              </select>
            </label>
            <p>An unfinished packet is available for {{ resumableDraft.firstName }} {{ resumableDraft.lastName }} (draft {{ resumableDraft.id }}).</p>
            <button type="button" class="btn btn-secondary" @click="resumeDraft">Resume this packet</button>
            <p class="muted">To start a different packet, select its file below.</p>
          </div>
          <div class="form-group">
            <p v-if="uploadComplete" role="status">This draft already has its packet saved. The original file is kept for this draft; review and submit it below. To start another packet, close this dialog and reopen Upload Packet without choosing Resume.</p>
            <label for="file-input" class="file-label">
              <div
                class="file-input-area"
                :class="{ 'dragover': isDragging }"
                @dragenter.prevent="onDragEnter"
                @dragleave.prevent="onDragLeave"
                @dragover.prevent="onDragOver"
                @drop.prevent="onDrop"
              >
                <input
                  id="file-input"
                  type="file"
                  ref="fileInput"
                  @change="handleFileSelect"
                  accept=".pdf,.jpg,.jpeg,.png"
                  multiple
                  :disabled="!isAuthenticated || uploadComplete"
                />
                <div v-if="!selectedFile && selectedImages.length === 0" class="file-placeholder">
                  <span class="file-icon">📄</span>
                  <p>Click to select or drag and drop</p>
                  <p class="file-hint">PDF, JPG, PNG (Max 10MB)</p>
                  <p class="file-hint-sub">Multiple images will be combined into one PDF</p>
                </div>
                <div v-else-if="selectedImages.length > 0" class="file-selected images-mode">
                  <span class="file-icon">🖼️</span>
                  <p><strong>{{ selectedImages.length }} image{{ selectedImages.length !== 1 ? 's' : '' }}</strong> — will be combined into one PDF</p>
                  <ul class="image-list">
                    <li v-for="(img, idx) in selectedImages" :key="idx" class="image-item">
                      <span>{{ img.name }}</span>
                      <button type="button" class="btn-remove" @click.stop="removeImage(idx)" aria-label="Remove">×</button>
                    </li>
                  </ul>
                  <button type="button" class="btn btn-secondary btn-sm" @click.stop="triggerFileInput">+ Add more images</button>
                </div>
                <div v-else class="file-selected">
                  <span class="file-icon">📄</span>
                  <p>{{ selectedFile.name }}</p>
                  <p class="file-size">{{ formatFileSize(selectedFile.size) }}</p>
                </div>
              </div>
            </label>
          </div>

          <div v-if="isAuthenticated" class="form-group upload-note-group">
            <label>Client name for initials</label>
            <div class="name-row">
              <input
                v-model="firstName"
                type="text"
                placeholder="First name"
                maxlength="100"
                class="name-input"
              />
              <input
                v-model="lastName"
                type="text"
                placeholder="Last name"
                maxlength="100"
                class="name-input"
              />
            </div>
            <p class="muted upload-note-hint">
              Client initials preview: <strong>{{ abbreviatedName || '---' }}</strong>
              (first 3 letters of first name + first 3 letters of last name).
            </p>
          </div>

          <div v-if="isAuthenticated" class="form-group upload-note-group">
            <label for="upload-note">Quick note <span class="optional">(optional)</span></label>
            <textarea
              id="upload-note"
              v-model="uploadNote"
              rows="2"
              placeholder="e.g., interested in skills groups"
              maxlength="500"
              class="upload-note-input"
            />
            <p class="muted upload-note-hint">{{ existingClientId ? 'This note will be added to this client when you attach the packet.' : 'This note will appear as the first comment from you once the client is created.' }}</p>
          </div>

          <div v-if="error" class="error-message">
            {{ error }}
          </div>

          <fieldset v-if="(matchReviewComplete || clientMatches.length) && !clientSubmitted" :disabled="submittingClient" class="form-group">
            <legend>Review existing clients before adding this packet</legend>
            <p>Select the matching client, or confirm that this is a different child. Existing records will not be merged.</p>
            <label v-for="match in clientMatches" :key="match.id"><input v-model="matchChoice" type="radio" :value="String(match.id)" /> {{ match.full_name || match.initials }} · ID {{ match.id }} · {{ match.identifier_code || 'No identifier' }}<span v-if="match.date_of_birth"> · DOB {{ String(match.date_of_birth).slice(0,10) }}</span></label>
            <p v-if="!clientMatches.length">No possible matches were found for this name in this school.</p>
            <label><input v-model="matchChoice" type="radio" value="new" /> {{ clientMatches.length ? 'I reviewed these matches; this is a different child.' : 'I reviewed the child’s name and packet; create a new client.' }}</label>
          </fieldset>
          <div v-if="success" class="success-message" role="status">
            {{ success }}
            <template v-if="clientSubmitted"><p><strong>Saved client record #{{ submittedClientId }}.</strong> {{ selectedFile?.name || 'Your uploaded packet' }} remains attached to this record.</p><p v-if="roleNorm === 'school_staff'">{{ submittedTaskNeedsReview ? 'The packet is saved. Support task delivery needs review; do not submit another copy.' : 'Support will review this saved packet and complete its enrollment steps. You may close this confirmation.' }}</p></template>
          </div>

          <div class="form-actions form-actions-primary">
            <button
              type="button"
              class="btn btn-secondary"
              :disabled="uploading || submittingClient"
              @click="requestClose"
            >
              Cancel
            </button>
            <button
              v-if="!uploadComplete"
              type="button"
              class="btn btn-primary"
              :disabled="!isAuthenticated || (!selectedFile && selectedImages.length === 0) || uploading || draftResumeLoading || !!draftResumeError"
              @click="handleUpload"
            >
              <span v-if="uploading">Uploading...</span>
              <span v-else>Upload Referral Packet</span>
            </button>
            <button
              v-else-if="!clientSubmitted"
              type="button"
              class="btn btn-primary"
              :disabled="submittingClient"
              @click="handleSubmitClient"
            >
              {{ submittingClient ? 'Saving…' : (existingClientId || (matchChoice && matchChoice !== 'new')) ? 'Attach packet to existing client' : 'Submit Client' }}
            </button>
            <button
              v-else
              type="button"
              class="btn btn-primary"
              @click="$emit('close')"
            >
              Close
            </button>
          </div>

          <div v-if="!isAuthenticated" class="auth-panel">
            <h3>Sign in to upload</h3>
            <p class="muted">Use your school account to submit a referral packet.</p>
            <div v-if="authError" class="error-message">{{ authError }}</div>
            <div class="form-group">
              <label>Email</label>
              <input v-model="authEmail" type="email" placeholder="you@school.org" autocomplete="off" />
            </div>
            <div class="form-group">
              <label>Password</label>
              <input v-model="authPassword" type="password" placeholder="Password" autocomplete="off" />
            </div>
            <button class="btn btn-secondary" type="button" :disabled="authLoading" @click="handleLogin">
              {{ authLoading ? 'Signing in...' : 'Sign in to upload' }}
            </button>
          </div>

          <div v-if="canUseOcr && draftId && phiDocumentId" class="ocr-panel">
            <h3>Extract Handwritten Data</h3>
            <p class="muted">Use OCR to extract text and quickly copy details for Therapy Notes entry.</p>
            <div class="ocr-actions">
              <button class="btn btn-secondary" type="button" :disabled="ocrLoading || !canRunOcr" @click="runOcr">
                {{ ocrLoading ? 'Extracting...' : 'Extract Text' }}
              </button>
              <button v-if="ocrText" class="btn btn-secondary" type="button" @click="copyText(ocrText)">
                Copy All Text
              </button>
            </div>
            <div v-if="ocrError" class="error-message">{{ ocrError }}</div>
            <div v-if="ocrWipeMessage" class="success-message">{{ ocrWipeMessage }}</div>

            <div v-if="pdfPreviewUrl" class="ocr-section">
              <div class="section-header">
                <h4>Preview Packet</h4>
                <a class="btn btn-xs btn-secondary" :href="pdfPreviewUrl" target="_blank" rel="noreferrer">
                  Open in new tab
                </a>
              </div>
              <PDFPreview :key="pdfPreviewKey" :pdfUrl="pdfPreviewUrl" />
            </div>
            <p v-else class="muted">The packet preview becomes available after its private file check passes. Submit the client, then open Process paper packet to check the file and review its contents.</p>

            <div v-if="ocrText" class="ocr-extracted">
              <div class="ocr-extracted-header">
                <h4>Extracted Info (One-time)</h4>
                <button class="btn btn-secondary btn-xs" type="button" :disabled="ocrClearing" @click="clearOcr">
                  {{ ocrClearing ? 'Wiping…' : 'Wipe Text' }}
                </button>
              </div>
              <p class="muted">Copy each section into Therapy Notes. Text is stored for 7 days unless wiped.</p>
              <div class="ocr-toggle">
                <label class="checkbox-row">
                  <input type="checkbox" v-model="showRawOcr" />
                  Show raw OCR
                </label>
              </div>
              <textarea class="ocr-text" readonly :value="ocrText"></textarea>

              <div v-if="pageOneLines.length" class="ocr-section">
                <div class="section-header">
                  <h4>Page 1 Answers</h4>
                  <button class="btn btn-xs btn-secondary" type="button" @click="copyLines(pageOneLines)">Copy Section</button>
                </div>
                <div v-if="pageOneQaPairs.length" class="answer-list qa-list">
                  <div v-for="(pair, idx) in pageOneQaPairs" :key="`p1qa-${idx}`" class="answer-row">
                    <span><strong>{{ pair.question }}</strong> {{ pair.answer ? `— ${pair.answer}` : '' }}</span>
                    <button class="btn btn-xs btn-secondary" type="button" @click="copyText(pair.answer || pair.question)">Copy</button>
                  </div>
                </div>
                <div v-if="showRawOcr" class="answer-list">
                  <div v-for="(line, idx) in pageOneLines" :key="`p1-${idx}`" class="answer-row">
                    <span>{{ line }}</span>
                    <button class="btn btn-xs btn-secondary" type="button" @click="copyText(line)">Copy</button>
                  </div>
                </div>
              </div>

              <div v-if="psc17Summary" class="ocr-section">
                <h4>PSC-17 Score (Page 2)</h4>
                <div class="psc-summary">
                  <div>Total: {{ psc17Summary.total }} (Cutoff >= 15)</div>
                  <div>Attention: {{ psc17Summary.attention }} (Cutoff >= 7)</div>
                  <div>Internalizing: {{ psc17Summary.internalizing }} (Cutoff >= 5)</div>
                  <div>Externalizing: {{ psc17Summary.externalizing }} (Cutoff >= 7)</div>
                </div>
              </div>

            <div v-if="psc17Answers.length" class="ocr-section">
              <h4>PSC-17 Selections</h4>
              <div class="answer-list">
                <div v-for="(ans, idx) in psc17Answers" :key="`psc-${idx}`" class="answer-row">
                  <span>#{{ idx + 1 }} — {{ ans === 0 ? 'Never' : ans === 1 ? 'Sometimes' : ans === 2 ? 'Often' : 'Unclear' }}</span>
                  <button class="btn btn-xs btn-secondary" type="button" @click="copyText(ans === 0 ? 'Never' : ans === 1 ? 'Sometimes' : ans === 2 ? 'Often' : '')">Copy</button>
                </div>
              </div>
            </div>

              <div v-if="pageTwoExtras.length" class="ocr-section">
                <div class="section-header">
                  <h4>Page 2 Additional Answers</h4>
                  <button class="btn btn-xs btn-secondary" type="button" @click="copyLines(pageTwoExtras)">Copy Section</button>
                </div>
                <div class="answer-list">
                  <div v-for="(line, idx) in pageTwoExtras" :key="`p2-${idx}`" class="answer-row">
                    <span>{{ line }}</span>
                    <button class="btn btn-xs btn-secondary" type="button" @click="copyText(line)">Copy</button>
                  </div>
                </div>
              </div>

              <div class="profile-builder">
                <div class="form-group">
                  <label>First name (for initials)</label>
                  <input v-model="firstName" type="text" placeholder="First name" />
                </div>
                <div class="form-group">
                  <label>Last name (for initials)</label>
                  <input v-model="lastName" type="text" placeholder="Last name" />
                </div>
                <div class="abbr-row">
                  <div class="abbr-code">{{ abbreviatedName || '---' }}</div>
                  <button class="btn btn-secondary btn-sm" type="button" :disabled="!abbreviatedName" @click="copyText(abbreviatedName)">
                    Copy Code
                  </button>
                  <button class="btn btn-primary btn-sm" type="button" :disabled="!abbreviatedName || ocrLoading" @click="applyInitials">
                    Set Client Initials
                  </button>
                </div>
                <p class="muted">Format: first three of first name + first three of last name (e.g., AbcDef).</p>
              </div>
            </div>
          </div>

        </form>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import { PDFDocument } from 'pdf-lib';
import api from '../../services/api';
import { useAuthStore } from '../../store/auth';
import PDFPreview from '../documents/PDFPreview.vue';
import SchoolCareBridgeBrand from '../schoolcarebridge/SchoolCareBridgeBrand.vue';

const props = defineProps({
  schoolCareBridgeReview: Boolean,
  initialDraftId: { type: Number, default: null },
  initialDraft: { type: Object, default: null },
  existingClientId: { type: Number, default: null },
  organizationOptions: { type: Array, default: () => [] },
  organizationSlug: {
    type: String,
    required: true
  }
});

const emit = defineEmits(['close', 'uploaded', 'submitted']);

const authStore = useAuthStore();
const uploadOrganizationSlug = ref(props.organizationSlug);
const roleNorm = computed(() => String(authStore.user?.role || '').toLowerCase());
const fileInput = ref(null);
const selectedFile = ref(null);
const submittedClientId = ref(null);
const submittedTaskNeedsReview = ref(false);
const selectedImages = ref([]);
const uploadNote = ref('');
const isDragging = ref(false);
const uploading = ref(false);
const error = ref('');
const success = ref('');
const authEmail = ref('');
const authPassword = ref('');
const authLoading = ref(false);
const authError = ref('');
const draftId = ref(null);
const phiDocumentId = ref(null);
const fileScanStatus = ref('pending');
const submittingClient = ref(false);
const clientSubmitted = ref(false);
const clientMatches = ref([]), matchChoice = ref('');
const matchReviewComplete = ref(false);
const ocrLoading = ref(false);
const ocrError = ref('');
const ocrText = ref('');
const ocrRequestId = ref(null);
const ocrClearing = ref(false);
const ocrWipeMessage = ref('');
const showRawOcr = ref(false);
const packetConfig = ref({ questions: [], ignore: [] });
const initialsSet = ref(false);
const firstName = ref('');
const lastName = ref('');
const hasAttemptedDraftResume = ref(false);
const draftResumeLoading = ref(false);
const draftResumeError = ref('');
const openDrafts = ref([]);
const submissionDate = ref(null);
const resumableDraft = ref(null);
/** Bumps after submit so PDF preview remounts once the doc is linked to a client (same URL). */
const pdfPreviewKey = ref(0);

const abbreviatedName = computed(() => {
  const clean = (value) => String(value || '').replace(/[^A-Za-z]/g, '');
  const part = (value) => {
    const raw = clean(value);
    if (!raw) return '';
    const slice = raw.slice(0, 3);
    return slice.charAt(0).toUpperCase() + slice.slice(1).toLowerCase();
  };
  const code = `${part(firstName.value)}${part(lastName.value)}`.trim();
  return code || '';
});

const canRunOcr = computed(() => true);
const isAuthenticated = computed(() => authStore.isAuthenticated);
const canUseOcr = computed(() => ['super_admin', 'admin', 'staff', 'support', 'clinical_practice_assistant', 'provider_plus'].includes(roleNorm.value));
const pdfPreviewUrl = computed(() => {
  if (!phiDocumentId.value || fileScanStatus.value !== 'clean') return '';
  const base = String(api.defaults?.baseURL || '').replace(/\/+$/, '');
  return `${base}/phi-documents/${phiDocumentId.value}/view`;
});

const splitPages = (text) => {
  if (!text) return [];
  const pages = String(text).split(/\f/);
  if (pages.length > 1) return pages;
  return [text];
};

const toLines = (text) =>
  String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

const defaultNoisePrefixes = [
  'itsco',
  'intake',
  'version',
  'page',
  'colorado',
  'mental health',
  'therapy',
  'consent',
  'acknowledgement'
];
const noiseExact = new Set(['•', '-', '—', '_', '.', '...', '']);
const getIgnoreList = () => {
  const custom = Array.isArray(packetConfig.value?.ignore) ? packetConfig.value.ignore : [];
  return custom.map((l) => String(l || '').trim()).filter(Boolean);
};
const isNoiseLine = (line) => {
  const raw = String(line || '').trim();
  if (!raw) return true;
  if (noiseExact.has(raw)) return true;
  const lower = raw.toLowerCase();
  if (lower.length <= 1) return true;
  if (defaultNoisePrefixes.some((p) => lower.startsWith(p))) return true;
  const ignore = getIgnoreList();
  if (ignore.some((p) => lower.startsWith(String(p).toLowerCase()))) return true;
  if (lower.startsWith('consent to release')) return true;
  if (lower.startsWith('acknowledgement and consent')) return true;
  if (lower.startsWith('please select the answer')) return true;
  return false;
};

const pageOneLines = computed(() => {
  if (!ocrText.value) return [];
  const pages = splitPages(ocrText.value);
  return toLines(pages[0] || '').filter((l) => !isNoiseLine(l));
});

const defaultQuestionLabels = [
  "Dependent's Name",
  'Dependent’s Name',
  "Dependent's Sex",
  'Dependent’s Sex',
  "Dependent's Date of Birth",
  'Dependent’s Date of Birth',
  "Dependent's Age",
  'Dependent’s Age',
  "Dependent's Grade",
  'Dependent’s Grade',
  "Dependent's Address",
  'Dependent’s Address',
  "Dependent's City",
  'Dependent’s City',
  'State',
  'Zip Code',
  'Preferred language for Dependent',
  'Preferred language for Parent/Guardian',
  'Are you the legal parent or custodian of the above-named minor',
  'I have a legal right to obtain treatment for the above-named minor',
  'Are you willing to provide documentation',
  'Your name',
  'Your phone number',
  'Your email address',
  'List any other parent/guardian name',
  'Primary Insurance',
  'Secondary Insurance',
  'Policy Holder',
  'Secondary Holder',
  'Member ID',
  'Secondary ID',
  'Policy Group',
  'Secondary Group',
  'History of physical abuse',
  'History of neglect',
  'History of Emotional/Mental Abuse',
  'Please explain',
  // Spanish equivalents for packet OCR
  'Nombre del dependiente',
  'Nombre del estudiante',
  'Sexo del dependiente',
  'Fecha de nacimiento',
  'Edad',
  'Grado',
  'Dirección',
  'Ciudad',
  'Código postal',
  'Idioma preferido'
];

const questionLabels = computed(() => {
  const custom = Array.isArray(packetConfig.value?.questions) ? packetConfig.value.questions : [];
  const labels = custom.map((q) => String(q?.label || '').trim()).filter(Boolean);
  return labels.length ? labels : defaultQuestionLabels;
});

const normalizeQuestion = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9?]+/g, ' ')
    .trim();

const findLabelMatches = (line) => {
  const lower = String(line || '').toLowerCase();
  const matches = [];
  questionLabels.value.forEach((label) => {
    const idx = lower.indexOf(label.toLowerCase());
    if (idx >= 0) matches.push({ label, idx });
  });
  return matches.sort((a, b) => a.idx - b.idx);
};

const isQuestionLine = (line) => {
  const raw = String(line || '');
  if (!raw) return false;
  if (raw.includes('?')) return true;
  const normalized = normalizeQuestion(raw);
  return questionLabels.value.some((q) => normalized.startsWith(normalizeQuestion(q)));
};

const parseYesNo = (line) => {
  const raw = String(line || '');
  if (!/yes/i.test(raw) || !/no/i.test(raw)) return '';
  const yesMarked = /yes[^a-z0-9]{0,4}[v✓x]/i.test(raw) || /[v✓x][^a-z0-9]{0,4}yes/i.test(raw);
  const noMarked = /no[^a-z0-9]{0,4}[v✓x]/i.test(raw) || /[v✓x][^a-z0-9]{0,4}no/i.test(raw);
  if (noMarked && !yesMarked) return 'No';
  if (yesMarked && !noMarked) return 'Yes';
  const yesIdx = raw.toLowerCase().indexOf('yes');
  const noIdx = raw.toLowerCase().indexOf('no');
  const markIdx = raw.search(/[v✓x]/i);
  if (markIdx >= 0) {
    const distYes = yesIdx >= 0 ? Math.abs(markIdx - yesIdx) : Number.POSITIVE_INFINITY;
    const distNo = noIdx >= 0 ? Math.abs(markIdx - noIdx) : Number.POSITIVE_INFINITY;
    if (distNo < distYes) return 'No';
    if (distYes < distNo) return 'Yes';
  }
  return '';
};

const cleanAnswer = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const cleaned = raw
    .replace(/^[\s:–—\-_•]+/, '')
    .replace(/[\s:–—\-_•]+$/, '')
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '—') return '';
  return cleaned;
};

const stripQuestionLabel = (line) => {
  const raw = String(line || '').trim();
  const normalized = normalizeQuestion(raw);
  const match = questionLabels.value.find((q) => normalized.startsWith(normalizeQuestion(q)));
  if (!match) return raw;
  const idx = raw.toLowerCase().indexOf(match.toLowerCase());
  if (idx === -1) return raw;
  const tail = raw.slice(idx + match.length).replace(/^[:\-\s]+/, '');
  return cleanAnswer(tail);
};

const extractQaPairs = (lines) => {
  const pairs = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!isQuestionLine(line)) continue;
    const labelMatches = findLabelMatches(line);
    if (labelMatches.length > 1) {
      for (let m = 0; m < labelMatches.length; m += 1) {
        const current = labelMatches[m];
        const next = labelMatches[m + 1];
        const segment = line.slice(current.idx + current.label.length, next ? next.idx : line.length);
        const answer = cleanAnswer(segment);
        pairs.push({ question: current.label.trim(), answer });
      }
      continue;
    }
    const question = labelMatches[0]?.label || line.trim();
    let answer = '';
    const yesNo = parseYesNo(line);
    if (yesNo) {
      answer = yesNo;
    } else {
      const inline = stripQuestionLabel(line);
      if (inline && inline !== line.trim()) {
        answer = inline;
      } else if (lines[i + 1] && !isQuestionLine(lines[i + 1])) {
        answer = cleanAnswer(lines[i + 1]);
        i += 1;
      }
    }
    const cleanedAnswer = cleanAnswer(answer);
    if (!cleanedAnswer) {
      // Try one more line ahead for OCR that splits labels and values.
      if (lines[i + 1] && !isQuestionLine(lines[i + 1])) {
        const nextAnswer = cleanAnswer(lines[i + 1]);
        if (nextAnswer) {
          pairs.push({ question, answer: nextAnswer });
          i += 1;
          continue;
        }
      }
    }
    pairs.push({ question, answer: cleanedAnswer });
  }
  return pairs.filter((p) => p.question);
};

const pageOneQaPairs = computed(() => extractQaPairs(pageOneLines.value));

const pageTwoLines = computed(() => {
  if (!ocrText.value) return [];
  const pages = splitPages(ocrText.value);
  return toLines(pages[1] || '');
});

const parsePsc17 = (lines) => {
  const answers = Array(17).fill(null);
  const markers = ['[', ']', '(', ')', '{', '}', '✓', 'v', 'V', 'x', 'X', '*', '•'];
  const normalize = (s) => String(s || '').toLowerCase();
  const isMarked = (line, word) => {
    const lower = normalize(line);
    const target = word.toLowerCase();
    let idx = lower.indexOf(target);
    while (idx !== -1) {
      const start = Math.max(0, idx - 3);
      const end = Math.min(lower.length, idx + target.length + 3);
      const window = lower.slice(start, end);
      if (markers.some((m) => window.includes(m))) return true;
      idx = lower.indexOf(target, idx + target.length);
    }
    return false;
  };
  const detectAnswer = (line) => {
    const lower = normalize(line);
    const hasNever = lower.includes('never') || lower.includes('nunca');
    const hasSometimes = lower.includes('sometimes') || lower.includes('a veces') || lower.includes('aveces');
    const hasOften = lower.includes('often') || lower.includes('a menudo') || lower.includes('amenudo');
    if (!(hasNever || hasSometimes || hasOften)) return null;
    if (hasNever && (isMarked(line, 'never') || isMarked(line, 'nunca'))) return 0;
    if (hasSometimes && (isMarked(line, 'sometimes') || isMarked(line, 'a veces') || isMarked(line, 'aveces'))) return 1;
    if (hasOften && (isMarked(line, 'often') || isMarked(line, 'a menudo') || isMarked(line, 'amenudo'))) return 2;
    return null;
  };
  const assign = (idx, value) => {
    if (idx < 1 || idx > 17) return;
    if (answers[idx - 1] === null && value !== null) answers[idx - 1] = value;
  };

  lines.forEach((line) => {
    const m = line.match(/^\s*(\d{1,2})[\).:\-]/);
    if (!m) return;
    const idx = Number(m[1]);
    const value = detectAnswer(line);
    assign(idx, value);
  });

  if (answers.filter((v) => v !== null).length < 17) {
    const stitched = lines.join(' ');
    const tokenMatch = stitched.match(/(never|sometimes|often|nunca|a veces|aveces|a menudo|amenudo)/gi);
    if (tokenMatch && tokenMatch.length >= 17) {
      tokenMatch.slice(0, 17).forEach((t, i) => {
        if (answers[i] === null) {
          const tok = t.toLowerCase();
          if (tok === 'never' || tok === 'nunca') answers[i] = 0;
          if (tok === 'sometimes' || tok === 'a veces' || tok === 'aveces') answers[i] = 1;
          if (tok === 'often' || tok === 'a menudo' || tok === 'amenudo') answers[i] = 2;
        }
      });
    }
  }

  const attentionIdx = [0, 1, 2, 3, 6];
  const internalIdx = [4, 5, 8, 9, 10];
  const externalIdx = [7, 11, 12, 13, 14, 15, 16];
  const sum = (idxs) => idxs.reduce((acc, i) => acc + (answers[i] || 0), 0);
  if (answers.some((v) => v === null)) {
    return { answers, summary: null };
  }
  return {
    answers,
    summary: {
      total: answers.reduce((a, b) => a + (b || 0), 0),
      attention: sum(attentionIdx),
      internalizing: sum(internalIdx),
      externalizing: sum(externalIdx)
    }
  };
};

const extractNameFromOcr = (text) => {
  const raw = String(text || '');
  if (!raw) return null;
  const patterns = [
    /dependent(?:'s)?\s+name\s*[:\-]?\s*([A-Za-z'`.-]+)\s+([A-Za-z'`.-]+)/i,
    /student\s+name\s*[:\-]?\s*([A-Za-z'`.-]+)\s+([A-Za-z'`.-]+)/i,
    /nombre\s+del\s+(?:dependiente|estudiante)\s*[:\-]?\s*([A-Za-záéíóúñ'`.-]+)\s+([A-Za-záéíóúñ'`.-]+)/i
  ];
  for (const re of patterns) {
    const match = raw.match(re);
    if (match) {
      return { firstName: match[1], lastName: match[2] };
    }
  }
  return null;
};

const maybeAutofillName = (text) => {
  if (firstName.value || lastName.value) return;
  const qaName = pageOneQaPairs.value.find((p) =>
    /dependent(?:'s)?\s+name|nombre\s+del\s+(?:dependiente|estudiante)/i.test(p.question)
  );
  if (qaName && qaName.answer) {
    const parts = qaName.answer.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      firstName.value = parts[0];
      lastName.value = parts.slice(1).join(' ');
      return;
    }
  }
  const extracted = extractNameFromOcr(text);
  if (!extracted) return;
  firstName.value = extracted.firstName || '';
  lastName.value = extracted.lastName || '';
};

const loadPacketConfig = async (agencyId) => {
  if (String(authStore.user?.role || '').toLowerCase() === 'school_staff') return;
  if (!agencyId) return;
  try {
    const resp = await api.get('/client-settings/packet-ocr-config', { params: { agencyId } });
    packetConfig.value = {
      questions: Array.isArray(resp.data?.questions) ? resp.data.questions : [],
      ignore: Array.isArray(resp.data?.ignore) ? resp.data.ignore : []
    };
  } catch {
    packetConfig.value = { questions: [], ignore: [] };
  }
};

const psc17Data = computed(() => parsePsc17(pageTwoLines.value));
const psc17Summary = computed(() => psc17Data.value?.summary || null);
const psc17Answers = computed(() => psc17Data.value?.answers || []);

const pageTwoExtras = computed(() => {
  if (!pageTwoLines.value.length) return [];
  const questionLines = pageTwoLines.value.filter((l) => l.includes('?'));
  return questionLines.slice(0, 4);
});

const handleFileSelect = (event) => {
  const files = event.target.files;
  if (files?.length) {
    handleFiles(Array.from(files));
  }
  event.target.value = '';
};

const onDragEnter = (e) => {
  e.preventDefault();
  e.stopPropagation();
  isDragging.value = true;
};

const onDragLeave = (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (!e.currentTarget.contains(e.relatedTarget)) {
    isDragging.value = false;
  }
};

const onDragOver = (e) => {
  e.preventDefault();
  e.stopPropagation();
};

const onDrop = (e) => {
  e.preventDefault();
  e.stopPropagation();
  isDragging.value = false;
  const files = e.dataTransfer?.files;
  if (files?.length) {
    handleFiles(Array.from(files));
  }
};

const preventDocumentDragDefaults = (e) => {
  if (e.dataTransfer?.types?.includes('Files')) {
    e.preventDefault();
    e.stopPropagation();
  }
};

const handleFiles = (files) => {
  if (!files?.length) return;
  const imageTypes = ['image/jpeg', 'image/jpg', 'image/png'];
  const imageFiles = files.filter((f) => imageTypes.includes(f.type));
  const pdfFiles = files.filter((f) => f.type === 'application/pdf');
  const otherFiles = files.filter((f) => !imageTypes.includes(f.type) && f.type !== 'application/pdf');

  if (otherFiles.length > 0) {
    error.value = 'Please upload only PDF, JPG, or PNG files';
    return;
  }

  if (pdfFiles.length > 0 && (imageFiles.length > 0 || selectedImages.value.length > 0)) {
    error.value = 'Cannot mix PDF with images. Upload either a PDF or images to combine.';
    return;
  }

  if (pdfFiles.length === 1 && imageFiles.length === 0 && selectedImages.value.length === 0) {
    validateAndSetFile(pdfFiles[0]);
    return;
  }

  if (imageFiles.length > 0) {
    const total = selectedImages.value.length + imageFiles.length;
    const maxSize = 10 * 1024 * 1024;
    let totalSize = selectedImages.value.reduce((sum, f) => sum + f.size, 0);
    for (const f of imageFiles) {
      if (f.size > maxSize) {
        error.value = `File ${f.name} exceeds 10MB limit`;
        return;
      }
      totalSize += f.size;
    }
    if (totalSize > maxSize) {
      error.value = 'Total size of all images must be less than 10MB';
      return;
    }
    selectedImages.value = [...selectedImages.value, ...imageFiles];
    selectedFile.value = null;
    error.value = '';
    return;
  }

  if (files.length === 1) {
    validateAndSetFile(files[0]);
  }
};

const validateAndSetFile = (file) => {
  const allowedTypes = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'];
  if (!allowedTypes.includes(file.type)) {
    error.value = 'Please upload a PDF, JPG, or PNG file';
    return;
  }
  const maxSize = 10 * 1024 * 1024;
  if (file.size > maxSize) {
    error.value = 'File size must be less than 10MB';
    return;
  }
  selectedImages.value = [];
  selectedFile.value = file;
  error.value = '';
};

const removeImage = (idx) => {
  selectedImages.value = selectedImages.value.filter((_, i) => i !== idx);
};

const triggerFileInput = () => {
  fileInput.value?.click();
};

const combineImagesToPdf = async () => {
  const images = selectedImages.value;
  if (!images.length) return null;
  try {
    const pdfDoc = await PDFDocument.create();
    for (const file of images) {
      const bytes = await file.arrayBuffer();
      let image;
      if (file.type === 'image/png') {
        image = await pdfDoc.embedPng(bytes);
      } else {
        image = await pdfDoc.embedJpg(bytes);
      }
      const page = pdfDoc.addPage([image.width, image.height]);
      page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
    }
    const pdfBytes = await pdfDoc.save();
    return new Blob([pdfBytes], { type: 'application/pdf' });
  } catch (e) {
    console.error('Failed to combine images to PDF:', e);
    error.value = 'Failed to combine images. Please try again.';
    return null;
  }
};

onMounted(() => {
  window.addEventListener('dragover', preventDocumentDragDefaults, false);
  window.addEventListener('drop', preventDocumentDragDefaults, false);
  window.addEventListener('beforeunload', guardPageExit);
  if (isAuthenticated.value) {
    loadLatestDraft();
  }
});

onBeforeUnmount(() => {
  window.removeEventListener('dragover', preventDocumentDragDefaults, false);
  window.removeEventListener('drop', preventDocumentDragDefaults, false);
  window.removeEventListener('beforeunload', guardPageExit);
});

onBeforeRouteLeave(() => confirmClose());

watch(isAuthenticated, (next) => {
  if (next) {
    loadLatestDraft();
  }
});

const formatFileSize = (bytes) => {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i];
};

const handleLogin = async () => {
  authError.value = '';
  if (!authEmail.value || !authPassword.value) {
    authError.value = 'Email and password are required.';
    return;
  }
  authLoading.value = true;
  try {
    const result = await authStore.login(authEmail.value, authPassword.value, uploadOrganizationSlug.value);
    if (!result?.success) {
      authError.value = result?.error || 'Login failed. Please check your credentials.';
    }
  } catch (e) {
    authError.value = e?.response?.data?.error?.message || 'Login failed. Please try again.';
  } finally {
    authLoading.value = false;
    if (isAuthenticated.value) {
      await loadLatestDraft();
    }
  }
};

let latestDraftGeneration = 0;
const loadLatestDraft = async () => {
  // A chart upload is already bound to one child. Generic school drafts may be
  // for another family and must never be offered here.
  if (props.existingClientId && !props.initialDraft?.id) return;
  if (!isAuthenticated.value || hasAttemptedDraftResume.value || uploadComplete.value || draftResumeLoading.value) return;
  draftResumeLoading.value = true;
  draftResumeError.value = '';
  const generation = ++latestDraftGeneration;
  const schoolSlug = uploadOrganizationSlug.value;
  try {
    if (props.initialDraft?.id) {
      if(props.existingClientId && Number(props.initialDraft.clientId)!==Number(props.existingClientId))return;
      resumableDraft.value = props.initialDraft;
      await resumeDraft();
      return;
    }
    const params = props.initialDraftId ? { draftId: props.initialDraftId } : { list: '1' };
    const response = await api.get(`/organizations/${uploadOrganizationSlug.value}/upload-referral/latest-draft`, { params });
    if (generation !== latestDraftGeneration || schoolSlug !== uploadOrganizationSlug.value) return;
    openDrafts.value = response.data?.drafts || (response.data?.draft ? [response.data.draft] : []);
    const draft = props.initialDraftId ? response.data?.draft : openDrafts.value[0];
    hasAttemptedDraftResume.value = true;
    if (!draft?.id) return;
    // A delayed resume must not replace work begun while this request was pending.
    if (uploading.value || uploadComplete.value || selectedFile.value || selectedImages.value.length
      || firstName.value || lastName.value || uploadNote.value) return;

    resumableDraft.value = draft;
    if (props.initialDraftId) await resumeDraft();
  } catch (e) {
    if (generation !== latestDraftGeneration || schoolSlug !== uploadOrganizationSlug.value) return;
    draftResumeError.value = e.response?.data?.error?.message || 'Could not check saved drafts. Retry before uploading another packet.';
  } finally {
    draftResumeLoading.value = false;
    if (generation !== latestDraftGeneration || schoolSlug !== uploadOrganizationSlug.value) void loadLatestDraft();
  }
};

const resumeDraft = async () => {
  const draft = resumableDraft.value;
  if (props.existingClientId && Number(draft?.clientId)!==Number(props.existingClientId))return;
  if (!draft || uploading.value || uploadComplete.value || selectedFile.value || selectedImages.value.length || firstName.value || lastName.value) return;
  draftId.value = Number(draft.id);
  submissionDate.value = String(draft.submissionDate || '').slice(0, 10) || null;
  phiDocumentId.value = draft.phiDocumentId ? Number(draft.phiDocumentId) : null;
  fileScanStatus.value = draft.scanStatus || 'pending';
  uploadNote.value = String(draft.uploadNote || '');
  firstName.value = String(draft.firstName || '');
  lastName.value = String(draft.lastName || '');
  initialsSet.value = !!String(draft.initials || '').trim();
  success.value = `Resumed packet draft ${draft.id}.`;
  if (draft.agencyId) await loadPacketConfig(draft.agencyId);
};

const uploadComplete = computed(() => !!draftId.value);
watch(uploadOrganizationSlug, () => { latestDraftGeneration += 1; resumableDraft.value = null; openDrafts.value = []; hasAttemptedDraftResume.value = false; void loadLatestDraft(); });

const selectSavedDraft = event => { resumableDraft.value = openDrafts.value.find(d => Number(d.id) === Number(event.target.value)) || null; };

const confirmClose = () => {
  if (uploading.value || submittingClient.value) return false;
  if (clientSubmitted.value) return true;
  if (uploadComplete.value && !submittingClient.value) {
    return window.confirm('This packet is saved as a draft but has not been submitted to intake. Leave it unfinished? You can resume it from Upload Packet or the admin Unsubmitted Packets queue.');
  }
  if (canUseOcr.value && uploadComplete.value && !initialsSet.value) {
    return window.confirm('Initials were not set. Close anyway?');
  }
  return true;
};

const requestClose = () => { if (confirmClose()) emit('close'); };
const guardPageExit = event => {
  if (uploading.value || submittingClient.value || (uploadComplete.value && !clientSubmitted.value)) {
    event.preventDefault(); event.returnValue = '';
  }
};

const handleUpload = async () => {
  if (draftResumeLoading.value || draftResumeError.value) return;
  if (uploadComplete.value) {
    return;
  }
  if (uploading.value) {
    return;
  }
  if (!isAuthenticated.value) {
    error.value = 'Please sign in before uploading a referral packet.';
    return;
  }
  let fileToUpload = selectedFile.value;
  if (!fileToUpload && selectedImages.value.length > 0) {
    fileToUpload = await combineImagesToPdf();
    if (!fileToUpload) return;
    fileToUpload = new File([fileToUpload], 'referral-packet.pdf', { type: 'application/pdf' });
  }
  if (!fileToUpload) {
    error.value = 'Please select a file or add images to combine';
    return;
  }

  uploading.value = true;
  error.value = '';
  success.value = '';

  try {
    const formData = new FormData();
    formData.append('file', fileToUpload);
    // Send user's local date so submission_date matches what they see (avoids timezone drift)
    const d = new Date();
    const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    formData.append('submissionDate', ymd);
    const noteText = String(uploadNote.value || '').trim();
    if (noteText) {
      formData.append('uploadNote', noteText);
    }
    const first = String(firstName.value || '').trim();
    const last = String(lastName.value || '').trim();
    if (first) formData.append('firstName', first);
    if (last) formData.append('lastName', last);

    const response = await api.post(`/organizations/${uploadOrganizationSlug.value}/upload-referral`, formData);

    success.value = 'Referral packet uploaded successfully!';
    draftId.value = response.data?.draftId || null;
    phiDocumentId.value = response.data?.phiDocumentId || null;
    submissionDate.value = ymd;
    fileScanStatus.value = response.data?.scanStatus || 'pending';
    success.value = props.existingClientId
      ? 'File uploaded. Click Attach packet to this client to save it on this chart.'
      : 'Packet uploaded. Review OCR/initials, then click Submit Client.';
    if (response.data?.taskId) success.value += ' A Support processing task has been created.';
    if (response.data?.taskNeedsReview) success.value += ' The file is saved, but its Support task needs follow-up. Keep this draft; do not upload it again.';
    const agencyId = response.data?.agencyId || null;
    if (agencyId) {
      await loadPacketConfig(agencyId);
    }
    if (draftId.value && phiDocumentId.value) {
      // OCR can be run immediately after upload.
    }
    
    emit('uploaded', response.data);
  } catch (err) {
    console.error('Upload error:', err);
    error.value = err.response?.data?.error?.message || 'Failed to upload referral packet. Please try again.';
  } finally {
    uploading.value = false;
  }
};

const copyText = async (text) => {
  try {
    await navigator.clipboard.writeText(String(text || ''));
  } catch (e) {
    error.value = 'Copy failed. Please try again.';
  }
};

const copyLines = (lines) => copyText((lines || []).join('\n'));

const runOcr = async () => {
  if (!draftId.value) return;
  ocrLoading.value = true;
  ocrError.value = '';
  ocrText.value = '';
  ocrWipeMessage.value = '';
  try {
    const existing = await api.get(`/referral-packet-drafts/${draftId.value}/ocr`);
    const requests = existing.data?.requests || [];
    const latest = requests.find((r) => Number(r.phi_document_id) === Number(phiDocumentId.value)) || requests[0];
    if (latest?.status === 'completed' && latest?.result_text) {
      ocrRequestId.value = latest.id;
      ocrText.value = latest.result_text || '';
      if (ocrText.value) {
        maybeAutofillName(ocrText.value);
      }
      return;
    }
    if (latest?.status && ['queued', 'processing'].includes(String(latest.status))) {
      ocrError.value = latest.error_message || 'OCR already queued. Please wait a moment.';
      return;
    }
    const req = await api.post(`/referral-packet-drafts/${draftId.value}/ocr`, {
      phiDocumentId: phiDocumentId.value || null
    });
    ocrRequestId.value = req.data?.request?.id || null;
    const result = await api.post(`/referral-packet-drafts/${draftId.value}/ocr/${ocrRequestId.value}/process`);
    const request = result.data?.request || {};
    if (request.status && request.status !== 'completed') {
      ocrError.value = request.error_message || 'OCR failed. Please try again later.';
      ocrText.value = '';
      return;
    }
    ocrText.value = request.result_text || '';
    showRawOcr.value = false;
    if (ocrText.value) {
      maybeAutofillName(ocrText.value);
    }
  } catch (e) {
    ocrError.value = e.response?.data?.error?.message || 'OCR failed. Please try again later.';
  } finally {
    ocrLoading.value = false;
  }
};

const clearOcr = async () => {
  if (!draftId.value || !ocrRequestId.value) return;
  if (!window.confirm('Wipe extracted info for this packet? This cannot be undone.')) return;
  ocrClearing.value = true;
  ocrError.value = '';
  ocrWipeMessage.value = '';
  try {
    await api.post(`/referral-packet-drafts/${draftId.value}/ocr/${ocrRequestId.value}/clear`);
    ocrText.value = '';
    ocrWipeMessage.value = 'Extracted info wiped.';
  } catch (e) {
    ocrError.value = e.response?.data?.error?.message || 'Failed to wipe extracted info.';
  } finally {
    ocrClearing.value = false;
  }
};


const applyInitials = async () => {
  if (!draftId.value || !abbreviatedName.value) return;
  ocrLoading.value = true;
  ocrError.value = '';
  try {
    if (!ocrRequestId.value) {
      ocrError.value = 'Please run OCR once before setting initials.';
      return;
    }
    await api.post(`/referral-packet-drafts/${draftId.value}/ocr/${ocrRequestId.value}/identify`, {
      firstName: firstName.value,
      lastName: lastName.value
    });
    initialsSet.value = true;
  } catch (e) {
    ocrError.value = e.response?.data?.error?.message || 'Failed to set initials.';
  } finally {
    ocrLoading.value = false;
  }
};

const handleSubmitClient = async () => {
  if (!draftId.value || submittingClient.value) return;
  if ((matchReviewComplete.value || clientMatches.value.length) && !matchChoice.value) { error.value = 'Select a matching client or confirm a different child first.'; return; }
  submittingClient.value = true;
  error.value = '';
  success.value = '';
  try {
    const d = new Date();
    const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const payload = {
      reviewOnly: !props.existingClientId && !matchReviewComplete.value && !clientMatches.value.length,
      submissionDate: submissionDate.value || ymd,
      uploadNote: String(uploadNote.value || '').trim() || null,
      firstName: String(firstName.value || '').trim() || null,
      lastName: String(lastName.value || '').trim() || null,
      existingClientId: props.existingClientId || (matchChoice.value && matchChoice.value !== 'new' ? Number(matchChoice.value) : undefined),
      reviewedMatchIds: matchChoice.value === 'new' ? clientMatches.value.map(match => match.id) : undefined
    };
    const response = await api.post(`/organizations/${uploadOrganizationSlug.value}/upload-referral/${draftId.value}/submit`, payload);
    if (response.data.reviewComplete) {
      clientMatches.value = response.data.matches || []; matchReviewComplete.value = true; matchChoice.value = '';
      success.value = 'Review the matching results, then confirm the client for this packet.'; return;
    }
    success.value = response.data.attachedExisting ? 'Packet attached to the selected client.' : 'Client created successfully from referral packet.';
    submittedClientId.value = response.data.clientId || response.data.client?.id || null;
    submittedTaskNeedsReview.value = !!response.data.taskNeedsReview;
    clientSubmitted.value = true;
    pdfPreviewKey.value += 1;
    emit('uploaded', response.data);
    emit('submitted', response.data);
  } catch (err) {
    if (err.response?.data?.error?.code === 'packet_client_match_review') { clientMatches.value = err.response.data.matches || []; matchChoice.value = ''; }
    error.value = err.response?.data?.error?.message || 'Failed to submit client. Please try again.';
  } finally {
    submittingClient.value = false;
  }
};
</script>

<style scoped>
.pending-packet-message { padding: 14px; margin-bottom: 16px; background: #fff3cd; border: 1px solid #b7791f; border-radius: 8px; color: #663c00; }
.pending-packet-message p { margin: 8px 0 0; }
.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.modal-content {
  background: white;
  border-radius: 12px;
  padding: 0;
  max-width: 600px;
  width: 90%;
  max-height: 90vh;
  overflow-y: auto;
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.2);
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 24px 32px;
  border-bottom: 2px solid var(--border);
}

.modal-header h2 {
  margin: 0;
  color: var(--text-primary);
}

.btn-close {
  background: none;
  border: none;
  font-size: 32px;
  color: var(--text-secondary);
  cursor: pointer;
  padding: 0;
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  transition: all 0.2s;
}

.btn-close:hover {
  background: var(--bg-alt);
  color: var(--text-primary);
}

.modal-body {
  padding: 32px;
}

.upload-form {
  width: 100%;
}

.auth-panel {
  margin-top: 20px;
  padding: 16px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: #f9fafb;
}

.ocr-panel {
  margin-top: 24px;
  padding-top: 20px;
  border-top: 1px solid var(--border);
}

.ocr-extracted {
  margin-top: 12px;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: #fafafa;
}

.ocr-extracted-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.ocr-toggle {
  margin: 8px 0 12px;
}

.checkbox-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--text-secondary);
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}


.ocr-actions {
  display: flex;
  gap: 10px;
  margin-bottom: 12px;
}

.ocr-text {
  width: 100%;
  min-height: 180px;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px;
  font-size: 13px;
  margin-bottom: 12px;
}

.profile-builder {
  margin-top: 12px;
  display: grid;
  gap: 10px;
}

.ocr-section {
  margin-top: 14px;
}

.answer-list {
  display: grid;
  gap: 6px;
}

.answer-row {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: #fff;
}

.qa-list .answer-row {
  background: #f8fafc;
}

.psc-summary {
  display: grid;
  gap: 4px;
  font-size: 13px;
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 8px;
}

.btn-xs {
  padding: 2px 6px;
  font-size: 11px;
  line-height: 1.2;
}

.abbr-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.abbr-code {
  font-weight: 700;
  letter-spacing: 1px;
  background: var(--bg-alt);
  border: 1px solid var(--border);
  padding: 6px 10px;
  border-radius: 6px;
}

.muted {
  color: var(--text-secondary);
}
.form-group {
  margin-bottom: 24px;
}

.upload-note-group .optional {
  font-weight: normal;
  color: var(--text-secondary);
  font-size: 0.9em;
}

.name-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.name-input {
  width: 100%;
}

.upload-note-input {
  width: 100%;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px 12px;
  font-size: 14px;
  resize: vertical;
  min-height: 56px;
}

.upload-note-hint {
  font-size: 12px;
  margin-top: 6px;
  margin-bottom: 0;
}

.file-label {
  display: block;
  width: 100%;
}

.file-input-area {
  border: 2px dashed var(--border);
  border-radius: 12px;
  padding: 60px 40px;
  text-align: center;
  cursor: pointer;
  transition: all 0.3s;
  background: var(--bg-alt);
}

.file-input-area:hover {
  border-color: var(--primary);
  background: white;
}

.file-input-area.dragover {
  border-color: var(--primary);
  background: rgba(var(--primary-rgb, 198, 154, 43), 0.1);
}

.file-input-area input[type="file"] {
  position: absolute;
  width: 0;
  height: 0;
  opacity: 0;
  overflow: hidden;
  z-index: -1;
}

.file-placeholder,
.file-selected {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}

.file-icon {
  font-size: 48px;
  line-height: 1;
}

.file-placeholder p,
.file-selected p {
  margin: 0;
  color: var(--text-primary);
  font-size: 16px;
}

.file-hint {
  font-size: 14px;
  color: var(--text-secondary);
}

.file-hint-sub {
  font-size: 12px;
  color: var(--text-secondary);
  margin-top: 4px;
  opacity: 0.9;
}

.images-mode .image-list {
  list-style: none;
  padding: 0;
  margin: 12px 0;
  max-height: 120px;
  overflow-y: auto;
  text-align: left;
}

.images-mode .image-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 10px;
  margin: 4px 0;
  background: var(--bg-alt);
  border-radius: 6px;
  font-size: 13px;
}

.images-mode .btn-remove {
  background: none;
  border: none;
  color: var(--text-secondary);
  cursor: pointer;
  font-size: 18px;
  line-height: 1;
  padding: 0 6px;
}

.images-mode .btn-remove:hover {
  color: var(--danger, #c33);
}

.file-size {
  font-size: 14px;
  color: var(--text-secondary);
}

.error-message {
  background: #fee;
  color: #c33;
  padding: 12px 16px;
  border-radius: 8px;
  margin-bottom: 16px;
  border: 1px solid #fcc;
}

.success-message {
  background: #efe;
  color: #3c3;
  padding: 12px 16px;
  border-radius: 8px;
  margin-bottom: 16px;
  border: 1px solid #cfc;
}

.form-actions {
  display: flex;
  gap: 12px;
  justify-content: flex-end;
  margin-top: 24px;
}

.form-actions-primary {
  margin-top: 12px;
  margin-bottom: 8px;
  flex-wrap: wrap;
}

.btn {
  padding: 12px 24px;
  border: none;
  border-radius: 8px;
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
}

.btn-primary {
  background: var(--primary);
  color: white;
}

.btn-primary:hover:not(:disabled) {
  background: var(--primary-dark, var(--primary));
  transform: translateY(-1px);
}

.btn-primary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.btn-secondary {
  background: var(--bg-alt);
  color: var(--text-primary);
}

.btn-secondary:hover {
  background: var(--border);
}
.scb-intake-workspace .modal-header h2 { color: var(--intake-heading); }
.scb-intake-workspace .btn-primary { background: var(--intake-accent); }
.scb-intake-workspace .btn-primary:hover:not(:disabled) { background: var(--intake-accent-hover); }
.scb-intake-workspace .btn-secondary { background: var(--intake-button-bg); color: var(--intake-ink); }
.scb-intake-workspace .btn-secondary:hover:not(:disabled) { background: var(--intake-button-hover); }
</style>
