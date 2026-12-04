import { describe, it, expect, vi, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia } from 'pinia';
import TrainingPackageImporter from '../admin/TrainingPackageImporter.vue';
import originalPilot from '../../../../backend/src/training-packages/__fixtures__/pilot.json';
import { validateTrainingPackage, packageHash } from '../../../../backend/src/training-packages/contract.js';

const base = '/provider-update/document-learning/packages';
const clone = value => JSON.parse(JSON.stringify(value));
const pilot = () => clone(originalPilot);
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const deny = message => ({ response: { status: 403, data: { error: { message } } } });
const wrappers = [];
function transport(p = pilot(), overrides = {}) {
  const hash = packageHash(p);
  const impact = { requiresPolicyReview: p.source.approvalStatus === 'proposed' || p.release.kind === 'new_training', existingLearnersUnchanged: true, activeEnrollmentCount: 2, completedEnrollmentCount: 5, policy: 'preserve_pinned' };
  const validation = { packageHash: hash, summary: { title: p.metadata.title }, canStage: true, warnings: ['Existing enrollments retain their saved edition.'], impact };
  const draft = { id: 17, status: 'draft', packageHash: hash, package: clone(p), impact, conflict: null };
  const http = {
    post: vi.fn(async (url, input) => {
      if (url === `${base}/validate`) {
        // Validate the actual supplied package contract, not a fictional UI shape.
        const validated = validateTrainingPackage(clone(input.package));
        return { data: { ...validation, packageHash: packageHash(validated) } };
      }
      if (url === `${base}/drafts`) return { data: { id: 17, status: 'draft', packageHash: hash, impact } };
      if (url === `${base}/drafts/17/publish`) return { data: { id: 17, status: 'published', documentKey: p.target.documentKey, packageVersion: p.packageVersion, packageHash: hash, existingLearnersUnchanged: true } };
      throw Error(`Unexpected route ${url}`);
    }),
    get: vi.fn(async url => { if (url === `${base}/drafts/17`) return { data: clone(draft) }; throw Error(`Unexpected route ${url}`); }),
    ...overrides
  };
  return { http, hash, validation, draft };
}
function create(http, props = {}) {
  const wrapper = mount(TrainingPackageImporter, {
    props: { agencyId: 1, http, ...props }, attachTo: document.body,
    global: { plugins: [createPinia()], stubs: {
      GuideLessonDeck: { props: ['lesson', 'saveReading', 'revealReflection'], template: '<section data-testid="staged-deck">{{ lesson.definition.title }}<button @click="saveReading(lesson.definition.requiredSections[0])">Review first source</button><button @click="revealReflection(lesson.definition.questions[0].id, 0)">Reflect once</button></section>' },
      LearningSourceDialog: true
    } }
  });
  wrappers.push(wrapper); return wrapper;
}
afterEach(() => { wrappers.splice(0).forEach(w => w.unmount()); document.body.innerHTML = ''; });
function button(wrapper, text) { const found = wrapper.findAll('button').find(b => b.text().includes(text)); if (!found) throw Error(`Button not found: ${text}`); return found; }
async function upload(wrapper, p = pilot(), textPromise = null) {
  const input = wrapper.find('input[type="file"]');
  const text = JSON.stringify(p);
  Object.defineProperty(input.element, 'files', { configurable: true, value: [{ size: text.length, text: () => textPromise || Promise.resolve(text) }] });
  await input.trigger('change'); await flushPromises();
}
async function stage(wrapper) { await button(wrapper, 'Stage for review').trigger('click'); await flushPromises(); }
async function openAndApprove(wrapper) {
  await button(wrapper, 'Open staged preview').trigger('click'); await flushPromises();
  for (const input of wrapper.findAll('input[type="checkbox"]')) await input.setValue(true);
}

