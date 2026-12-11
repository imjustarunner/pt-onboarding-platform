import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, shallowMount } from '@vue/test-utils';
import { reactive } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
const m = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn(), delete: vi.fn(), route: null }));
vi.mock('../../../services/api', () => ({ default: { post: m.post, get: m.get, delete: m.delete, put: vi.fn() }, isApiRateLimited: () => false }));
vi.mock('vue-router', () => ({ useRoute: () => m.route, useRouter: () => ({ push: vi.fn(), replace: vi.fn(), resolve: () => ({ href: '/dashboard' }) }) }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => ({ user: { id: 7, role: 'provider' }, isAuthenticated: true }) }));
vi.mock('../../../store/agency', () => ({ useAgencyStore: () => ({ currentAgency: { id: 2, name: 'Test' }, agencies: [], userAgencies: [] }) }));
import Dialog from '../DayCancellationDialog.vue';
import ArchiveDialog from '../CanceledCalendarItemDialog.vue';
import Grid from '../ScheduleAvailabilityGrid.vue';
import { clearScheduleSummaryCache } from '../../../utils/scheduleSummaryCache';

const token = 'reviewed-day-token';
const base = '/availability/providers/7/day-cancellation';
const authorizedAgencies = [{ id: 2, name: 'Test agency' }, { id: 3, name: 'Second agency' }];
const fixture = (status = 'preview', results = {}) => ({
  token, status, date: '2026-10-15', providerId: 7,
  scopes: [{ agencyId: 2, timeZone: 'America/Denver' }],
  clientFacingReason: 'Your provider is unavailable due to an unexpected schedule change.',
  followUpAction: 'client_contact_support', followUpMessage: 'Contact support for another time.',
  items: [
    { id:41, key: 'appointment:41', kind: 'appointment', title: 'Client session', recipients: ['Example Client'], agencyId: 2, timeZone: 'America/Denver', startAt: '2026-10-15T16:00:00Z', note: 'Provider-initiated cancellation. No fee.' },
    { key: 'weekly:52', kind: 'weekly', title: 'Virtual opening', agencyId: 2, timeZone: 'America/Denver', startAt: '2026-10-15T18:00:00Z' }
  ],
  unchanged: [{ key: 'meeting:63', title: 'Started meeting', detail: 'Already started; review individually.', timeZone: 'America/Denver', startAt: '2026-10-15T12:00:00Z' }],
  results
});
const completed = { 'appointment:41': { status: 'completed' }, 'weekly:52': { status: 'completed' } };
let wrapper;
let originalShowModal;
const button = text => wrapper.findAll('button').find(b => b.text() === text);
function open() {
  wrapper = mount(Dialog, { props: { providerId: 7, agencyId: 2, date: '2026-10-15' }, attachTo: document.body });
  return wrapper;
}
async function review(finalReview = true) {
  await flushPromises();
  await button('Review day').trigger('click');
  await flushPromises();
  if (finalReview && button('Review final cancellation')) { await button('Review final cancellation').trigger('click'); await flushPromises(); }
}
async function signAndConfirm() {
  await wrapper.find('.day-signature input').setValue(true);
  await button('Confirm cancellation').trigger('click');
  await flushPromises();
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-13T18:00:00Z'));
  setActivePinia(createPinia()); localStorage.clear(); clearScheduleSummaryCache(); vi.clearAllMocks();
  m.route = reactive({ path: '/dashboard', params: {}, query: {} });
  m.get.mockImplementation(async url => ({ data: url.endsWith('/day-cancellation/agencies') ? { agencies: authorizedAgencies } : url.includes('/schedule-summary') ? { providerId: 7, weekStart: '2026-10-12', scheduleEvents: [], scheduleAgencyIds: [2] } : { review: null } }));
  originalShowModal = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = vi.fn(function () { this.open = true; });
  m.post.mockImplementation(async url => ({ data: url.endsWith('/preview') ? fixture() : fixture('completed', completed) }));
});
afterEach(() => {
  wrapper?.unmount(); clearScheduleSummaryCache(); vi.useRealTimers();
  if (originalShowModal) HTMLDialogElement.prototype.showModal = originalShowModal;
  else delete HTMLDialogElement.prototype.showModal;
});

