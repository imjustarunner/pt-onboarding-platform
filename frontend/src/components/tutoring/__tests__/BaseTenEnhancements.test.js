import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import BaseTenBlocks from '../tools/BaseTenBlocks.vue';
import { createInstance, applyToolAction } from '../../../config/teachingTools/instances.js';
import { ids } from '../../../config/teachingTools/catalog.js';
import { blocksForTrade, defaultBlockPosition } from '../../../config/teachingTools/baseTenModel.js';

const mounted = [];
afterEach(() => { mounted.splice(0).forEach(view => view.unmount()); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function setup({ host=true, enabled=true, state={} }={}) {
  let s={...createInstance(ids.blocks,'collaborate'),...state}, view;
  const send=vi.fn(async(action,payload)=>{s=applyToolAction(s,{revision:s.revision,action,...payload},{host});await view.setProps({s});return s;});
  view=mount(BaseTenBlocks,{props:{s,host,enabled,send},attachTo:document.body});mounted.push(view);
  return {view,send,state:()=>s};
}
async function pointer(wrapper,type,values={}){const event=new MouseEvent(type,{bubbles:true,cancelable:true,...values});Object.defineProperty(event,'pointerId',{value:values.pointerId??1});wrapper.element.dispatchEvent(event);await nextTick();await nextTick();}
function mockSvgCoordinates(view){
  vi.stubGlobal('DOMPoint',class {constructor(x,y){this.x=x;this.y=y} matrixTransform(){return this}});
  view.get('svg.blocks-mat').element.getScreenCTM=()=>({inverse:()=>({})});
}
function storedColumn(block){return Math.floor((10+block.x*7.6)/200);}
function total(s){return s.blocks.reduce((sum,b)=>sum+b.value,0);}

describe('Base ten blocks: authentic exchange and placement',()=>{
  it.each([[1,3],[10,2],[100,1],[1000,0]])('places a %i block into its correct default column', (value,column)=>{
    expect(storedColumn({value,...defaultBlockPosition(value)})).toBe(column);
  });

  it('adds the first unit into Ones and enables a real ten-for-one exchange',async()=>{
    const {view,state}=setup();
    for(let n=0;n<10;n++)await view.get('[aria-label="Add Unit"]').trigger('click');
    expect(state().blocks).toHaveLength(10);
    expect(state().blocks.every(b=>storedColumn(b)===3)).toBe(true);
    expect(view.get('[aria-label="Trade ten"]').attributes('disabled')).toBeUndefined();
    await view.get('[aria-label="Trade ten"]').trigger('click');
    expect(state().blocks).toHaveLength(1);
    expect(state().blocks[0].value).toBe(10);
    expect(storedColumn(state().blocks[0])).toBe(2);
    expect(total(state())).toBe(10);
  });

  it('completes a partial same-value selection to ten without mixing denominations',()=>{
    const blocks=Array.from({length:12},(_,i)=>({id:i+1,value:1}));blocks.push({id:13,value:10});
    const selected=blocksForTrade(blocks,[11,12]);
    expect(selected).toHaveLength(10);
    expect(selected.slice(0,2)).toEqual([11,12]);
    expect(selected).not.toContain(13);
    expect(new Set(selected).size).toBe(10);
    expect(blocksForTrade(blocks,[1,13])).toEqual([]);
  });

  it('disables mixed-value exchange in the UI and rejects forged mixed trades in the reducer',async()=>{
    const blocks=[...Array.from({length:9},(_,i)=>({id:i+1,value:1,...defaultBlockPosition(1,i)})),{id:10,value:10,...defaultBlockPosition(10)}];
    const {view,state}=setup({state:{blocks,nextId:11}});
    await view.get('[data-block-id="1"]').trigger('keydown',{key:'Enter'});
    await view.get('[data-block-id="10"]').trigger('keydown',{key:'Enter'});
    expect(view.get('[aria-label="Trade ten"]').attributes('disabled')).toBeDefined();
    expect(()=>applyToolAction(state(),{revision:state().revision,action:'tradeBlocks',ids:blocks.map(b=>b.id)},{host:true})).toThrow('same value');
    expect(total(state())).toBe(19);
  });

  it('trades ten rods for a flat, then breaks the flat into ten rods with conserved value',async()=>{
    const blocks=Array.from({length:10},(_,i)=>({id:i+1,value:10,...defaultBlockPosition(10,i)}));
    const {view,state}=setup({state:{blocks,nextId:11}});
    await view.get('[aria-label="Trade ten"]').trigger('click');
    expect(state().blocks.map(b=>b.value)).toEqual([100]);
    expect(storedColumn(state().blocks[0])).toBe(1);
    await view.get('[data-block-id="11"]').trigger('keydown',{key:'Enter'});
    await view.findAll('button').find(button=>button.text()==='Break apart').trigger('click');
    expect(state().blocks.map(b=>b.value)).toEqual(Array(10).fill(10));
    expect(state().blocks.every(b=>storedColumn(b)===2)).toBe(true);
    expect(total(state())).toBe(100);
  });

  it('preserves the grab offset while dragging and commits one integer-coordinate movement',async()=>{
    const block={id:1,value:10,x:55,y:8};
    const {view,send,state}=setup({state:{blocks:[block],nextId:2}});
    mockSvgCoordinates(view);
    const piece=view.get('[data-block-id="1"]');
    // Grab 30 SVG units inside the rod, then move 76 SVG units right and 21 down.
    await pointer(piece,'pointerdown',{button:0,clientX:458,clientY:70.8});
    await pointer(view.get('.blocks-mat'),'pointermove',{clientX:534,clientY:91.8});
    expect(send).not.toHaveBeenCalled();
    await pointer(view.get('.blocks-mat'),'pointerup',{clientX:534,clientY:91.8});
    expect(send).toHaveBeenCalledExactlyOnceWith('moveBlock',{id:1,x:65,y:18});
    expect(state().blocks[0]).toMatchObject({x:65,y:18});
  });

  it('supports keyboard movement and keeps the projected thousand cube inside the mat',async()=>{
    const block={id:1,value:1000,x:94,y:94};
    const {view,state}=setup({state:{blocks:[block],nextId:2}});
    await view.get('[data-block-id="1"]').trigger('keydown',{key:'ArrowRight'});
    expect(state().blocks[0].x).toBe(94);
    expect(10+state().blocks[0].x*7.6+74).toBeLessThanOrEqual(800);
    await view.get('[data-block-id="1"]').trigger('keydown',{key:'ArrowUp'});
    expect(state().blocks[0].y).toBe(92);
  });

  it('stops a gesture if editing is revoked and does not expose remove controls to learners',async()=>{
    const {view,send}=setup({host:false,state:{blocks:[{id:1,value:1,x:81,y:8}],nextId:2}});
    mockSvgCoordinates(view);
    expect(view.find('.blocks-remove').exists()).toBe(false);
    expect(view.find('.blocks-inspector').exists()).toBe(false);
    await pointer(view.get('[data-block-id="1"]'),'pointerdown',{button:0,clientX:629,clientY:72});
    await view.setProps({enabled:false});
    await pointer(view.get('.blocks-mat'),'pointerup',{clientX:700,clientY:80});
    expect(send).not.toHaveBeenCalled();
    expect(()=>applyToolAction(createInstance(ids.blocks,'collaborate'),{revision:0,action:'removeBlock',id:1},{host:false})).toThrow();
  });

  it('limits split operations without losing or changing the original larger block',()=>{
    const state=createInstance(ids.blocks,'collaborate');state.blocks=[{id:1,value:1000,x:2,y:8},...Array.from({length:211},(_,i)=>({id:i+2,value:1,x:81,y:8}))];state.nextId=213;
    expect(()=>applyToolAction(state,{revision:0,action:'splitBlock',id:1},{host:true})).toThrow();
    expect(state.blocks).toHaveLength(212);
    expect(total(state)).toBe(1211);
  });
});
