<template>
<section class="waiting-activities" aria-label="Waiting room activities">
 <header><div><h3>Scratch pad</h3><p>This practice pad stays on your device. It is separate from your lesson and attendance.</p></div>
 <button type="button" :aria-expanded="music" @click="toggleMusic">Focus music</button></header>
 <div v-if="music" class="music"><label v-if="tracks.length">Track <select v-model="trackId" @change="playTrack"><option v-for="track in tracks" :value="track.id" :key="track.id">{{ track.title }}</option></select></label>
 <audio v-if="source" controls :src="source" aria-label="Focus music playback" /><span role="status">{{notice}}</span></div>
 <div class="tools"><button v-for="swatch in palette" :key="swatch[0]" type="button" class="swatch" :style="{background:swatch[1]}" :aria-label="swatch[0] + ' ink'" :aria-pressed="ink === swatch[1]" @click="ink=swatch[1]"></button>
 <button type="button" :disabled="!lines.length" @click="lines.pop()">Undo</button>
 <button type="button" :disabled="!lines.length" @click="lines=[]">Clear practice pad</button></div>
 <svg ref="pad" viewBox="0 0 600 240" preserveAspectRatio="none" aria-label="Draw on the practice pad" @pointerdown="start" @pointermove="move" @pointerup="finish" @pointercancel="finish">
 <polyline v-for="(stroke,i) in lines" :key="i" :stroke="stroke.color" vector-effect="non-scaling-stroke" :points="stroke.points.map(p=>p.join(',')).join(' ')"/></svg>
</section>
</template>
<script setup>
import {ref,onBeforeUnmount} from 'vue';
const props=defineProps({request:Function});
const palette=[['Teal','#137468'],['Blue','#285bbb'],['Purple','#8147af'],['Red','#c24548'],['Gold','#ad6c0a'],['Navy','#1f3550']];
const pad=ref(null), lines=ref([]), ink=ref(palette[0][1]), music=ref(false), tracks=ref([]), trackId=ref(''), source=ref(''), notice=ref('');
let pointer=null, generation=0;
function point(e){const box=pad.value.getBoundingClientRect();return [600*(e.clientX-box.left)/box.width,240*(e.clientY-box.top)/box.height];}
function start(e){if(e.button!==0||pointer!==null)return;pointer=e.pointerId;pad.value.setPointerCapture(pointer);const p=point(e);lines.value.push({color:ink.value,points:[p,p]});}
function move(e){if(e.pointerId===pointer&&lines.value.at(-1))lines.value.at(-1).points.push(point(e));}
function finish(e){if(e.pointerId===pointer)pointer=null;}
function clearSource(){if(source.value)URL.revokeObjectURL(source.value);source.value='';}
async function playTrack(){const run=++generation;clearSource();notice.value='Loading track…';try{const track=await props.request('/focus-music/stream/'+encodeURIComponent(trackId.value),'get',undefined,{responseType:'blob'});if(run===generation){source.value=URL.createObjectURL(track);notice.value='';}}catch{if(run===generation)notice.value='Track unavailable. Choose another track.';}}
async function toggleMusic(){music.value=!music.value;const run=++generation;clearSource();if(!music.value)return;notice.value='Loading music…';try{const catalog=await props.request('/focus-music/catalog');if(run!==generation)return;tracks.value=catalog.tracks||[];if(!tracks.value.length){notice.value='The music library is empty.';return;}trackId.value=tracks.value[0].id;await playTrack();}catch(e){if(run===generation)notice.value=e.response?.data?.error?.message||'The music library could not be loaded.';}}
onBeforeUnmount(()=>{generation++;clearSource();});
</script>
<style scoped>
.waiting-activities{width:100%;text-align:left;background:white;border:1px solid #c0d8dc;border-radius:12px;overflow:hidden;box-sizing:border-box}.waiting-activities header,.tools,.music{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 14px}.waiting-activities header{justify-content:space-between}.waiting-activities h3,.waiting-activities p{margin:0}.waiting-activities p{font-size:.83rem}.tools{background:#f1f7f7}.tools button,.waiting-activities header button{border:1px solid #aac3c9;background:white;border-radius:8px;padding:6px 10px;cursor:pointer}.tools .swatch{width:32px;height:32px;border-radius:50%;border:3px solid white}.swatch[aria-pressed=true]{outline:2px solid #194958}.waiting-activities svg{width:100%;height:clamp(300px,47dvh,650px);display:block;touch-action:none;background:radial-gradient(#d0dfe3 1px,transparent 1px) 0 0 / 20px 20px}.waiting-activities polyline{stroke-width:3;fill:none;stroke-linecap:round;stroke-linejoin:round}
</style>
