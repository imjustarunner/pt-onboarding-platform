<template>
  <div class="cdg">
    <div class="cdg-head">
      <h4 class="cdg-title">Documents &amp; session materials</h4>
      <p class="hint">
        Smart ROI, Smart Disclosure, HIPAA and other master-packet sections, the branded full packet, clinical summary, and enrollment answers.
      </p>
    </div>

    <div v-if="openError" class="error" role="alert">{{ openError }}</div>
    <div v-if="openFallbackUrl" class="cdg-fallback">
      <a :href="openFallbackUrl" target="_blank" rel="noopener">Open document</a>
    </div>

    <div v-if="loading" class="muted">Loading documents…</div>
    <div v-else-if="error" class="error">{{ error }}</div>
    <div v-else class="cdg-list">
      <article
        v-for="card in cards"
        :key="card.id"
        class="cdg-card"
        :class="{
          'cdg-card--missing': card.missing,
          'cdg-card--packet': card.kind === 'packet' && !card.missing
        }"
      >
        <div class="cdg-card__kicker">{{ card.kindLabel || card.kind }}</div>
        <strong class="cdg-card__title">{{ card.title }}</strong>
        <div class="cdg-card__meta muted tiny">
          <span v-if="card.signedAt">Signed {{ formatAuditTimestamp(card.signedAt) }}</span>
          <span v-if="card.uploadedAt">{{ card.eventLabel || 'Uploaded' }} {{ formatAuditTimestamp(card.uploadedAt) }}</span>
          <span v-else-if="card.missing">Not on file</span>
          <span v-if="card.hasSignature" class="cdg-sig">Signature on file</span>
          <span v-if="card.kind === 'session_material' && card.available === false">Opening is unavailable. Open the session’s Supporting materials for security scan and retention status and recovery.</span>
        </div>
        <div class="cdg-card__actions">
          <button
            v-if="canProcessPaper && currentPaperDocumentId && [`paper-${currentPaperDocumentId}`, `phi-${currentPaperDocumentId}`].includes(card.viewKey || card.id)"
            type="button"
            class="btn btn-primary btn-sm"
            @click="$emit('process-paper')"
          >Process paper packet</button>
          <select
            v-if="canReclassifyDocuments && phiDocumentIdForCard(card)"
            class="cdg-type-select"
            :aria-label="`Change document type for ${card.title || 'document'}`"
            :disabled="reclassifyingId === phiDocumentIdForCard(card)"
            :value="currentClassificationForCard(card)"
            @change="reclassifyCard(card, $event.target.value)"
          >
            <option value="enrollment_packet">Type: Enrollment packet</option>
            <option value="supporting_document">Type: Supporting document</option>
            <option value="client_document">Type: Client document</option>
          </select>
          <button
            v-if="card.viewKey"
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="opening || card.available === false"
            @click="openViewKey(card.viewKey)"
          >
            View
          </button>
        </div>
      </article>
    </div>

    <div
      v-if="selectedPacket"
      class="modal-overlay"
      @click.self="selectedPacket = null"
    >
      <div class="modal signed-packet-modal" @click.stop>
        <div class="modal-header">
          <strong>
            Enrollment packet
            <span v-if="selectedPacket.packet_version">— V{{ selectedPacket.packet_version }}</span>
          </strong>
          <button class="btn btn-secondary btn-sm" type="button" @click="selectedPacket = null">Close</button>
        </div>
        <div class="modal-body">
          <p class="hint">
            Signed {{ formatAuditTimestamp(selectedPacket.signed_at) }}
            <span v-if="selectedPacket.master_form_version">
              · Digital form V{{ selectedPacket.master_form_version }}
            </span>
          </p>
          <ul class="signed-packet-contents">
            <li v-for="(c, idx) in (selectedPacket.contents || [])" :key="idx">
              <strong>{{ c.label || c.type }}</strong>
              <span class="muted"> — {{ c.type }}</span>
              <button
                v-if="c.viewKey || c.phiDocumentId"
                class="btn btn-secondary btn-sm"
                type="button"
                style="margin-left:8px;"
                @click="openViewKey(c.viewKey || `phi-${c.phiDocumentId}`)"
              >
                Open
              </button>
            </li>
          </ul>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import api from '../../../services/api';
