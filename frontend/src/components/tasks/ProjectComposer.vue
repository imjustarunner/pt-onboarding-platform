<template>
  <div class="project-composer-backdrop" @click.self="!saving && $emit('close')">
    <section ref="dialog" class="project-composer" role="dialog" aria-modal="true" aria-labelledby="project-composer-title" tabindex="-1" @keydown="onKeydown">
      <header class="composer-head">
        <div><p class="eyebrow">Outlign · Project workspace</p><h2 id="project-composer-title">{{ projectId ? 'Edit your project' : 'Give your team a shared direction' }}</h2></div>
        <button type="button" aria-label="Close project builder" :disabled="saving" @click="$emit('close')">Close</button>
      </header>
      <p v-if="error" class="composer-error" role="alert">{{ error }}</p>
      <form class="composer-layout" @submit.prevent="save">
        <div class="composer-fields">
          <label class="field">Agency
            <select v-model.number="form.agencyId" :disabled="!!projectId || saving" required @change="changeAgency">
              <option :value="null" disabled>Choose an agency</option>
              <option v-for="a in agencies" :key="a.id" :value="Number(a.id)">{{ a.name }}</option>
            </select>
          </label>
          <p class="hint">Teammates, lists and work stay within this agency.</p>
          <label class="field">Project name<input v-model="form.name" maxlength="255" required placeholder="What are we working toward?" /></label>
          <label class="field">Purpose & outcome<textarea v-model="form.description" maxlength="10000" rows="3" placeholder="Help the team understand the goal." /></label>
          <label class="field">Due date <span class="hint">Optional</span><input v-model="form.dueDate" type="date" /></label>
          <p v-if="loading" role="status">Loading agency workspace…</p>
          <fieldset :disabled="loading || saving || !form.agencyId">
            <legend>Teammates <span class="selection-count">{{ form.memberIds.length }} selected</span></legend>
            <input v-model="peopleSearch" type="search" aria-label="Search teammates" placeholder="Search teammates by name or role" />
            <div class="choice-list">
              <label v-for="u in filteredUsers" :key="u.id" class="choice">
                <input v-model="form.memberIds" type="checkbox" :value="Number(u.id)" :disabled="!canManageMembers || Number(u.id) === creatorId" />
                <span><strong>{{ personName(u) }}</strong><small>{{ u.title || u.role || 'Project teammate' }}</small></span>
              </label>
              <p v-if="!filteredUsers.length" class="hint">{{ peopleSearch ? 'No teammates match your search.' : 'No other active teammates in this agency.' }}</p>
            </div>
            <p v-if="!canManageMembers" class="hint">A project administrator manages teammates.</p>
          </fieldset>
          <fieldset :disabled="loading || saving || !form.agencyId">
            <legend>Shared lists <span class="selection-count">{{ form.listIds.length }} selected</span></legend>
            <input v-model="listSearch" type="search" aria-label="Search shared lists" placeholder="Search by list name or owner" />
            <div class="choice-list">
              <label v-for="list in filteredLists" :key="list.id" class="choice" :title="listInfo(list)">
                <input v-model="form.listIds" type="checkbox" :value="Number(list.id)" />
                <span><strong>{{ list.name }}</strong><small>{{ listInfo(list) }}</small></span>
              </label>
              <p v-if="!filteredLists.length" class="hint">{{ listSearch ? 'No lists match your search.' : 'No available shared lists in this agency.' }}</p>
            </div>
          </fieldset>
          <fieldset :disabled="loading || saving || !form.agencyId">
            <legend>Add existing work <span class="selection-count">{{ form.taskIds.length + form.actionIds.length }} selected</span></legend>
            <input v-model="workSearch" type="search" aria-label="Search existing work" placeholder="Search tasks and action items" />
            <div class="choice-list">
              <label v-for="task in filteredTasks" :key="`t-${task.id}`" class="choice">
                <input v-model="form.taskIds" type="checkbox" :value="Number(task.id)" />
                <span><strong>{{ task.title }}</strong><small>Task{{ task.due_date ? ` · Due ${String(task.due_date).slice(0,10)}` : '' }}</small></span>
              </label>
              <label v-for="task in filteredActions" :key="`a-${task.id}`" class="choice">
                <input v-model="form.actionIds" type="checkbox" :value="Number(task.id)" /><span><strong>{{ task.title }}</strong><small>Action item</small></span>
              </label>
              <p v-if="!filteredTasks.length && !filteredActions.length" class="hint">No available work matches. Work already in this project stays attached.</p>
            </div>
          </fieldset>
        </div>
        <aside class="composer-preview" aria-label="Live project preview">
          <p class="eyebrow">Live preview</p><span class="agency-pill">{{ agencyName }}</span>
          <h3>{{ form.name || 'Your project workspace' }}</h3><p>{{ form.description || 'Add a purpose to give the team a clear starting point.' }}</p>
          <p v-if="form.dueDate" class="hint">Due {{ form.dueDate }}</p>
          <div class="preview-totals"><span><strong>{{ form.memberIds.length }}</strong> teammates</span><span><strong>{{ form.listIds.length }}</strong> lists</span><span><strong>{{ form.taskIds.length + form.actionIds.length }}</strong> work items to add</span></div>
          <h4>People</h4><div class="preview-people"><span v-for="u in selectedUsers" :key="u.id" class="person-chip">{{ personName(u) }}</span><span v-if="!selectedUsers.length" class="hint">Choose your teammates.</span></div>
          <h4>Shared lists</h4><ul><li v-for="l in selectedLists" :key="l.id">{{ l.name }}<small>{{ listInfo(l) }}</small></li></ul><p v-if="!selectedLists.length" class="hint">Selected lists appear here.</p>
          <h4>Work to add</h4><ul><li v-for="t in selectedWork" :key="t.key">{{ t.title }}</li></ul><p v-if="!selectedWork.length" class="hint">Add existing tasks and action items.</p>
          <p class="preview-session">Meet in this workspace. Start a Project session after saving to review the same project together.</p>
        </aside>
        <footer class="composer-footer"><span class="hint">{{ saving ? 'Saving your project…' : 'Selections appear in the preview as you build.' }}</span><button type="button" :disabled="saving" @click="$emit('close')">Cancel</button><button class="primary" type="submit" :disabled="loading || saving || !form.name.trim() || !form.agencyId">{{ saving ? 'Saving…' : projectId ? 'Save project' : 'Create project' }}</button></footer>
      </form>
    </section>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, ref } from 'vue';
