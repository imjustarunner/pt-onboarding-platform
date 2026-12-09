<template>
  <section class="dx-desk" aria-labelledby="dx-title">
    <header class="heading">
      <div>
        <h1 id="dx-title">Diagnosis review</h1>
        <p>Review diagnosis order and justification, one client list at a time.</p>
      </div>
      <div class="progressbox">
        <strong>{{ done }} of {{ items.length }} reviewed</strong
        ><progress :value="done" :max="items.length || 1" aria-label="Review completion" />
      </div>
    </header>
    <p v-if="error" role="alert">{{ error }}</p>
    <nav class="tabs" aria-label="Workspace views">
      <button
        v-for="tab in ['Review workspace', 'Client table']"
        :key="tab"
        class="tab"
        :aria-pressed="view === tab"
        @click="view = tab"
      >
        {{ tab }}
      </button>
    </nav>
    <p v-if="loading" role="status">Opening the practice worklist…</p>
    <div v-else-if="view === 'Client table'" class="matrix">
      <div class="matrixhead">
        <h2>Client table</h2>
        <p>{{ items.length }} lists across {{ charts }} charts</p>
      </div>
      <div class="matrixscroll">
        <table>
          <thead>
            <tr>
              <th>Client #</th>
              <th>Record type</th>
              <th>Date</th>
              <th>Count</th>
              <th>Review status</th>
              <template v-for="n in columns" :key="n"
                ><th>Diagnosis {{ n }}</th>
                <th>Justification {{ n }}</th></template
              >
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in items" :key="item.key">
              <td>
                <button class="source" :disabled="busy" @click="select(item.key)">{{ item.clientId }}</button>
              </td>
              <td>{{ item.type }}</td>
              <td>{{ item.date || 'Unrecorded' }}</td>
              <td>{{ item.entries.length }}</td>
              <td>{{ labels[item.status] }}</td>
              <template v-for="n in columns" :key="n"
                ><td class="dxcell">
                  {{ item.entries[n - 1]?.code }}<small>{{ item.entries[n - 1]?.description }}</small>
                </td>
                <td>{{ item.entries[n - 1]?.justification }}</td></template
              >
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <div v-else class="layout">
      <aside class="queue">
        <div class="queuehead">
          <h2>Client worklist</h2>
          <input
            v-model="query"
            type="search"
            placeholder="Find client #"
            aria-label="Find client number"
            @change="changeFilter"
          />
          <select v-model="filter" aria-label="Filter worklist" @change="changeFilter">
            <option value="all">All review states</option>
            <option v-for="(label, key) in labels" :key="key" :value="key">{{ label }}</option>
          </select>
        </div>
        <div class="queueitems">
          <button
            v-for="item in filtered"
            :key="item.key"
            class="queuebutton"
            :disabled="busy"
            :aria-current="active?.key === item.key"
            @click="select(item.key)"
          >
            <span class="queueline"
              ><strong>Client #{{ item.clientId }}</strong
              ><span>{{ item.entries.length }} dx</span></span
            ><span class="queuesub">{{ item.type }} · {{ item.date || 'Unrecorded' }}</span
            ><span class="queuesub">{{ labels[item.status] }}</span>
          </button>
        </div>
        <div class="queuefoot">
          {{ filtered.filter((i) => i.status !== 'done').length }} remaining in this view
        </div>
      </aside>
      <article v-if="active" class="sheet" :aria-busy="busy">
        <div class="sheethead">
          <div class="cardtitle">
            <h2>Client #{{ active.clientId }}</h2>
            <span class="pill">{{ labels[active.status] }}</span>
          </div>
          <p class="meta">
            {{ active.type }} · {{ active.date || 'Unrecorded date' }} · Record {{ active.sourceId }}
          </p>
        </div>
        <details class="access">
          <summary>Your access to this list</summary>
          <ul>
            <li v-for="[label, allowed] in permissionRows" :key="label">
              {{ label }} · {{ allowed ? 'Available' : 'Requires a different role or record' }}
            </li>
          </ul>
        </details>
        <div v-if="conflict" role="alert" class="notice">
          <strong>{{
            sameListVersion(basis(), conflict) ? 'Your saved draft changed.' : 'The committed list changed.'
          }}</strong>
          <p>
            Compare the latest versions below with the edits in this tab. You can skip this list and return to
            it in this workspace.
          </p>
          <p><strong>Current committed list</strong></p>
          <ol>
            <li v-for="row in conflict.entries" :key="row.id">
              {{ row.code }} — {{ row.justification || 'Blank' }}
            </li>
          </ol>
          <p v-if="!conflict.entries.length">No diagnoses remaining</p>
          <template v-if="conflict.draft">
            <p><strong>Your latest saved draft</strong></p>
            <ol>
              <li v-for="row in conflict.draft.after" :key="row.id">
                {{ row.code }} — {{ row.justification || 'Blank' }}
              </li>
            </ol>
            <p v-if="!conflict.draft.after.length">No diagnoses remaining</p>
            <button
              v-if="sameListVersion(conflict.draft, conflict)"
              class="btn"
              :disabled="busy"
              @click="resolveConflict('load')"
            >
              Load my saved draft
            </button>
          </template>
          <button
            v-if="sameListVersion(basis(), conflict)"
            class="btn"
            :disabled="busy"
            @click="resolveConflict('draft')"
          >
            Keep this tab’s edits as my draft
          </button>
          <button class="btn" :disabled="busy" @click="resolveConflict('restart')">
            Start again from the committed list
          </button>
        </div>
        <details v-if="active.kind === 'chart_current' && !hasChanges" :key="active.key" @toggle="expandedChart=$event.target.open ? active.key : null"><summary>Diagnoses on file · chart editor and history</summary>
          <ClinicalDiagnosisSetHistory v-if="expandedChart===active.key" :key="id+':'+active.clientId" :agency-id="id" :client-id="active.clientId" @changed="select(active.key)" />
        </details>
        <div v-if="active.pending" class="notice">
          A signed amendment is awaiting supervisor approval.
          <template v-if="cap.approveAmendment"
            ><details>
              <summary>Review proposed amendment</summary>
              <p>Previously approved</p>
              <ol>
                <li v-for="r in active.canonical" :key="r.id">{{ r.code }} · {{ r.justification }}</li>
              </ol>
              <p>Proposed</p>
              <ol>
                <li v-for="r in active.proposal" :key="r.id">{{ r.code }} · {{ r.justification }}</li>
              </ol>
              <label
                ><input v-model="approveAttested" type="checkbox" /> I reviewed and approve this
                historical-only amendment.</label
              >
              <button class="btn" :disabled="!approveAttested || busy" @click="approve">
                Approve amendment
              </button>
            </details></template
          >
        </div>
        <div class="toolbar">
          <div>
            <h3>Diagnosis list</h3>
            <span class="count">{{ rows.length }} diagnoses · {{ blanks.length }} blank justifications</span>
          </div>
          <button class="btn" :disabled="busy || !blanks.length || !available.length" @click="choose(blanks)">
            Fill blank justifications
          </button>
        </div>
        <div v-if="rows.length" class="detailtable">
          <table>
            <thead>
              <tr>
                <th>Diagnosis</th>
                <th>Justification</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, i) in rows" :key="row.id">
                <td>
                  <span class="code">{{ row.code }}</span>
                  <span class="role" :class="{ primary: i === 0 }">{{
                    i === 0 ? 'Primary' : 'Secondary'
                  }}</span>
                  <div class="dxlabel">{{ row.description }}</div>
                </td>
                <td>
                  <textarea
                    :value="row.justification"
                    :disabled="busy"
                    maxlength="16000"
                    :aria-label="'Justification for ' + row.code + ' in position ' + (i + 1)"
                    @input="editText(row, $event.target.value)"
                  />
                  <button
                    v-if="!row.justification.trim() && available.length"
                    class="source"
                    :disabled="busy"
                    @click="choose([row])"
                  >
                    Use existing justification
                  </button>
                  <small v-if="row.copiedFrom" class="sourcehint"
                    >Copied from {{ origin(row)?.code }} · entry
                    {{ sources.findIndex((s) => s.id === row.copiedFrom) + 1 }}</small
                  >
                </td>
                <td>
                  <button
                    class="rowact"
                    :aria-label="'Remove ' + row.code + ' in position ' + (i + 1)"
                    :disabled="busy"
                    @click="remove(i)"
                  >
                    Remove
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="notice"><strong>No diagnoses remaining</strong></p>
        <footer class="actions">
          <span role="status">{{ notice }}</span>
          <div class="actiongroup">
            <button class="btn" :disabled="busy || !undoStack.length" @click="undo">Undo</button
            ><button class="btn" :disabled="busy" @click="skip">Skip</button>
            <button class="btn" :disabled="busy || !!conflict || !!active.pending" @click="preview('follow')">
              Needs follow-up</button
            ><button
              class="btn solid"
              :disabled="busy || !!conflict || !!active.pending"
              @click="preview('save')"
            >
              Save &amp; Next
            </button>
          </div>
        </footer>
      </article>
      <p v-else class="notice">No matching diagnosis lists.</p>
    </div>
    <dialog ref="dialog" @close="modal = ''">
      <div class="dialoginner" v-if="modal === 'copy'">
        <h2>Choose a justification</h2>
        <button v-for="s in available" :key="s.id" class="choice" @click="copy(s)">
          <strong>{{ s.code }} · {{ s.description }}</strong
          ><span>{{ s.justification }}</span></button
        ><button class="btn" @click="close">Cancel</button>
      </div>
      <div v-if="modal === 'preview' && active" class="dialoginner">
        <h2>Review changes</h2>
        <p>Client #{{ active.clientId }} · {{ active.type }} · {{ active.date || 'Unrecorded date' }}</p>
        <p><strong>Removed</strong> {{ removed.map((r) => r.code).join(', ') || 'None' }}</p>
        <p><strong>Resulting primary</strong> {{ rows[0]?.code || 'None' }}</p>
        <ul>
          <li v-for="row in changed" :key="row.id">
            {{ row.code }} · {{ base.find((r) => r.id === row.id)?.justification || 'Blank' }} →
            {{ row.justification || 'Blank' }}
          </li>
        </ul>
        <label v-for="row in rows.filter((r) => r.copiedFrom)" :key="row.id" class="choice"
          ><span
            >{{ row.code }} · entry {{ rows.indexOf(row) + 1 }} · copied from {{ origin(row)?.code }}</span
          ><span>{{ row.justification }}</span
          ><span
            ><input
              v-model="row.confirmed"
              type="checkbox"
              :disabled="!cap.confirmCopy || busy"
              @change="changedDraft"
            />
            Confirm this use</span
          ></label
        >
        <template
          v-if="
            intent === 'save' &&
            active.type === 'Historical intake' &&
            hasChanges &&
            cap.proposeAmendment &&
            !blanks.length
          "
          ><label>Amendment reason <textarea v-model="reason" maxlength="2000" /></label
          ><label
            ><input v-model="attested" type="checkbox" /> I reviewed these changes and sign this historical
            intake amendment.</label
          ></template
        >
        <p v-if="requiresFollow">The proposal will go to clinical follow-up.</p>
        <p v-else-if="hasChanges && active.type === 'Historical intake'">
          The original intake is preserved. Supervisor approval follows the signing policy.
        </p>
        <p v-if="error" role="alert">{{ error }}</p>
        <footer class="actions">
          <button class="btn" :disabled="busy" @click="close">Back</button
          ><button class="btn solid" :disabled="busy" @click="save">
            {{ requiresFollow ? 'Save for follow-up' : 'Confirm and save' }}
          </button>
        </footer>
      </div>
    </dialog>
  </section>
