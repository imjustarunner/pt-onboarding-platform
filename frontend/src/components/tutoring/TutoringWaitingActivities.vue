<template>
<section class="waiting-activities" aria-label="Waiting room activities">
 <h3>While you wait</h3><p>This practice pad stays on your device. It is separate from your lesson and attendance.</p>
 <label>Scratch pad<svg ref="pad" viewBox="0 0 600 240" @pointerdown="start" @pointermove="move" @pointerup="finish" @pointercancel="finish"><polyline v-for="(stroke,i) in lines" :key="i" :points="stroke.map(p=>p.join(',')).join(' ')"/></svg></label>
 <button type="button" @click="lines=[]">Clear practice pad</button><button type="button" :aria-pressed="!!audio" @click="toggleMusic">{{audio?'Stop focus tones':'Play quiet focus tones'}}</button><p v-if="audioError" role="status">{{audioError}}</p>
</section>
</template>
<script setup>
import {ref,onBeforeUnmount} from 'vue';
const pad=ref(null),lines=ref([]),audio=ref(null),audioError=ref('');let pointer=null;
const point=e=>{const b=pad.value.getBoundingClientRect();return [Math.round(Math.max(0,Math.min(600,(e.clientX-b.left)*600/b.width))),Math.round(Math.max(0,Math.min(240,(e.clientY-b.top)*240/b.height)))];};
function start(e){if(e.button!==0)return;pointer=e.pointerId;pad.value.setPointerCapture(pointer);lines.value.push([point(e)]);}
function move(e){if(pointer===e.pointerId&&lines.value.at(-1).length<2000)lines.value.at(-1).push(point(e));}
function finish(){pointer=null;}
async function toggleMusic(){if(audio.value){await audio.value.close();audio.value=null;return;}try{const Context=window.AudioContext||window.webkitAudioContext;if(!Context)throw Error();const ctx=new Context();audio.value=ctx;const gain=ctx.createGain();gain.gain.value=.025;gain.connect(ctx.destination);for(const hz of [220,330]){const oscillator=ctx.createOscillator();oscillator.frequency.value=hz;oscillator.connect(gain);oscillator.start();}await ctx.resume();}catch{audio.value?.close();audio.value=null;audioError.value='Focus tones are unavailable in this browser. You can still use the pad.';}}
onBeforeUnmount(()=>{audio.value?.close();});
</script>
<style scoped>.waiting-activities{width:min(650px,100%);box-sizing:border-box;text-align:left;border:1px solid #bdd9df;border-radius:12px;background:#f5fcfb;padding:16px}.waiting-activities h3{margin:0}.waiting-activities p{font-size:13px;line-height:1.6}.waiting-activities label{display:grid;gap:8px;font-size:13px}.waiting-activities svg{width:100%;max-height:240px;background:white;border:1px solid #c5dce2;border-radius:8px;touch-action:none}.waiting-activities polyline{stroke:#1b6670;stroke-width:3;fill:none;stroke-linecap:round;stroke-linejoin:round}.waiting-activities button{margin:10px 10px 0 0}</style>
