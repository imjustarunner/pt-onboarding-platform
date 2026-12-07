import { draftRow } from './draft.mjs';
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
const actors = { supervisor: {id: 72, role: 'supervisor'}, covering: {id: 78, role: 'admin'} };
auth.user = actors[scenario] || {id: 71, role: 'provider'};
const agencies = useAgencyStore(pinia);
agencies.setCurrentAgency(agency);
agencies.userAgencies = [agency];
const components = {
  covering: () => import('../../src/components/clinical/CoveringNoteSignature.vue'),
  draft: () => import('../../src/views/admin/ClinicalNoteGeneratorView.vue'),
  'booked-location': () => import('../../src/views/admin/ClinicalNoteGeneratorView.vue'),
  supervisor: () => import('../../src/components/clinical/ClinicalNoteSupervisorReview.vue'),
  screening: () => import('../../src/components/clinical/H0002ScreeningReview.vue')
};
const component = (await (components[scenario] || components.screening)()).default;
const props = scenario === 'covering' ? {note:{id:86,agencyId:7,isBillable:true,signingToken:'synthetic-note-hash',coveringAuthority:{writerUserId:71,renderingUserId:77,signerUserId:78,reviewToken:'synthetic-cover-reference'}}} : scenario === 'supervisor' ? { noteId: 71, agencyId: 7, providerId: 71 } : ['draft','booked-location'].includes(scenario) ? {} : { sessionId, agencyId: 7 };
let view;
const app = createApp({ render: () => h(component, { ...props, ref: el => { view = el; } }) });
app.use(pinia).use(router).mount('#app');
if (scenario === 'draft') {
  // Start the editor at a saved test draft. Actions below call the workspace's
  // ordinary queue-selection handler and render its actual save/conflict UI.
  await nextTick();
  const state = view.$.setupState;
  await state.loadDraftIntoWorkspace(draftRow(511));
  state.derivedTier = 'intern_plus';
  state.selectedAidId = 'code_decider';
  state.noteWriterMode = 'narriva';
  const button = document.createElement('button');
  button.id = 'fixture-open-next';
  button.textContent = 'Select synthetic queued draft B';
  button.onclick = () => state.onLibrarySidebarSelect({ source: 'draft', raw: draftRow(612) });
  document.body.prepend(button);
}
if (scenario === 'booked-location') {
  await nextTick();
  const state = view.$.setupState;
  const draft = draftRow(701);
  draft.service_code = 'H0004';
  draft.client_id = 22;
  draft.output_json = {sections:{Narrative:'Synthetic service.'},meta:{aidId:'h0004_note',writerMode:'manual'}};
  await state.loadDraftIntoWorkspace(draft);
  state.selectedAidId = 'h0004_note';
  state.selectedServiceCode = 'H0004';
  state.showAidPicker = false;
  await state.loadNarrivaEncounterService();
}
document.body.dataset.ready = scenario;
