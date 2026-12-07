import { createApp, h, nextTick } from 'vue';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { useAuthStore } from '../../src/store/auth.js';
import { useAgencyStore } from '../../src/store/agency.js';

const scenario = new URL(location.href).searchParams.get('scenario');
const sessionId = scenario === 'child-b' ? 12 : 11;
const agency = { id: 7, name: 'Synthetic practice', slug: 'synthetic', featureFlags: { medicalBillingEnabled: true } };
const pinia = createPinia();
const router = createRouter({ history: createMemoryHistory(), routes: [
  { path: '/note-aid', component: { render: () => null } },
  { path: '/admin/clients/:clientId', component: { render: () => null } }
] });
await router.push('/note-aid');
const auth = useAuthStore(pinia);
auth.user = { id: scenario === 'supervisor' ? 72 : 71, role: scenario === 'supervisor' ? 'supervisor' : 'provider' };
const agencies = useAgencyStore(pinia);
agencies.setCurrentAgency(agency);
agencies.userAgencies = [agency];
const components = {
  draft: () => import('../../src/views/admin/ClinicalNoteGeneratorView.vue'),
  supervisor: () => import('../../src/components/clinical/ClinicalNoteSupervisorReview.vue'),
  screening: () => import('../../src/components/clinical/H0002ScreeningReview.vue')
};
const component = (await (components[scenario] || components.screening)()).default;
const props = scenario === 'supervisor' ? { noteId: 71, agencyId: 7, providerId: 71 } : scenario === 'draft' ? {} : { sessionId, agencyId: 7 };
let view;
const app = createApp({ render: () => h(component, { ...props, ref: el => { view = el; } }) });
app.use(pinia).use(router).mount('#app');
if (scenario === 'draft') {
  // Start the editor at a saved test draft. Actions below call the workspace's
  // ordinary queue-selection handler and render its actual save/conflict UI.
  const row = id => ({ id, agency_id: 7, draftRevision: 'fixture-' + id, clinical_session_id: id + 100,
    service_code: '90837', date_of_service: '2026-11-06', initials: 'SYN', input_text: 'Stored draft ' + id,
    output_json: { sections: {}, meta: { writerMode: 'narriva', aidId: 'code_decider' } } });
  await nextTick();
  const state = view.$.setupState;
  await state.loadDraftIntoWorkspace(row(511));
  state.derivedTier = 'intern_plus';
  state.selectedAidId = 'code_decider';
  state.noteWriterMode = 'narriva';
  const button = document.createElement('button');
  button.id = 'fixture-open-next';
  button.textContent = 'Select synthetic queued draft B';
  button.onclick = () => state.onLibrarySidebarSelect({ source: 'draft', raw: row(612) });
  document.body.prepend(button);
}
document.body.dataset.ready = scenario;
