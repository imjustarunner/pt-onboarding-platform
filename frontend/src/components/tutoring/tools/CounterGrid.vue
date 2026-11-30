<template>
  <div class="counter-grid" ref="root">
    <header><span>{{ isFrame ? `${s.rows*s.cols}-frame` : `${s.rows} × ${s.cols} array` }}</span><strong v-if="s.showTotal && s.mode!=='assess'">{{ filled }} of {{ s.cells.length }}</strong></header>
    <div class="grid-mat" :style="{'--cols':s.cols}" role="group" aria-label="Counter grid">
      <button v-for="(value,i) in cells" :key="i" type="button" :data-grid-cell="i" class="grid-cell" :class="{'is-filled':value!==null,'is-hover':hover===i}" :disabled="!enabled" :aria-label="`Row ${Math.floor(i/s.cols)+1}, column ${i%s.cols+1}, ${value===null?'empty':value===0?'teal counter':'gold counter'}`" @pointerdown.stop="begin($event,i)" @pointermove.stop="move" @pointerup.stop="finish" @pointercancel.stop="cancel" @click.stop="clickCell(i,$event)"><span v-if="value!==null" class="grid-counter" :style="{background:s.colors[value]}"/></button>
    </div>
    <div class="counter-controls" v-if="enabled"><button v-for="(color,i) in s.colors" :key="i" type="button" :aria-label="`Use ${i===0?'teal':'gold'} counters`" :aria-pressed="selected===i" @click.stop="selected=i"><span class="swatch" :style="{background:color}"/>{{ i===0?'Teal':'Gold' }}</button><button type="button" :aria-pressed="selected===null" @click.stop="selected=null">Remove counter</button></div>
    <p v-if="enabled" class="grid-hint">{{isFrame?'Tap to fill a space. Drag a counter to move it.':'Tap or sweep across empty cells to build rows. Drag filled counters to move them.'}}</p>
    <ToolControls><section v-if="host" class="grid-settings"><label v-if="isFrame">Frame size<select :value="s.rows" @change="configure(Number($event.target.value),5,s.showTotal)"><option :value="1">Five</option><option :value="2">Ten</option></select></label><template v-else><label>Rows<input type="number" min="1" max="10" :value="s.rows" @change="configure(Number($event.target.value),s.cols,s.showTotal)"/></label><label>Columns<input type="number" min="1" max="12" :value="s.cols" @change="configure(s.rows,Number($event.target.value),s.showTotal)"/></label></template><label><input type="checkbox" :checked="s.showTotal" @change="configure(s.rows,s.cols,$event.target.checked)"/> Show count</label><button type="button" @click="send('clearGrid',{})">Reset grid</button></section></ToolControls>
  </div>
</template>
<script setup>
import {computed,ref,watch} from 'vue';
import ToolControls from './ToolControls.vue';
import {ids} from '../../../config/teachingTools/catalog.js';
const props=defineProps({s:Object,host:Boolean,enabled:Boolean,send:Function});
const selected=ref(0),root=ref(null),gesture=ref(null),hover=ref(null);
const isFrame=computed(()=>props.s.toolId===ids.frames);
const cells=computed(()=>{const out=[...props.s.cells],g=gesture.value;if(!g)return out;if(g.kind==='paint'&&g.moved)g.indices.forEach(i=>out[i]=g.color);if(g.kind==='move'&&g.moved&&hover.value!==null){[out[g.start],out[hover.value]]=[out[hover.value],out[g.start]];}return out;});
const filled=computed(()=>cells.value.filter(v=>v!==null).length);
let suppress=false;
watch(()=>props.enabled,v=>{if(!v)cancel();});
function configure(rows,cols,showTotal){return props.send('gridSettings',{rows,cols,showTotal});}
function begin(e,i){if(!props.enabled||e.button!==0)return;suppress=false;const v=props.s.cells[i];gesture.value={id:e.pointerId,start:i,x:e.clientX,y:e.clientY,moved:false,kind:v!==null&&selected.value!==null?'move':'paint',indices:[i],color:v===selected.value?null:selected.value};hover.value=i;e.currentTarget.setPointerCapture?.(e.pointerId);}
function targetAt(e){const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-grid-cell]');return root.value?.contains(target)?Number(target.dataset.gridCell):null;}
function move(e){const g=gesture.value;if(!g||g.id!==e.pointerId)return;g.moved ||= Math.hypot(e.clientX-g.x,e.clientY-g.y)>4;if(!g.moved)return;const i=targetAt(e);hover.value=i;if(g.kind==='paint'&&i!==null&&!g.indices.includes(i))g.indices.push(i);}
function finish(e){const g=gesture.value;if(!g||g.id!==e.pointerId)return;move(e);const i=hover.value;cancel();suppress=true;if(g.kind==='move'&&g.moved){if(i!==null&&i!==g.start)props.send('moveGridCounter',{from:g.start,to:i});}else props.send('paintCells',{cells:g.kind==='paint'?g.indices:[g.start],color:g.color});}
function cancel(){gesture.value=null;hover.value=null;}
function clickCell(i,e){if(!props.enabled)return;if(suppress&&e.detail>0){suppress=false;return;}suppress=false;props.send('paintCells',{cells:[i],color:props.s.cells[i]===selected.value?null:selected.value});}
</script>
<style scoped>
.counter-grid{display:flex;flex-direction:column;justify-content:center;align-items:center;gap:10px;height:100%;min-width:0;color:#254958;container-type:inline-size}.counter-grid header{display:flex;justify-content:space-between;align-items:center;width:min(100%,560px);font-size:clamp(10px,3cqw,15px);color:#52737c}.counter-grid header strong{font-size:clamp(13px,4cqw,20px);color:#23565f;font-variant-numeric:tabular-nums}.grid-mat{display:grid;grid-template-columns:repeat(var(--cols),minmax(0,1fr));gap:3px;padding:5px;background:#bbd6d8;border:1px solid #88adb1;border-radius:9px;width:min(100%,560px);box-sizing:border-box}.counter-grid .grid-cell{padding:0;min-height:0;aspect-ratio:1;max-height:80px;background:#f8fbfa;border:1px solid #aac9cb;border-radius:5px;display:grid;place-items:center;touch-action:none;cursor:pointer}.grid-cell.is-hover{outline:2px solid #348c81;outline-offset:-2px}.grid-counter{width:73%;aspect-ratio:1;border-radius:50%;box-shadow:inset 0 -3px 0 #0002,0 1px 2px #28434b24;pointer-events:none}.counter-controls{display:flex;gap:5px;flex-wrap:wrap;justify-content:center}.counter-controls button{display:flex;gap:6px;align-items:center;border:1px solid #d0dfe1;background:#fff;border-radius:7px;padding:5px 9px;font-size:11px;color:#2b5660}.counter-controls button[aria-pressed=true]{border-color:#287b85;background:#e3f3ef}.swatch{width:15px;height:15px;border-radius:50%}.grid-hint{font-size:10px;color:#65818a;text-align:center;margin:0}.grid-settings{display:grid;gap:10px;width:100%}.grid-settings label{display:flex;gap:8px;align-items:center;justify-content:space-between}.grid-settings input{max-width:90px}.grid-cell:focus-visible{outline:3px solid #227d83;outline-offset:2px}
</style>