describe('day cancellation review', () => {
  it('opens Planned Out as a separate modal for a date six days ahead', async () => {
    wrapper = mount(Dialog, { props: { providerId: 7, agencyId: 2, date: '2026-10-19', timeZone: 'America/Denver' }, attachTo: document.body });
    await flushPromises();
    expect(button('Review day').element.disabled).toBe(true);
    const absenceType = wrapper.findAll('select').find(select => select.text().includes('Nonurgent'));
    await absenceType.setValue('false');
    expect(button('Review day').element.disabled).toBe(true);
    await button('Use Planned Out instead').trigger('click');
    const modal = document.body.querySelector('dialog.pom-dialog');
    expect(modal.open).toBe(true);
    expect(modal.parentElement).toBe(document.body);
    expect([...modal.querySelectorAll('input[type=date]')].map(input => input.value)).toEqual(['2026-10-19', '2026-10-19']);
    expect(m.post).not.toHaveBeenCalled();
    modal.dispatchEvent(new Event('cancel', { cancelable: true }));
    await flushPromises();
    expect(document.body.querySelector('dialog.pom-dialog')).toBeNull();
    expect(wrapper.find('dialog').element.open).toBe(true);
  });
  it('starts a mobile single-appointment review with exactly one agency and appointment', async () => {
    const transport = {
      get: vi.fn().mockResolvedValue({data:{agencies:authorizedAgencies}}),
      post: vi.fn().mockResolvedValue({data:{...fixture(),scopeMode:'sessions',items:[fixture().items[0]]}})
    };
    wrapper = mount(Dialog, {props:{providerId:7,agencyId:2,appointmentId:41,date:'2026-10-22',transport,basePath:'/day-cancellation'}});
    await flushPromises();
    await button('Review appointment').trigger('click');
    await flushPromises();
    expect(transport.get.mock.calls.map(([url])=>url)).toEqual(['/day-cancellation/agencies']);
    expect(transport.post).toHaveBeenCalledWith('/day-cancellation/preview', expect.objectContaining({
      scopeMode:'sessions', appointmentIds:[41], agencyIds:[2], urgent:false
    }), expect.any(Object));
    expect(wrapper.text()).not.toContain('Add another date');
    expect(m.post).not.toHaveBeenCalled();
  });
  it('reviews only the adult client email, shows their actual name, and keeps edited subjects aligned with the outgoing version', async () => {
    const adult = { clientId: 8, clientName: 'Example Adult', mode: 'client', channels: ['email'],
      contacts: [{ key: 'client', role: 'client', name: 'Example Adult', email: 'adult@example.test' }],
      recipients: [{ key: 'client', role: 'client', name: 'Example Adult', email: 'adult@example.test' }] };
    m.post.mockImplementation(async (_url, body) => {
      const plan = fixture();
      plan.items = [{ ...plan.items[0], recipients: ['Client record #8'], clients: [adult],
        message: body.messages?.['appointment:41'] || { subject: 'Original subject', text: 'Default parent body',
          guardian: { subject: 'Original subject', text: 'Parent-only draft' }, client: { subject: 'Original subject', text: 'Email for the adult client' } } }];
      return { data: plan };
    });
    open(); await review(false);
    expect(wrapper.findAll('textarea').map(input => input.element.value)).toEqual(['Email for the adult client']);
    expect(wrapper.text()).not.toContain('Parent-only draft');
    expect(wrapper.findAll('.day-contact legend').at(-1).text()).toContain('Example Adult');
    expect(wrapper.findAll('select option').some(option => option.element.value === 'guardian')).toBe(false);
    await wrapper.findAll('input').find(input => input.element.value === 'Original subject').setValue('My edited subject');
    await wrapper.find('textarea').setValue('I’m still sick. I look forward to our next scheduled session.');
    await button('Review final cancellation').trigger('click'); await flushPromises();
    const sent = m.post.mock.calls.findLast(([_url, body]) => body.messagesReviewed)[1].messages['appointment:41'];
    expect(sent.client.subject).toBe('My edited subject'); expect(sent.text).toBe(sent.client.text);
    expect(wrapper.text()).not.toContain('Parent-only draft'); expect(button('Preview HTML email')).toBeTruthy();
    expect(m.post.mock.calls.some(([url]) => url.endsWith('/apply'))).toBe(false);
  });
  it('opens an unsent-only email review explicitly and requires fresh approval without repeating the school cancellation',async()=>{
    const key='school_roster:2:7:2026-10-15:8:4';
    const family={key,kind:'school_roster',id:8,agencyId:2,date:'2026-10-15',title:'AB family notice',recipients:['AB'],clients:[{clientId:8,clientName:'AB',mode:'guardian',channels:['email'],emailOnly:true,contacts:[{key:'enrollment:77',role:'guardian',name:'Caregiver',email:'family@example.test',operationalOnly:true}],recipients:[{key:'enrollment:77',role:'guardian',name:'Caregiver',email:'family@example.test'}]}],message:{subject:'Family cancellation',text:'School session canceled'}};
    const original={...fixture('completed'),token:'completed-review',unsentFamilyNotices:1,items:[family],results:{[key]:{status:'completed',notificationDelivery:{skipped:1}}}};
    m.get.mockResolvedValue({data:{review:original}});
    m.post.mockImplementation(async(url)=>({data:{...fixture(url.endsWith('/apply')?'completed':'preview'),token:'new-email-review',notificationsOnly:true,items:[family],results:url.endsWith('/apply')?{[key]:{status:'completed',notificationDelivery:{sent:1}}}:{}}}));
    open();await flushPromises();expect(m.post).not.toHaveBeenCalled();
    await button('Review unsent family emails').trigger('click');await flushPromises();
    expect(m.post.mock.calls[0][1]).toMatchObject({unsentToken:'completed-review',messagesReviewed:false});
    expect(wrapper.text()).toContain('These sessions are already canceled.');
    expect(wrapper.find('input[aria-label="Caregiver email"]').element.readOnly).toBe(true);
    expect(wrapper.text()).toContain('From verified enrollment. Update the authorized contact record');
    await button('Review final cancellation').trigger('click');await flushPromises();
    expect(button('Approve and send emails').element.disabled).toBe(true);
    await wrapper.find('.day-signature input').setValue(true);
    await button('Approve and send emails').trigger('click');await flushPromises();
    expect(m.post.mock.calls.filter(([url])=>url.endsWith('/apply'))).toHaveLength(1);
    expect(m.post.mock.calls.every(([url])=>url.endsWith('/preview')||url.endsWith('/new-email-review/apply'))).toBe(true);
  });
  it('keeps final-review failures beside the button and preserves both edited family and school notices for retry', async () => {
    let rejectFinal = true;
    const rosterKey='school_roster:2:7:2026-10-15:8:4', schoolKey='school:2:4:2026-10-15';
    const schoolPlan=body=>{
      const plan=fixture();
      plan.items=[{key:rosterKey,kind:'school_roster',id:8,agencyId:2,date:'2026-10-15',title:'AB assigned-day notice',recipients:['AB'],clients:[{clientId:8,clientName:'AB',clientInitials:'AB',mode:'client',channels:['email'],emailOnly:true,contacts:[{key:'client',role:'client',name:'AB',email:''}],recipients:[{key:'client',role:'client',name:'AB',email:''}]}],message:body?.messages?.[rosterKey] || {subject:'Family subject',text:'Family message'}},
        {key:schoolKey,kind:'school',id:4,agencyId:2,date:'2026-10-15',title:'School notice',recipients:body?.schoolChoices?.[schoolKey]?.recipients || ['school@example.test'],message:body?.schoolChoices?.[schoolKey]?.message || {subject:'School subject',text:'School message'}}];
      return plan;
    };
    m.post.mockImplementation(async(url,body)=>{
      if(url.endsWith('/apply'))return {data:{...schoolPlan(),status:'completed',results:{[rosterKey]:{status:'completed',notificationDelivery:{skipped:1}},[schoolKey]:{status:'completed'}}}};
      if(body.messagesReviewed && rejectFinal)throw {response:{status:400,data:{error:{message:'AB: Enter one valid email address per recipient.'}}}};
      return {data:schoolPlan(body)};
    });
    open();await review(false);
    const input=value=>wrapper.findAll('input').find(node=>node.element.value===value);
    await input('Family subject').setValue('Edited family subject');
    await input('School subject').setValue('Edited school subject');
    await button('Review final cancellation').trigger('click');await flushPromises();
    expect(wrapper.find('footer [role="alert"]').text()).toContain('AB: Enter one valid email address');
    expect(wrapper.find('footer [role="alert"]').text()).toContain('Your edits are preserved');
    expect(input('Edited family subject').exists()).toBe(true);expect(input('Edited school subject').exists()).toBe(true);
    rejectFinal=false;
    await button('Review final cancellation').trigger('click');await flushPromises();
    expect(wrapper.find('footer [role="alert"]').exists()).toBe(false);
    expect(wrapper.text()).toContain('Edited family subject');expect(wrapper.text()).toContain('Edited school subject');
    await signAndConfirm();
    expect(wrapper.text()).toContain('The reviewed cancellations are complete.');
    const final=m.post.mock.calls.findLast(([url,body])=>url.endsWith('/preview')&&body.messagesReviewed)[1];
    expect(final.messages[rosterKey].subject).toBe('Edited family subject');
    expect(final.schoolChoices[schoolKey].message.subject).toBe('Edited school subject');
  });
  it('shows demo routing before final review and the actual per-recipient subject after edits without sending', async () => {
    m.post.mockImplementation(async (_url, body) => {
      const plan=fixture(), subject=body.messages?.['appointment:41']?.subject || 'Session canceled';
      plan.items[0].message={subject,text:'Reviewed message body'};
      plan.items[0].emailPreviews=[{clientId:8,intendedTo:'parent@example.com',deliveryTo:'testing@itsco.health',redirected:true,subject:`[Demo test → parent@example.com] ITSCO: ${subject}`}];
      return {data:plan};
    });
    open();await review(false);
    expect(wrapper.text()).toContain('Demo routing: intended for parent@example.com; delivery goes to testing@itsco.health.');
    const subject=wrapper.findAll('.day-field input').find(input=>input.element.value==='Session canceled');
    await subject.setValue('Updated subject');
    await button('Review final cancellation').trigger('click');await flushPromises();
    expect(wrapper.text()).toContain('Intended recipient: parent@example.com');
    expect(wrapper.text()).toContain('Demo delivery to: testing@itsco.health');
    expect(wrapper.text()).toContain('Subject at delivery: [Demo test → parent@example.com] ITSCO: Updated subject');
    expect(wrapper.text()).toContain('Reviewed message body');
    expect(m.post.mock.calls.every(([url])=>url.endsWith('/preview'))).toBe(true);
    expect(button('Confirm cancellation').element.disabled).toBe(true);
  });
  it('opens without network actions and requires a reason and an agency before review', async () => {
    open();
    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce();
    expect(wrapper.find('dialog').attributes('open')).toBeDefined();
    expect(m.post).not.toHaveBeenCalled();
    expect(button('Review day').element.disabled).toBe(true);
    await flushPromises();
    await wrapper.findAll('textarea')[0].setValue('Provider unavailable.');
    expect(button('Review day').element.disabled).toBe(false);
    for (const checkbox of wrapper.findAll('fieldset input')) await checkbox.setValue(false);
    expect(button('Review day').element.disabled).toBe(true);
    await button('Review day').trigger('click');
    expect(m.post).not.toHaveBeenCalled();
    await button('Close').trigger('click');
    expect(wrapper.emitted('close')).toHaveLength(1);
    expect(wrapper.emitted('saved')).toBeUndefined();
  });
  it('previews the chosen agencies and separate reasons before any apply request', async () => {
    open(); await flushPromises();
    expect(wrapper.findAll('fieldset input').map(el => el.element.checked)).toEqual([true, true]);
    await wrapper.findAll('fieldset input')[1].setValue(false);
    await wrapper.findAll('textarea')[0].setValue('Private staffing note.');
    await wrapper.findAll('textarea')[1].setValue('Please contact support for another time.');
    await review();
    expect(m.post).toHaveBeenCalledTimes(2);
    expect(m.post).toHaveBeenCalledWith(`${base}/preview`, expect.objectContaining({
      agencyIds: [2], date: '2026-10-15', reasonCategory: 'provider_unavailable',
      internalReason: 'Private staffing note.', notificationMode: 'send', suppressionReason: '', followUpAction: 'none', followUpMessage: 'Please contact support for another time.'
    }), { skipGlobalLoading: true });
    expect(wrapper.find('.day-review').text()).toContain(fixture().clientFacingReason);
    expect(wrapper.find('.day-review').text()).not.toContain('Private staffing note');
    expect(wrapper.find('.day-items').text()).toContain('Example Client');
    expect(wrapper.find('details').text()).toContain('No fee');
    expect(wrapper.text()).toContain('Already started; review individually.');
    expect(button('Confirm cancellation').element.disabled).toBe(true);
    await button('Confirm cancellation').trigger('click');
    expect(m.post).toHaveBeenCalledTimes(2);
  });
  it('starts the cancellation review with all authorized agencies', async () => {
    open(); await review(false);
    expect(m.post).toHaveBeenCalledWith(`${base}/preview`, expect.objectContaining({ agencyIds: [2, 3] }), { skipGlobalLoading: true });
  });
  it('requires a fresh signature after going back and rebuilding the preview', async () => {
    open(); await review();
    await wrapper.find('.day-signature input').setValue(true);
    await button('Back').trigger('click');
    await button('Review final cancellation').trigger('click'); await flushPromises();
    expect(wrapper.find('.day-signature input').element.checked).toBe(false);
    expect(button('Confirm cancellation').element.disabled).toBe(true);
    expect(m.post.mock.calls.every(([url]) => url.endsWith('/preview'))).toBe(true);
  });
  it('signs, updates the reviewed plan, and emits saved only when the processed dialog closes', async () => {
    open(); await review(); await signAndConfirm();
    expect(m.post).toHaveBeenLastCalledWith(`${base}/${token}/apply`, { signatureConfirmed: true, retryFailed: false }, { skipGlobalLoading: true });
    expect(wrapper.text()).toContain('The reviewed cancellations are complete.');
    expect(wrapper.emitted('saved')).toBeUndefined();
    await button('Done').trigger('click');
    expect(wrapper.emitted('saved')).toHaveLength(1);
    expect(wrapper.emitted('close')).toHaveLength(1);
  });
  it('resumes the same plan after processing is interrupted without redoing the preview', async () => {
    let applications = 0;
    m.post.mockImplementation(async url => {
      if (url.endsWith('/preview')) return { data: fixture() };
      applications++;
      if (applications === 1) return { data: fixture('processing', { 'appointment:41': { status: 'completed' } }) };
      if (applications === 2) throw new Error('Connection interrupted');
      return { data: fixture('completed', completed) };
    });
    open(); await review(); await signAndConfirm();
    expect(wrapper.find('[role="alert"]').text()).toContain('Continue');
    expect(wrapper.find('.day-items').text()).toContain('Updated');
    expect(button('Continue').element.disabled).toBe(false);
    await button('Continue').trigger('click'); await flushPromises();
    expect(m.post.mock.calls.filter(([url]) => url.endsWith('/preview'))).toHaveLength(2);
    expect(m.post.mock.calls.filter(([url]) => url.endsWith('/apply'))).toHaveLength(3);
    expect(wrapper.text()).toContain('reviewed cancellations are complete');
  });
  it('reports partial failures and delivery warnings and retries only when requested', async () => {
    let applications = 0;
    m.post.mockImplementation(async url => {
      if (url.endsWith('/preview')) return { data: fixture() };
      applications++;
      return { data: applications === 1 ? fixture('partial', {
        'appointment:41': { status: 'completed', notificationDelivery: { failed: 1, held: 1, pending: 1 } },
        'weekly:52': { status: 'failed', message: 'Opening changed. Review individually.' }
      }) : fixture('completed', completed) };
    });
    open(); await review(); await signAndConfirm();
    expect(applications).toBe(1);
    expect(wrapper.text()).toContain('Some items still need attention');
    expect(wrapper.text()).toContain('Opening changed. Review individually.');
    expect(wrapper.findAll('[role="alert"]').some(el => el.text().includes('2 notifications need attention'))).toBe(true);
    expect(wrapper.text()).toContain('Communications tab');
    expect(wrapper.text()).toContain('1 schedule updates are queued');
    await button('Retry failed items').trigger('click'); await flushPromises();
    expect(m.post).toHaveBeenLastCalledWith(`${base}/${token}/apply`, { signatureConfirmed: true, retryFailed: true }, { skipGlobalLoading: true });
    expect(button('Retry failed items')).toBeUndefined();
  });
  it('prevents closing while updating and refreshes after closing an interrupted processed plan', async () => {
    let rejectApply;
    // First apply returns a partial progress receipt, second remains in flight.
    let count = 0;
    m.post.mockImplementation(url => {
      if (url.endsWith('/preview')) return Promise.resolve({ data: fixture() });
      if (++count === 1) return Promise.resolve({ data: fixture('processing', { 'appointment:41': { status: 'completed' } }) });
      return new Promise((_, reject) => { rejectApply = reject; });
    });
    open(); await review(); await signAndConfirm();
    expect(button('Done').element.disabled).toBe(true);
    await wrapper.find('dialog').trigger('cancel');
    expect(wrapper.emitted('close')).toBeUndefined();
    rejectApply(new Error('Interrupted')); await flushPromises();
    await button('Done').trigger('click');
    expect(wrapper.emitted('saved')).toHaveLength(1);
    expect(wrapper.emitted('close')).toHaveLength(1);
  });
  it('restores an interrupted signed review on reopen without automatically applying it', async () => {
    m.get.mockResolvedValue({ data: { review: fixture('processing', { 'appointment:41': { status: 'completed' } }) } });
    open(); await flushPromises();
    expect(m.get).toHaveBeenCalledWith(base, { params: { date: '2026-10-15' }, skipGlobalLoading: true });
    expect(m.post).not.toHaveBeenCalled();
    expect(button('Continue').element.disabled).toBe(false);
    expect(wrapper.text()).toContain('Contact support for another time.');
    await button('Continue').trigger('click'); await flushPromises();
    expect(m.post).toHaveBeenCalledOnce();
    expect(m.post).toHaveBeenCalledWith(`${base}/${token}/apply`, { signatureConfirmed: true, retryFailed: false }, { skipGlobalLoading: true });
  });
  it('restores partial failures for explicit retry without sending more notifications on open', async () => {
    m.get.mockResolvedValue({ data: { review: fixture('partial', { 'appointment:41': { status: 'completed' }, 'weekly:52': { status: 'failed', message: 'Review this opening.' } }) } });
    open(); await flushPromises();
    expect(m.post).not.toHaveBeenCalled();
    expect(button('Retry failed items').exists()).toBe(true);
    await button('Done').trigger('click');
    expect(wrapper.emitted('saved')).toHaveLength(1);
  });
  it('blocks a fresh review when checking for an interrupted cancellation fails', async () => {
    m.get.mockRejectedValue(new Error('Resume lookup unavailable'));
    open(); await flushPromises();
    await wrapper.findAll('textarea')[0].setValue('Provider unavailable.');
    expect(wrapper.find('[role="alert"]').text()).toContain('Close and reopen');
    expect(button('Review day').element.disabled).toBe(true);
    await button('Review day').trigger('click');
    expect(m.post).not.toHaveBeenCalled();
    await button('Close').trigger('click');
    expect(wrapper.emitted('close')).toHaveLength(1);
    expect(wrapper.emitted('saved')).toBeUndefined();
  });
  it('refreshes the schedule on close if the first apply response was lost', async () => {
    m.post.mockImplementation(async url => {
      if (url.endsWith('/preview')) return { data: fixture() };
      throw new Error('Response lost after server may have committed');
    });
    open(); await review(); await signAndConfirm();
    expect(wrapper.find('[role="alert"]').text()).toContain('Processing was interrupted');
    expect(button('Continue').element.disabled).toBe(false);
    expect(m.post.mock.calls.filter(([url]) => url.endsWith('/apply'))).toHaveLength(1);
    await button('Close').trigger('click');
    expect(wrapper.emitted('saved')).toHaveLength(1);
    expect(wrapper.emitted('close')).toHaveLength(1);
  });
  it('reports preview errors without entering the cancellation state', async () => {
    m.post.mockRejectedValue({ response: { data: { error: { message: 'Schedule access denied.' } } } });
    open(); await review();
    expect(wrapper.find('[role="alert"]').text()).toContain('Schedule access denied.');
    expect(button('Review day').exists()).toBe(true);
    expect(button('Confirm cancellation')).toBeUndefined();
    expect(wrapper.emitted('saved')).toBeUndefined();
  });
});