</template>
<script setup>
import ClinicalDiagnosisSetHistory from '../../components/clinical/ClinicalDiagnosisSetHistory.vue';
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import api from '../../services/api';
import { useAgencyStore } from '../../store/agency';
const props = defineProps({ agencyId: Number });
const agency = useAgencyStore();
const id = computed(() => Number(props.agencyId || agency.currentAgency?.id));
const labels = { open: 'To review', follow: 'Needs follow-up', done: 'Reviewed' };
const expandedChart = ref(null);
const items = ref([]),
  active = ref(null),
  rows = ref([]),
  base = ref([]),
  sources = ref([]),
  charts = ref(0),
  filter = ref('all'),
  query = ref(''),
  view = ref('Review workspace');
const error = ref(''),
  notice = ref(''),
  busy = ref(false),
  loading = ref(false),
  conflict = ref(null),
  undoStack = ref([]),
  dialog = ref(),
  modal = ref(''),
  intent = ref('save'),
  attested = ref(false),
  approveAttested = ref(false),
  reason = ref('');
const cap = computed(() => active.value?.capabilities || {}),
  done = computed(() => items.value.filter((i) => i.status === 'done').length),
  columns = computed(() => Math.max(0, ...items.value.map((i) => i.entries.length)));
const permissionRows = computed(() => [
  ['Save a review draft', cap.value.saveDraft],
  ['Flag clinical follow-up', cap.value.flagFollowup],
  ['Commit current-chart edits', active.value?.kind === 'chart_current' && cap.value.commitChart],
  ['Confirm copied wording', cap.value.confirmCopy],
  ['Propose a historical intake amendment', cap.value.proposeAmendment],
  ['Approve this pending amendment', cap.value.approveAmendment],
]);
const filtered = computed(() =>
  items.value.filter(
    (i) =>
      (filter.value === 'all' || i.status === filter.value) &&
      String(i.clientId).includes(query.value.trim()),
  ),
);
const blanks = computed(() => rows.value.filter((r) => !r.justification.trim()));
const available = computed(() => {
  const seen = new Set();
  return sources.value.filter((s) => {
    const text = s.justification.trim();
    if (!text || seen.has(text)) return false;
    seen.add(text);
    return true;
  });
});
const removed = computed(() => base.value.filter((r) => !rows.value.some((a) => a.id === r.id))),
  changed = computed(() =>
    rows.value.filter((r) => base.value.find((b) => b.id === r.id)?.justification !== r.justification),
  );
