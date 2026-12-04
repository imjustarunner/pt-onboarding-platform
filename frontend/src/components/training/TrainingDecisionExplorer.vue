<template>
  <section class="decision-explorer" :aria-labelledby="promptId">
    <header class="decision-context">
      <div class="decision-context-top">
        <span class="pl-kicker"><Icon name="chat"/>A moment in practice</span>
        <span class="decision-mode">Optional · No score</span>
      </div>
      <p>{{ block.context }}</p>
      <div class="decision-route" aria-hidden="true">
        <span><i>01</i>Notice the situation</span><Icon name="arrow"/>
        <span><i>02</i>Explore a response</span><Icon name="arrow"/>
        <span><i>03</i>Connect to the guide</span>
      </div>
    </header>

    <div class="decision-question">
      <h4 :id="promptId">{{ block.prompt }}</h4>
      <p>Choose a response to explore its explanation. You can try each option.</p>
    </div>

    <div class="decision-workspace">
      <div class="decision-options" role="group" :aria-labelledby="promptId">
        <button
          v-for="(option, index) in block.options"
          :key="option.id"
          type="button"
          class="decision-option"
          :class="{ 'is-selected': selectedId === option.id }"
          :aria-pressed="selectedId === option.id"
          :aria-controls="feedbackId"
          @click="choose(option.id)"
        >
          <span class="decision-letter" aria-hidden="true">{{ String.fromCharCode(65 + index) }}</span>
          <span class="decision-option-copy"><span>{{ option.label }}</span><small v-if="selectedId === option.id">Your selection</small></span>
          <Icon :name="selectedId === option.id ? 'check' : 'arrow'"/>
        </button>
      </div>

      <section
        :id="feedbackId"
        class="decision-feedback"
        :class="selected ? `feedback-${selected.feedbackTone}` : 'feedback-empty'"
        :aria-labelledby="selected ? feedbackHeadingId : undefined"
        :aria-label="selected ? undefined : 'Response explanation'"
      >
        <template v-if="selected">
          <span class="feedback-marker"><Icon :name="selected.feedbackTone === 'affirm' ? 'spark' : 'help'"/></span>
          <p class="pl-kicker">{{ selected.feedbackTone === 'affirm' ? 'Connect it to the guide' : 'Take another look' }}</p>
          <h5 :id="feedbackHeadingId" ref="feedbackHeading" tabindex="-1">{{ selected.feedbackTitle }}</h5>
          <p class="feedback-copy">{{ selected.feedback }}</p>
          <button v-if="selected.sourceSlug" type="button" class="decision-source" @click="$emit('source', selected.sourceSlug)"><Icon name="book"/>Read the source<Icon name="arrow"/></button>
          <button type="button" class="decision-reset" @click="reset(true)"><Icon name="back"/>Try another response</button>
        </template>
        <template v-else>
          <span class="feedback-marker"><Icon name="layers"/></span>
          <p class="pl-kicker">Make the connection</p>
          <h5>Your reasoning matters.</h5>
          <p class="feedback-copy">Explore a choice, then see how the supplied guide informs the response.</p>
          <span class="feedback-hint"><Icon name="back"/>Start with any response</span>
        </template>
      </section>
    </div>

    <div v-if="selected && block.takeaway" class="decision-takeaway"><Icon name="book"/><div><strong>Keep this with you</strong><p>{{ block.takeaway }}</p></div></div>

    <details ref="comparison" class="decision-comparison">
      <summary><Icon name="layers"/>Compare all responses<span>Text view</span></summary>
      <p class="comparison-intro">Read every response and its explanation together. This provides the same learning content as the choices above.</p>
      <article v-for="(option, index) in block.options" :key="option.id">
        <span class="pl-kicker">Response {{ String.fromCharCode(65 + index) }}</span>
        <h5>{{ option.label }}</h5>
        <strong>{{ option.feedbackTitle }}</strong>
        <p>{{ option.feedback }}</p>
        <button v-if="option.sourceSlug" type="button" class="decision-source" @click="$emit('source', option.sourceSlug)"><Icon name="book"/>Read source for response {{ String.fromCharCode(65 + index) }}<Icon name="arrow"/></button>
      </article>
      <div v-if="block.takeaway" class="comparison-takeaway"><strong>Keep this with you</strong><p>{{ block.takeaway }}</p></div>
    </details>
  </section>
</template>

<script setup>
import { computed, nextTick, ref, useId, watch } from 'vue';
import Icon from './LearningIcon.vue';