it('opens exactly one dialog from a day header without focusing the day or opening a booking editor', async () => {
  wrapper = shallowMount(Grid, { props: { userId: 7, agencyId: 2, mode: 'self', weekStartYmd: '2026-10-12' }, global: { stubs: { Teleport: false, RouterLink: true, ClinicalWorkspaceFrame: { template: '<div><slot /></div>' }, DayCancellationDialog: false } } });
  await flushPromises(); const state = wrapper.vm.$.setupState; await state.load({ forceRefresh: true }); await flushPromises();
  const before = [...state.focusedDays];
  const dayButton = wrapper.findAll('.sched-day-cancel').find(b => b.attributes('aria-label')?.includes('Tuesday'));
  await dayButton.trigger('click'); await flushPromises();
  expect(wrapper.findAllComponents(Dialog)).toHaveLength(1);
  expect(wrapper.findAll('.cancel-day-dialog')).toHaveLength(1);
  expect(wrapper.get('.borrowed-room-dialog').element.open).toBe(false);
  expect(state.focusedDays).toEqual(before);
  expect(state.showRequestModal).toBe(false);
  expect(m.post).not.toHaveBeenCalled();
  await wrapper.findComponent(Dialog).find('button[aria-label="Close"]').trigger('click'); await flushPromises();
  expect(wrapper.findAll('.cancel-day-dialog')).toHaveLength(0);
  expect(wrapper.get('.borrowed-room-dialog').element.open).toBe(false);
});


