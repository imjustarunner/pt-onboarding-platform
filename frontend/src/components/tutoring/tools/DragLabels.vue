<template>
  <div class="labels-tool" @keydown.esc.stop.prevent="cancelGesture">
    <div ref="frame" class="diagram-frame"><div ref="surface" class="diagram" :style="stageStyle" @click.self="addPinAt" :class="{ arranging: host && moving, 'custom-scene': s.template !== 'geometry', 'label-in-hand': !!drag && drag.kind === 'label' }" role="group" aria-label="Diagram labeling activity">
      <img v-if="s.diagramImage" class="diagram-art uploaded-art" :src="s.diagramImage" :alt="s.diagramAlt" draggable="false" />
      <svg v-else-if="s.template==='plant'" class="diagram-art" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Flowering plant with leaves, stem and roots"><path d="M0 79H100V100H0Z" fill="#eee5d7"/><path d="M50 32V81 M50 80Q41 88 33 97 M50 80Q57 91 68 96 M50 81V97" fill="none" stroke="#65814d" stroke-width="2.7" stroke-linecap="round"/><path d="M49 58Q17 57 26 35Q45 36 49 58 M51 68Q83 63 75 46Q57 47 51 68" fill="#8abf80" stroke="#4f945e" stroke-width="1.3"/><g fill="#efd177" stroke="#d6a746" stroke-width=".8"><ellipse v-for="n in 8" :key="n" cx="50" cy="12" rx="6" ry="10" :transform="'rotate('+((n-1)*45)+' 50 23)'"/></g><circle cx="50" cy="23" r="7" fill="#ac7842"/></svg>
      <svg v-else-if="s.template==='circuit'" class="diagram-art" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Simple circuit with battery, wire, bulb and switch"><path d="M24 45V22H77V40 M77 60V78H62 M47 78H24V55" stroke="#315e71" fill="none" stroke-width="2.5"/><path d="M18 45H30 M21 55H27 M47 78L62 69" stroke="#25465a" stroke-width="2.3"/><circle cx="77" cy="50" r="10" fill="#fbe7a0" stroke="#ab873b" stroke-width="1.8"/><path d="M71 44L83 56 M83 44L71 56" stroke="#ab873b" stroke-width="1.6"/></svg>
      <svg v-else-if="s.template === 'geometry'" class="diagram-art" viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="Triangle diagram" role="img">
        <path d="M50 19L80.933333 77H19.066667Z" fill="#dcefe9" stroke="#438a7c" stroke-width="2.3" vector-effect="non-scaling-stroke" stroke-linejoin="round" />
        <path d="M50 24L77.8 76H22.2Z" fill="#ffffff" fill-opacity=".16" stroke="none" />
      </svg>
      <div v-else class="blank-diagram-guide" aria-hidden="true"><span>Labeling space</span><small>{{ host ? 'Position pins around your teaching content' : 'Match a label to a target pin' }}</small></div>
      <div v-for="t in s.targets" :key="t.id" class="label-target" :class="[placement(t), { hovered: hoverTarget === t.id, 'moving-target': drag?.kind === 'target' && drag.id === t.id }]" :data-target="t.id" :style="{ left: shownPosition(t).x + '%', top: shownPosition(t).y + '%' }">
        <button type="button" class="target-pin" :data-target-pin="t.id" :aria-label="'Target '+ t.text + (host && moving ? '. Arrow keys move the pin.' : selected ? '. Place selected label here.' : '. Choose a label first.')" :disabled="!enabled" :class="{ ready: !!selected, active: selectedTargetId === t.id && host && moving }" @pointerdown="beginTarget($event, t)" @pointermove="moveGesture" @pointerup="endGesture" @pointercancel="cancelGesture" @lostpointercapture="captureLost" @click="targetClick(t.id)" @keydown.stop="targetKey($event, t)"><span>{{ s.onePerTarget ? s.targets.indexOf(t)+1 : shortName(t.text) }}</span></button>
        <span class="target-stem" aria-hidden="true" />
        <div class="placed-labels">
          <button v-for="l in labelsAt(t.id)" :key="l.id" type="button" class="placed-label" :class="{ 'selected-label': selected === l.id, lifted: drag?.kind === 'label' && drag.id === l.id && drag.moved }" :data-label-id="l.id" :aria-label="l.text + ', placed at '+t.text+'. Drag to move or choose another target.'" :disabled="!enabled" @pointerdown="beginLabel($event, l)" @pointermove="moveGesture" @pointerup="endGesture" @pointercancel="cancelGesture" @lostpointercapture="captureLost" @click="labelClick(l.id)"><span>{{ l.text }}</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4h1m2 0h1M6 8h1m2 0h1M6 12h1m2 0h1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg></button>
          <span v-if="!labelsAt(t.id).length && (selected || hoverTarget === t.id) && !moving" class="drop-placeholder">Drop here</span>
        </div>
      </div>
      <div v-if="host && moving" class="arrange-caption">{{pinMode ? 'Click the diagram to add a pin' : 'Drag pins to position them'}}</div>
    </div></div>
    <span class="sr-only" role="status" aria-live="polite">{{ announcement }}</span>
    <p v-if="error" class="label-error" role="alert">{{ error }}</p>

    <ToolControls tray>
      <div ref="tray" class="label-tray" :class="{ 'return-target': overTray && drag?.kind === 'label' }" role="group" aria-label="Label tray. Drop a placed label here to return it.">
        <div class="tray-intro"><strong>Labels <span>{{ placedCount }}/{{ s.labels.length }} placed</span></strong><small>{{ selected ? 'Now choose a target pin' : 'Drag to a pin, or select then tap' }}</small></div>
        <div class="label-bank"><button v-for="l in s.labels" :key="l.id" type="button" class="label-tile" :class="{ 'has-placement': l.targetId !== null, lifted: drag?.kind === 'label' && drag.id === l.id && drag.moved }" :aria-pressed="selected === l.id" :aria-label="'Label '+l.text + (l.targetId !== null ? ', placed at '+ targetName(l.targetId) : ', not placed')" :disabled="!enabled || (host && moving)" :data-tray-label="l.id" @pointerdown="beginLabel($event, l)" @pointermove="moveGesture" @pointerup="endGesture" @pointercancel="cancelGesture" @lostpointercapture="captureLost" @click="labelClick(l.id)"><svg class="grip" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4h1m2 0h1M6 8h1m2 0h1M6 12h1m2 0h1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg><span>{{ l.text }}</span><small v-if="l.targetId !== null" :title="'Placed at '+targetName(l.targetId)">{{ shortName(targetName(l.targetId)) }}</small></button></div>
        <button v-if="selected" type="button" class="clear-selection" title="Clear label selection" aria-label="Clear label selection" @click="selected = null">×</button>
      </div>
    </ToolControls>
    <ToolControls>
      <div v-if="host" class="label-inspector">
        <section class="diagram-author"><h4>Diagram source</h4><div class="diagram-presets"><button v-for="(preset,id) in diagramTemplates" :key="id" type="button" :aria-pressed="s.template===id" :disabled="!enabled" @click="replaceTemplate(id)">{{preset.title}}</button></div><label>Image description<input v-model.trim="imageAlt" maxlength="160" placeholder="e.g. Parts of a cell" /></label><label class="image-pick">Upload diagram<input type="file" accept="image/png,image/jpeg,image/webp" :disabled="!enabled || loadingImage" @change="uploadDiagram" /></label><small>PNG, JPEG or WebP. Use a non-identifying image you are authorized to share. Replacing the diagram resets its pins and labels.</small></section>
        <section><h4>Place target &amp; label</h4><label>Answer label<input v-model.trim="pinLabel" maxlength="60" placeholder="e.g. Nucleus" /></label><button type="button" :aria-pressed="pinMode" :disabled="!enabled || !pinLabel" @click="startPin">{{pinMode?'Click diagram to place…':'Place a pin on diagram'}}</button><small>Labels are practice responses, not a hidden graded answer key.</small><label><input type="checkbox" :checked="s.onePerTarget===true" @change="commit('diagramSettings',{onePerTarget:$event.target.checked})" /> One label per pin</label><button type="button" :disabled="!enabled" @click="commit('diagramReset',{})">Return all labels</button></section>
        <section><h4>Content</h4><form @submit.prevent="add('newLabel')"><label>Name<input v-model.trim="name" placeholder="e.g. Vertex" maxlength="60" :disabled="!enabled" /></label><div class="add-actions"><button type="submit" :disabled="!name || !enabled || s.labels.length >= 24">Add label</button><button type="button" :disabled="!name || !enabled || s.targets.length >= 24" @click="add('newTarget')">Add target</button></div></form></section>
        <section><h4>Target pins</h4><label class="arrange-toggle"><input v-model="moving" type="checkbox" :disabled="!enabled" @change="selected = null" /><span>Arrange targets<small>Drag a pin to reposition it</small></span></label><div class="target-list"><button v-for="t in s.targets" :key="t.id" type="button" :aria-pressed="selectedTargetId === t.id" @click="selectTarget(t)"><span>{{ s.onePerTarget ? s.targets.indexOf(t)+1 : shortName(t.text) }}</span><strong>{{ t.text }}</strong><small>{{ labelsAt(t.id).length }} placed</small></button></div><details v-if="chosenTarget" class="target-coordinates"><summary>Precise position</summary><form @submit.prevent="positionTarget"><div class="coordinate-fields"><label>Across %<input v-model.number="x" type="number" min="5" max="95" step="1" required :disabled="!enabled" /></label><label>Down %<input v-model.number="y" type="number" min="5" max="95" step="1" required :disabled="!enabled" /></label></div><button type="submit" :disabled="!enabled">Place target</button></form></details></section>
        <div v-if="chosenTarget"><button type="button" :disabled="!enabled" @click="commit('diagramDeleteTarget',{target:chosenTarget.id})">Remove selected pin</button></div><div class="label-delete-list"><div v-for="l in s.labels" :key="l.id"><span>{{l.text}}</span><button type="button" :aria-label="'Remove '+l.text" :disabled="!enabled" @click="commit('diagramDeleteLabel',{label:l.id})">×</button></div></div><p class="inspector-tip">A label can be moved to another pin or returned to the tray. Placement is practice, not an automatic correctness score.</p>
      </div>
    </ToolControls>
    <Teleport to="body"><div v-if="drag?.kind === 'label' && drag.moved" class="label-drag-ghost" :style="{ left: drag.clientX + 12 + 'px', top: drag.clientY + 14 + 'px' }" aria-hidden="true"><span>{{ s.labels.find(l => l.id === drag.id)?.text }}</span><small v-if="hoverTarget">→ {{ targetName(hoverTarget) }}</small><small v-else-if="overTray">Return to tray</small></div></Teleport>
  </div>
