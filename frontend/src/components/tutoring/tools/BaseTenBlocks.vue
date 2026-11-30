<template>
  <div class="blocks-tool">
    <div class="blocks-heading"><span>PLACE VALUE</span><output aria-live="polite"><small>Total</small> {{ total.toLocaleString() }}</output></div>
    <svg ref="mat" class="blocks-mat" viewBox="0 0 800 320" role="group" aria-label="Place value mat" @pointermove="move" @pointerup="drop" @pointercancel="cancel" @lostpointercapture="cancel">
      <g v-for="(label,i) in ['Thousands','Hundreds','Tens','Ones']" :key="label">
        <rect :x="i*200+1" y="1" width="198" height="318" rx="9" :fill="columnColors[i]" fill-opacity=".28" />
        <path :d="`M${i*200+14} 39h172`" stroke="#d1dee3" />
        <text :x="i*200+100" y="26" text-anchor="middle" class="column-label">{{ label }}</text>
        <text v-if="!s.blocks.some(b => columnFor(b) === i) && !holding" :x="i*200+100" y="172" text-anchor="middle" class="column-empty">{{ ['1,000','100','10','1'][i] }}</text>
      </g>
      <g v-for="block in s.blocks" :key="block.id" :data-block-id="block.id" :data-block-value="block.value" :transform="position(block)" :class="{ 'block-selected':selected.includes(block.id) }"
        class="block-piece" role="button" :tabindex="enabled?0:-1" :aria-disabled="!enabled" :aria-label="`${names[values.indexOf(block.value)]} ${block.id}`" :aria-pressed="selected.includes(block.id)"
        @pointerdown.stop.prevent="begin($event,block)" @keydown.enter.stop.prevent="toggle(block.id)" @keydown.space.stop.prevent="toggle(block.id)" @keydown.stop="nudge($event,block)">
        <BaseTenShape :value="block.value" :color="colors[values.indexOf(block.value)]" :selected="selected.includes(block.id)" />
        <rect x="-7" y="-9" :width="block.value===1?22:block.value===1000?88:74" :height="block.value>=100?78:25" fill="transparent" />
      </g>
      <g v-if="holding && !holding.id && holding.point" :transform="position(holding.point)" opacity=".58" pointer-events="none">
        <BaseTenShape :value="holding.value" :color="colors[values.indexOf(holding.value)]" />
      </g>
    </svg>
    <span class="blocks-sr" role="status">{{ announcement }}</span>
    <p v-if="error" class="blocks-error" role="alert">{{ error }}</p>
    <ToolControls tray>
      <div class="blocks-tray" aria-label="Block tray">
        <div class="blocks-tray-label"><strong>Base ten blocks</strong><small>Drag onto the mat · click to add</small></div>
        <div class="blocks-supply">
          <button v-for="(value,i) in values" :key="value" type="button" :disabled="!enabled || s.blocks.length>=220" :aria-label="'Add '+names[i]" :title="'Drag or add '+names[i].toLowerCase()"
            @pointerdown="begin($event,{value})" @pointermove="move" @pointerup="drop" @pointercancel="cancel" @lostpointercapture="cancel" @click="add(value)">
            <svg :viewBox="value===1 ? '-12 -12 30 30' : value===10 ? '-9 -24 80 55' : '-10 -16 90 90'" aria-hidden="true"><BaseTenShape :value="value" :color="colors[i]" /></svg>
            <span>{{ names[i] }}</span><small>{{ value.toLocaleString() }}</small>
          </button>
        </div>
        <div class="blocks-exchange">
          <button class="trade-button" type="button" :disabled="!enabled || tradeIds.length!==10" @click="trade" aria-label="Trade ten">{{ tradeLabel }} <span aria-hidden="true">→</span></button>
          <button type="button" :disabled="!enabled || !canSplit" @click="split">Break apart</button>
        </div>
      </div>
    </ToolControls>
    <ToolControls>
      <div v-if="host" class="blocks-inspector">
        <h4>Build, group & exchange</h4>
        <p>Each rod holds ten units. Ten rods make a flat. The value stays the same when you exchange or break apart blocks.</p>
        <div class="block-counts"><div v-for="(value,i) in values" :key="value"><span :style="{background:colors[i]}"/><span>{{ names[i] }}</span><strong>{{ s.blocks.filter(b=>b.value===value).length }}</strong></div></div>
        <div class="blocks-selection"><strong>{{ selected.length }} selected</strong><button type="button" :disabled="!selected.length" @click="selected=[]">Deselect</button></div>
        <p>Click blocks to select them. If fewer than ten are selected, the exchange uses matching blocks from the mat. Mixed values cannot be exchanged together.</p>
        <button v-if="host" class="blocks-remove" type="button" :disabled="!enabled || selected.length!==1" @click="dispatch('removeBlock',{id:selected[0]})">Remove selected block</button>
        <p class="blocks-key-help">Keyboard: Enter selects a block; arrow keys move it. Drag blocks to any column to discuss place value.</p>
      </div>
    </ToolControls>
  </div>
