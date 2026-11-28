import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import ProjectComposer from '../ProjectComposer.vue';
import api from '../../../services/api';
vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => ({ user: { id: 1 } }) }));
const options = { users: [{ id: 2, first_name: 'Alex', last_name: 'River', role: 'provider' }, { id: 3, first_name: 'Sam', last_name: 'Taylor', title: 'Designer' }], lists: [{ id: 5, name: 'Expansion outreach', owner_first_name: 'Sam', task_count: 4, member_count: 2 }, { id: 6, name: 'Billing', project_id: 99 }], tasks: [{ id: 10, title: 'Plan launch' }, { id: 11, title: 'Already linked', project_id: 20 }], actions: [{ id: 15, title: 'Book meeting' }] };
beforeEach(() => {
  vi.resetAllMocks();
  api.get.mockImplementation(async url => ({ data: url === '/users/me/agencies' ? [{ id: 7, name: 'North' }, { id: 8, name: 'South' }] : url === '/task-projects/20' ? { id: 20, agency_id: 7, name: 'Existing', created_by_user_id: 1, my_role: 'admin', overview: { members: [{ user_id: 1, first_name: 'Creator' }, { user_id: 9, first_name: 'Inactive' }], lists: [] } } : options }));
  api.post.mockResolvedValue({ data: { id: 20, name: 'Outreach' } });
  api.put.mockResolvedValue({ data: { id: 20, name: 'Updated' } });
});
const open = async props => { const w = mount(ProjectComposer, { props: { agencyId: 7, ...props }, attachTo: document.body }); await flushPromises(); return w; };
describe('Outlign project builder', () => {
  it('searches teammates and lists and updates the project preview immediately', async () => {
    const w = await open();
    await w.get('[aria-label="Search teammates"]').setValue('designer');
    expect(w.findAll('fieldset')[0].text()).toContain('Sam Taylor');
    expect(w.findAll('fieldset')[0].text()).not.toContain('Alex River');
    await w.findAll('fieldset')[0].get('input[type=checkbox]').setValue(true);
    await w.get('[aria-label="Search shared lists"]').setValue('sam');
    expect(w.findAll('fieldset')[1].text()).toContain('Expansion outreach');
    expect(w.findAll('fieldset')[1].text()).not.toContain('Billing');
    await w.findAll('fieldset')[1].get('input[type=checkbox]').setValue(true);
    expect(w.get('[aria-label="Live project preview"]').text()).toContain('Sam Taylor');
    expect(w.get('[aria-label="Live project preview"]').text()).toContain('Expansion outreach');
    expect(w.find('[title*="4 tasks"]').exists()).toBe(true);
    w.unmount();
  });
  it('clears agency-specific choices when switching agencies', async () => {
    const w = await open(); await w.findAll('fieldset')[0].get('input[type=checkbox]').setValue(true);
    await w.get('select').setValue('8'); await flushPromises();
    expect(api.get).toHaveBeenLastCalledWith('/task-projects/options', expect.objectContaining({ params: { agencyId: 8 } }));
    expect(w.findAll('input[type=checkbox]').every(n => !n.element.checked)).toBe(true);
    w.unmount();
  });
  it('uses one atomic save and keeps selections after a failure', async () => {
    const w = await open(); await w.get('input[maxlength="255"]').setValue('Outreach');
    await w.findAll('fieldset')[0].get('input[type=checkbox]').setValue(true);
    api.post.mockRejectedValueOnce({ response: { data: { error: { message: 'List moved; retry.' } } } });
    await w.get('form').trigger('submit'); await flushPromises();
    expect(w.get('[role=alert]').text()).toContain('List moved; retry.');
    expect(w.findAll('fieldset')[0].get('input[type=checkbox]').element.checked).toBe(true);
    expect(w.emitted('saved')).toBeUndefined();
    await w.get('form').trigger('submit'); await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith('/task-projects/compose', expect.objectContaining({ agencyId: 7, name: 'Outreach', memberIds: [2] }), expect.any(Object));
    expect(w.emitted('saved')[0][0].id).toBe(20); w.unmount();
  });
  it('preserves inactive members, locks the agency on edit and protects the creator', async () => {
    const w = await open({ projectId: 20 });
    expect(w.get('select').element.disabled).toBe(true);
    expect(w.text()).toContain('Inactive');
    expect(w.findAll('input[type=checkbox]').find(c => c.element.value === '1').element.disabled).toBe(true);
    await w.get('form').trigger('submit'); await flushPromises();
    expect(api.put).toHaveBeenCalledWith('/task-projects/20/compose', expect.objectContaining({ memberIds: [1,9] }), expect.any(Object));
    w.unmount();
  });
  it('keeps keyboard focus in the dialog and closes on Escape', async () => {
    const w = await open(); const buttons = w.findAll('button'), last = buttons.at(-1);
    await w.get('input[maxlength="255"]').setValue('Name'); last.element.focus();
    await last.trigger('keydown', { key: 'Tab' });
    expect(document.activeElement).toBe(buttons[0].element);
    await w.get('[role=dialog]').trigger('keydown', { key: 'Escape' }); expect(w.emitted('close')).toHaveLength(1); w.unmount();
  });
});
