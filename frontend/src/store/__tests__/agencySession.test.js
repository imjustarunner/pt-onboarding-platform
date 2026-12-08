import { beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useAgencyStore } from '../agency';
import { useAuthStore } from '../auth';
import api from '../../services/api';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
const first = {id:450, slug:'fixture-a', organization_type:'agency'};
const second = {id:463, slug:'fixture-b', organization_type:'agency', feature_flags:{plotlineOnly:true}};
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  setActivePinia(createPinia());
  api.get.mockReset(); api.post.mockReset();
});
it('drops the old actor’s delayed membership response and honors the current authorized navigation on refresh', async () => {
  const auth = useAuthStore(), store = useAgencyStore();
  auth.setAuth(null, {id:901,role:'support'});
  let complete;
  const old = new Promise(done=>{complete=done;});
  api.get.mockImplementationOnce(()=>old);
  const pending = store.fetchUserAgencies();
  auth.setAuth(null,{id:902,role:'support'});
  api.get.mockImplementation(async url=>({data:url.includes('/agencies/') && !url.endsWith('/agencies') ? first : [second,first]}));
  store.setNavigationSlug(first.slug);
  await store.fetchUserAgencies();
  complete({data:[second]}); await pending;
  expect(store.currentAgency?.id).toBe(first.id);
  expect(store.userAgencies.map(row=>row.id)).toEqual([463,450]);
});
it('finishes local logout even for an expired session and performs no second offline request', async () => {
  const auth = useAuthStore(); auth.setAuth(null, {id:903,role:'support'});
  api.post.mockRejectedValue({response:{status:401}});
  await auth.logout('user_logout',{skipStatusPrompt:true,redirectTo:'/login'});
  expect(api.post.mock.calls.map(([url])=>url)).toEqual(['/auth/logout']);
  expect(auth.isAuthenticated).toBe(false);
});
