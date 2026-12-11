import {
  createApp,
  h
} from 'vue';
import {
  createRouter,
  createWebHistory,
  RouterView
} from 'vue-router';
import {
  createPinia
} from 'pinia';
import {
  i18n
} from '../../src/i18n';
const router = createRouter({
  history: createWebHistory(),
  routes: [{
      path: '/fixture/portal-preview',
      component: () => import('../../src/auricwell/PortalAccountPreview.vue'),
      props: {
        client: {
          id: 61
        },
        account: {
          id: 711,
          name: 'Robin Example'
        },
        agency: {
          id: 47,
          name: 'Fictional Practice'
        }
      }
    },
    {
      path: '/:organizationSlug/login',
      component: () => import('../../src/views/LoginView.vue')
    },
    {
      path: '/:organizationSlug/guardian',
      component: () => import('../../src/views/guardian/GuardianPortalView.vue')
    },
    {
      path: '/admin/medical-billing',
      component: () => import('../../src/views/admin/BillingWorkspaceView.vue')
    }
  ]
});
createApp({
  render: () => h(RouterView)
}).use(createPinia()).use(i18n).use(router).mount('#app');