import { formatAuditTimestamp } from '../../../utils/formatDate.js';
import { operationalClientDocuments } from '../../../utils/operationalClientDocuments.js';
import { enrollmentReceiptCards } from '../../../utils/enrollmentReceiptCards.js';
import { openEnrollmentReceipt } from '../../../utils/openEnrollmentReceipt.js';

const props = defineProps({
  clientId: { type: [Number, String], required: true },
  operationalOnly: Boolean,
  school: Boolean,
  paperPacket: Boolean,
  canProcessPaper: Boolean,
  canReclassifyDocuments: Boolean,
  currentPaperDocumentId: { type: Number, default: null }
});
const emit = defineEmits(['process-paper', 'document-reclassified']);

const loading = ref(false);
const opening = ref(false);
const reclassifyingId = ref(null);
const error = ref('');
const openError = ref('');
const openFallbackUrl = ref('');

function phiDocumentIdForCard(card) {
  const key = String(card?.viewKey || card?.id || '');
  const m = key.match(/^(?:phi|paper)-(\d+)$/);
  return m ? Number(m[1]) : null;
}

function currentClassificationForCard(card) {
  const docId = phiDocumentIdForCard(card);
  const rawType = String(card?.documentType || card?.document_type || card?.kind || '').toLowerCase();
  if (rawType === 'paper_enrollment_packet' || (docId && Number(props.currentPaperDocumentId) === docId && rawType !== 'school_supporting_document')) {
    return 'enrollment_packet';
  }
  if (rawType === 'school_supporting_document' || rawType.includes('supporting')) {
    return 'supporting_document';
  }
  return 'client_document';
}

async function reclassifyCard(card, nextClassification) {
  const docId = phiDocumentIdForCard(card);
  if (!docId || !nextClassification) return;
  reclassifyingId.value = docId;
  openError.value = '';
  try {
    await api.post(`/clients/${Number(props.clientId)}/paper-packet-processing/documents/${docId}/classification`, {
      classification: nextClassification,
      allowAnyDocument: true
    });
    await loadArtifacts();
    emit('document-reclassified', { documentId: docId, classification: nextClassification });
  } catch (e) {
    openError.value = e?.response?.data?.error?.message || 'Could not change document type.';
  } finally {
    reclassifyingId.value = null;
  }
}
const artifacts = ref([]);
const signedPackets = ref([]);
const selectedPacket = ref(null);

const cards = computed(() => artifacts.value || []);

let loadVersion = 0;
async function loadArtifacts() {
  const version = ++loadVersion;
  artifacts.value = []; signedPackets.value = []; selectedPacket.value = null; openError.value = ''; openFallbackUrl.value = '';
  const id = Number(props.clientId || 0);
  if (!id) { loading.value = false; return; }
  loading.value = true;
  error.value = '';
  try {
    if (props.operationalOnly) {
      const operational = await operationalClientDocuments(api,id,{school:props.school||props.paperPacket});
      if (version === loadVersion) artifacts.value = operational;
      return;
    }
    const resp = await api.get(`/phi-documents/clients/${id}/chart-artifacts`, { skipGlobalLoading: true });
    if (version !== loadVersion) return;
    artifacts.value = Array.isArray(resp.data?.artifacts) ? resp.data.artifacts : [];
    signedPackets.value = Array.isArray(resp.data?.packets) ? resp.data.packets : [];
  } catch (e) {
    if (version !== loadVersion) return;
    if (e.response?.status === 403) {
      try {
        const receipts = await api.get(`/phi-documents/clients/${id}/enrollment-receipts`, { skipGlobalLoading: true });
        if (version !== loadVersion) return;
        artifacts.value = enrollmentReceiptCards(receipts.data);
        signedPackets.value = [];
        error.value = artifacts.value.length ? '' : 'No signed enrollment receipt is on this chart yet.';
        return;
      } catch (receiptError) {
        if (version !== loadVersion) return;
        error.value = receiptError.response?.data?.error?.message || 'Could not open the enrollment receipt.';
        artifacts.value = [];
        signedPackets.value = [];
        return;
      }
    }
    error.value = e.response?.data?.error?.message || 'Failed to load documents';
    artifacts.value = [];
    signedPackets.value = [];
  } finally {
    if (version === loadVersion) loading.value = false;
  }
}