import api from '../../services/api';
import { useAuthStore } from '../../store/auth';
const props = defineProps({ projectId: [Number, String], agencyId: [Number, String] });
const emit = defineEmits(['close', 'saved']);
const auth = useAuthStore(), dialog = ref(null), agencies = ref([]), users = ref([]), lists = ref([]), tasks = ref([]), actions = ref([]);
const loading = ref(true), saving = ref(false), error = ref(''), peopleSearch = ref(''), listSearch = ref(''), workSearch = ref('');
const creatorId = ref(Number(auth.user?.id)), canManageMembers = ref(true);
const form = reactive({ agencyId: Number(props.agencyId) || null, name: '', description: '', dueDate: '', memberIds: [], listIds: [], taskIds: [], actionIds: [] });
const personName = u => `${u.first_name || ''} ${u.last_name || ''}`.trim() || 'Teammate';
const matches = (q, ...values) => values.join(' ').toLowerCase().includes(q.trim().toLowerCase());
const available = row => !row.project_id || Number(row.project_id) === Number(props.projectId);
const filteredUsers = computed(() => users.value.filter(u => matches(peopleSearch.value, personName(u), u.title, u.role)));
const filteredLists = computed(() => lists.value.filter(l => available(l) && matches(listSearch.value, l.name, l.owner_first_name, l.owner_last_name)));
const filteredTasks = computed(() => tasks.value.filter(t => !t.project_id && matches(workSearch.value, t.title)));
const filteredActions = computed(() => actions.value.filter(t => !t.project_id && matches(workSearch.value, t.title)));
const selectedUsers = computed(() => users.value.filter(u => form.memberIds.includes(Number(u.id))));
const selectedLists = computed(() => lists.value.filter(l => form.listIds.includes(Number(l.id))));
const selectedWork = computed(() => [...tasks.value.filter(t => form.taskIds.includes(Number(t.id))).map(t => ({ ...t, key: `t-${t.id}` })), ...actions.value.filter(t => form.actionIds.includes(Number(t.id))).map(t => ({ ...t, key: `a-${t.id}` }))]);
const agencyName = computed(() => agencies.value.find(a => Number(a.id) === form.agencyId)?.name || 'Choose an agency');
const listInfo = l => [l.owner_first_name ? `Owner: ${l.owner_first_name} ${l.owner_last_name || ''}` : 'Shared list', l.task_count != null ? `${l.task_count} tasks` : '', l.member_count != null ? `${l.member_count} members` : ''].filter(Boolean).join(' · ');
let loadVersion = 0, oldFocus;
async function loadOptions() {
  const version = ++loadVersion;
  users.value = []; lists.value = []; tasks.value = []; actions.value = [];
  if (!form.agencyId) { loading.value = false; return; }
  loading.value = true; error.value = '';
  try {
    const { data } = await api.get('/task-projects/options', { params: { agencyId: form.agencyId }, skipGlobalLoading: true });
    if (version !== loadVersion) return;
    users.value = data.users || []; lists.value = data.lists || []; tasks.value = data.tasks || []; actions.value = data.actions || [];
  } catch (e) { if (version === loadVersion) error.value = e.response?.data?.error?.message || 'Could not load this agency. Choose it again to retry.'; }
  finally { if (version === loadVersion) loading.value = false; }
}
async function changeAgency() {
  form.memberIds = []; form.listIds = []; form.taskIds = []; form.actionIds = [];
  peopleSearch.value = ''; listSearch.value = ''; workSearch.value = '';
  await loadOptions();
}
async function save() {
  if (saving.value || loading.value) return;
  saving.value = true; error.value = '';
  try {
    const method = props.projectId ? 'put' : 'post';
    const { data } = await api[method](props.projectId ? `/task-projects/${props.projectId}/compose` : '/task-projects/compose', { ...form, name: form.name.trim() }, { skipGlobalLoading: true });
    emit('saved', data);
  } catch (e) { error.value = e.response?.data?.error?.message || 'Your project could not be saved. Your selections are still here; try again.'; }
  finally { saving.value = false; }
}
function onKeydown(event) {
  if (event.key === 'Escape' && !saving.value) { event.preventDefault(); emit('close'); }
  if (event.key !== 'Tab') return;
  const nodes = [...dialog.value.querySelectorAll('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled)')].filter(n => !n.closest('fieldset:disabled')).sort((a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
  if (!nodes.length) { event.preventDefault(); return; }
  if (event.shiftKey && (document.activeElement === nodes[0] || document.activeElement === dialog.value)) { event.preventDefault(); nodes.at(-1).focus(); }
  else if (!event.shiftKey && document.activeElement === nodes.at(-1)) { event.preventDefault(); nodes[0].focus(); }
}
onMounted(async () => {
  oldFocus = document.activeElement; dialog.value?.focus();
  try {
    const { data } = await api.get('/users/me/agencies', { skipGlobalLoading: true });
    agencies.value = (Array.isArray(data) ? data : []).map(a => ({ id: Number(a.id || a.agency_id), name: a.name || a.agency_name }));
    if (props.projectId) {
      const { data: p } = await api.get(`/task-projects/${props.projectId}`, { skipGlobalLoading: true });
      form.agencyId = Number(p.agency_id); creatorId.value = Number(p.created_by_user_id); canManageMembers.value = p.my_role === 'admin';
      Object.assign(form, { name: p.name, description: p.description || '', dueDate: p.due_date?.slice(0,10) || '', memberIds: (p.overview?.members || []).map(m => Number(m.user_id)), listIds: (p.overview?.lists || []).map(l => Number(l.id)) });
      await loadOptions();
      // Keep existing inactive members and attached lists visible, so saving does not silently remove them.
      for (const m of p.overview?.members || []) if (!users.value.some(u => Number(u.id) === Number(m.user_id))) users.value.push({ ...m, id: Number(m.user_id) });
      for (const l of p.overview?.lists || []) if (!lists.value.some(row => Number(row.id) === Number(l.id))) lists.value.push(l);
    } else {
      if (!agencies.value.some(a => a.id === form.agencyId)) form.agencyId = agencies.value.length === 1 ? agencies.value[0].id : null;
      await loadOptions();
    }
  } catch (e) { error.value = e.response?.data?.error?.message || 'Could not load your project. Close and reopen to retry.'; loading.value = true; }
  await nextTick();
});
onUnmounted(() => { ++loadVersion; oldFocus?.focus?.(); });
</script>

<style scoped>
.project-composer-backdrop{position:fixed;inset:0;background:#071f29a6;z-index:10000;display:grid;place-items:center;padding:24px}.project-composer{--line:var(--app-line,var(--border-color,#d6ded8));width:min(1180px,100%);max-height:calc(100dvh - 48px);overflow:auto;background:var(--app-surface,var(--bg-primary,#fff));color:var(--app-ink,var(--text-primary,#203b37));border-radius:20px;box-shadow:0 28px 80px #0004}.composer-head{display:flex;align-items:center;justify-content:space-between;gap:20px;padding:22px 28px;border-bottom:1px solid var(--line)}.composer-head h2{font-size:1.4rem;margin:5px 0}.eyebrow{text-transform:uppercase;letter-spacing:.09em;font-size:.75rem;font-weight:750;color:var(--app-muted,var(--text-secondary,#526a63));margin:0}.composer-layout{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(280px,1fr)}.composer-fields{padding:24px 28px;min-width:0}.field{display:flex;flex-direction:column;gap:7px;font-weight:650;margin-bottom:18px}.project-composer input:not([type=checkbox]),.project-composer textarea,.project-composer select{box-sizing:border-box;width:100%;border:1px solid var(--line);border-radius:9px;background:var(--app-surface,var(--bg-primary,#fff));color:inherit;font:inherit;padding:10px 12px;min-height:42px}.project-composer fieldset{border:0;padding:0;margin:24px 0}.project-composer legend{font-weight:750;margin:0 0 10px;width:100%}.selection-count{font-weight:450;font-size:.85rem;float:right;color:var(--app-muted,var(--text-secondary,#526a63))}.choice-list{max-height:220px;overflow:auto;margin-top:8px;border:1px solid var(--line);border-radius:10px}.project-composer .choice{display:flex;flex-direction:row;align-items:center;gap:12px;padding:12px;border-bottom:1px solid var(--line);margin:0;font-weight:400;cursor:pointer}.choice:last-child{border:0}.project-composer .choice input[type=checkbox]{width:18px;height:18px;min-width:18px;flex:0 0 18px;margin:0;accent-color:#1f6b5a}.choice span{min-width:0;overflow-wrap:anywhere}.choice strong{font-size:.95rem}.choice small,.composer-preview small{display:block;margin-top:4px;font-size:.8rem;color:var(--app-muted,var(--text-secondary,#526a63))}.choice:has(input:checked){background:color-mix(in srgb,#6fa389 15%,var(--app-surface,var(--bg-primary,#fff)))}.hint{font-size:.85rem;color:var(--app-muted,var(--text-secondary,#526a63));line-height:1.5}.choice-list>.hint{padding:8px 12px}.composer-preview{background:color-mix(in srgb,#6fa389 10%,var(--app-surface,var(--bg-primary,#fff)));padding:26px;border-left:1px solid var(--line);overflow-wrap:anywhere}.composer-preview h3{font-size:1.55rem;margin:20px 0 10px}.composer-preview p{line-height:1.6}.composer-preview h4{margin:22px 0 10px}.preview-totals{display:flex;gap:16px;border-block:1px solid var(--line);padding:18px 0;margin:20px 0;font-size:.85rem}.preview-totals strong{display:block;font-size:1.5rem}.preview-people{display:flex;flex-wrap:wrap;gap:6px}.person-chip,.agency-pill{border:1px solid var(--line);border-radius:20px;padding:6px 10px;background:var(--app-surface,var(--bg-primary,#fff));font-size:.85rem}.agency-pill{display:inline-block;margin-top:12px}.composer-preview ul{padding-left:18px}.composer-preview li{margin:12px 0;line-height:1.5}.preview-session{margin-top:30px;font-size:.9rem;border-top:1px solid var(--line);padding-top:20px}.composer-footer{grid-column:1/-1;display:flex;gap:10px;align-items:center;position:sticky;bottom:0;background:var(--app-surface,var(--bg-primary,#fff));border-top:1px solid var(--line);padding:16px 28px}.composer-footer .hint{margin-right:auto}.project-composer button{font:inherit;padding:9px 15px;border:1px solid var(--line);background:var(--app-surface,var(--bg-primary,#fff));color:inherit;border-radius:9px;cursor:pointer}.project-composer button.primary{background:#1f6b5a;color:#fff;border-color:#1f6b5a}.project-composer :disabled{cursor:default;opacity:.65}.project-composer :focus-visible{outline:3px solid #1f6b5a;outline-offset:3px}.composer-error{background:var(--app-surface,var(--bg-primary,#fff));color:var(--danger,#a32929);padding:12px 28px;margin:0;border-bottom:1px solid var(--line)}@media(max-width:760px){.project-composer-backdrop{padding:8px}.project-composer{max-height:calc(100dvh - 16px);border-radius:12px}.composer-layout{grid-template-columns:1fr}.composer-preview{border-left:0;border-top:1px solid var(--line)}.composer-head,.composer-fields,.composer-preview{padding:18px}.composer-footer{padding:14px;flex-wrap:wrap}.composer-footer .hint{width:100%}}
</style>
