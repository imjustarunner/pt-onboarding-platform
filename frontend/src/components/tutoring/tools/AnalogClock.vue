<template>
  <div class="analog-clock">
    <svg ref="face" viewBox="0 0 240 240" aria-label="Interactive analog clock" @pointermove.stop="move" @pointerup.stop="finish" @pointercancel.stop="drag=null" @lostpointercapture="drag=null">
      <circle cx="120" cy="120" r="112" fill="#fbfdfc" stroke="#92b0b7" stroke-width="2"/>
      <line v-for="i in 60" :key="i" x1="120" y1="15" x2="120" :y2="i%5===0?27:21" :transform="`rotate(${i*6} 120 120)`" stroke="#3e6672" :stroke-width="i%5===0?2:0.9"/>
      <text v-for="i in 12" :key="i" :x="120+83*Math.sin(i*Math.PI/6)" :y="120-83*Math.cos(i*Math.PI/6)" dominant-baseline="central" text-anchor="middle" class="hour-label">{{i}}</text>
      <text v-if="s.showMinuteLabels" v-for="i in 12" :key="'m'+i" :x="120+61*Math.sin(i*Math.PI/6)" :y="120-61*Math.cos(i*Math.PI/6)" dominant-baseline="central" text-anchor="middle" class="minute-label">{{i*5%60}}</text>
      <g :transform="`rotate(${angles.hour} 120 120)`"><line x1="120" y1="120" x2="120" y2="66" stroke="#235564" stroke-width="8" stroke-linecap="round"/><line x1="120" y1="120" x2="120" y2="66" class="clock-hit" role="slider" :tabindex="enabled?0:-1" aria-label="Hour hand" :aria-valuenow="Math.floor(minutes/60)%12" aria-valuemin="0" aria-valuemax="11" @pointerdown.stop="begin($event,'hour')" @keydown.stop="key($event,'hour')"/></g>
      <g :transform="`rotate(${angles.minute} 120 120)`"><line x1="120" y1="120" x2="120" y2="35" stroke="#d48d41" stroke-width="5" stroke-linecap="round"/><line x1="120" y1="120" x2="120" y2="35" class="clock-hit" role="slider" :tabindex="enabled?0:-1" aria-label="Minute hand" :aria-valuenow="minutes%60" aria-valuemin="0" aria-valuemax="59" @pointerdown.stop="begin($event,'minute')" @keydown.stop="key($event,'minute')"/></g>
      <circle cx="120" cy="120" r="6" fill="#264e5b"/>
    </svg>
    <strong v-if="s.showDigital && s.mode!=='assess'" class="clock-digital">{{ clockText(minutes) }}</strong><div v-if="enabled" class="clock-legend"><span>● Hour hand</span><span>● Minute hand</span></div>
    <ToolControls><section v-if="host" class="clock-settings"><label>Set time<input type="time" :value="`${String(Math.floor(s.minutes/60)).padStart(2,'0')}:${String(s.minutes%60).padStart(2,'0')}`" @change="setTime($event.target.value)"/></label><label><input type="checkbox" :checked="s.showDigital" @change="send('clockSettings',{showDigital:$event.target.checked,showMinuteLabels:s.showMinuteLabels})"/> Show digital time</label><label><input type="checkbox" :checked="s.showMinuteLabels" @change="send('clockSettings',{showDigital:s.showDigital,showMinuteLabels:$event.target.checked})"/> Show minute marks</label></section></ToolControls>
  </div>
</template>
<script setup>
import {ref,computed,watch} from 'vue';import ToolControls from './ToolControls.vue';import {clockAngles,clockText,clockDragMinutes} from '../../../config/teachingTools/visualTools.js';
const props=defineProps({s:Object,host:Boolean,enabled:Boolean,send:Function});const face=ref(null),drag=ref(null);const minutes=computed(()=>drag.value?.minutes??props.s.minutes);const angles=computed(()=>clockAngles(minutes.value));
watch(()=>props.enabled,v=>{if(!v)drag.value=null;});
function begin(e,hand){if(!props.enabled||e.button!==0)return;e.preventDefault();drag.value={id:e.pointerId,hand,minutes:props.s.minutes};face.value.setPointerCapture?.(e.pointerId);}
function move(e){const d=drag.value;if(!d||d.id!==e.pointerId)return;const matrix=face.value.getScreenCTM?.();if(!matrix)return;const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());if(Math.hypot(p.x-120,p.y-120)<10)return;d.minutes=clockDragMinutes(d.minutes,d.hand,Math.atan2(p.x-120,120-p.y)*180/Math.PI);}
function finish(e){if(drag.value?.id!==e.pointerId)return;move(e);const n=drag.value.minutes;drag.value=null;if(n!==props.s.minutes)props.send('clockTime',{minutes:n});}
function key(e,hand){if(!props.enabled||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();props.send('clockTime',{minutes:(props.s.minutes+(hand==='hour'?60:1)*(['ArrowUp','ArrowRight'].includes(e.key)?1:-1)+720)%720});}
function setTime(v){if(!/^\d\d:\d\d$/.test(v))return;const [h,m]=v.split(':').map(Number);props.send('clockTime',{minutes:(h%12)*60+m});}
</script>
<style scoped>
.analog-clock{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;color:#284e5c;min-width:0}.analog-clock svg{width:min(100%,340px);max-height:80%;min-height:0;touch-action:none}.hour-label{font:600 15px system-ui;fill:#2c5362}.minute-label{font:10px system-ui;fill:#b37837}.clock-hit{stroke:transparent;stroke-width:20;cursor:grab;touch-action:none}.clock-hit:focus-visible{stroke:#57a4ad66}.clock-digital{font-size:22px;font-variant-numeric:tabular-nums}.clock-legend{display:flex;gap:12px;font-size:11px}.clock-legend span:last-child{color:#ba7e36}.clock-settings{display:grid;gap:9px;width:100%}.clock-settings label{display:flex;gap:8px}
</style>
