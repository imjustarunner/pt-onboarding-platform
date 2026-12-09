<template>
  <div class="pdf-preview">
    <div class="toolbar">
      <div class="toolbar-left">
        <button type="button" class="btn btn-sm btn-secondary" @click="previousPage" :disabled="loading || currentPage <= 1">
          Previous
        </button>
        <button type="button" class="btn btn-sm btn-secondary" @click="nextPage" :disabled="loading || currentPage >= totalPages">
          Next
        </button>
        <span class="page-indicator" v-if="totalPages > 0">Page {{ currentPage }} / {{ totalPages }}</span>
      </div>
      <div class="toolbar-right">
        <button type="button" class="btn btn-sm btn-secondary" @click="zoomOut" :disabled="loading">−</button>
        <span class="zoom-indicator">{{ Math.round(scale * 100) }}%</span>
        <button type="button" class="btn btn-sm btn-secondary" @click="zoomIn" :disabled="loading">+</button>
      </div>
    </div>

    <div class="viewer" ref="containerRef">
      <div v-if="loading" class="loading">Loading PDF…</div>
      <div v-else-if="error" class="error">{{ error }}</div>
      <div v-else class="canvas-layer">
        <canvas ref="canvasRef" class="pdf-canvas"></canvas>
        <div
          v-if="highlightBoxStyle"
          class="pdf-highlight-box"
          :style="highlightBoxStyle"
          data-testid="pdf-highlight-region"
          role="presentation"
        >
          <span v-if="highlightRegion?.label" class="pdf-highlight-label">{{ highlightRegion.label }}</span>
        </div>
        <button
          v-for="marker in markers"
          :key="marker.id"
          :data-marker-id="marker.id"
          class="pdf-marker"
          :class="{
            active: marker.id === activeMarkerId,
            checkbox: marker.type === 'checkbox',
            checked: marker.type === 'checkbox' && marker.checked
          }"
          :style="markerStyles[marker.id] || { display: 'none' }"
          type="button"
          @click.stop="emit('marker-click', marker)"
          :aria-label="marker.label || 'Custom field'"
        >
          <span v-if="marker.type === 'checkbox'" class="marker-checkbox" aria-hidden="true">✓</span>
          <span v-else class="marker-label">{{ marker.label || marker.type || 'Field' }}</span>
        </button>
      </div>
    </div>

    <div class="toolbar toolbar-bottom">
      <div class="toolbar-left">
        <button type="button" class="btn btn-sm btn-secondary" @click="previousPage" :disabled="loading || currentPage <= 1">
          Previous
        </button>
        <button type="button" class="btn btn-sm btn-secondary" @click="nextPage" :disabled="loading || currentPage >= totalPages">
          Next
        </button>
        <span class="page-indicator" v-if="totalPages > 0">Page {{ currentPage }} / {{ totalPages }}</span>
      </div>
      <div class="toolbar-right">
        <button type="button" class="btn btn-sm btn-secondary" @click="zoomOut" :disabled="loading">−</button>
        <span class="zoom-indicator">{{ Math.round(scale * 100) }}%</span>
        <button type="button" class="btn btn-sm btn-secondary" @click="zoomIn" :disabled="loading">+</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { openInlinePdf } from '../../utils/inlinePdf.js';

const props = defineProps({
  pdfUrl: { type: String, default: '' },
  pdfBytes: { type: Uint8Array, default: null },
  markers: { type: Array, default: () => [] },
  activeMarkerId: { type: String, default: null },
  highlightRegion: { type: Object, default: null }
});

const emit = defineEmits(['loaded', 'page-change', 'marker-click', 'preview-error']);

const containerRef = ref(null);
const canvasRef = ref(null);

const loading = ref(true);
const error = ref('');
const currentPage = ref(1);
const totalPages = ref(0);
const scale = ref(1.0);
const markerStyles = ref({});
const highlightBoxStyle = ref(null);

let pdfDoc = null;
let loadingTask = null;
let loadGeneration = 0;
let activeRender = null;
let renderGeneration = 0;
let firstPageReported = false;
let didInitialFit = false;
let userZoomed = false;
let lastViewport = null;
let lastViewportBase = null;

