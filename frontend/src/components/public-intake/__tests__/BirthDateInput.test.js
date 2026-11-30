import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import BirthDateInput from '../BirthDateInput.vue';

async function input(wrapper, value, inputType='insertText', caret=value.length) {
  const el=wrapper.get('input').element;
  el.value=value;el.setSelectionRange(caret,caret);
  el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType}));
  await wrapper.vm.$nextTick();
}
const last = wrapper => wrapper.emitted('update:modelValue')?.at(-1)?.[0];
describe('birthdates on numeric keyboards',()=>{
  it('adds separators while typing all eight digits and emits a real ISO date',async()=>{
    const wrapper=mount(BirthDateInput);
    for(const [value,display] of [['1','1'],['10','10'],['103','10/3'],['10/31','10/31'],['10/311','10/31/1'],['10/31/19','10/31/19'],['10/31/199','10/31/199'],['10/31/1990','10/31/1990']]){
      await input(wrapper,value);expect(wrapper.get('input').element.value).toBe(display);
    }
    expect(last(wrapper)).toBe('1990-10-31');expect(wrapper.get('input').attributes('inputmode')).toBe('numeric');
    wrapper.unmount();
  });
  it.each([['10311990','1990-10-31'],['1990-10-31','1990-10-31'],['2/9/2000','2000-02-09'],['02-29-2000','2000-02-29']])('accepts pasted %s',async(value,iso)=>{
    const wrapper=mount(BirthDateInput);await input(wrapper,value,'insertFromPaste');expect(last(wrapper)).toBe(iso);wrapper.unmount();
  });
  it.each(['02311990','02291999','13312000'])('does not accept impossible date %s',async value=>{
    const wrapper=mount(BirthDateInput);await input(wrapper,value);expect(last(wrapper)).toBe('');wrapper.unmount();
  });
  it('clears a saved valid value while correcting it and allows deleting across separators',async()=>{
    const wrapper=mount(BirthDateInput,{props:{modelValue:'1990-10-31'}});
    await input(wrapper,'10/31/199','deleteContentBackward');expect(last(wrapper)).toBe('');
    await input(wrapper,'10/3');await input(wrapper,'103','deleteContentBackward',2);
    expect(wrapper.get('input').element.value).toBe('13');
    await input(wrapper,'');expect(last(wrapper)).toBe('');wrapper.unmount();
  });
  it('keeps the caret near a middle edit and updates after an external reset',async()=>{
    const wrapper=mount(BirthDateInput,{props:{modelValue:'1990-10-31'}});
    await input(wrapper,'10/3/1990','deleteContentForward',4);
    expect(wrapper.get('input').element.selectionStart).toBe(4);
    await wrapper.setProps({modelValue:'2000-02-29'});expect(wrapper.get('input').element.value).toBe('02/29/2000');
    await wrapper.setProps({modelValue:''});expect(wrapper.get('input').element.value).toBe('');wrapper.unmount();
  });
});