const hasChanges = computed(
  () =>
    !!active.value &&
    (rows.value.length !== active.value.canonical.length ||
      rows.value.some(
        (r, i) =>
          r.id !== active.value.canonical[i]?.id ||
          r.justification !== active.value.canonical[i]?.justification,
      )),
);
const requiresFollow = computed(
  () =>
    intent.value === 'follow' ||
    !rows.value.length ||
    blanks.value.length > 0 ||
    rows.value.some((r) => r.copiedFrom && !r.confirmed) ||
    (hasChanges.value &&
      (active.value?.type === 'Historical intake'
        ? !cap.value.proposeAmendment || !attested.value || !reason.value.trim()
        : active.value?.kind !== 'chart_current' || !cap.value.commitChart)),
);
const root = '/clinical-data/diagnosis-review',
  path = (key) => root + '/list/' + encodeURIComponent(key);
const options = () => ({ params: { agencyId: id.value } }),
  clone = (value) => JSON.parse(JSON.stringify(value));
const origin = (row) => sources.value.find((s) => s.id === row.copiedFrom);
let timer,
  epoch = 0,
  writing = Promise.resolve(),
  dirty = 0,
  ack = 0,
  targets = [];
// Unsaved conflict edits belong to this mounted practice workspace only.
const parked = new Map();
function basis() {
  return active.value.draft || active.value;
}
function sameListVersion(left, right) {
  return left.revision === right.revision && left.sourceHash === right.sourceHash;
}
function sameRows(left, right) {
  return (
    left.length === right.length &&
    left.every(
      (row, i) =>
        row.id === right[i].id &&
        row.justification === right[i].justification &&
        row.copiedFrom === right[i].copiedFrom &&
        row.confirmed === right[i].confirmed,
    )
  );
}
function showConflict(data) {
  conflict.value = data;
  notice.value =
    dirty === ack ? 'Compare your draft before saving.' : 'Your latest edits are only in this tab.';
}
function message(e) {
  return e?.response?.data?.error?.message || e.message || 'Could not save the review.';
}
async function readList() {
  const { data } = await api.get(root, options());
  return data;
}
async function position() {
  await api.put(
    root + '/position',
    { key: active.value?.key || null, filter: filter.value, search: query.value },
    options(),
  );
}
async function readItem(key, version = epoch) {
  if (!key) {
    active.value = null;
    rows.value = [];
    dirty = ack = 0;
    conflict.value = null;
    return;
  }
  let { data } = await api.get(path(key), options());
  if (version !== epoch) return;
  // Anchor the source revision before the first keystroke. A concurrent clinical
  // change can then leave this reviewer's draft recoverable on the server.
  if (!data.draft && !parked.has(key)) {
    try {
      const saved = await api.post(
        path(key),
        {
          action: 'draft',
          revision: data.revision,
          sourceHash: data.sourceHash,
          draftVersion: data.draftVersion,
          entries: data.entries,
        },
        options(),
      );
      data.draftVersion = saved.data.draftVersion;
    } catch (e) {
      if (e.response?.status !== 409) throw e;
      ({ data } = await api.get(path(key), options()));
    }
    if (version !== epoch) return;
  }
  approveAttested.value = false;
  active.value = data;
  base.value = clone(data.draft?.before || data.entries);
  sources.value = clone(data.draft?.sources || data.sources);
  rows.value = clone(data.draft?.after || data.entries);
  undoStack.value = [];
  dirty = ack = 0;
  conflict.value = null;
  notice.value = data.draft ? 'Server draft restored' : 'Ready for review';
  const held = parked.get(key);
  if (held) {
    parked.delete(key);
    active.value = { ...data, draft: held.basis };
    rows.value = held.rows;
    base.value = held.before;
    sources.value = held.sources;
    undoStack.value = held.undo;
    dirty = 1;
    showConflict(data);
  } else if (data.draft && !sameListVersion(data.draft, data)) {
    showConflict(data);
  }
}
watch(
  id,
  async () => {
    const seq = ++epoch;
    parked.clear();
    conflict.value = null;
    clearTimeout(timer);
    active.value = null;
    items.value = [];
    error.value = '';
    dirty = ack = 0;
    if (!id.value) return;
    loading.value = true;
    try {
      const data = await readList();
      if (seq !== epoch) return;
      items.value = data.items;
      charts.value = data.chartCount;
      filter.value = data.position?.filter || 'all';
      query.value = data.position?.search || '';
      await readItem(
        filtered.value.find((i) => i.key === data.position?.key)?.key || filtered.value[0]?.key,
        seq,
      );
    } catch (e) {
      if (seq === epoch) error.value = message(e);
    } finally {
      if (seq === epoch) loading.value = false;
    }
  },
  { immediate: true },
);
function body(action) {
  const a = active.value;
  return {
    action,
    entries: clone(rows.value),
    sourceHash: a.draft?.sourceHash || a.sourceHash,
    revision: a.draft?.revision ?? a.revision,
    draftVersion: a.draftVersion,
  };
}
async function flush() {
  clearTimeout(timer);
  const run = async () => {
    if (!active.value || conflict.value || dirty === ack) return;
    const seq = epoch,
      key = active.value.key,
      mark = dirty;
    const request = body('draft');
    try {
      const { data } = await api.post(path(key), request, options());
      if (seq !== epoch || active.value?.key !== key) return;
      active.value.draftVersion = data.draftVersion;
    } catch (e) {
      if (seq !== epoch || active.value?.key !== key) return;
      notice.value = 'Draft save has not been confirmed. Keep this tab open.';
      if (e.response?.status !== 409) throw e;
      const { data } = await api.get(path(key), options());
      if (seq !== epoch || active.value?.key !== key) return;
      if (data.draftVersion === request.draftVersion && sameListVersion(request, data)) throw e;
      // An interrupted response can leave exactly this write on the server.
      if (
        !data.draft ||
        !sameListVersion(request, data) ||
        !sameListVersion(data.draft, data) ||
        !sameRows(data.draft.after, request.entries)
      ) {
        showConflict(data);
        return;
      }
      active.value.draftVersion = data.draftVersion;
    }
    ack = mark;
    error.value = '';
    notice.value = dirty === ack ? 'Draft saved' : 'Saving draft…';
  };
  writing = writing.catch(() => {}).then(run);
  return writing;
}
function changedDraft() {
  dirty++;
  if (conflict.value) {
    notice.value = 'Your latest edits are only in this tab.';
    return;
  }
  notice.value = 'Saving draft…';
  clearTimeout(timer);
  timer = setTimeout(
    () =>
      flush().catch((e) => {
        error.value = message(e);
      }),
    350,
  );
}
function editText(row, text) {
  row.justification = text;
  row.confirmed = false;
  changedDraft();
}
function remove(index) {
  undoStack.value.push({ index, row: clone(rows.value[index]) });
  rows.value.splice(index, 1);
  changedDraft();
}
function undo() {
  const entry = undoStack.value.pop();
  rows.value.splice(entry.index, 0, entry.row);
  changedDraft();
}
function close() {
  dialog.value?.close();
  modal.value = '';
}
async function show(kind) {
  modal.value = kind;
  await nextTick();
  dialog.value?.showModal();
}
function choose(blanks) {
  targets = blanks.map((r) => r.id);
  if (available.value.length === 1) copy(available.value[0]);
  else if (available.value.length) show('copy');
}
function copy(source) {
  for (const row of rows.value)
    if (targets.includes(row.id) && !row.justification.trim()) {
      row.justification = source.justification;
      row.copiedFrom = source.id;
      row.confirmed = false;
    }
  close();
  changedDraft();
}
async function action(fn) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    await fn();
  } catch (e) {
    error.value = message(e);
  } finally {
    busy.value = false;
  }
}
async function resolveConflict(choice) {
  await action(async () => {
    const seq = epoch;
    clearTimeout(timer);
    await writing.catch(() => {});
    if (seq !== epoch) return;
    const compared = conflict.value;
    if (!compared) return;
    const key = active.value.key;
    if (choice === 'load') {
      if (window.confirm('Replace the edits in this tab with your latest saved draft?')) await readItem(key);
      return;
    }
    const restart = choice === 'restart';
    if (!restart && !sameListVersion(basis(), compared)) return;
    const prompt = restart
      ? 'Discard the edits in this tab and replace your saved draft with the committed list shown above?'
      : 'Replace the saved draft shown above with the edits in this tab?';
    if (!window.confirm(prompt)) return;
    const { revision, sourceHash, draftVersion } = compared;
    try {
      await api.post(
        path(key),
        {
          action: choice,
          revision,
          sourceHash,
          draftVersion,
          ...(restart ? {} : { entries: clone(rows.value) }),
        },
        options(),
      );
    } catch (e) {
      if (e.response?.status !== 409) throw e;
      const { data } = await api.get(path(key), options());
      if (seq !== epoch || active.value?.key !== key) return;
      showConflict(data);
      error.value =
        'The list or saved draft changed during your choice. Compare the updated versions and choose again.';
      return;
    }
    if (seq === epoch) await readItem(key, seq);
  });
}
async function switchItem(key) {
  if (key && key === active.value?.key) return;
  const seq = epoch;
  await flush();
  if (seq !== epoch) return;
  const previous = active.value?.key;
  if (active.value && conflict.value && dirty !== ack) {
    const { revision, sourceHash } = basis();
    parked.set(active.value.key, {
      basis: { revision, sourceHash },
      rows: clone(rows.value),
      before: clone(base.value),
      sources: clone(sources.value),
      undo: clone(undoStack.value),
    });
  }
  try {
    await readItem(key);
  } catch (e) {
    if (seq === epoch && previous === active.value?.key) parked.delete(previous);
    throw e;
  }
}
async function approve() {
  await action(async () => {
    await flush();
    if (conflict.value) return;
    const a = active.value;
    await api.post(
      path(a.key) + '/approve',
      { attested: approveAttested.value, contentHash: a.pending.contentHash },
      options(),
    );
    const data = await readList();
    items.value = data.items;
    await readItem(a.key);
  });
}
async function select(key) {
  await action(async () => {
    await switchItem(key);
    view.value = 'Review workspace';
    await position();
  });
}
function successor(previous) {
  const at = items.value.findIndex((i) => i.key === previous);
  return [...items.value.slice(at + 1), ...items.value.slice(0, at)].find(
    (i) => i.status !== 'done' && filtered.value.some((f) => f.key === i.key),
  )?.key;
}
async function changeFilter() {
  await action(async () => {
    if (!filtered.value.some((i) => i.key === active.value?.key)) await switchItem(filtered.value[0]?.key);
    await position();
  });
}
async function skip() {
  await action(async () => {
    const key = successor(active.value.key);
    if (key) await switchItem(key);
    await position();
  });
}
function preview(actionType) {
  intent.value = actionType;
  attested.value = false;
  reason.value = '';
  show('preview');
}
async function save() {
  await action(async () => {
    try {
      await flush();
    } catch (e) {
      close();
      throw e;
    }
    if (conflict.value) {
      close();
      return;
    }
    const key = active.value.key,
      seq = epoch;
    try {
      await api.post(
        path(key),
        { ...body(requiresFollow.value ? 'follow' : 'save'), reason: reason.value, attested: attested.value },
        options(),
      );
    } catch (e) {
      if (e.response?.status === 409) {
        close();
        const { data } = await api.get(path(key), options());
        if (seq !== epoch || active.value?.key !== key) return;
        if (data.draftVersion !== active.value.draftVersion || !sameListVersion(basis(), data))
          showConflict(data);
      }
      throw e;
    }
    close();
    const data = await readList();
    items.value = data.items;
    charts.value = data.chartCount;
    await readItem(successor(key) || filtered.value.find((i) => i.status !== 'done')?.key);
    await position();
    notice.value = 'Review saved';
  });
}
onBeforeRouteLeave(async () => {
  try {
    await flush();
    return (
      !(parked.size || dirty !== ack) ||
      window.confirm('Leave Diagnosis Review and discard edits held only in this tab?')
    );
  } catch (e) {
    error.value = message(e);
    return false;
  }
});
function warnIfUnsaved(event) {
  if (parked.size || dirty !== ack) {
    event.preventDefault();
    event.returnValue = '';
  }
}
onMounted(() => window.addEventListener('beforeunload', warnIfUnsaved));
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', warnIfUnsaved);
  parked.clear();
  clearTimeout(timer);
  epoch++;
});
</script>
<style scoped>
.dx-desk {
  --ink: #1d3037;
  --teal: #125956;
  --muted: #53666c;
  --line: #d9e2e1;
  --teal-light: #e6f2ef;
  color: var(--ink);
  padding: clamp(12px, 2vw, 30px);
  font-family: Inter, 'Segoe UI', Arial, sans-serif;
  background: #f5f7f7;
  min-height: 65vh;
}
.access {
  padding: 8px 17px;
  color: var(--muted);
  font-size: 0.85rem;
}
.access summary {
  cursor: pointer;
}
.dx-desk * {
  box-sizing: border-box;
}
.dx-desk :is(h1, h2, h3, p) {
  margin: 0;
}
.dx-desk h1 {
  font-size: clamp(1.8rem, 3vw, 2.7rem);
  letter-spacing: -0.045em;
}
.dx-desk h2 {
  font-size: 1.2rem;
}
.dx-desk h3 {
  font-size: 1rem;
}
.heading,
.cardtitle,
.actions,
.toolbar,
.queueline,
.actiongroup,
.tabs {
  display: flex;
  align-items: center;
  gap: 12px;
}
.heading,
.actions,
.toolbar,
.queueline {
  justify-content: space-between;
}
.heading p,
.meta,
.count,
.queuesub,
.queuefoot {
  color: var(--muted);
  font-size: 0.86rem;
}
.progressbox {
  min-width: 150px;
  display: grid;
  gap: 8px;
}
.progressbox progress {
  width: 100%;
  accent-color: var(--teal);
}
.tabs {
  margin: 20px 0 16px;
  border-bottom: 1px solid var(--line);
}
button,
input,
textarea,
select {
  font: inherit;
}
button {
  cursor: pointer;
}
button:disabled {
  opacity: 0.5;
  cursor: default;
}
.tab,
.source,
.rowact {
  background: transparent;
  border: 0;
  color: var(--teal);
  font-weight: 600;
}
.tab {
  padding: 11px 14px;
}
.tab[aria-pressed='true'] {
  border-bottom: 3px solid var(--teal);
}
.layout {
  display: grid;
  grid-template-columns: minmax(214px, 244px) minmax(0, 1fr);
  gap: 18px;
  align-items: start;
}
.queue,
.sheet,
.matrix {
  background: white;
  border: 1px solid var(--line);
  border-radius: 10px;
  overflow: hidden;
  min-width: 0;
}
.queuehead,
.sheethead,
.matrixhead {
  padding: 17px;
  display: grid;
  gap: 8px;
}
.queuehead :is(input, select),
textarea {
  padding: 8px 10px;
  border: 1px solid #bdcecb;
  border-radius: 5px;
  width: 100%;
  background: white;
  color: var(--ink);
}
.queueitems {
  max-height: 65vh;
  overflow: auto;
}
.queuebutton {
  display: block;
  text-align: left;
  width: 100%;
  border: 0;
  border-top: 1px solid var(--line);
  background: white;
  padding: 12px 16px;
  color: var(--ink);
}
.queuebutton[aria-current='true'] {
  background: #e9f4f1;
  box-shadow: inset 3px 0 var(--teal);
}
.queuesub,
.sourcehint,
.dxlabel,
.choice span {
  display: block;
  margin-top: 4px;
}
.queuefoot,
.toolbar,
.actions,
.notice {
  padding: 13px 17px;
  border-top: 1px solid var(--line);
}
.pill,
.role {
  border-radius: 12px;
  background: #eef2f1;
  padding: 3px 8px;
  font-size: 0.75rem;
}
.primary,
.pill {
  color: var(--teal);
  background: #e5f1ed;
}
.detailtable,
.matrixscroll {
  overflow-x: auto;
}
.detailtable table,
.matrix table {
  border-collapse: collapse;
  width: 100%;
  text-align: left;
}
.detailtable td,
.detailtable th,
.matrix td,
.matrix th {
  padding: 11px 13px;
  vertical-align: top;
  border-top: 1px solid var(--line);
}
th {
  background: #f1f6f5;
  color: #384f4d;
  font-size: 0.83rem;
}
.detailtable textarea {
  min-height: 72px;
}
.sourcehint,
.dxlabel {
  font-size: 0.84rem;
}
.code {
  font-weight: 700;
}
.btn,
.choice {
  background: white;
  color: var(--teal);
  border: 1px solid #acc5c1;
  border-radius: 5px;
  padding: 8px 12px;
}
.btn.solid {
  color: white;
  background: var(--teal);
}
.actions,
.actiongroup {
  flex-wrap: wrap;
}
.matrixscroll {
  max-height: 65vh;
}
.matrix table {
  width: max-content;
  min-width: 100%;
}
.matrix th {
  position: sticky;
  top: 0;
  z-index: 1;
}
.matrix td {
  max-width: 260px;
  white-space: pre-wrap;
}
.matrix :is(td, th):first-child {
  position: sticky;
  left: 0;
  background: #f0f6f4;
  z-index: 2;
}
.matrix th:first-child {
  z-index: 3;
}
.matrix small {
  display: block;
}
.rowact {
  color: #884d3b;
}
dialog {
  width: min(620px, 93vw);
  max-height: 85vh;
  overflow: auto;
  border: 1px solid var(--line);
  border-radius: 10px;
  color: var(--ink);
}
dialog::backdrop {
  background: #15383555;
}
.dialoginner {
  display: grid;
  gap: 12px;
  padding: 8px;
}
.choice {
  text-align: left;
  width: 100%;
  white-space: pre-wrap;
}
.notice {
  background: #f8f4e9;
}
.source {
  text-decoration: underline;
}
.dx-desk [role='alert'] {
  padding: 12px;
  background: #fff3e2;
}
.dx-desk :focus-visible {
  outline: 3px solid #39847e;
  outline-offset: 2px;
}
@media (max-width: 760px) {
  .layout {
    grid-template-columns: 1fr;
  }
  .queueitems {
    max-height: 170px;
  }
  .heading {
    align-items: start;
    flex-wrap: wrap;
  }
  .toolbar,
  .actions {
    flex-wrap: wrap;
  }
  .detailtable td,
  .detailtable th {
    padding: 8px;
  }
}
</style>