</template>

<script setup>
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue';
import { diagramTemplates } from '../../../config/teachingTools/diagramModel.js';
import { prepareDiagramImage } from '../../../config/teachingTools/diagramImage.js';
import ToolControls from './ToolControls.vue';
const props = defineProps({ s: Object, host: Boolean, enabled: Boolean, send: Function });
const surface = ref(null), tray = ref(null), name = ref(''), moving = ref(false), selected = ref(null), selectedTargetId = ref(null), x = ref(50), y = ref(50), drag = ref(null), hoverTarget = ref(null), overTray = ref(false), error = ref(''), announcement = ref('');
const frame=ref(null), frameSize=ref({width:0,height:0}), pinLabel=ref(''), pinMode=ref(false), imageAlt=ref(''), loadingImage=ref(false);
let observer;
onMounted(()=>{if(typeof ResizeObserver!=='undefined'){observer=new ResizeObserver(entries=>{const {width,height}=entries[0].contentRect;frameSize.value={width,height};});if(frame.value)observer.observe(frame.value);}});
onBeforeUnmount(()=>observer?.disconnect());
const stageStyle=computed(()=>{if(!props.s.diagramRatio)return {};const r=props.s.diagramRatio,w=frameSize.value.width,h=frameSize.value.height;if(!w||!h)return {aspectRatio:String(r)};const width=Math.min(w,h*r);return {width:width+'px',height:width/r+'px',minHeight:'0'};});
async function replaceTemplate(template){if((props.s.targets.length||props.s.labels.length)&&!window.confirm('Replace the current diagram and clear its pins and labels?'))return;pinMode.value=false;moving.value=false;await commit('diagramTemplate',{template});}
async function uploadDiagram(e){const input=e.target,file=input.files?.[0];input.value='';if(!file||!props.host||!props.enabled)return;if(!imageAlt.value){error.value='Enter a short image description first.';return;}if((props.s.targets.length||props.s.labels.length)&&!window.confirm('Replace the current diagram and clear its pins and labels?'))return;loadingImage.value=true;try{const data=await prepareDiagramImage(file);await commit('diagramImage',{...data,alt:imageAlt.value});moving.value=false;pinMode.value=false;}catch(e){error.value=e.message;}finally{loadingImage.value=false;}}
function startPin(){pinMode.value=!pinMode.value;moving.value=pinMode.value;selected.value=null;}
async function addPinAt(e){if(!props.host||!props.enabled||!pinMode.value||!pinLabel.value)return;const r=surface.value.getBoundingClientRect();const coord=(n)=>Math.max(5,Math.min(95,Math.round(n)));if(await commit('diagramAddPin',{label:pinLabel.value,x:coord(100*(e.clientX-r.left)/r.width),y:coord(100*(e.clientY-r.top)/r.height)})){pinMode.value=false;pinLabel.value='';}}
const labelsAt = id => props.s.labels.filter(l => l.targetId === id);
const targetName = id => props.s.targets.find(t => t.id === id)?.text || '';
const shortName = text => text.length <= 2 ? text : text.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase();
const placedCount = computed(() => props.s.labels.filter(l => l.targetId !== null).length);
const chosenTarget = computed(() => props.s.targets.find(t => t.id === selectedTargetId.value));
watch(() => props.s.targets, () => { if (!chosenTarget.value) selectedTargetId.value = props.s.targets[0]?.id ?? null; }, { immediate: true });
watch(() => [chosenTarget.value?.id, chosenTarget.value?.x, chosenTarget.value?.y], () => { x.value = chosenTarget.value?.x ?? 50; y.value = chosenTarget.value?.y ?? 50; }, { immediate: true });
watch(() => [props.enabled, props.s.revision], () => { if (drag.value && (!props.enabled || (props.s.revision !== drag.value.revision && !drag.value.committing))) cancelGesture(); });
watch(() => props.host, host => { if (!host) moving.value = false; });
function shownPosition(t) { return drag.value?.kind === 'target' && drag.value.id === t.id && drag.value.moved ? drag.value.position : { x: t.x, y: t.y }; }
function placement(t) { const p = shownPosition(t); return p.y < 15 ? 'south' : p.y > 85 ? 'north' : p.y < 32 ? 'north' : p.y > 70 ? 'south' : p.x > 72 ? 'west' : 'east'; }
function selectTarget(t) { selectedTargetId.value = t.id; }
async function commit(action, details) {
  if (!props.enabled) return false;
  error.value = '';
  try { const result=await props.send(action, details); return result!==false && result!==null; }
  catch (e) { error.value = e?.message || 'The activity changed. Try placing the label again.'; return false; }
}
async function attach(label, target) {
  if (!props.enabled || (props.host && moving.value) || !props.s.labels.some(l => l.id === label)) return false;
  const done = await commit('attach', { label, target });
  if (done) { announcement.value = props.s.labels.find(l => l.id === label)?.text + ' placed at ' + targetName(target) + '.'; selected.value = null; }
  return done;
}
let suppressClick = false;
function labelClick(id) { if (suppressClick) { suppressClick = false; return; } if (props.enabled && !(props.host && moving.value)) selected.value = id; }
function targetClick(id) { if (suppressClick) { suppressClick = false; return; } if (props.host && moving.value) { selectedTargetId.value = id; return; } if (selected.value !== null) attach(selected.value, id); }
function beginLabel(e, label) {
  if (!props.enabled || drag.value || (props.host && moving.value) || (e.button !== undefined && e.button !== 0)) return;
  selected.value = label.id; suppressClick = false;
  drag.value = { kind: 'label', id: label.id, startX: e.clientX, startY: e.clientY, clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId, moved: false, revision: props.s.revision };
  e.currentTarget.setPointerCapture?.(e.pointerId);
}
function beginTarget(e, t) {
  if (!props.host || !moving.value || !props.enabled || drag.value || (e.button !== undefined && e.button !== 0)) return;
  selectedTargetId.value = t.id; suppressClick = false;
  drag.value = { kind: 'target', id: t.id, startX: e.clientX, startY: e.clientY, original: { x: t.x, y: t.y }, position: { x: t.x, y: t.y }, pointerId: e.pointerId, moved: false, revision: props.s.revision };
  e.currentTarget.setPointerCapture?.(e.pointerId);
}
function pointerTarget(e) {
  const el = document.elementFromPoint?.(e.clientX, e.clientY)?.closest('[data-target]');
  return el && surface.value?.contains(el) ? Number(el.dataset.target) : null;
}
function pointerInTray(e) {
  const box = tray.value?.getBoundingClientRect();
  return !!box && box.width > 0 && e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
}
function moveGesture(e) {
  const d = drag.value;
  if (!d || d.committing || (e.pointerId !== undefined && d.pointerId !== e.pointerId)) return;
  d.clientX = e.clientX; d.clientY = e.clientY;
  if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 4) d.moved = true;
  if (d.kind === 'label') { hoverTarget.value = pointerTarget(e); overTray.value = pointerInTray(e); }
  else {
    const box = surface.value.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const bound = n => Math.max(5, Math.min(95, n));
    d.position = { x: bound(d.original.x + (e.clientX - d.startX) / box.width * 100), y: bound(d.original.y + (e.clientY - d.startY) / box.height * 100) };
  }
}
async function endGesture(e) {
  const d = drag.value;
  if (!d || d.committing || (e.pointerId !== undefined && d.pointerId !== e.pointerId)) return;
  moveGesture(e);
  suppressClick = d.moved;
  if (!d.moved || !props.enabled) { cancelGesture(); return; }
  d.committing = true;
  if (d.kind === 'label') {
    const target = pointerTarget(e), label = props.s.labels.find(l => l.id === d.id);
    if (target !== null) await attach(d.id, target);
    else if (label?.targetId !== null && pointerInTray(e)) {
      if (await commit('detachLabel', { label: d.id })) { selected.value = null; announcement.value = label.text + ' returned to the tray.'; }
    }
  } else if (props.host && moving.value) {
    await commit('positionTarget', { target: d.id, x: Math.round(d.position.x), y: Math.round(d.position.y) });
  }
  if (drag.value === d) cancelGesture();
}
function cancelGesture() { drag.value = null; hoverTarget.value = null; overTray.value = false; }
function captureLost() { if (!drag.value?.committing) cancelGesture(); }
function targetKey(e, t) {
  if (e.key === 'Escape') { e.preventDefault(); cancelGesture(); return; }
  const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!delta || !props.host || !moving.value || !props.enabled) return;
  e.preventDefault();
  const step = e.shiftKey ? 5 : 1, nx = Math.max(5, Math.min(95, Math.round(t.x + delta[0] * step))), ny = Math.max(5, Math.min(95, Math.round(t.y + delta[1] * step)));
  if (nx !== t.x || ny !== t.y) commit('positionTarget', { target: t.id, x: nx, y: ny });
}
async function add(action) {
  if (!props.host || !name.value) return;
  if (await commit(action, { text: name.value })) name.value = '';
}
function positionTarget() { if (props.host && chosenTarget.value) commit('positionTarget', { target: chosenTarget.value.id, x: x.value, y: y.value }); }
</script>