</template>
<script setup>
import {ref,computed,watch} from 'vue';
import ToolControls from './ToolControls.vue';
import BaseTenShape from './BaseTenShape.vue';
import {baseTenValues as values,baseTenNames as names,defaultBlockPosition,blocksForTrade} from '../../../config/teachingTools/baseTenModel.js';
const props=defineProps({s:Object,host:Boolean,enabled:Boolean,send:Function});
const mat=ref(null),holding=ref(null),selected=ref([]),error=ref(''),announcement=ref('');
const colors=['#e3ac48','#51aaa0','#6294c3','#8f89bb'],columnColors=['#e3dff1','#e1edf7','#deefea','#f8efd9'];
const total=computed(()=>props.s.blocks.reduce((sum,b)=>sum+b.value,0));
const tradeIds=computed(()=>blocksForTrade(props.s.blocks,selected.value));
const tradeValue=computed(()=>props.s.blocks.find(b=>b.id===tradeIds.value[0])?.value);
const tradeLabel=computed(()=>tradeValue.value?`Trade 10 ${tradeValue.value===1?'units':tradeValue.value===10?'rods':'flats'}`:'Trade ten');
const canSplit=computed(()=>selected.value.length===1 && props.s.blocks.some(b=>b.id===selected.value[0]&&b.value>1));
const clamp=n=>Math.min(96,Math.max(0,Math.round(n)));
let suppress=false;
function boundedPoint(x,y,value){return {x:Math.min(value===1000?94:96,clamp(x)),y:clamp(y)};}
function point(e){ const matrix=mat.value?.getScreenCTM?.();if(!matrix)return null;const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());return {x:(p.x-10)/7.6,y:(p.y-54)/2.1,inside:p.x>=0&&p.x<=800&&p.y>=40&&p.y<=320}; }
function position(b){const p=holding.value?.id===b.id&&holding.value?.point?holding.value.point:b;return `translate(${10+p.x*7.6} ${54+p.y*2.1})`;}
function columnFor(b){return Math.max(0,Math.min(3,Math.floor((10+b.x*7.6)/200)));}
function begin(e,b){
 if(!props.enabled || (e.button!==undefined&&e.button!==0))return;
 suppress=false;const p=point(e);
 holding.value={...b,startX:e.clientX,startY:e.clientY,pointer:e.pointerId,offsetX:b.id&&p?p.x-b.x:0,offsetY:b.id&&p?p.y-b.y:0};
 e.currentTarget.setPointerCapture?.(e.pointerId);
}
function move(e){const b=holding.value;if(!b||b.pointer!==e.pointerId)return;const p=point(e);if(p&&(b.id||p.inside))b.point=boundedPoint(p.x-b.offsetX,p.y-b.offsetY,b.value);else b.point=null;}
function toggle(id){if(props.enabled)selected.value=selected.value.includes(id)?selected.value.filter(v=>v!==id):[...selected.value,id];}
function cancel(){holding.value=null;}
function drop(e){
 const b=holding.value;if(!b||b.pointer!==e.pointerId)return;holding.value=null;
 if(!props.enabled)return;
 if(Math.hypot(e.clientX-b.startX,e.clientY-b.startY)<4){if(b.id)toggle(b.id);return;}
 suppress=true;const p=point(e);if(!p?.inside)return;
 dispatch(b.id?'moveBlock':'placeBlock',{...(b.id?{id:b.id}:{value:b.value}),...boundedPoint(p.x-b.offsetX,p.y-b.offsetY,b.value)});
}
function add(value){if(!suppress&&props.enabled)dispatch('placeBlock',{value,...defaultBlockPosition(value,props.s.blocks.filter(b=>b.value===value).length)});suppress=false;}
function nudge(e,b){const d={ArrowUp:[0,-2],ArrowDown:[0,2],ArrowLeft:[-2,0],ArrowRight:[2,0]}[e.key];if(d&&props.enabled){e.preventDefault();dispatch('moveBlock',{id:b.id,...boundedPoint(b.x+d[0],b.y+d[1],b.value)});}}
async function dispatch(action,payload){
 if(!props.enabled && action!=='removeBlock')return;
 if(action==='removeBlock'&&!props.host)return;
 error.value='';try{const result=await props.send(action,payload);if(result!==false){announcement.value=action==='tradeBlocks'?'Ten blocks exchanged; the total is unchanged.':action==='splitBlock'?'Block split into ten equal parts.':'Block updated.';}}catch(e){error.value=e.message||'The block could not be moved. Try again.';}
}
function trade(){if(tradeIds.value.length===10)dispatch('tradeBlocks',{ids:[...tradeIds.value]});}
function split(){if(canSplit.value)dispatch('splitBlock',{id:selected.value[0]});}
watch(()=>props.s.blocks,blocks=>{selected.value=selected.value.filter(id=>blocks.some(b=>b.id===id));});
watch(()=>props.enabled,enabled=>{if(!enabled)cancel();});
</script>
<style scoped>
.blocks-tool{height:100%;display:flex;flex-direction:column;color:#223f52;min-height:0}.blocks-heading{display:flex;align-items:center;justify-content:space-between;padding:0 4px 9px;flex:none}.blocks-heading>span{font:650 10px/1.4 system-ui,sans-serif;letter-spacing:.13em;color:#647d8b}.blocks-heading output{font:700 22px/1.2 system-ui,sans-serif;font-variant-numeric:tabular-nums}.blocks-heading output small{font:500 11px/1.2 system-ui,sans-serif;color:#617b8a;margin-right:6px}
.blocks-mat{display:block;width:100%;height:100%;min-height:120px;touch-action:none;user-select:none;overflow:visible}.column-label{fill:#436173;font:600 14px/1 system-ui,sans-serif}.column-empty{fill:#78919c;opacity:.2;font:500 40px/1 system-ui,sans-serif}.block-piece{cursor:grab}.block-piece:active{cursor:grabbing}.block-piece:focus-visible{outline:2px solid #177f7b;outline-offset:4px}
.blocks-tray{display:flex;align-items:center;gap:14px;font:12px/1.4 system-ui,sans-serif}.blocks-tray-label{display:grid;gap:3px;min-width:105px}.blocks-tray-label strong{font-size:12px;color:#25475a}.blocks-tray-label small{font-size:10px;color:#79909c;max-width:115px}
.blocks-supply{display:flex;align-items:stretch;gap:5px}.blocks-supply>button{display:grid;grid-template-rows:29px auto auto;justify-items:center;min-width:66px;padding:6px 7px!important;gap:2px;background:#fff!important;border:1px solid #d6e2e8!important;border-radius:9px!important;touch-action:none;cursor:grab}.blocks-supply>button:hover:not(:disabled){border-color:#6daaa1!important;box-shadow:0 2px 7px #1739500d}.blocks-supply svg{width:46px;height:29px}.blocks-supply span{font-size:10px;font-weight:600;white-space:nowrap}.blocks-supply small{font-size:9px;color:#78929f}.blocks-exchange{display:flex;flex-direction:column;gap:5px;padding-left:12px;border-left:1px solid #d9e3e7}.blocks-exchange button{font-size:11px!important;padding:5px 9px!important;min-height:28px!important;white-space:nowrap}.blocks-exchange .trade-button{color:#136f64!important;background:#e8f5ef!important;border-color:#aad0c3!important}.trade-button span{padding-left:5px}
.blocks-inspector{font:12px/1.6 system-ui,sans-serif;color:#607785;display:grid;gap:12px}.blocks-inspector h4{margin:0;font-size:13px;color:#284a5a}.blocks-inspector p{margin:0}.block-counts{background:#fff;border:1px solid #dce6eb;border-radius:10px;padding:10px;display:grid;gap:8px}.block-counts>div{display:grid;grid-template-columns:8px 1fr auto;align-items:center;gap:8px}.block-counts>div>span:first-child{height:8px;border-radius:2px}.block-counts strong{color:#254a5c}.blocks-selection{display:flex;align-items:center;justify-content:space-between}.blocks-selection button{padding:4px 8px!important;font-size:11px!important;min-height:28px!important}.blocks-key-help{font-size:10px;color:#7e939e}.blocks-inspector .blocks-remove{font-size:11px!important;color:#8b4949!important}.blocks-error{color:#a44848;font-size:12px}.blocks-sr{position:absolute;width:1px;height:1px;clip-path:inset(50%);overflow:hidden}
@media(max-width:750px){.blocks-tray-label{display:none}.blocks-tray{gap:7px}.blocks-supply>button{min-width:52px}.blocks-exchange{padding-left:7px}}
</style>