it('holds sending until recipients and editable school/family emails have been reviewed and signed', async () => {
  const data=fixture();data.notificationMode='send';
  data.items[0].clients=[{clientId:8,clientName:'Example Client',mode:'guardian',channels:['email'],contacts:[
    {key:'client',role:'client',name:'Example Client',email:'client@example.test',phone:'+15555550111'},
    {key:'guardian:12',role:'guardian',name:'Parent',email:'parent@example.test',phone:'+15555550112'}],recipients:[]}];
  data.items[0].message={subject:'Session canceled',text:'Reviewed family message'};
  data.items.push({key:'school:2:20:2026-10-15',kind:'school',title:'Assigned school',recipients:['school@example.test'],message:{subject:'School notice',text:'Provider will be unavailable on this date.'}});
  m.post.mockImplementation(async()=>({data}));open();await review(false);
  expect(button('Confirm cancellation')).toBeUndefined();expect(wrapper.find('.day-signature').exists()).toBe(false);
  const select=wrapper.findAll('select').find(s=>s.findAll('option').some(o=>o.attributes('value')==='both'));await select.setValue('both');
  await wrapper.find('input[aria-label="Parent email"]').setValue('changed-parent@example.test');
  const school=wrapper.findAll('fieldset').find(f=>f.text().includes('Assigned school'));
  await school.find('input[type="email"]').setValue('changed-school@example.test');
  await school.find('textarea').setValue('Edited school cancellation.');
  await school.findAll('button').find(b=>b.text()==='Add school recipient').trigger('click');
  await school.findAll('input[type="email"]')[1].setValue('added-school@example.test');
  expect(m.post.mock.calls.every(([url])=>url.endsWith('/preview'))).toBe(true);
  await button('Review final cancellation').trigger('click');await flushPromises();
  const body=m.post.mock.calls.at(-1)[1];
  expect(body.messagesReviewed).toBe(true);expect(body.contactChoices[8]).toMatchObject({mode:'both',recipients:expect.arrayContaining([expect.objectContaining({email:'changed-parent@example.test'})])});
  expect(body.schoolChoices['school:2:20:2026-10-15']).toEqual({sendNotice:true,recipients:['changed-school@example.test','added-school@example.test'],message:{subject:'School notice',text:'Edited school cancellation.'}});
  expect(button('Confirm cancellation').element.disabled).toBe(true);
});