function closePopupQuietly(popup) {
  if (!popup || popup.closed) return;
  try { popup.close(); } catch { /* ignore */ }
}

function writePopupLoading(popup) {
  if (!popup || popup.closed) return;
  try {
    popup.document.open();
    popup.document.write(
      '<!doctype html><title>Loading document…</title>' +
      '<body style="font-family:system-ui,sans-serif;padding:24px;color:#334155">' +
      '<p>Loading document…</p></body>'
    );
    popup.document.close();
  } catch {
    // ignore
  }
}

function navigateToUrl(url, popup) {
  if (!url) return false;
  if (popup && !popup.closed) {
    try {
      try { popup.opener = null; } catch { /* ignore */ }
      popup.location.href = url;
      return true;
    } catch {
      // fall through
    }
  }
  const opened = window.open(url, '_blank');
  if (opened) {
    try { opened.opener = null; } catch { /* ignore */ }
    return true;
  }
  return false;
}

async function openPacketById(packetId) {
  const existing = (signedPackets.value || []).find((p) => Number(p.id) === Number(packetId));
  try {
    const resp = await api.get(`/phi-documents/signed-school-packets/${packetId}`, { skipGlobalLoading: true });
    selectedPacket.value = resp.data?.packet || existing || null;
  } catch {
    selectedPacket.value = existing || null;
  }
}

async function openViewKey(viewKey) {
  const key = String(viewKey || '').trim();
  const clientId = Number(props.clientId || 0);
  if (!key || !clientId) return;
  openError.value = '';
  openFallbackUrl.value = '';

  if (key.startsWith('packet-')) {
    await openPacketById(Number(key.slice(7)));
    return;
  }
  if (key.startsWith('receipt-')) {
    opening.value = true;
    try {
      const result = await openEnrollmentReceipt(key.slice(8));
      if (!result.ok) {
        openError.value = result.error;
        openFallbackUrl.value = result.fallbackUrl || '';
      }
    } finally {
      opening.value = false;
    }
    return;
  }

  const popup = window.open('about:blank', '_blank');
  if (popup) writePopupLoading(popup);

  opening.value = true;
  try {
    const resp = await api.get(
      key.startsWith('school-file-') ? `/phi-documents/school-attachments/${Number(key.slice(12))}/view` : key.startsWith('paper-') ? `/clients/${clientId}/paper-packet-processing/documents/${Number(key.slice(6))}/view` : key.startsWith('signed-roi-') ? `/clients/${clientId}/school-roi-documents/${Number(key.slice(11))}/view` : `/phi-documents/clients/${clientId}/chart-artifacts/${encodeURIComponent(key)}/view`,
      {
        responseType: 'blob',
        skipGlobalLoading: true,
        params: { theme: document.documentElement.getAttribute('data-theme') || '' }
      }
    );
    const contentType = String(resp.headers?.['content-type'] || '').toLowerCase();
    if (contentType.includes('application/json')) {
      const raw = await resp.data.text();
      const data = JSON.parse(raw);
      if (data?.packet) {
        closePopupQuietly(popup);
        selectedPacket.value = data.packet;
        return;
      }
      const url = data?.url;
      if (!url) throw new Error('Could not get a download link for this document.');
      const opened = navigateToUrl(url, popup);
      if (!opened) {
        closePopupQuietly(popup);
        openFallbackUrl.value = url;
        openError.value = 'Your browser blocked a new tab. Use the link below, or allow pop-ups for this site.';
      }
      return;
    }
    const blob = resp.data instanceof Blob
      ? resp.data
      : new Blob([resp.data], { type: contentType || 'application/octet-stream' });
    const blobUrl = URL.createObjectURL(blob);
    const opened = navigateToUrl(blobUrl, popup);
    if (!opened) {
      closePopupQuietly(popup);
      openFallbackUrl.value = blobUrl;
      openError.value = 'Your browser blocked the document tab. Use the link below to open it.';
    } else {
      setTimeout(() => URL.revokeObjectURL(blobUrl), 120_000);
    }
  } catch (e) {
    closePopupQuietly(popup);
    const data = e.response?.data;
    let message = data?.error?.message;
    if (data instanceof Blob) {
      try { message = JSON.parse(await data.text()).error?.message; } catch { /* The server response may contain no readable error. */ }
    }
    openError.value = message || 'The document could not be opened. Try again or contact support.';
  } finally {
    opening.value = false;
  }
}