describe('actual training package importer workflow', () => {
  it('uses one ZIP to stage multiple organizations and opens the chosen company’s preview', async () => {
    const { http, draft } = transport();
    const originalPost = http.post.getMockImplementation();
    const itsco = { id: 2, slug: 'itsco', name: 'ITSCO' };
    const nlu = { id: 6, slug: 'nlu', name: 'Next Level Up' };
    const rows = [
      { path: 'itsco.json', title: 'ITSCO course', company: itsco, matches: [itsco], canStage: true },
      { path: 'nlu.json', title: 'NLU course', company: nlu, matches: [nlu], canStage: true }
    ];
    http.post.mockImplementation((url, body) => {
      if (url === `${base}/bundles/inspect`) {
        expect(body.get('bundle').name).toBe('training.zip');
        return { data: { bundleHash: 'checked-archive', editions: rows } };
      }
      if (url === `${base}/bundles/stage`) {
        expect(body.get('bundleHash')).toBe('checked-archive');
        expect(JSON.parse(body.get('selections'))).toEqual([{ path: 'itsco.json', agencyId: 2 }, { path: 'nlu.json', agencyId: 6 }]);
        return { data: { bundleHash: 'checked-archive', editions: rows.map(row => ({ ...row, id: 17, status: 'draft', canStage: false })) } };
      }
      return originalPost(url, body);
    });
    const wrapper = create(http, { agencyId: 2 });
    const input = wrapper.get('.training-bundle input[type=file]');
    Object.defineProperty(input.element, 'files', { value: [new File(['test'], 'training.zip')] });
    await input.trigger('change');
    await flushPromises();
    await button(wrapper, 'Stage selected (2)').trigger('click');
    await flushPromises();
    const nluRow = wrapper.findAll('.bundle-editions li').find(row => row.text().includes('Next Level Up'));
    await nluRow.get('button').trigger('click');
    await flushPromises();
    expect(http.get).toHaveBeenCalledWith(`${base}/drafts/17`, { params: { agencyId: 6 } });
    expect(wrapper.get('.staged-review').text()).toContain('Next Level Up');
    expect(wrapper.get('[data-testid="staged-deck"]').text()).toContain(draft.package.metadata.title);
    expect(button(wrapper, 'Publish reviewed edition').attributes('disabled')).toBeDefined();
    expect(http.post.mock.calls.map(([url]) => url)).toEqual([`${base}/bundles/inspect`, `${base}/bundles/stage`]);
  });

  it('reopens a saved edition for review without uploading the original file again', async () => {
    const { http, draft } = transport();
    const getDraft = http.get.getMockImplementation();
    http.get.mockImplementation(async url => {
      if (url === base) {
        return { data: { packages: [{ id: draft.id, status: draft.status, document_key: draft.package.target.documentKey, package_version: draft.package.packageVersion }] } };
      }
      return getDraft(url);
    });
    const wrapper = create(http);
    await button(wrapper, 'View saved editions').trigger('click');
    await flushPromises();
    await button(wrapper, 'Review draft').trigger('click');
    await flushPromises();
    expect(http.get).toHaveBeenNthCalledWith(1, base, { params: { agencyId: 1 } });
    expect(http.get).toHaveBeenNthCalledWith(2, `${base}/drafts/${draft.id}`, { params: { agencyId: 1 } });
    expect(wrapper.get('[data-testid="staged-deck"]').text()).toContain(draft.package.metadata.title);
    expect(button(wrapper, 'Publish reviewed edition').attributes('disabled')).toBeDefined();
    expect(http.post).not.toHaveBeenCalled();
    await wrapper.setProps({ agencyId: 2 });
    expect(wrapper.find('[data-testid="staged-deck"]').exists()).toBe(false);
    expect(wrapper.find('[aria-label="Saved training editions"]').exists()).toBe(false);
  });

  it('validates, stages exact content, previews temporarily, then publishes the reviewed hash', async () => {
    const p = pilot(), { http, hash } = transport(p); const wrapper = create(http);
    await upload(wrapper, p);
    expect(wrapper.text()).toContain('Structure validated');
    expect(http.post).toHaveBeenNthCalledWith(1, `${base}/validate`, { agencyId: 1, package: p });
    await stage(wrapper);
    expect(http.post).toHaveBeenNthCalledWith(2, `${base}/drafts`, { agencyId: 1, package: p });
    expect(http.get).toHaveBeenCalledWith(`${base}/drafts/17`, { params: { agencyId: 1 } });
    expect(wrapper.find('input[type="checkbox"]').attributes('disabled')).toBeDefined();
    expect(button(wrapper, 'Publish reviewed edition').attributes('disabled')).toBeDefined();
    await openAndApprove(wrapper);
    expect(wrapper.find('[data-testid="staged-deck"]').exists()).toBe(true);
    await button(wrapper, 'Review first source').trigger('click'); await button(wrapper, 'Reflect once').trigger('click');
    expect(http.post).toHaveBeenCalledTimes(2); // Preview never calls learner/progress/time endpoints.
    await button(wrapper, 'Publish reviewed edition').trigger('click'); await flushPromises();
    expect(http.post).toHaveBeenNthCalledWith(3, `${base}/drafts/17/publish`, { agencyId: 1, expectedPackageHash: hash, reviewAccepted: true, policyReviewAccepted: false });
    expect(wrapper.text()).toContain('Published. New enrollments use this edition.');
    expect(wrapper.emitted('published')[0][0]).toMatchObject({ id: 17, status: 'published', packageHash: hash });
  });
  it('rejects a staged hash different from the validated content', async () => {
    const setup = transport(); setup.http.get.mockResolvedValue({ data: { ...setup.draft, packageHash: '0'.repeat(64) } });
    const wrapper = create(setup.http); await upload(wrapper); await stage(wrapper);
    expect(wrapper.find('[role="alert"]').text()).toContain('staged package changed');
    expect(wrapper.findAll('button').some(b => b.text().includes('Open staged preview'))).toBe(false);
    expect(wrapper.findAll('button').some(b => b.text().includes('Publish reviewed edition'))).toBe(false);
  });
  it('honors the server policy-review requirement even when the file claims source-preserved', async () => {
    const p = pilot(); p.packageId = 'new-course-review'; p.target.documentKey = 'new-course-review'; p.definition.documentKey = p.target.documentKey;
    p.release = { ...p.release, kind: 'new_training' }; delete p.release.existingTrainingKey;
    p.source.approvalStatus = 'source-preserved';
    const { http } = transport(p); const wrapper = create(http);
    await upload(wrapper, p); await stage(wrapper); await button(wrapper, 'Open staged preview').trigger('click');
    expect(wrapper.findAll('input[type="checkbox"]')).toHaveLength(2);
    await wrapper.findAll('input[type="checkbox"]')[0].setValue(true);
    expect(button(wrapper, 'Publish reviewed edition').attributes('disabled')).toBeDefined();
    await wrapper.findAll('input[type="checkbox"]')[1].setValue(true);
    await button(wrapper, 'Publish reviewed edition').trigger('click'); await flushPromises();
    expect(http.post.mock.calls.at(-1)[1].policyReviewAccepted).toBe(true);
  });
  it('retains validation and allows a denied draft request to be retried', async () => {
    const { http } = transport(), normalPost = http.post.getMockImplementation();
    http.post.mockImplementation((url, input) => url === `${base}/drafts` ? Promise.reject(deny('You cannot stage training for this company.')) : normalPost(url, input));
    const wrapper = create(http); await upload(wrapper); await stage(wrapper);
    expect(wrapper.text()).toContain('Structure validated');
    expect(wrapper.find('[role="alert"]').text()).toContain('cannot stage training');
    expect(button(wrapper, 'Stage for review').attributes('disabled')).toBeUndefined();
    expect(wrapper.emitted('published')).toBeUndefined();
  });
  it('retains the reviewed draft and selection after the server denies publication', async () => {
    const { http, hash } = transport(), normalPost = http.post.getMockImplementation();
    http.post.mockImplementation((url, input) => url.endsWith('/publish') ? Promise.reject(deny('Management permission changed. Publication denied.')) : normalPost(url, input));
    const wrapper = create(http); await upload(wrapper); await stage(wrapper); await openAndApprove(wrapper);
    await button(wrapper, 'Publish reviewed edition').trigger('click'); await flushPromises();
    expect(wrapper.find('[role="alert"]').text()).toContain('Publication denied');
    expect(wrapper.find('[data-testid="staged-deck"]').exists()).toBe(true);
    expect(wrapper.find('input[type="checkbox"]').element.checked).toBe(true);
    expect(wrapper.emitted('published')).toBeUndefined();
    expect(http.post.mock.calls.at(-1)[1].expectedPackageHash).toBe(hash);
  });
  it('shows a staged-source conflict and prevents publication before revalidation', async () => {
    const setup = transport(); setup.http.get.mockResolvedValue({ data: { ...setup.draft, conflict: 'The official source changed after staging.' } });
    const wrapper = create(setup.http); await upload(wrapper); await stage(wrapper); await openAndApprove(wrapper);
    expect(wrapper.text()).toContain('The official source changed after staging.');
    expect(button(wrapper, 'Publish reviewed edition').attributes('disabled')).toBeDefined();
    expect(setup.http.post).toHaveBeenCalledTimes(2);
  });
  it('clears staged state and review approval when the agency changes', async () => {
    const { http } = transport(), wrapper = create(http);
    await upload(wrapper); await stage(wrapper); await openAndApprove(wrapper);
    await wrapper.setProps({ agencyId: 2 });
    expect(wrapper.text()).not.toContain('Structure validated');
    expect(wrapper.find('[data-testid="staged-deck"]').exists()).toBe(false);
    expect(wrapper.findAll('input[type="checkbox"]')).toHaveLength(0);
    expect(button(wrapper, 'Validate package').attributes('disabled')).toBeDefined();
  });
  it('ignores a validation response that arrives after an agency switch', async () => {
    const pending = deferred(), http = { post: vi.fn(() => pending.promise), get: vi.fn() }, wrapper = create(http);
    await upload(wrapper); await wrapper.setProps({ agencyId: 2 });
    pending.resolve({ data: transport().validation }); await flushPromises();
    expect(wrapper.text()).not.toContain('Structure validated');
    expect(wrapper.emitted('published')).toBeUndefined();
  });
  it('does not assign a file read to a different agency after a delayed file read', async () => {
    const pending = deferred(), { http } = transport(), wrapper = create(http);
    await upload(wrapper, pilot(), pending.promise); await wrapper.setProps({ agencyId: 2 });
    pending.resolve(JSON.stringify(pilot())); await flushPromises();
    expect(http.post).not.toHaveBeenCalled();
    expect(wrapper.text()).not.toContain('Structure validated');
  });
  it('ignores a staged response after changing agency instead of fetching its draft in the new agency', async () => {
    const pending = deferred(), { http } = transport(), normalPost = http.post.getMockImplementation();
    http.post.mockImplementation((url, input) => url === `${base}/drafts` ? pending.promise : normalPost(url, input));
    const wrapper = create(http); await upload(wrapper); await button(wrapper, 'Stage for review').trigger('click');
    await wrapper.setProps({ agencyId: 2 }); pending.resolve({ data: { id: 17 } }); await flushPromises();
    expect(http.get).not.toHaveBeenCalled();
    expect(wrapper.findAll('input[type="checkbox"]')).toHaveLength(0);
  });
  it('ignores a publication response after the agency has changed', async () => {
    const pending = deferred(), { http } = transport(), normalPost = http.post.getMockImplementation();
    http.post.mockImplementation((url, input) => url.endsWith('/publish') ? pending.promise : normalPost(url, input));
    const wrapper = create(http); await upload(wrapper); await stage(wrapper); await openAndApprove(wrapper);
    await button(wrapper, 'Publish reviewed edition').trigger('click'); await wrapper.setProps({ agencyId: 2 });
    pending.resolve({ data: { id: 17, status: 'published' } }); await flushPromises();
    expect(wrapper.emitted('published')).toBeUndefined();
    expect(wrapper.text()).not.toContain('Published. New enrollments');
  });
  it('surfaces malformed JSON and server schema errors without staging a course', async () => {
    const { http } = transport(), wrapper = create(http);
    const input = wrapper.find('input[type="file"]');
    Object.defineProperty(input.element, 'files', { configurable: true, value: [{ size: 5, text: async () => '{oops' }] });
    await input.trigger('change'); await flushPromises();
    expect(wrapper.find('[role="alert"]').exists()).toBe(true); expect(http.post).not.toHaveBeenCalled();
    const p = pilot(); p.definition.sectionHashes = {};
    await upload(wrapper, p);
    expect(wrapper.find('[role="alert"]').text()).toContain('Section hashes');
    expect(wrapper.text()).not.toContain('Structure validated');
    expect(http.get).not.toHaveBeenCalled();
  });
});