it('explains that offering a time commits the provider before invitations are sent',async()=>{
  open();await review(false);
  const rescheduling=wrapper.findAll('select').find(s=>s.findAll('option').some(o=>o.attributes('value')==='private_slots'));
  await rescheduling.setValue('private_slots');
  expect(wrapper.text()).toContain('Offer only times you can commit to');
  expect(wrapper.text()).toContain('it becomes a scheduled appointment automatically');
  expect(wrapper.text()).toContain('change the booked appointment and notify the family through My Schedule');
  expect(m.post.mock.calls.every(([url])=>url.endsWith('/preview'))).toBe(true);
});

it('opens deferred messages without applying cancellation or sending, then requires approval', async () => {
  wrapper = mount(Dialog, { props: { providerId:7,agencyId:2,date:'2026-10-15',deferredToken:'original-review' }, attachTo:document.body });
  await flushPromises();
  expect(m.post).toHaveBeenCalledTimes(1); expect(m.post.mock.calls[0][1]).toMatchObject({deferredToken:'original-review',messagesReviewed:false});
  await button('Review final cancellation').trigger('click'); await flushPromises();
  expect(button('Approve and send emails').element.disabled).toBe(true);
  await wrapper.find('.day-signature input').setValue(true); await button('Approve and send emails').trigger('click'); await flushPromises();
  expect(m.post.mock.calls.at(-1)[0]).toContain('/apply');
});

