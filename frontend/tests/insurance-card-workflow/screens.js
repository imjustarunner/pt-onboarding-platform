import {
  createApp,
  h
} from 'vue';
import {
  createPinia
} from 'pinia';
import Guardian from '../../src/components/guardian/GuardianPaymentInsuranceTab.vue';
import Queue from '../../src/components/billing/InsuranceCardTasks.vue';
import Editor from '../../src/components/billing/ClientInsuranceEditor.vue';
const screen = new URLSearchParams(location.search).get('screen');
const component = {
  guardian: Guardian,
  queue: Queue,
  editor: Editor
} [screen];
createApp({
  render: () => h(component, {
    agencyId: 47,
    ...(screen === 'queue' ? {
      staff: true
    } : {
      clientId: 61
    }),
    ...(screen === 'editor' ? {
      startOpen: true
    } : {})
  })
}).use(createPinia()).mount('#app');