<style scoped>
.labels-tool { position: relative; color: #173b4c; min-width: 0; min-height: 0; }
.diagram { position: relative; width: 100%; height: 100%; min-height: 180px; overflow: visible; background: transparent; isolation: isolate; }
.diagram-art { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.custom-scene { min-height: 210px; border: 1px dashed #d7e4e7; border-radius: 12px; background: #f8fbfa8c; }
.blank-diagram-guide { position: absolute; left: 16px; top: 12px; display: grid; gap: 4px; pointer-events: none; }
.blank-diagram-guide span { font-size: 10px; font-weight: 650; color: #66867f; text-transform: uppercase; letter-spacing: .8px; }
.blank-diagram-guide small { font-size: 10px; color: #79948e; }
.label-target { position: absolute; width: 0; height: 0; z-index: 2; }
.label-target .target-pin { position: absolute; transform: translate(-50%, -50%); width: 29px; height: 29px; min-width: 29px; min-height: 29px; padding: 0; border: 1.5px solid #56998c; border-radius: 50%; background: #fff; color: #276b5e; display: grid; place-items: center; font: 700 10px/1 system-ui,sans-serif; box-shadow: 0 2px 5px #173b4c0b; touch-action: none; }
.label-target .target-pin:disabled { opacity: 1; }
.label-target .target-pin.ready { box-shadow: 0 0 0 4px #e5f2ec; }
.label-target.hovered .target-pin { background: #1d8374; color: #fff; border-color: #1d8374; box-shadow: 0 0 0 6px #1d837421; }
.arranging .target-pin { cursor: move; border-style: dashed; }
.arranging .target-pin.active { border-style: solid; box-shadow: 0 0 0 4px #dbeee7; }
.label-target.moving-target { z-index: 5; }
.target-stem { position: absolute; display: block; background: #8bb4a9; pointer-events: none; }
.east .target-stem { top: 0; left: 15px; width: 12px; height: 1px; }
.west .target-stem { top: 0; right: 15px; width: 12px; height: 1px; }
.north .target-stem { bottom: 15px; left: 0; height: 8px; width: 1px; }
.south .target-stem { top: 15px; left: 0; height: 8px; width: 1px; }
.placed-labels { position: absolute; display: flex; flex-direction: column; gap: 3px; width: max-content; max-width: 150px; }
.east .placed-labels { left: 27px; top: 0; transform: translateY(-50%); }
.west .placed-labels { right: 27px; top: 0; transform: translateY(-50%); }
.north .placed-labels { bottom: 23px; left: 0; transform: translateX(-50%); }
.south .placed-labels { top: 23px; left: 0; transform: translateX(-50%); }
.placed-labels .placed-label { display: flex; align-items: center; gap: 6px; background: #fff; color: #234b5a; border: 1px solid #a9ccc0; border-radius: 6px; padding: 5px 7px 5px 9px; min-height: 29px; font-size: 11px; box-shadow: 0 2px 6px #173b4c08; max-width: 150px; text-align: left; touch-action: none; cursor: grab; }
.placed-label span { overflow-wrap: anywhere; line-height: 1.3; }
.placed-label svg { width: 12px; height: 15px; color: #90aba8; flex: 0 0 auto; }
.placed-label:disabled { opacity: 1; cursor: default; }
.placed-label.selected-label { border-color: #218979; box-shadow: 0 0 0 2px #d5ede3; }
.placed-label.lifted, .label-tile.lifted { opacity: .42; }
.drop-placeholder { white-space: nowrap; font-size: 10px; color: #739c8e; border: 1px dashed #a8cebd; background: #f9fcfa; border-radius: 5px; padding: 5px 10px; }
.hovered .drop-placeholder { color: #137d68; border-color: #258c73; background: #ecf8f0; }
.arrange-caption { position: absolute; bottom: 4px; left: 50%; transform: translateX(-50%); padding: 4px 10px; background: #fff; border: 1px solid #dae7e2; color: #568274; border-radius: 20px; font-size: 10px; white-space: nowrap; }
.label-tray { display: flex; align-items: center; gap: 14px; width: 100%; padding: 5px 0; min-height: 45px; box-sizing: border-box; border: 1px solid transparent; border-radius: 8px; }
.label-tray.return-target { border: 1px dashed #388f78; background: #e7f5ec; }
.tray-intro { display: grid; gap: 4px; flex: 0 0 auto; }
.tray-intro strong { font-size: 12px; }
.tray-intro strong span { font-size: 10px; font-weight: 400; color: #718994; margin-left: 6px; }
.tray-intro small { font-size: 10px; color: #66818e; }
.label-bank { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.label-bank .label-tile { display: flex; align-items: center; gap: 5px; min-height: 34px; padding: 5px 10px 5px 5px; border: 1px solid #bccfd7; background: #fff; border-radius: 7px; font-size: 12px; color: #264857; box-shadow: 0 2px 2px #173b4c08; cursor: grab; touch-action: none; }
.label-tile .grip { width: 14px; height: 17px; flex: 0 0 auto; color: #8da6ad; }
.label-bank .label-tile[aria-pressed=true] { border-color: #288978; background: #f1f9f3; box-shadow: 0 0 0 2px #e1efe5; }
.label-tile small { border-radius: 50%; background: #e5f1ec; color: #3b796b; font-size: 8px; display: grid; place-items: center; width: 15px; height: 15px; margin-left: 3px; }
.label-tray .clear-selection { font-size: 19px; width: 29px; min-height: 29px; height: 29px; padding: 0; border: 1px solid #d1dfe5; border-radius: 6px; color: #6c858f; background: #fff; margin-left: auto; }
.label-inspector { display: grid; gap: 18px; }
.label-inspector section { display: grid; gap: 10px; }
.label-inspector section + section { padding-top: 14px; border-top: 1px solid #dce6ea; }
.label-inspector h4 { font-size: 11px; letter-spacing: .6px; text-transform: uppercase; margin: 0; }
.label-inspector label { display: grid; gap: 6px; font-size: 11px; }
.label-inspector input:not([type=checkbox]) { min-width: 0; width: 100%; box-sizing: border-box; }
.add-actions { display: flex; gap: 6px; margin-top: 8px; }
.add-actions button { flex: 1; font-size: 11px; }
.label-inspector .arrange-toggle { display: flex; align-items: flex-start; gap: 8px; font-size: 12px; }
.arrange-toggle input { margin: 2px 0 0; accent-color: #288978; }
.arrange-toggle span { display: grid; gap: 3px; }
.arrange-toggle small { font-size: 10px; color: #718994; }
.target-list { display: grid; gap: 5px; }
.target-list button { display: flex; gap: 7px; align-items: center; font-size: 11px; padding: 7px; }
.target-list button span { width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; font-size: 9px; background: #e5f1eb; color: #317865; }
.target-list button strong { font-weight: 500; }
.target-list button small { margin-left: auto; color: #7c929c; font-size: 9px; }
.target-list button[aria-pressed=true] { border-color: #8fbdad; background: #f1f8f4; }
.target-coordinates { font-size: 11px; color: #537583; }
.target-coordinates summary { cursor: pointer; }
.coordinate-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 10px 0; }
.target-coordinates button { font-size: 11px; }
.inspector-tip { font-size: 11px; line-height: 1.65; color: #6d8590; margin: 0; }
.label-error { background: #fff4ed; color: #955b34; padding: 7px; font-size: 11px; border-radius: 6px; }
.label-drag-ghost { position: fixed; z-index: 2147483000; pointer-events: none; display: flex; align-items: center; gap: 9px; max-width: 240px; font: 600 13px/1.4 system-ui,sans-serif; padding: 10px 13px; background: #fff; color: #1c5960; border: 1px solid #409a86; border-radius: 8px; box-shadow: 0 7px 18px #143c4d25; }
.label-drag-ghost small { color: #6c9586; font-size: 10px; font-weight: 500; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
@media (max-width: 520px) { .tray-intro strong span { display: none; } .label-tray { gap: 8px; } }
.diagram-frame{height:100%;min-height:180px;display:grid;place-items:center;position:relative}.diagram-frame .diagram{max-width:100%;max-height:100%}.uploaded-art{object-fit:fill;border-radius:5px}.diagram-author{display:grid;gap:7px}.diagram-presets{display:grid;grid-template-columns:1fr 1fr;gap:4px}.diagram-author small,.label-inspector section>small{font-size:11px;color:#5d7780;display:block}.label-delete-list{display:grid;gap:4px}.label-delete-list>div{display:flex;align-items:center;justify-content:space-between;font-size:12px}.diagram-frame .custom-scene:has(.uploaded-art){border:none;background:none}.diagram-frame .target-pin{font-size:12px}
</style>
