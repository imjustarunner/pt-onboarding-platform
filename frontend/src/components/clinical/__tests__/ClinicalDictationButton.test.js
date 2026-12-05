import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import ClinicalDictationButton from '../ClinicalDictationButton.vue';
import { meetingAudioWav } from '../../../utils/meetingAudio';

vi.mock('../../../utils/meetingAudio', () => ({ meetingAudioWav: vi.fn() }));

const stopTrack = vi.fn();
const getUserMedia = vi.fn();
let originalMediaDevices;

class TestRecorder {
  static isTypeSupported(type) { return type === 'audio/mp4'; }
  mimeType = 'audio/mp4';
  start() { this.state = 'recording'; }
  stop() {
    this.state = 'inactive';
    this.ondataavailable({ data: new Blob(['synthetic voice'], { type: this.mimeType }) });
    this.onstop();
  }
}

beforeEach(() => {
  originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  getUserMedia.mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] });
  vi.stubGlobal('MediaRecorder', TestRecorder);
  meetingAudioWav.mockResolvedValue(new Blob(['synthetic waveform'], { type: 'audio/wav' }));
});

afterEach(() => {
  if (originalMediaDevices) Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices);
  else delete navigator.mediaDevices;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('converts native audio to WAV and appends the reviewed text only after approval', async () => {
  const post = vi.fn().mockResolvedValue({ data: { text: 'Draft dictation.' } });
  const wrapper = mount(ClinicalDictationButton, { props: {
    agencyId: 2, transport: { post }, endpoint: '/dictation', modelValue: 'Existing note.'
  } });
  await wrapper.get('button').trigger('click');
  await flushPromises();
  await wrapper.findAll('button').find(button => button.text() === 'Pause dictation').trigger('click');
  await flushPromises();

  const [endpoint, body] = post.mock.calls[0];
  expect(endpoint).toBe('/dictation');
  expect(body.get('agencyId')).toBe('2');
  expect(body.get('audio').type).toBe('audio/wav');
  expect(stopTrack).toHaveBeenCalled();
  expect(wrapper.emitted('update:modelValue')).toBeUndefined();
  await wrapper.get('textarea').setValue('Reviewed dictation.');
  await wrapper.findAll('button').find(button => button.text() === 'Add to note').trigger('click');
  expect(wrapper.emitted('update:modelValue')).toEqual([['Existing note.\n\nReviewed dictation.']]);
  wrapper.unmount();
});

it('discards capture from the old workspace without sending any audio', async () => {
  const post = vi.fn();
  const wrapper = mount(ClinicalDictationButton, { props: { agencyId: 2, transport: { post } } });
  await wrapper.get('button').trigger('click');
  await flushPromises();
  await wrapper.setProps({ agencyId: 6 });
  await flushPromises();
  expect(post).not.toHaveBeenCalled();
  expect(stopTrack).toHaveBeenCalled();
  wrapper.unmount();
});

it('shows rolling text while recording and keeps edits through pause and resume', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const post = vi.fn()
    .mockResolvedValueOnce({ data: { text: 'First clip.' } })
    .mockResolvedValueOnce({ data: { text: 'Second clip.' } })
    .mockResolvedValueOnce({ data: { text: 'Resumed clip.' } });
  const wrapper = mount(ClinicalDictationButton, { props: { agencyId: 2, transport: { post } } });
  const button = label => wrapper.findAll('button').find(control => control.text() === label);
  try {
    await wrapper.get('button').trigger('click');
    await flushPromises();
    await vi.advanceTimersByTimeAsync(12000);
    expect(button('Pause dictation')).toBeDefined();
    expect(wrapper.get('textarea').element.value).toBe('First clip.');
    expect(stopTrack).not.toHaveBeenCalled();
    await wrapper.get('textarea').setValue('Corrected first clip.');
    await button('Pause dictation').trigger('click');
    await flushPromises();
    await button('Resume dictation').trigger('click');
    await flushPromises();
    await button('Pause dictation').trigger('click');
    await flushPromises();
    expect(wrapper.get('textarea').element.value).toBe('Corrected first clip. Second clip. Resumed clip.');
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
  } finally {
    wrapper.unmount();
    vi.useRealTimers();
  }
});

