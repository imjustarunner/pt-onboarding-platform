import { denverFingerprintingDefaultInstructions } from '../../navigation/hireDocuments.js';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn() }));
vi.mock('../../services/api', () => ({ default: http }));
vi.mock('../../store/agency', () => ({ useAgencyStore: () => ({ currentAgency: { id: 1 } }) }));
vi.mock('../CandidatePreHirePortalView.vue', () => ({ default: { template: '<div>Candidate portal</div>' } }));
vi.mock('vue-router', () => ({ useRoute: () => ({ params: { userId: 2, organizationSlug: 'itsco' }, query: {} }), useRouter: () => ({ push: vi.fn() }), onBeforeRouteLeave: vi.fn() }));
import { onBeforeRouteLeave } from 'vue-router';
import StartPreHire from '../admin/StartPreHireView.vue';
import HireWorkflowEditor from '../../components/admin/HireWorkflowEditor.vue';
import PromoteToOnboarding from '../../components/hiring/PromoteToOnboardingModal.vue';
let wrapper;
const officeDefaults = {
  agency: { address: '100 Headquarters Rd, Denver, CO' },
  offices: [{ id: 1, name: 'Windchime', city: 'Colorado Springs', state: 'CO', address: '437 Windchime Place, Colorado Springs, CO' }]
};
beforeEach(() => {
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
  http.patch.mockResolvedValue({ data: {} });
  http.get.mockImplementation(async url => ({ data:
    url.endsWith('/prehire-reference-status') ? { ready: true }
    : url === '/hiring/candidates/2' ? { user: { first_name: 'Elena', last_name: 'Cruz', email: 'elena@example.org' }, profile: {}, jobDescription: { title: 'Counselor', descriptionText: 'School counseling' } }
    : url === '/hiring/settings' ? { handbook_full_url: 'https://docs.google.com/document/d/handbook/edit', portal_workflow: { resources: [{ id: 'video', title: 'Welcome video', phase: 'pre_hire', kind: 'video', url: 'https://example.org/welcome' }, { id: 'w4', title: 'W4', phase: 'onboarding', kind: 'document' }] } }
    : url.includes('wizard-context') ? { ...officeDefaults, tokens: { COMPANY_NAME: 'Agency' }, configs: [{ id: 3, name: 'Hourly agreement' }], suggested: { configId: 3, officeLocationId: 1 } }
    : url.endsWith('prehire-link') ? { portalLink: 'https://app.itsco.health/pre-hire/existing' }
    : url === '/hiring/setup-library' ? {packages:[{ id: 8, name: 'Pre-hire documents', package_type: 'pre_hire', is_active: true }, { id: 9, name: 'Employee onboarding', package_type: 'onboarding', is_active: true }],templates:[],staff:[]}
    : url.startsWith('/hiring/onboarding-workbench/access/') ? {workspaceEmail:'elena@agency.org',workUsernameReady:true,guideSetup:{courses:[]}}
    : url === '/hiring/onboarding-workbench' ? {packages:[{id:8,name:'Pre-hire documents',package_type:'pre_hire',is_active:true},{id:9,name:'Employee onboarding',package_type:'onboarding',is_active:true}],templates:[],training:{items:[],reviewRequired:false}}
    : url === '/onboarding-packages' ? [{ id: 8, name: 'Pre-hire documents', package_type: 'pre_hire', is_active: true }, { id: 9, name: 'Employee onboarding', package_type: 'onboarding', is_active: true }]
    : (url === '/hiring/onboarding-workbench/collections/9' || url === '/hiring/setup-library/packages/9' || url === '/onboarding-packages/9') ? { id: 9, name: 'Employee onboarding', documents: [{ document_name: 'Payroll form' }] }
    : [] }));
  http.put.mockImplementation(async (_url, body) => ({ data: { revision: body.revision + 1 } }));
  http.post.mockResolvedValue({ data: { html: '<p>Elena Cruz agreement</p>', unresolvedTokens: [] } });
});
afterEach(() => wrapper?.unmount());
const button = text => wrapper.findAll('button').find(b => b.text().includes(text));
const reviewCandidateSteps = async () => {
  await wrapper.findAll('.sph-steps button')[4].trigger('click');
  const preview = wrapper.findAll('.sph-card button').find(button => button.text() === 'Preview candidate portal');
  if (preview.attributes('disabled') !== undefined) return;
  await preview.trigger('click');
  await flushPromises();
  await button('Looks good').trigger('click');
};
describe('hire setup wizards', () => {
  it('keeps setup-error links connected to the correct stages after adding the guided review', async () => {
    wrapper = mount(StartPreHire, { global: { stubs: { RouterLink: true } } }); await flushPromises();
    await wrapper.vm.resolveSetupIssue('Choose a pay category before previewing.');
    expect(wrapper.get('.sph-steps button[aria-current=step]').text()).toContain('Contract & cosigners');
    await wrapper.vm.resolveSetupIssue('Attach this resource before sending.');
    expect(wrapper.get('.sph-steps button[aria-current=step]').text()).toContain('Select materials');
  });
  it('restores an old NLU draft into one service-based agreement with four categories and visible role selections', async () => {
    const defaultGet = http.get.getMockImplementation();
    http.get.mockImplementation(async url => {
      if (url.endsWith('prehire-draft')) return {data:{revision:2,draft:{agreementVariant:'',contractConfigId:33,contract:{compensationCategory:'2',compensationLevel:'3'},contractOverrides:{ROLE_LABEL:'Facilitator'},individualExpectations:{serviceRoles:['tutoring'],serviceRoleDetails:{tutoring:{payLevel:3}}}}}};
      const response = await defaultGet(url);
      if (url.includes('wizard-context')) Object.assign(response.data, {
        contractTenant:'nlu',compensationCategories:{1:{label:'Foundational Provider'},2:{label:'Bachelor’s-Level and Approved Unlicensed Provider'},3:{label:'Master’s-Level and Pre-Licensed Provider'},4:{label:'Licensed and Advanced Provider'}},
        configs:[{id:32,name:'Legacy Hourly',pay_mode:'hourly',is_active:0},{id:33,name:'Legacy Fee-for-service',pay_mode:'ffs',is_active:0}],
        agreementBuilder:{suggestedVariant:'employment',compensationBasis:'category_service',description:'Pay follows the approved service schedule.',options:[{value:'employment',label:'Employment agreement',configId:32,roleLabel:'Facilitator'}]},
        compensationLevels:[{category:2,level:3,paySystem:{creditRate:28,hcodeRate:26,indirectRate:20,autoIndirectMinutesPerHour:10}}],
        tokens:{ROLE_LABEL:'Facilitator',CONTRACT_SERVICE_ROLES:['tutoring']}
      });
      return response;
    });
    wrapper = mount(StartPreHire, {global:{stubs:{RouterLink:true}}}); await flushPromises();
    const category=wrapper.findAll('label').find(l=>l.text().startsWith('Pay category')).get('select');
    expect(category.findAll('option')).toHaveLength(5);
    expect(category.text()).toContain('4 — Licensed and Advanced Provider');
    expect(wrapper.text()).not.toContain('Legacy Hourly');expect(wrapper.text()).not.toContain('Legacy Fee-for-service');
    expect(wrapper.text()).toContain('H-code direct-care base: $26.00');expect(wrapper.text()).toContain('10 indirect minutes');
    expect(wrapper.text()).toContain('This standard agreement is saved as a draft');
    expect(wrapper.get('a[href="#standard-agreement-review"]').text()).toContain('review and approve');
    expect(wrapper.get('#standard-agreement-review a').attributes('href')).toContain('tab=library');
    expect(wrapper.get('#standard-agreement-review button').element.disabled).toBe(true);
    expect(wrapper.findAll('label').find(l=>l.text().includes('Tutoring')&&l.find('input[type="checkbox"]').exists()).get('input').element.checked).toBe(true);
    wrapper.vm.contract.probationChoice='no';await flushPromises();
    await button('Update contract preview').trigger('click'); await flushPromises();
    expect(http.post.mock.calls.at(-1)[1]).toMatchObject({configId:32,tokens:{CONTRACT_SERVICE_ROLES:['tutoring'],CONTRACT_SERVICE_ROLE_DETAILS:{tutoring:{payLevel:3}}}});
    expect(http.post.mock.calls.some(([url])=>url.includes('send-prehire'))).toBe(false);
  });
  it('uses individual service terms for Inner Strength without requiring a shared category or level', async () => {
    const defaultGet=http.get.getMockImplementation();
    http.get.mockImplementation(async url=>{
      const response=await defaultGet(url);
      if(url.includes('wizard-context'))Object.assign(response.data,{contractTenant:'isi',tokens:{INDIVIDUAL_COMPENSATION_BASIS:'approved_individual_agreement',CONTRACT_SERVICE_ROLES:['tutoring']},configs:[{id:34,is_active:0}],agreementBuilder:{suggestedVariant:'employment',compensationBasis:'individual_agreement',options:[{value:'employment',label:'Employment agreement',configId:34}]}});
      return response;
    });
    wrapper=mount(StartPreHire,{global:{stubs:{RouterLink:true}}});await flushPromises();
    expect(wrapper.findAll('label').some(l=>l.text().startsWith('Pay category'))).toBe(false);
    expect(wrapper.text()).toContain('Approved agreement or written-offer reference');
    wrapper.vm.contract.probationChoice='no';await flushPromises();
    await button('Update contract preview').trigger('click');await flushPromises();
    expect(http.post.mock.calls.at(-1)[1].tokens).toMatchObject({COMPENSATION_CATEGORY:'',COMPENSATION_LEVEL:'',INDIVIDUAL_COMPENSATION_BASIS:'approved_individual_agreement'});
  });

  it('shows a failed contract setup request and retries without restoring or saving empty defaults', async () => {
    const defaultGet = http.get.getMockImplementation();
    const message = 'Contract settings are temporarily unavailable.';
    let unavailable = true;
    http.get.mockImplementation(async url => {
      if (url.includes('wizard-context') && unavailable) throw { response: { data: { error: { message } } } };
      return defaultGet(url);
    });
    wrapper = mount(StartPreHire, { global: { stubs: { RouterLink: true } } }); await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain(message);
    expect(wrapper.text()).not.toContain('place-of-business address is missing');
    expect(http.get.mock.calls.some(([url]) => url.endsWith('prehire-draft'))).toBe(false);
    expect(http.put).not.toHaveBeenCalled();
    unavailable = false;
    await button('Retry loading setup').trigger('click'); await flushPromises();
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(wrapper.findAll('label').find(l => l.text() === 'Employer address').get('input').element.value).toBe(officeDefaults.agency.address);
  });
  it('loads the agency address while displaying compensation review requirements', async () => {
    const defaultGet = http.get.getMockImplementation();
    const review = 'Review the actual service date and prior individual terms before applying the new NLU service schedule.';
    http.get.mockImplementation(async url => {
      const response = await defaultGet(url);
      if (url.includes('wizard-context')) {
        response.data.configs[0].pay_mode = 'ffs';
        response.data.compensationLevels = [{ category: 2, level: 1, direct_rate: 26, indirect_rate: 20, serviceRatesError: review }];
      }
      return response;
    });
    wrapper = mount(StartPreHire, { global: { stubs: { RouterLink: true } } }); await flushPromises();
    await wrapper.findAll('label').find(l => l.text().startsWith('Pay category')).get('select').setValue('2');
    await wrapper.findAll('label').find(l => l.text().startsWith('Pay level')).get('select').setValue('1');
    expect(wrapper.text()).toContain(review);
    expect(wrapper.text()).not.toContain('place-of-business address is missing');
    expect(wrapper.findAll('label').find(l => l.text() === 'Employer address').get('input').element.value).toBe(officeDefaults.agency.address);
  });

  it('shows Plotline branding, candidate context and the source of job documents', async () => {
    const normalGet = http.get.getMockImplementation();
    http.get.mockImplementation(async url => url === '/hiring/candidates/2' ? { data: { user: { first_name: 'Elena', last_name: 'Cruz', email: 'elena@example.org', phone_number: '555-0101' }, profile: { credential: 'LPC', source: 'Careers website', cover_letter_text: 'I enjoy supporting students.' }, jobDescription: { id: 7, title: 'Counselor', descriptionText: 'School counseling', city: 'Denver', state: 'CO', prehireConfig: { documents: [{ id: 'identogo', title: 'Identogo', kind: 'company_document', bodyHtml: '<p>Instructions</p>' }] } } } } : normalGet(url));
    wrapper = mount(StartPreHire, { global: { stubs: { RouterLink: true } } }); await flushPromises();
    expect(wrapper.get('.plotline-signature').text()).toContain('plotline');
    expect(wrapper.get('.sph-context-strip').text()).toContain('Elena Cruz');
    expect(wrapper.get('.sph-person-job-grid').text()).toContain('555-0101');
    expect(wrapper.get('.sph-person-job-grid').text()).toContain('Careers website');
    expect(wrapper.get('.sph-application-context').text()).toContain('I enjoy supporting students.');
    const card = wrapper.get('.sph-document-card'); expect(card.text()).toContain('Identogo'); expect(card.text()).toContain('Job posting');
    expect(card.findComponent({ name: 'HireSetupDocumentPreview' }).props()).toMatchObject({ documentId: 'identogo', jobId: 7 });
    expect(wrapper.find('input[type=url][placeholder*="docs.google"]').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('stored document library');
    expect(wrapper.findAll('.sph-final-sequence li strong').map(step => step.text())).not.toContain('Workplace handbook');
  });
  it('does not invoke the fullscreen loader when navigating setup tabs or saving their draft', async () => {
    wrapper = mount(StartPreHire, { global: { stubs: { RouterLink: true } } }); await flushPromises();
    await wrapper.findAll('.sph-steps button')[1].trigger('click');
    await wrapper.findAll('.sph-steps button')[0].trigger('click');
    await wrapper.findAll('.sph-steps button')[2].trigger('click');
    const leave = onBeforeRouteLeave.mock.calls.at(-1)[0]; expect(await leave()).toBe(true);
    expect(http.get.mock.calls.every(([, config]) => config?.skipGlobalLoading === true)).toBe(true);
    expect(http.put.mock.calls.at(-1)[2]).toMatchObject({ skipGlobalLoading: true });
    expect(wrapper.get('.sph-context-strip').isVisible()).toBe(true);
    expect(wrapper.find('.sph-initial-loading').exists()).toBe(false);
  });
  it('keeps supervision choices while applying a saved setup and collapses duplicate collection forms', async () => {
    const normalGet = http.get.getMockImplementation();
    http.get.mockImplementation(async url => url === '/hiring/settings' ? { data: { default_prehire_package_id: 8, hire_packet_templates: [{ id: 'standard', name: 'Standard', workflow: { supervisorClause: 'Approved duties', supervisorTemplateId: 12 } }] } } : url === '/hiring/setup-library/packages/8' ? { data: { id: 8, name: 'Pre-hire', documents: [{ document_template_id: 20, document_name: 'Hiring: Authorization for Background Check' }, { document_template_id: 21, document_name: 'Workplace handbook' }, { document_template_id: 22, document_name: 'Additional release' }] } } : normalGet(url));
    wrapper = mount(StartPreHire, { global: { stubs: { RouterLink: true } } }); await flushPromises();
    await wrapper.findAll('input[name=supervisory-role]')[1].setValue(true);
    await wrapper.findAll('label').find(l => l.text().startsWith('Saved pre-hire setup')).get('select').setValue('standard'); await flushPromises();
    expect(wrapper.findAll('input[name=supervisory-role]')[1].element.checked).toBe(true);
    const steps = wrapper.findAll('.sph-final-sequence li strong').map(step => ({ title: step.text() }));
    expect(steps.filter(s => /background check authorization/i.test(s.title))).toHaveLength(1);
    expect(steps.map(s => s.title)).not.toContain('Hiring: Authorization for Background Check');
    expect(steps.map(s => s.title)).not.toContain('Workplace handbook');
    expect(steps.map(s => s.title)).toContain('Additional release');
  });
  it('uses the person’s saved onboarding collection and steps when preparing promotion', async () => {
    const original = http.get.getMockImplementation();
    http.get.mockImplementation(async url => url.endsWith('hire-packages') ? { data: { phases: { onboarding: { packageId: 9, workflow: { resources: [{ id: 'orientation', phase: 'onboarding', title: 'Personal orientation', kind: 'link', url: 'https://example.org/orientation' }], excludedResourceIds: ['w4'] } } } } } : original(url));
    wrapper = mount(PromoteToOnboarding, { props: { candidate: { id: 2, first_name: 'Elena', status: 'PREHIRE_REVIEW' }, agencyId: 1 }, global: { stubs: { Teleport: true, OnboardingAccessSetup: true } } });
    await flushPromises();
    expect(wrapper.find('select.pto-select').element.value).toBe('9');
    expect(wrapper.text()).toContain('Personal orientation');
    expect(wrapper.findComponent({ name: 'HireWorkflowEditor' }).props('modelValue').excludedResourceIds).toEqual(['w4']);
  });

  it('builds one student agreement with a selected starting phase and invalidates review when it changes', async () => {
    const defaultGet = http.get.getMockImplementation();
    http.get.mockImplementation(async url => url.includes('wizard-context') ? { data: {
      ...officeDefaults, tokens: { UNIVERSITY_NAME: 'Training University' },
      configs: [{ id: 3, name: 'Old provider config' }, { id: 5, name: 'Old unpaid practicum config', pay_mode: 'none' }],
      suggested: { configId: 5, officeLocationId: 1 },
      agreementBuilder: { suggestedVariant: 'student', suggestedTrainingStartPhase: 'practicum', options: [
        { value: 'provider', label: 'Employment agreement — Provider', configId: 3, roleLabel: 'Provider' },
        { value: 'student', label: 'Student training agreement', configId: 5, roleLabel: 'Student' }
      ] },
      compensationLevels: [{ category: 2, level: 1, direct_rate: 42, indirect_rate: 22, ffs_rate: 42, serviceRates: [{ code: '90837', rate: '$42.00', unit: 'per entered unit' }] }]
    } } : defaultGet(url));
    wrapper = mount(StartPreHire, { global: { stubs: { RouterLink: true } } }); await flushPromises();
    const role = wrapper.findAll('label').find(l => l.text().startsWith('Agreement role')).get('select');
    expect(role.element.value).toBe('student');
    expect(wrapper.findAll('label').some(l => l.text().startsWith('Contract configuration'))).toBe(false);
    const phase = wrapper.findAll('label').find(l => l.text().startsWith('Starting training phase')).get('select');
    expect(phase.element.value).toBe('practicum');
    await wrapper.findAll('label').find(l => l.text().startsWith('Pay category')).get('select').setValue('2');
    await wrapper.findAll('label').find(l => l.text().startsWith('Pay level')).get('select').setValue('1');
    expect(wrapper.get('table').text()).toContain('90837$42.00');
    await button('Update contract preview').trigger('click'); await flushPromises();
    expect(http.post.mock.calls.at(-1)[1]).toMatchObject({ configId: 5, tokens: { AGREEMENT_SELECTION_DRIVEN: '1', AGREEMENT_VARIANT: 'student', TRAINING_START_PHASE: 'practicum', UNIVERSITY_NAME: 'Training University' } });
    const reviewed = wrapper.findAll('label').find(l => l.text().includes('I reviewed this agreement')).get('input');
    await reviewed.setValue(true);
    await phase.setValue('internship');
    expect(wrapper.findAll('label').some(l => l.text().includes('I reviewed this agreement'))).toBe(false);
    expect(wrapper.text()).toContain('Values changed. Update the preview');
    await button('Update contract preview').trigger('click'); await flushPromises();
    expect(http.post.mock.calls.at(-1)[1]).toMatchObject({ configId: 5, tokens: { TRAINING_START_PHASE: 'internship' } });
    expect(wrapper.findAll('label').find(l => l.text().includes('I reviewed this agreement')).get('input').element.checked).toBe(false);
    await role.setValue('provider');
    expect(wrapper.findAll('label').some(l => l.text().startsWith('Starting training phase'))).toBe(false);
    await button('Update contract preview').trigger('click'); await flushPromises();
    expect(http.post.mock.calls.at(-1)[1]).toMatchObject({ configId: 3, tokens: { AGREEMENT_VARIANT: 'provider', ROLE_LABEL: 'Provider' } });
  });
  it('defaults the employer address from the agency and requires an office choice for a multiple-city posting', async () => {
    const defaultGet = http.get.getMockImplementation();
    http.get.mockImplementation(async url => url.includes('wizard-context') ? { data: {
      ...officeDefaults, offices: [...officeDefaults.offices, { id: 2, name: 'Denver Office', city: 'Denver', state: 'CO', address: '200 Office St, Denver, CO' }],
      tokens: { COMPANY_ADDRESS: '', ASSIGNED_OFFICE_SOURCE: 'This posting covers multiple cities. Select the office where this person will be assigned.' },
      configs: [{ id: 3, name: 'Internship' }], suggested: { configId: 3, officeLocationId: null }
    } } : defaultGet(url));
    wrapper = mount(StartPreHire, { global: { stubs: { RouterLink: true } } }); await flushPromises();
    const employerAddress = wrapper.findAll('label').find(l => l.text() === 'Employer address').get('input');
    expect(employerAddress.element.value).toBe(officeDefaults.agency.address);
    expect(employerAddress.attributes('readonly')).toBeDefined();
    await wrapper.findAll('label').find(l => l.text().startsWith('Pay category')).get('select').setValue('2');
    await wrapper.findAll('label').find(l => l.text().startsWith('Pay level')).get('select').setValue('1');
    await button('Update contract preview').trigger('click'); await flushPromises();
    expect(http.post).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain('Select the assigned office before previewing.');
    const office = wrapper.findAll('label').find(l => l.text().startsWith('Assigned office') && l.find('select').exists()).get('select');
    expect(office.findAll('optgroup').map(group => group.attributes('label'))).toEqual(['Colorado Springs, CO', 'Denver, CO']);
    await office.setValue('2');
    expect(wrapper.findAll('label').find(l => l.text() === 'Office address').get('input').element.value).toBe('200 Office St, Denver, CO');
    expect(employerAddress.element.value).toBe(officeDefaults.agency.address);
    await button('Update contract preview').trigger('click'); await flushPromises();
    expect(http.post.mock.calls[0][1]).toMatchObject({ officeLocationId: 2, tokens: { COMPANY_ADDRESS: officeDefaults.agency.address, ASSIGNED_OFFICE_NAME: 'Denver Office', ASSIGNED_OFFICE_ADDRESS: '200 Office St, Denver, CO' } });
  });
  it.each([true, false])('shows school days only for an ITSCO school focus (ITSCO: %s)', async schoolDaysEnabled => {
    const defaultGet = http.get.getMockImplementation();
    http.get.mockImplementation(async url => url.includes('wizard-context') ? { data: {
      ...officeDefaults, tokens: { SERVICE_FOCUS: 'Office-Based Counseling' }, configs: [{ id: 3, name: 'Agreement' }], suggested: { configId: 3, officeLocationId: 1 },
      schoolDaysEnabled, serviceFocusOptions: ['School-Based Counseling', 'Office-Based Counseling', 'Skill Builders Program']
    } } : defaultGet(url));
    wrapper = mount(StartPreHire, { global: { stubs: { RouterLink: true } } }); await flushPromises();
    const days = () => wrapper.findAll('label').find(l => l.text().startsWith('Expected school days / week'));
    expect(days()).toBeUndefined();
    await button('Add another service focus').trigger('click');
    await wrapper.get('select[aria-label="Service focus 2"]').setValue('School-Based Counseling');
    expect(Boolean(days())).toBe(schoolDaysEnabled);
    if (schoolDaysEnabled) {
      expect(days().text()).toContain('Enter the agreed number of school days for this hire.');
      await days().get('input').setValue('2');
    }
    await wrapper.findAll('label').find(l => l.text().startsWith('Pay category')).get('select').setValue('2');
    await wrapper.findAll('label').find(l => l.text().startsWith('Pay level')).get('select').setValue('1');
    await button('Update contract preview').trigger('click'); await flushPromises();
    expect(http.post.mock.calls.at(-1)[1].tokens).toMatchObject({ SERVICE_FOCUS: 'Office-Based Counseling; School-Based Counseling', MIN_DAYS_PER_WEEK: schoolDaysEnabled ? 2 : '' });
    await wrapper.get('button[aria-label="Remove service focus 2"]').trigger('click');
    expect(days()).toBeUndefined();
    await button('Update contract preview').trigger('click'); await flushPromises();
    expect(http.post.mock.calls.at(-1)[1].tokens).toMatchObject({ SERVICE_FOCUS: 'Office-Based Counseling', MIN_DAYS_PER_WEEK: '' });
  });
  it('shows the selected level service rates and updates them when the level changes', async () => {
    const defaultGet = http.get.getMockImplementation();
    http.get.mockImplementation(async url => url.includes('wizard-context') ? { data: {
      ...officeDefaults, tokens: {}, configs: [{ id: 3, name: 'FFS agreement', pay_mode: 'ffs' }], suggested: { configId: 3, officeLocationId: 1 },
      compensationLevels: [1, 2].map(level => ({ category: 2, level, direct_rate: level === 1 ? 42 : 44, indirect_rate: 22, ffs_rate: level === 1 ? 42 : 44,
        serviceRates: ['90791', '90837'].map(code => ({ code, rate: level === 1 ? '$42.00' : '$44.00', unit: 'per unit' })) }))
    } } : defaultGet(url));
    wrapper = mount(StartPreHire, { global: { stubs: { RouterLink: true } } }); await flushPromises();
    await wrapper.findAll('label').find(l => l.text().startsWith('Pay category')).get('select').setValue('2');
    const level = wrapper.findAll('label').find(l => l.text().startsWith('Pay level')).get('select');
    await level.setValue('1');
    expect(wrapper.get('table').text()).toContain('90791$42.00');
    expect(wrapper.get('table').text()).toContain('90837$42.00');
    expect(wrapper.get('table').text()).not.toContain('$40.00');
    await level.setValue('2');
    expect(wrapper.get('table').text()).toContain('90791$44.00');
    expect(wrapper.get('table').text()).not.toContain('$42.00');
  });
  it('requires a deliberate pay-level choice before previewing', async () => {
    wrapper = mount(StartPreHire, { global: { stubs: { RouterLink: true } } }); await flushPromises();
    await button('Update contract preview').trigger('click'); await flushPromises();
    expect(http.post).not.toHaveBeenCalled(); expect(wrapper.text()).toContain('Choose a pay category and level before previewing.');
  });
  it('isolates prehire, previews the contract and invalidates approval after an edit', async () => {
    wrapper = mount(StartPreHire, { global: { stubs: { RouterLink: true } } }); await flushPromises();
    expect(wrapper.findAll('.sph-steps button')).toHaveLength(6);
    expect(wrapper.text()).not.toContain('Onboarding package');
    expect(wrapper.findAll('a').some(a => a.attributes('href') === 'https://app.itsco.health/pre-hire/existing')).toBe(true);
    await wrapper.findAll('.sph-steps button')[2].trigger('click');
    expect(wrapper.find('.workflow-editor').text()).toContain('Welcome video');
    expect(wrapper.find('.workflow-editor').text()).not.toContain('W4');
    await wrapper.findAll('.sph-steps button').find(button => button.text().includes('Contract & cosigners')).trigger('click');
    const jobTitleInput = wrapper.findAll('label').find(label => label.text() === 'Employment title').get('input');
    expect(jobTitleInput.element.value).toBe('Counselor');
    await jobTitleInput.setValue('School Counselor');
    await wrapper.findAll('label').find(l => l.text().startsWith('Pay category')).get('select').setValue('2');
    await wrapper.findAll('label').find(l => l.text().startsWith('Pay level')).get('select').setValue('2');
    await wrapper.findAll('label').find(l => l.text().startsWith('Minimum direct service hours per week')).get('input').setValue('6');
    expect(wrapper.text()).toContain('Required available-to-book time: 8 hours / week. Expected to schedule: 8 hours / week');
    expect(wrapper.findAll('label').some(l => l.text().startsWith('Weekly session goal'))).toBe(false);
    await button('Update contract preview').trigger('click'); await flushPromises();
    expect(http.post.mock.calls.find(([url]) => url.endsWith('/preview'))[1].tokens.JOB_TITLE).toBe('School Counselor');
    expect(http.post.mock.calls.find(([url]) => url.endsWith('/preview'))[1]).toMatchObject({ compensationCategory: '2', compensationLevel: '2' });
    expect(http.post.mock.calls.find(([url]) => url.endsWith('/preview'))[1].tokens).toMatchObject({ MIN_HOURS: 6 });
    expect(wrapper.find('iframe[title="Candidate employment agreement preview"]').attributes('srcdoc')).toContain('Elena Cruz');
    const reviewed = wrapper.findAll('label').find(l => l.text().includes('I reviewed this agreement')).get('input');
    await reviewed.setValue(true);
    await reviewCandidateSteps();
    await wrapper.findAll('.sph-steps button')[5].trigger('click');
    expect(button('Send offer and pre-hire invitation').attributes('disabled')).toBeUndefined();
    await wrapper.findAll('.sph-steps button').find(button => button.text().includes('Contract & cosigners')).trigger('click');
    await wrapper.findAll('label').find(l => l.text().startsWith('Minimum direct service hours per week')).get('input').setValue('10');
    expect(wrapper.text()).toContain('Required available-to-book time: 13 hours / week. Expected to schedule: 13 hours / week');
    expect(wrapper.text()).toContain('Values changed. Update the preview');
    await reviewCandidateSteps();
    await wrapper.findAll('.sph-steps button')[5].trigger('click');
    expect(button('Send offer and pre-hire invitation').attributes('disabled')).toBeDefined();
    expect(http.post.mock.calls.map(([url]) => url)).toEqual(['/contracts/candidates/2/preview', '/hiring/candidates/2/prehire-preview']);
  });
  it('shows failed delivery and retries just the email without recreating the prehire packet', async () => {
    wrapper = mount(StartPreHire, { global: { stubs: { RouterLink: true } } }); await flushPromises();
    await wrapper.findAll('.sph-steps button').find(button => button.text().includes('Contract & cosigners')).trigger('click');
    await wrapper.findAll('label').find(l => l.text().startsWith('Pay category')).get('select').setValue('2');
    await wrapper.findAll('label').find(l => l.text().startsWith('Pay level')).get('select').setValue('2');
    await button('Update contract preview').trigger('click'); await flushPromises();
    await wrapper.findAll('label').find(l => l.text().includes('I reviewed this agreement')).get('input').setValue(true);
    await reviewCandidateSteps();
    await wrapper.findAll('.sph-steps button')[5].trigger('click');
    http.post.mockResolvedValueOnce({ data: { passwordlessTokenLink: 'https://app.itsco.health/pre-hire/created', email: { status: 'failed', reason: 'send_failed' } } });
    await button('Send offer and pre-hire invitation').trigger('click'); await flushPromises();
    expect(wrapper.findAll('[role="status"]').map(node => node.text()).join(" ")).toContain('invitation was not sent');
    expect(wrapper.findAll('[role="status"]').map(node => node.text()).join(" ")).not.toContain('Invitation emailed');
    http.post.mockResolvedValueOnce({ data: { passwordlessTokenLink: 'https://app.itsco.health/pre-hire/refreshed', email: { status: 'sent', redirected: true, deliveredTo: 'testing@itsco.health' } } });
    await button('Email portal link again').trigger('click'); await flushPromises();
    expect(http.post.mock.calls.filter(([url]) => url.endsWith('/send-prehire'))).toHaveLength(1);
    expect(http.post.mock.calls.at(-1)[0]).toBe('/hiring/candidates/2/email-prehire-link');
    expect(wrapper.findAll('[role="status"]').map(node => node.text()).join(" ")).toContain('Invitation emailed to testing@itsco.health');
    expect(wrapper.findAll('[role="status"]').map(node => node.text()).join(" ")).toContain('Test address redirected');
  });
  it('previews the edited HTML email without sending a candidate invitation', async () => {
    wrapper = mount(StartPreHire, { global: { stubs: { RouterLink: true } } }); await flushPromises();
    await wrapper.findAll('.sph-steps button')[5].trigger('click');
    await wrapper.get('.sph-invitation input').setValue('Welcome to the team');
    await wrapper.get('.sph-invitation textarea[rows="3"]').setValue('See you Monday');
    http.post.mockResolvedValueOnce({ data: { html: '<p>Plotline invitation</p>', recipientEmail: 'elena@example.org', peopleOperationsEmail: 'people@itsco.health', subject: 'Welcome to the team' } });
    await button('Preview HTML email').trigger('click'); await flushPromises();
    expect(wrapper.get('dialog[open] iframe').attributes('srcdoc')).toContain('Plotline invitation');
    expect(http.post.mock.calls.map(([url]) => url)).toEqual(['/hiring/candidates/2/prehire-preview']);
    expect(http.post.mock.calls[0][1]).toMatchObject({ kind: 'email', msgSubject: 'Welcome to the team', msgNote: 'See you Monday' });
    expect(button('Send offer and pre-hire invitation').attributes('disabled')).toBeDefined();
  });
  it('onboarding offers only onboarding collections and requires review before promotion', async () => {
    const get = http.get.getMockImplementation();
    http.get.mockImplementation(async (url, options) => {
      if (url.endsWith('/hire-packages')) return { data: { phases: { onboarding: {
        standardDocuments: [{ id: 7, name: 'Federal withholding', action: 'signature' }],
        serviceProfiles: true, training: { moduleIds: [12] }
      } } } };
      if (url === '/hiring/onboarding-workbench') {const response=await get(url,options);response.data.training={items:[{id:12,key:'module:12',title:'Tutoring orientation',kind:'module',ready:true}],reviewRequired:true};return response;}
      if (url === '/hiring/packet-preview/document') throw new Error('Synthetic preview denied');
      return get(url, options);
    });
    wrapper = mount(PromoteToOnboarding, { props: { candidate: { id: 2, first_name: 'Elena', work_email: 'elena@agency.org' }, agencyId: 1 }, global: { stubs: { teleport: true } } }); await flushPromises();
    const options = wrapper.findAll('.pto-select option').map(o => o.text());
    expect(options).toContain('Employee onboarding'); expect(options).not.toContain('Pre-hire documents');
    expect(button('Confirm & Move')).toBeUndefined();
    expect(wrapper.get('[role="dialog"]').attributes('aria-modal')).toBe('true');
    expect(wrapper.get('.pto-document-list').text()).toContain('Federal withholding');
    await button('Preview document').trigger('click'); await flushPromises();
    expect(http.get).toHaveBeenCalledWith('/hiring/packet-preview/document', expect.objectContaining({ params: expect.objectContaining({ agencyId: 1, templateId: 7 }) }));
    await button('Close preview').trigger('click');
    expect(button('Continue →').attributes('disabled')).toBeDefined();
    await wrapper.get('.pto-select').setValue('9'); await flushPromises();
    await button('Continue →').trigger('click'); await flushPromises();
    expect(wrapper.findAll('summary').some(summary=>summary.text()==='Preview Tutoring orientation')).toBe(true);
    await wrapper.get('input[value="testing"]').setValue(true);
    await button('Continue →').trigger('click'); await flushPromises();
    await button('Continue →').trigger('click'); await flushPromises();
    expect(wrapper.get('.pto-summary').text()).toContain('Payroll form');
    expect(wrapper.get('.pto-summary').text()).toContain('Testing and assessment');
    expect(http.post).not.toHaveBeenCalled();
    http.post.mockResolvedValueOnce({ data: { inviteSent: true } });
    await button('Confirm & Move').trigger('click'); await flushPromises();
    expect(http.post).toHaveBeenCalledWith('/users/2/promote-to-onboarding', expect.objectContaining({
      packageId: 9, reviewedStandardDocuments: [{ id: 7, name: 'Federal withholding', action: 'signature' }],
      onboardingTraining: expect.objectContaining({ moduleIds: [12] }), onboardingServiceProfiles: ['testing']
    }), { params: { agencyId: 1 } });
  });
  it('opens the full reusable packet builder without defaulting to an unrelated collection', async () => {
    wrapper = mount(PromoteToOnboarding, { props: { candidate: { id: 2, first_name: 'Elena', applied_role: 'Provider' }, agencyId: 1 }, global: { stubs: { teleport: true } } }); await flushPromises();
    expect(wrapper.get('.pto-select').element.value).toBe('');
    const builder=wrapper.findAll('a').find(a=>a.text().includes('Build or edit a reusable packet'));
    expect(builder.attributes('href')).toBe('/itsco/admin/hiring/onboarding-library?agencyId=1');
    expect(http.get.mock.calls.some(([url])=>['/modules','/tracks','/document-templates','/onboarding-packages'].includes(url))).toBe(false);
    expect(http.post).not.toHaveBeenCalled();
  });

});

describe('saved pre-hire progress', () => {
  it('restores document selections using current job content instead of a stale draft copy', async () => {
    const normalGet = http.get.getMockImplementation();
    http.get.mockImplementation(async url => url === '/hiring/candidates/2' ? { data: { user: { first_name: 'Elena', last_name: 'Cruz' }, jobDescription: { id: 7, title: 'Counselor', prehireConfig: { documents: [{ id: 'instructions', title: 'Current fingerprint instructions', kind: 'company_document', bodyHtml: '<p>Current text</p>' }] } } } } : url.endsWith('/prehire-draft') ? { data: { revision: 1, draft: { setupStep: 1, jobDocs: [{ id: 'instructions', title: 'Obsolete form', bodyHtml: '<p>Old text</p>', selected: false }] } } } : normalGet(url));
    wrapper = mount(StartPreHire, { global: { stubs: { RouterLink: true } } }); await flushPromises();
    expect(wrapper.get('.sph-document-card').text()).toContain('Current fingerprint instructions');
    expect(wrapper.text()).not.toContain('Obsolete form');
    expect(wrapper.get('.sph-document-card input').element.checked).toBe(false);
    expect(wrapper.find('.sph-steps button[aria-current=step]').text()).toContain('Select materials');
    await wrapper.get('.sph-document-card input').setValue(true);
    expect(await onBeforeRouteLeave.mock.calls.at(-1)[0]()).toBe(true);
    expect(http.put.mock.calls.at(-1)[1].draft.jobDocs).toEqual([{ id: 'instructions', selected: true }]);
  });
  it('restores the selections and hours while keeping agency addresses current and review unapproved', async () => {
    const normalGet = http.get.getMockImplementation();
    http.get.mockImplementation(async url => url.endsWith('/prehire-draft') ? { data: { revision: 4, draft: {
      contract: { minHours: 6, compensationCategory: 2, compensationLevel: 1, startDate: '2026-11-01' },
      contractOverrides: { COMPANY_ADDRESS: 'Old address', SERVICE_FOCUS: 'Office-Based Counseling' },
      officeLocationId: 1, contractConfigId: 3, setupStep: 2, prehirePackageId: 8,
      contractReviewed: true, contractPreview: { html: 'obsolete preview' }
    } } } : normalGet(url));
    wrapper = mount(StartPreHire, { global: { stubs: { RouterLink: true } } }); await flushPromises();
    expect(wrapper.findAll('label').find(l => l.text().startsWith('Minimum direct service hours per week')).get('input').element.value).toBe('6');
    expect(wrapper.text()).toContain('Expected to schedule: 8 hours');
    expect(wrapper.findAll('label').find(l => l.text() === 'Employer address').get('input').element.value).toBe(officeDefaults.agency.address);
    expect(wrapper.text()).not.toContain('obsolete preview');
    expect(wrapper.findAll('label').some(l=>l.text().includes('I reviewed this agreement'))).toBe(false);
    expect(http.put).not.toHaveBeenCalled();
    await wrapper.findAll('label').find(l => l.text().startsWith('Minimum direct service hours per week')).get('input').setValue('7');
    const leave = onBeforeRouteLeave.mock.calls.at(-1)[0];
    expect(await leave()).toBe(true);
    expect(http.put.mock.calls.at(-1).slice(0,2)).toMatchObject(['/hiring/candidates/2/prehire-draft', { revision:4, draft:{contract:{minHours:7,compensationCategory:2,compensationLevel:1},officeLocationId:1} }]);
  });
  it('keeps unsaved progress visible and blocks navigation when saving fails', async () => {
    wrapper = mount(StartPreHire, { global: { stubs: { RouterLink: true } } }); await flushPromises();
    http.put.mockRejectedValue({response:{data:{error:{message:'This draft changed in another window.'}}}});
    await wrapper.findAll('label').find(l => l.text().startsWith('Minimum direct service hours per week')).get('input').setValue('6');
    const leave = onBeforeRouteLeave.mock.calls.at(-1)[0];
    expect(await leave()).toBe(false);await flushPromises();
    expect(wrapper.text()).toContain('This draft changed in another window.');
    expect(wrapper.findAll('label').find(l => l.text().startsWith('Minimum direct service hours per week')).get('input').element.value).toBe('6');
  });
});

it('chooses contract credentials from the shared app dropdown and sends the same selection to preview',async()=>{
 const original=http.get.getMockImplementation();http.get.mockImplementation(async url=>{const result=await original(url);if(url.includes('wizard-context')){result.data.tokens.CREDENTIAL='BA';result.data.tokens.LICENSE_TYPE='BA';result.data.suggested.compensationCategory=3;result.data.suggested.compensationLevel=1;result.data.compensationLevels=[{category:3,level:1}];}return result;});
 wrapper=mount(StartPreHire,{global:{stubs:{RouterLink:true}}});await flushPromises();
 const picker=wrapper.findComponent({name:'CredentialPicker'});expect(picker.exists()).toBe(true);
 await picker.get('button[aria-label="Remove BA"]').trigger('click');await picker.get('select').setValue('MA');await flushPromises();
 const probation=wrapper.findAll('select').find(select=>select.find('option[value="yes"]').exists()&&select.find('option[value="no"]').exists());if(probation)await probation.setValue('no');
 wrapper.vm.contract.compensationCategory='3';wrapper.vm.contract.compensationLevel='1';await flushPromises();
 await button('Update contract preview').trigger('click');await flushPromises();
 expect(http.post.mock.calls.filter(([url])=>url.endsWith('/preview')).at(-1)?.[1]).toMatchObject({credential:'MA',tokens:{CREDENTIAL:'MA',LICENSE_TYPE:'MA'}});
});

it('lets staff attach the Denver lesson directly from Select materials', async () => {
  const original = http.get.getMockImplementation();
  http.get.mockImplementation(async (...args) => {
    const response = await original(...args);
    if (args[0].includes('wizard-context')) response.data.fingerprintingAvailable = true;
    return response;
  });
  wrapper = mount(StartPreHire, { global: { stubs: { RouterLink: true } } });
  await flushPromises();
  await wrapper.findAll('.sph-steps button')[2].trigger('click');
  await button('Add Denver fingerprinting').trigger('click');
  const editor = wrapper.getComponent(HireWorkflowEditor);
  const item = editor.props('modelValue').resources.find(resource => resource.kind === 'fingerprinting');
  expect(item).toMatchObject({ id: 'denver-school-fingerprinting', phase: 'pre_hire', required: true, instructions: denverFingerprintingDefaultInstructions });
  expect(item).not.toHaveProperty('url');
  const card = editor.findAll('fieldset').find(field => field.text().includes('Denver School-Based Counseling'));
  expect(card.find('input[type="url"]').exists()).toBe(false);
  expect(card.text()).not.toContain('Attach this item before sending');
  expect(button('Add Denver fingerprinting')).toBeUndefined();
});

it('saves the reusable fingerprinting instructions and prefills the next attachment', async () => {
  http.put.mockImplementation(async (path, body) => ({ data: path.endsWith('fingerprinting-instructions')
    ? { instructions: body.instructions }
    : { revision: body.revision + 1 } }));
  const request = http.get.getMockImplementation();
  http.get.mockImplementation(async (...args) => {
    const response = await request(...args);
    if (args[0].includes('wizard-context')) response.data.fingerprintingAvailable = true;
    return response;
  });
  wrapper = mount(StartPreHire, { global: { stubs: { RouterLink: true } } });
  await flushPromises();
  await wrapper.findAll('.sph-steps button')[2].trigger('click');
  await button('Edit default fingerprinting instructions').trigger('click');
  const input = wrapper.get('.fingerprinting-defaults textarea');
  expect(input.element.value).toBe(denverFingerprintingDefaultInstructions);
  await input.setValue('Notify Rachel before submitting.');
  await button('Save default instructions').trigger('click');
  await flushPromises();
  expect(http.put).toHaveBeenCalledWith('/hiring/settings/fingerprinting-instructions', {
    instructions: 'Notify Rachel before submitting.', previousInstructions: denverFingerprintingDefaultInstructions
  }, { params: { agencyId: 1 } });
  await button('Add Denver fingerprinting').trigger('click');
  expect(wrapper.getComponent(HireWorkflowEditor).props('modelValue').resources)
    .toContainEqual(expect.objectContaining({ kind: 'fingerprinting', instructions: 'Notify Rachel before submitting.' }));
});