const fitToWidth = (page) => {
  if (!containerRef.value) return;
  const viewportAt1 = page.getViewport({ scale: 1.0 });
  const containerWidth = Math.max(1, containerRef.value.clientWidth - 2);
  const nextScale = containerWidth / viewportAt1.width;
  // Clamp to avoid extreme zoom. Allow more auto-upscale so it snaps to width.
  scale.value = Math.min(3, Math.max(0.2, nextScale));
};

const renderPage = async (pageNum) => {
  if (!pdfDoc) return false;
  const document = pdfDoc;
  const request = ++renderGeneration;
  const priorRender = activeRender;
  priorRender?.cancel();
  try {
    // PDF.js can reject if a previous task still owns the same canvas.
    await priorRender?.promise.catch(() => {});
    await nextTick();
    const canvas = canvasRef.value;
    if (!canvas || request !== renderGeneration) return false;

    const page = await document.getPage(pageNum);
    if (request !== renderGeneration) return false;
    // Auto-fit width only once (initial load), and never override user zoom.
    if (!didInitialFit && !userZoomed) {
      fitToWidth(page);
      didInitialFit = true;
    }
    const viewportBase = page.getViewport({ scale: 1.0 });
    const viewport = page.getViewport({ scale: scale.value });
    lastViewportBase = viewportBase;
    lastViewport = viewport;

    const ctx = canvas.getContext('2d');
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.ceil(viewport.width * pixelRatio);
    canvas.height = Math.ceil(viewport.height * pixelRatio);
    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${viewport.height}px`;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    activeRender = page.render({ canvasContext: ctx, viewport, transform: [pixelRatio, 0, 0, pixelRatio, 0, 0] });
    await activeRender.promise;
    if (request !== renderGeneration) return false;
    updateMarkerStyles();
    updateHighlightStyle();
    if (containerRef.value) {
      if (highlightBoxStyle.value && props.highlightRegion && Number(props.highlightRegion.page || 1) === currentPage.value) {
        const topPx = parseFloat(highlightBoxStyle.value.top) || 0;
        containerRef.value.scrollTop = Math.max(0, topPx - Math.round((containerRef.value.clientHeight || 400) * 0.3));
      } else {
        containerRef.value.scrollTop = 0;
        containerRef.value.scrollLeft = 0;
      }
    }
    if (!firstPageReported && pageNum === 1 && document === pdfDoc) {
      firstPageReported = true;
      emit('loaded', { totalPages: totalPages.value });
    }
    return true;
  } catch (e) {
    if (request === renderGeneration) {
      console.error('PDF render error:', e);
      error.value = e?.message || 'Failed to render PDF';
      emit('preview-error');
    }
    return false;
  } finally {
    if (request === renderGeneration) activeRender = null;
  }
};

const updateMarkerStyles = () => {
  if (!canvasRef.value || !lastViewport) return;
  const canvas = canvasRef.value;
  const canvasWidth = lastViewport.width;
  const canvasHeight = lastViewport.height;
  const baseViewport = lastViewportBase || lastViewport;
  const baseWidth = baseViewport.width || lastViewport.width;
  const baseHeight = baseViewport.height || lastViewport.height;
  const styles = {};
  const pageMarkers = (props.markers || []).filter((m) => (m.page || 1) === currentPage.value);

  pageMarkers.forEach((marker) => {
    if (marker.x === null || marker.y === null) return;
    const pdfYFromTop = baseHeight - marker.y;
    const canvasX = (marker.x / baseWidth) * canvasWidth;
    const canvasY = (pdfYFromTop / baseHeight) * canvasHeight;
    const canvasWidthPdf = (marker.width / baseWidth) * canvasWidth;
    const canvasHeightPdf = (marker.height / baseHeight) * canvasHeight;
    const previewTop = canvasY - canvasHeightPdf;
    styles[marker.id] = {
      left: `${canvasX}px`,
      top: `${previewTop}px`,
      width: `${canvasWidthPdf}px`,
      height: `${canvasHeightPdf}px`
    };
  });
  markerStyles.value = styles;
};

const updateHighlightStyle = () => {
  const region = props.highlightRegion;
  if (!region || !lastViewport || Number(region.page || 1) !== Number(currentPage.value)) {
    highlightBoxStyle.value = null;
    return;
  }
  const cw = lastViewport.width;
  const ch = lastViewport.height;
  const x = Math.max(0, Math.min(1, Number(region.x ?? 0)));
  const y = Math.max(0, Math.min(1, Number(region.y ?? 0)));
  const w = Math.max(0.03, Math.min(1 - x, Number(region.width ?? 0.25)));
  const h = Math.max(0.02, Math.min(1 - y, Number(region.height ?? 0.04)));
  highlightBoxStyle.value = {
    left: `${Math.max(0, x * cw - 4)}px`,
    top: `${Math.max(0, y * ch - 3)}px`,
    width: `${Math.min(cw, w * cw + 8)}px`,
    height: `${Math.min(ch, h * ch + 6)}px`
  };
};

const loadPdf = async () => {
  const generation = ++loadGeneration;
  renderGeneration++;
  activeRender?.cancel();
  loadingTask?.destroy().catch(() => {});
  loadingTask = null;
  if (!props.pdfUrl && !props.pdfBytes) return;
  loading.value = true;
  error.value = '';
  currentPage.value = 1;
  totalPages.value = 0;
  firstPageReported = false;
  pdfDoc = null;
  didInitialFit = false;
  userZoomed = false;
  lastViewport = null;

  try {
    loadingTask = openInlinePdf({ url: props.pdfUrl, bytes: props.pdfBytes, withCredentials: true });
    const document = await loadingTask.promise;
    if (generation !== loadGeneration) return;
    pdfDoc = document;
    totalPages.value = pdfDoc.numPages;
    loading.value = false;
    await nextTick();
    await renderPage(1);
  } catch (e) {
    if (generation !== loadGeneration) return;
    console.error('PDF load error:', e);
    error.value = e?.message || 'Failed to load PDF';
    emit('preview-error');
    loading.value = false;
  }
};

const previousPage = async () => {
  if (currentPage.value <= 1) return;
  currentPage.value -= 1;
  await renderPage(currentPage.value);
  emit('page-change', { currentPage: currentPage.value, totalPages: totalPages.value });
};

const nextPage = async () => {
  if (currentPage.value >= totalPages.value) return;
  currentPage.value += 1;
  await renderPage(currentPage.value);
  emit('page-change', { currentPage: currentPage.value, totalPages: totalPages.value });
};

const goToPage = async (pageNum) => {
  if (!pdfDoc) return;
  const target = Math.max(1, Math.min(Number(pageNum) || 1, totalPages.value || 1));
  const changed = target !== currentPage.value;
  currentPage.value = target;
  await renderPage(currentPage.value);
  if (changed) {
    emit('page-change', { currentPage: currentPage.value, totalPages: totalPages.value });
  }
};

const focusMarker = async (markerId, pageNum = null) => {
  const id = String(markerId || '').trim();
  if (!id) return;
  if (pageNum !== null && pageNum !== undefined) {
    await goToPage(pageNum);
  } else {
    await renderPage(currentPage.value);
  }
  await nextTick();
  const el = containerRef.value?.querySelector?.(`[data-marker-id="${id}"]`);
  if (el?.scrollIntoView) {
    el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
  }
};

const zoomIn = async () => {
  userZoomed = true;
  scale.value = Math.min(3.0, scale.value + 0.15);
  await renderPage(currentPage.value);
};

const zoomOut = async () => {
  userZoomed = true;
  scale.value = Math.max(0.25, scale.value - 0.15);
  await renderPage(currentPage.value);
};

watch([() => props.pdfUrl, () => props.pdfBytes], loadPdf, { immediate: true });

watch(
  () => [props.markers, currentPage.value, scale.value],
  () => {
    updateMarkerStyles();
    updateHighlightStyle();
  },
  { deep: true }
);

watch(
  () => props.highlightRegion,
  async (region) => {
    if (!region) {
      highlightBoxStyle.value = null;
      return;
    }
    const targetPage = Math.max(1, Number(region.page || 1));
    if (pdfDoc && targetPage !== currentPage.value) {
      await goToPage(targetPage);
    } else {
      updateHighlightStyle();
      if (containerRef.value && highlightBoxStyle.value) {
        const topPx = parseFloat(highlightBoxStyle.value.top) || 0;
        containerRef.value.scrollTop = Math.max(0, topPx - Math.round((containerRef.value.clientHeight || 400) * 0.3));
      }
    }
  },
  { deep: true }
);

defineExpose({
  goToPage,
  focusMarker,
  goToNextPage: nextPage,
  goToPreviousPage: previousPage
});

let resizeObserver;
const refit = () => {
  if (!pdfDoc || userZoomed) return;
  didInitialFit = false;
  renderPage(currentPage.value);
};
onMounted(() => {
  resizeObserver = new ResizeObserver(refit);
  if (containerRef.value) resizeObserver.observe(containerRef.value);
  window.addEventListener('resize', refit);
});
onBeforeUnmount(() => {
  loadGeneration++;
  renderGeneration++;
  activeRender?.cancel();
  loadingTask?.destroy().catch(() => {});
  resizeObserver?.disconnect();
  window.removeEventListener('resize', refit);
  pdfDoc?.destroy();
});

</script>

<style scoped>
.toolbar .btn { border: 1px solid #bbcfc8; border-radius: 8px; background: #fff; color: #174f42; padding: 7px 12px; font: inherit; cursor: pointer; }
.toolbar .btn:disabled { opacity: .45; cursor: default; }
.toolbar .btn:focus-visible { outline: 3px solid #83baaa; outline-offset: 2px; }

.pdf-preview {
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
}

.toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  width: 100%;
  padding: 8px 12px;
  background: #f8f9fa;
  border: 1px solid var(--border, #ddd);
  border-radius: 8px;
}

.toolbar-left,
.toolbar-right {
  display: flex;
  align-items: center;
  gap: 8px;
}

.page-indicator,
.zoom-indicator {
  font-size: 12px;
  color: var(--text-secondary);
  font-weight: 600;
}

.viewer {
  border: 1px solid var(--border, #ddd);
  border-radius: 8px;
  background: white;
  height: 65vh;
  min-height: 360px;
  overflow: auto;
  padding: 0;
  width: 100%;
}

.canvas-layer {
  position: relative;
  display: inline-block;
}

.pdf-canvas {
  display: block;
  margin: 0;
  background: white;
}

.pdf-marker {
  position: absolute;
  border: 2px dashed #ff8c00;
  background: rgba(255, 140, 0, 0.12);
  color: #8a4a00;
  font-size: 10px;
  line-height: 1.2;
  padding: 0;
  margin: 0;
  display: flex;
  align-items: flex-start;
  justify-content: flex-start;
  cursor: pointer;
  z-index: 2;
}

.pdf-marker.active {
  border-color: #1f4e79;
  background: rgba(31, 78, 121, 0.14);
  color: #1f4e79;
}

.pdf-marker.checkbox {
  border: 3px solid #1f4e79;
  background: rgba(31, 78, 121, 0.18);
  box-shadow: 0 0 0 2px rgba(31, 78, 121, 0.2);
  min-width: 22px;
  min-height: 22px;
  align-items: center;
  justify-content: center;
}

.pdf-marker.checkbox .marker-checkbox {
  font-size: 16px;
  line-height: 1;
  font-weight: 700;
  color: #1f4e79;
  opacity: 0;
}

.pdf-marker.checkbox.checked .marker-checkbox {
  opacity: 1;
}

.marker-label {
  background: rgba(255, 255, 255, 0.9);
  padding: 2px 4px;
  border-radius: 3px;
  pointer-events: none;
  white-space: nowrap;
}

.pdf-highlight-box {
  position: absolute;
  pointer-events: none;
  border: 2.5px solid #2563eb;
  background: rgba(59, 130, 246, 0.16);
  border-radius: 4px;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.18);
  z-index: 6;
  transition: left 120ms ease, top 120ms ease, width 120ms ease, height 120ms ease;
}

.pdf-highlight-label {
  position: absolute;
  top: -20px;
  left: 0;
  background: #1d4ed8;
  color: #ffffff;
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  padding: 3px 6px;
  border-radius: 3px;
  white-space: nowrap;
}

.loading,
.error {
  padding: 24px;
  text-align: center;
  color: var(--text-secondary, #666);
}

.error {
  color: var(--error-color, #dc3545);
}
</style>