function reload() {
  loadArtifacts();
}

defineExpose({ openViewKey, reload });

watch([() => props.clientId, () => props.operationalOnly, () => props.school, () => props.paperPacket], reload, {immediate:true,flush:'sync'});
onBeforeUnmount(() => { loadVersion++; });
</script>

<style scoped>
.cdg { margin-top: 12px; }
.cdg-head { margin-bottom: 10px; }
.cdg-title { margin: 0 0 4px; font-size: 14px; font-weight: 750; color: var(--text-primary); }
.cdg-list {
  display: grid;
  grid-template-columns: 1fr;
  gap: 10px;
  margin-bottom: 18px;
}
.cdg-card {
  border: 1px solid var(--border);
  background: var(--bg-card, var(--bg));
  border-radius: 12px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cdg-card--missing { opacity: 0.72; }
.cdg-card--packet {
  border-color: var(--primary);
  background: color-mix(in srgb, var(--primary) 6%, var(--bg-card, var(--bg)));
}
.cdg-card__kicker {
  font-size: 11px;
  font-weight: 750;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-secondary);
}
.cdg-card__title { font-size: 13px; color: var(--text-primary); }
.cdg-card__meta { display: flex; flex-wrap: wrap; gap: 8px; }
.cdg-sig { color: var(--primary); font-weight: 700; }
.cdg-card__actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: auto; padding-top: 6px; }
.cdg-copy-blocks { margin-top: 8px; }
.cdg-block {
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg-card, var(--bg));
  padding: 10px 12px;
  margin-bottom: 10px;
}
.cdg-block__head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.cdg-block__body {
  margin: 0;
  white-space: pre-wrap;
  font-family: inherit;
  font-size: 12px;
  max-height: 180px;
  overflow: auto;
  color: var(--text-primary);
}
.cdg-fallback { margin-bottom: 10px; }
.error { color: #b91c1c; margin-bottom: 8px; }
.modal-overlay {
  position: fixed;
  inset: 0;
  background: color-mix(in srgb, #0f172a 45%, transparent);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 40;
  padding: 16px;
}
.signed-packet-modal {
  width: min(560px, 100%);
  max-height: 80vh;
  overflow: auto;
  background: var(--bg-card, var(--bg));
  border-radius: 12px;
  padding: 16px;
}
.modal-header { display: flex; justify-content: space-between; gap: 8px; align-items: center; }
.signed-packet-contents { margin: 12px 0 0; padding-left: 18px; }
</style>

<style scoped>
.cdg-list .cdg-card{display:grid;grid-template-columns:1.3fr 2.5fr 1.4fr auto;align-items:center;gap:.75rem;min-height:unset}
.cdg-list .cdg-card__actions{margin:0;display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.cdg-type-select{font-size:12px;padding:4px 8px;border:1px solid var(--border,#cbd5e1);border-radius:6px;background:var(--bg,#ffffff);color:var(--text-primary,#1e293b)}
@media(max-width:650px){.cdg-list .cdg-card{grid-template-columns:minmax(0,1fr) auto}.cdg-list .cdg-card__title{grid-column:1/-1}}
</style>