it('reviews and confirms the distinct silent forward cancellation mode', async () => {
  open();
  await flushPromises();
  await button('Cancel everything forward').trigger('click');
  expect(wrapper.text()).toContain('Cancellation notices won’t be sent.');
  const preview = { ...fixture(), scopeMode: 'forward', items: [fixture().items[0]] };
  m.post.mockResolvedValueOnce({ data: preview }).mockResolvedValueOnce({ data: {
    ...preview, status: 'completed', results: { 'appointment:41': { status: 'completed' } }
  } });
  await button('Review upcoming sessions').trigger('click');
  await flushPromises();
  expect(m.post).toHaveBeenCalledWith(`${base}/preview`, {
    agencyIds: [2, 3], date: '2026-10-15', scopeMode: 'forward'
  }, expect.anything());
  expect(button('Cancel 1 session').element.disabled).toBe(true);
  expect(m.post).toHaveBeenCalledTimes(1);
  await wrapper.get('.day-signature input').setValue(true);
  await button('Cancel 1 session').trigger('click');
  await flushPromises();
  expect(wrapper.text()).toContain('1 session canceled');
  expect(m.post).toHaveBeenLastCalledWith(`${base}/${token}/apply`, { signatureConfirmed: true, retryFailed: false }, expect.anything());
});

it('archives from the canceled item while keeping the existing details available', async () => {
  const item = { type: 'appointment', id: 41, label: 'Canceled session', canArchive: true, openDetails: vi.fn() };
  wrapper = shallowMount(ArchiveDialog, { props: { providerId: 7, item }, global: { stubs: { teleport: true } } });
  await button('Open details').trigger('click');
  expect(wrapper.emitted('details')).toHaveLength(1);
  m.delete.mockResolvedValue({ data: { archived: true } });
  await button('Delete from calendar').trigger('click');
  await flushPromises();
  expect(m.delete).toHaveBeenCalledWith('/availability/providers/7/calendar/canceled/appointment/41');
  expect(wrapper.emitted('archived')).toHaveLength(1);
  await wrapper.setProps({ item: { ...item, archived: true, canArchive: false } });
  expect(button('Delete from calendar')).toBeUndefined();
});