it('streams dictation into the narrative every six seconds and preserves concurrent typing',async()=>{
 vi.useFakeTimers();const post=vi.fn().mockResolvedValueOnce({data:{text:'First segment.'}}).mockResolvedValueOnce({data:{text:'Second segment.'}});
 let w;w=mount(ClinicalDictationButton,{props:{agencyId:2,autoInsert:true,modelValue:'Typed first.',transport:{post},'onUpdate:modelValue':value=>w.setProps({modelValue:value})}});
 try{
  await w.get('button').trigger('click');await flushPromises();
  await vi.advanceTimersByTimeAsync(6000);await flushPromises();expect(w.props('modelValue')).toBe('Typed first. First segment.');expect(w.find('textarea').exists()).toBe(false);
  await w.setProps({modelValue:w.props('modelValue')+' Edited by clinician.'});
  await w.findAll('button').find(b=>b.text()==='Finish dictation').trigger('click');await flushPromises();
  expect(w.props('modelValue')).toBe('Typed first. First segment. Edited by clinician. Second segment.');
  expect(w.text()).not.toContain('Add to note');expect(w.emitted('active-change').at(-1)).toEqual([false]);
 }finally{w.unmount();vi.useRealTimers();}
});
it('retains overflow text for review instead of truncating the narrative',async()=>{
 const post=vi.fn().mockResolvedValue({data:{text:'too many words'}});
 const w=mount(ClinicalDictationButton,{props:{agencyId:2,autoInsert:true,modelValue:'Existing.',limit:12,transport:{post}}});
 await w.get('button').trigger('click');await flushPromises();await w.findAll('button').find(b=>b.text()==='Pause dictation').trigger('click');await flushPromises();
 expect(w.emitted('update:modelValue')).toBeUndefined();expect(w.get('textarea').element.value).toBe('too many words');expect(w.text()).toContain('length limit');w.unmount();
});

it('holds a repeated dictation segment for explicit review instead of inserting it again', async () => {
  const sentence = 'The client practiced a coping skill and described how it helped during the week.';
  const post = vi.fn().mockResolvedValue({ data: { text: sentence } });
  const wrapper = mount(ClinicalDictationButton, { props: {
    agencyId: 2, transport: { post }, autoInsert: true, modelValue: sentence
  } });
  await wrapper.get('button').trigger('click');
  await flushPromises();
  await wrapper.findAll('button').find(button => button.text() === 'Pause dictation').trigger('click');
  await flushPromises();
  expect(wrapper.emitted('update:modelValue')).toBeUndefined();
  expect(wrapper.get('[role=alert]').text()).toContain('Repeated dictation');
  expect(wrapper.get('textarea').element.value).toBe(sentence);
  await wrapper.get('textarea').setValue('Reviewed additional information.');
  await wrapper.findAll('button').find(button => button.text() === 'Add to note').trigger('click');
  expect(wrapper.emitted('update:modelValue')).toEqual([[sentence + '\n\nReviewed additional information.']]);
  wrapper.unmount();
});

it('holds a transcription containing an internal repetition loop for review', async () => {
  const sentence = 'The family described the same contextual concern during this synthetic test.';
  const repeated = Array(5).fill(sentence).join('');
  const post = vi.fn().mockResolvedValue({ data: { text: repeated } });
  const wrapper = mount(ClinicalDictationButton, { props: {
    agencyId: 2, transport: { post }, autoInsert: true, modelValue: 'Original clinician text.'
  } });
  await wrapper.get('button').trigger('click');
  await flushPromises();
  await wrapper.findAll('button').find(button => button.text() === 'Pause dictation').trigger('click');
  await flushPromises();
  expect(wrapper.emitted('update:modelValue')).toBeUndefined();
  expect(wrapper.get('textarea').element.value).toBe(repeated);
  expect(wrapper.text()).toContain('Review the transcript');
  wrapper.unmount();
});
