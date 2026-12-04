<template>
  <section class="pl-learning media-block" :aria-label="block.title || 'Lesson content'">
    <p v-if="block.provenance === 'proposed'" class="pl-pill pl-pill-warm">Proposed learning content · Review required</p>
    <TrainingDecisionExplorer v-if="block.type === 'decision_explorer'" :block="block" @source="$emit('source', $event)"/>
    <div v-else-if="block.type === 'text'" class="media-text">{{ block.text }}</div>
    <aside v-else-if="block.type === 'callout'" class="media-callout" :class="`callout-${block.tone || 'note'}`"><Icon name="help"/><div><h4 v-if="block.title">{{ block.title }}</h4><p>{{ block.text }}</p></div></aside>
    <figure v-else-if="block.type === 'image'" class="media-image"><img v-if="imageSrc(block.url)" :src="imageSrc(block.url)" :alt="block.alt || ''" loading="lazy"/><p v-else class="pl-alert">This image is unavailable.</p><figcaption v-if="block.caption">{{ block.caption }}</figcaption></figure>
    <div v-else-if="block.type === 'video'" class="media-video">
      <div v-if="embedUrl && !externalEnabled" class="video-consent"><Icon name="play"/><h4>{{ block.title || 'Training video' }}</h4><p>Play this video using the external video provider.</p><button class="pl-btn pl-btn-primary" @click="externalEnabled = true">Load video</button></div>
      <iframe v-else-if="embedUrl" :src="embedUrl" :title="block.title || 'Training video'" allow="fullscreen; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen />
      <video v-else-if="safe(block.url)" :crossorigin="block.bundledCaptions ? 'anonymous' : undefined" controls preload="metadata" :aria-label="block.title || 'Training video'" @error="mediaError = true"><source :src="safe(block.url)"/><track v-if="safe(block.captionsUrl)" kind="captions" :src="safe(block.captionsUrl)" srclang="en" label="English" default/></video>
      <div v-else class="video-consent media-missing"><Icon name="play"/><h4>Video asset needed</h4><p>The video, caption file, and approved transcript have not been supplied.</p></div>
      <p v-if="mediaError" class="pl-alert" role="alert">The video could not be loaded. Use the transcript below when provided.</p>
      <p class="video-caption-note">{{ block.captionsUrl ? 'Captions supplied · Use the player’s caption controls.' : embedUrl ? 'Captions are provided by the video host when available.' : 'No caption file supplied.' }}</p>
      <details v-if="block.transcript" class="video-transcript"><summary>Read video transcript</summary><div>{{ block.transcript }}</div></details>
      <p v-else class="pl-muted transcript-missing">A text transcript has not been provided.</p>
    </div>
    <div v-else-if="block.type === 'slides'" class="media-slides"><div class="slide-canvas"><span class="pl-kicker">{{ current + 1 }} / {{ block.slides.length }}</span><img v-if="imageSrc(item.imageUrl)" :src="imageSrc(item.imageUrl)" :alt="item.imageAlt || ''"/><h4 tabindex="-1" ref="heading">{{ item.title }}</h4><p>{{ item.text }}</p></div><nav aria-label="Slide navigation"><button class="pl-btn" :disabled="current === 0" @click="go(current - 1)"><Icon name="back"/>Previous slide</button><span aria-live="polite">Slide {{ current + 1 }} of {{ block.slides.length }}</span><button class="pl-btn" :disabled="current === block.slides.length - 1" @click="go(current + 1)">Next slide<Icon name="arrow"/></button></nav><details><summary>Read all slides as text</summary><article v-for="(s,i) in block.slides" :key="i"><h4>{{ s.title }}</h4><p>{{ s.text }}</p><p v-if="s.imageAlt">{{ s.imageAlt }}</p></article></details></div>
    <p v-else class="pl-alert" role="alert">This content type needs a supported shared component before it can be published.</p>
  </section>