const props = defineProps({ block: { type: Object, required: true } });
defineEmits(['source']);
const identity = useId();
const promptId = `decision-prompt-${identity}`;
const feedbackId = `decision-feedback-${identity}`;
const feedbackHeadingId = `decision-result-${identity}`;
const selectedId = ref(null);
const feedbackHeading = ref(null);
const comparison = ref(null);
const selected = computed(() => props.block.options?.find(option => option.id === selectedId.value) || null);

async function choose(id) {
  if (!props.block.options?.some(option => option.id === id)) return;
  selectedId.value = id;
  await nextTick();
  feedbackHeading.value?.focus();
}

async function reset(restoreFocus = false) {
  selectedId.value = null;
  if (comparison.value) comparison.value.open = false;
  await nextTick();
  if (restoreFocus) comparison.value?.closest('.decision-explorer')?.querySelector('.decision-option')?.focus();
}

watch(() => props.block.id, () => reset());
</script>

<style scoped>
.decision-explorer{width:100%;min-width:0;--decision-accent:var(--pl-link)}
.decision-context{position:relative;overflow:hidden;padding:24px 26px;background:var(--pl-soft);border:1px solid var(--pl-line);border-radius:12px}
.decision-context-top{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
.decision-context-top .pl-kicker{display:flex;align-items:center;gap:8px;margin:0;font-size:9px;letter-spacing:.11em}
.decision-context-top .pl-icon{width:16px;height:16px}
.decision-mode{font-size:10px;color:var(--pl-muted)}
.decision-context>p{font:500 clamp(16px,1.7vw,19px)/1.8 'Plotline Inter',sans-serif;letter-spacing:-.015em;margin:18px 0 24px;max-width:750px;white-space:pre-line}
.decision-route{display:flex;align-items:center;justify-content:space-between;gap:10px;border-top:1px solid var(--pl-line);padding-top:17px;color:var(--pl-muted);font-size:9px;line-height:1.5}
.decision-route>span{display:flex;align-items:center;gap:7px}
.decision-route i{display:grid;place-items:center;flex-shrink:0;width:22px;height:22px;border-radius:50%;border:1px solid var(--pl-line);background:var(--pl-card);color:var(--pl-link);font:600 9px 'Plotline Inter',sans-serif}
.decision-route>.pl-icon{width:14px;height:14px;opacity:.65}
.decision-question{margin:27px 0 20px}
.decision-question h4{font:500 clamp(19px,2vw,25px)/1.55 'Plotline Sora',sans-serif;letter-spacing:-.035em;margin:0;max-width:760px}
.decision-question>p{font-size:12px;color:var(--pl-muted);line-height:1.8;margin:10px 0 0}
.decision-workspace{display:grid;grid-template-columns:minmax(0,1.08fr) minmax(0,1fr);gap:18px;align-items:stretch;min-width:0}
.decision-options{display:flex;flex-direction:column;gap:11px;min-width:0}
.decision-option{display:flex;align-items:flex-start;gap:12px;min-height:89px;width:100%;padding:19px 16px;border:1px solid var(--pl-line);border-radius:9px;background:var(--pl-card);color:var(--pl-ink);text-align:left;transition:background .16s,border-color .16s}
.decision-option:hover{background:var(--pl-paper);border-color:var(--pl-muted)}
.decision-option.is-selected{background:var(--pl-soft);border-color:var(--pl-link);box-shadow:inset 3px 0 var(--pl-link)}
.decision-letter{display:grid;place-items:center;flex-shrink:0;width:25px;height:25px;border:1px solid var(--pl-line);border-radius:6px;background:var(--pl-paper);color:var(--pl-muted);font-size:10px;font-weight:600}
.decision-option-copy{flex:1;min-width:0;font-size:12px;line-height:1.85;overflow-wrap:anywhere}
.decision-option-copy small{display:block;margin-top:5px;font-size:9px;color:var(--pl-link);font-weight:600}
.decision-option>.pl-icon{width:15px;height:15px;margin-top:4px;color:var(--pl-link)}
.decision-feedback{min-width:0;min-height:280px;border:1px solid var(--pl-line);border-radius:10px;padding:24px;background:var(--pl-soft);display:flex;flex-direction:column;align-items:flex-start;justify-content:flex-start}
.decision-feedback.feedback-empty{justify-content:center;background:var(--pl-paper)}
.decision-feedback.feedback-redirect{background:var(--pl-peach)}
.feedback-marker{width:36px;height:36px;border:1px solid var(--pl-line);background:var(--pl-card);border-radius:50%;display:grid;place-items:center;color:var(--pl-link);margin-bottom:19px}
.feedback-marker>.pl-icon{width:17px;height:17px}
.decision-feedback .pl-kicker{font-size:9px;letter-spacing:.09em;margin:0 0 8px}
.decision-feedback h5{font:500 20px/1.55 'Plotline Sora',sans-serif;letter-spacing:-.035em;margin:0;color:var(--pl-ink)}
.decision-feedback h5:focus{outline:0}
.feedback-copy{font-size:12px;line-height:1.9;white-space:pre-line;color:var(--pl-ink);margin:13px 0 17px}
.feedback-empty .feedback-copy{color:var(--pl-muted)}
.feedback-hint{display:flex;align-items:center;gap:8px;font-size:10px;color:var(--pl-muted);margin-top:5px}
.feedback-hint>.pl-icon{width:15px;height:15px}
.decision-source,.decision-reset{display:inline-flex;align-items:center;gap:8px;border:0;background:transparent;color:var(--pl-link);font:600 11px 'Plotline Inter',sans-serif;text-align:left;min-height:44px;padding:9px 0;text-decoration:underline;text-underline-offset:3px;line-height:1.7}
.decision-source>.pl-icon,.decision-reset>.pl-icon{width:14px;height:14px}
.decision-source>.pl-icon:last-child{margin-left:2px}
.decision-reset{font-weight:400;text-decoration:none;color:var(--pl-muted);border-top:1px solid var(--pl-line);margin-top:auto;padding-top:15px;width:100%}
.decision-takeaway{display:flex;align-items:flex-start;gap:13px;padding:21px 0 0;margin-top:21px;border-top:1px solid var(--pl-line)}
.decision-takeaway>.pl-icon{width:18px;height:18px;margin-top:2px;color:var(--pl-link)}
.decision-takeaway strong{font-size:11px;font-weight:600}
.decision-takeaway p{font-size:12px;line-height:1.9;margin:5px 0 0;color:var(--pl-muted);white-space:pre-line}
.decision-comparison{margin-top:25px;border:1px solid var(--pl-line);border-radius:9px;background:var(--pl-card);padding:0 18px}
.decision-comparison>summary{cursor:pointer;display:flex;align-items:center;gap:9px;min-height:54px;font-size:12px;font-weight:600;list-style:none;color:var(--pl-ink)}
.decision-comparison>summary::-webkit-details-marker{display:none}
.decision-comparison>summary::after{content:'+';font-size:18px;font-weight:400;margin-left:2px}
.decision-comparison[open]>summary::after{content:'−'}
.decision-comparison>summary>.pl-icon{width:16px;height:16px;color:var(--pl-link)}
.decision-comparison>summary>span{margin-left:auto;font-size:9px;font-weight:400;color:var(--pl-muted)}
.comparison-intro{font-size:12px;line-height:1.9;color:var(--pl-muted);border-top:1px solid var(--pl-line);padding-top:17px;margin:0 0 15px}
.decision-comparison article{border-top:1px solid var(--pl-line);padding:20px 0 12px}
.decision-comparison article>.pl-kicker{font-size:9px}
.decision-comparison article h5{font-size:14px;line-height:1.8;font-weight:600;color:var(--pl-ink);margin:0 0 12px}
.decision-comparison article>strong{font-size:12px;font-weight:600}
.decision-comparison article>p,.comparison-takeaway p{font-size:12px;line-height:1.9;margin:7px 0;white-space:pre-line;color:var(--pl-muted)}
.comparison-takeaway{border-top:1px solid var(--pl-line);padding:18px 0}
.comparison-takeaway strong{font-size:12px}
@media(max-width:1100px){.decision-workspace{grid-template-columns:minmax(0,1fr)}.decision-feedback{min-height:0}.feedback-empty{display:none}.decision-context{padding:22px}.decision-feedback{padding:22px}.decision-route{justify-content:flex-start;flex-wrap:wrap;column-gap:14px;row-gap:10px}.decision-option{min-height:78px}.decision-reset{margin-top:9px}}
@media(max-width:600px){.decision-context{padding:19px}.decision-context>p{font-size:16px;line-height:1.85}.decision-route{display:none}.decision-context>p{margin-bottom:0}.decision-question{margin:24px 0 18px}.decision-question h4{font-size:20px}.decision-question>p{font-size:11px}.decision-option{padding:16px 14px;gap:10px}.decision-option-copy{font-size:12px}.decision-feedback{padding:21px}.decision-feedback h5{font-size:20px}.decision-comparison{padding:0 14px}.decision-comparison>summary{font-size:11px;gap:7px}.decision-comparison>summary>span{font-size:8px}}
</style>