</template>
<script setup>
import {computed,ref,watch,nextTick,inject} from 'vue';
import Icon from './LearningIcon.vue';
import TrainingDecisionExplorer from './TrainingDecisionExplorer.vue';
import {youtubeVideoId} from '../../utils/trainingVideo';
const props=defineProps({block:{type:Object,required:true}});
defineEmits(['source']);
const current=ref(0),externalEnabled=ref(false),mediaError=ref(false),heading=ref(null);
const safe=value=>{ if(typeof value!=='string')return ''; if(/^\/(?!\/)/.test(value))return value; try{const u=new URL(value);return u.protocol==='https:'?u.href:'';}catch{return '';} };
// A self-contained review can resolve its known assets; application URLs are unchanged by default.
const resolveAsset=inject('plotlineTrainingAssetResolver',null);
const imageSrc=value=>{const candidate=resolveAsset?resolveAsset(value):value;return safe(candidate)||(resolveAsset&&typeof candidate==='string'&&/^data:image\/(?:png|jpeg|webp);base64,/.test(candidate)?candidate:'');};
const item=computed(()=>props.block.slides?.[current.value] || {});
const embedUrl=computed(()=>{const id=youtubeVideoId(props.block.url);if(id)return `https://www.youtube-nocookie.com/embed/${id}`;try{const u=new URL(props.block.url);if(u.protocol==='https:' && ['vimeo.com','www.vimeo.com','player.vimeo.com'].includes(u.hostname)){const id=u.pathname.match(/(?:\/video)?\/(\d+)\/?$/)?.[1];return id?`https://player.vimeo.com/video/${id}`:'';}}catch{}return '';});
async function go(index){current.value=index;await nextTick();heading.value?.focus({preventScroll:true});}
watch(()=>props.block.id,()=>{current.value=0;externalEnabled.value=false;mediaError.value=false;});
</script>
<style scoped>
.media-block{width:100%}.media-text{white-space:pre-line;font-size:16px;line-height:1.85}.media-callout{display:flex;gap:14px;padding:22px;background:var(--pl-soft);border-left:3px solid var(--pl-pine);border-radius:0 8px 8px 0}.media-callout h4{font-size:16px;margin:0 0 8px}.media-callout p{margin:0;white-space:pre-line}.media-image{margin:0}.media-image img{max-width:100%;max-height:440px;object-fit:contain;border-radius:10px}.media-image figcaption{font-size:12px;color:var(--pl-muted);margin-top:10px}.media-video video,.media-video iframe{width:100%;aspect-ratio:16/9;border:0;border-radius:10px;background:#17291f}.video-consent{min-height:240px;background:#e8ede6;color:#294f40;border-radius:10px;display:flex;align-items:center;justify-content:center;text-align:center;flex-direction:column;padding:24px}.video-consent>.pl-icon{width:40px;height:40px}.video-consent h4{color:#18372b;font-size:20px;margin:12px 0 0}.video-consent p{max-width:420px;font-size:13px}.video-caption-note,.transcript-missing{font-size:12px;color:var(--pl-muted)}.video-transcript,.media-slides>details{border-top:1px solid var(--pl-line);margin-top:20px;padding-top:16px}.video-transcript summary,.media-slides summary{cursor:pointer;min-height:44px;font-weight:600;font-size:13px}.video-transcript div{white-space:pre-line;line-height:1.8}.slide-canvas{background:var(--pl-soft);border:1px solid var(--pl-line);border-radius:12px;padding:36px;min-height:280px;display:flex;flex-direction:column;justify-content:center}.slide-canvas h4{font:500 28px/1.4 'Plotline Sora',sans-serif;letter-spacing:-.04em;margin:10px 0 14px}.slide-canvas p{font-size:16px;line-height:1.8;white-space:pre-line;max-width:580px;margin:0}.slide-canvas img{max-height:200px;max-width:100%;object-fit:contain;align-self:center}.media-slides nav{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:16px}.media-slides nav>span{font-size:12px;color:var(--pl-muted)}.media-slides details article{border-top:1px solid var(--pl-line)}.media-slides details p{white-space:pre-line}@media(max-width:600px){.slide-canvas{padding:24px;min-height:280px}.slide-canvas h4{font-size:23px}.media-slides nav{flex-wrap:wrap}.media-slides nav>span{order:3;width:100%;text-align:center}.media-slides nav button{font-size:12px}.video-consent h4{font-size:18px}}
</style>
