<template>
  <section class="course-intro" :class="{ 'illustrated-intro': illustrated }">
    <button class="pl-btn pl-btn-text back-home" @click="$emit('back')"><Icon name="back"/>My learning</button>
    <div class="intro-hero">
      <div class="intro-hero-content">
        <p class="pl-kicker">ITSCO · POLICY &amp; PRACTICE</p>
        <h1>{{ illustrated ? 'Crisis & emergency response.' : 'Mandated reporting.' }}<br><em>{{ illustrated ? 'Clear about your next step.' : 'Clearer in practice.' }}</em></h1>
        <p>{{ coursePackage.metadata.description }}</p>
        <div class="intro-facts">
          <span><Icon name="clock"/>{{ coursePackage.metadata.estimatedMinutes }} min · proposed estimate</span>
          <span><Icon name="book"/>{{ coursePackage.presentation.lessons.length }} chapters</span>
          <span><Icon name="chat"/>{{ coursePackage.definition.questions.length }} reflections</span>
        </div>
        <button class="pl-btn pl-btn-primary" @click="$emit('start')">{{ status==='not_started'?'Start learning':'Continue learning' }}<Icon name="arrow"/></button>
        <span class="intro-assessment">Reflection-based · No pass/fail score</span>
      </div>
      <figure>
        <img :src="image" :alt="illustrated ? 'Editorial illustration of two colleagues coordinating support in a quiet school workplace.' : ''"/>
        <figcaption v-if="!illustrated">Your work matters.<br>Give yourself room to learn.</figcaption>
        <figcaption v-else class="illustration-caption">An illustrated course for real-world judgment.</figcaption>
      </figure>
    </div>
    <div v-if="illustrated" class="intro-learning-pattern" role="group" aria-label="How this course works">
      <div><span>01</span><Icon name="chat"/><strong>Step into a situation</strong><p>Explore a proposed scenario and compare possible responses.</p></div>
      <div><span>02</span><Icon name="book"/><strong>Connect it to the guide</strong><p>Read the original procedure and open the source behind the feedback.</p></div>
      <div><span>03</span><Icon name="circlecheck"/><strong>Bring it into your work</strong><p>Complete the existing reflections and keep your saved edition.</p></div>
    </div>
    <div class="intro-content">
      <section>
        <p class="pl-kicker">WHAT YOU’LL EXPLORE</p><h2>{{ illustrated ? 'Learn the decisions, in context.' : 'A guide for real moments.' }}</h2>
        <p class="intro-source-note">The original ITSCO policy and all required sections are retained. Chapter names, objectives{{ illustrated?', illustrations and extra practice activities':'' }} are proposed learning-design additions.</p>
        <ol class="intro-objectives"><li v-for="(objective,i) in coursePackage.metadata.objectives" :key="i"><span>{{ String(i+1).padStart(2,'0') }}</span>{{ objective }}</li></ol>
        <div class="intro-completion"><Icon name="circlecheck"/><div><strong>What completion means</strong><p>Review all {{ coursePackage.definition.requiredSections.length }} required source sections and respond to all {{ coursePackage.definition.questions.length }} original reflections.{{ illustrated?' Extra decision activities are optional and unscored.':'' }} Completion stays attached to this edition.</p></div></div>
      </section>
      <aside><p class="pl-kicker">THE CHAPTERS AHEAD</p><ol><li v-for="(chapter,i) in coursePackage.presentation.lessons" :key="chapter.id"><span>{{ String(i+1).padStart(2,'0') }}</span><div><strong>{{ chapter.title }}</strong><small>{{ chapter.blocks.filter(b=>b.type==='decision_explorer').length ? 'Scenario exploration · Source · Reflection' : `${chapter.sectionSlugs?.length||0} source sections` }}</small></div><Icon name="chevron"/></li></ol></aside>
    </div>
  </section>
</template>
<script setup>
import Icon from '../../src/components/training/LearningIcon.vue';
defineProps({coursePackage:{type:Object,required:true},status:{type:String,default:'not_started'},image:{type:String,required:true},illustrated:Boolean});
defineEmits(['back','start']);
</script>
<style scoped>
.illustrated-intro .intro-hero{grid-template-columns:1.05fr 1fr}.illustrated-intro .intro-hero h1{font-size:clamp(28px,3vw,38px)}.illustrated-intro .intro-hero figure{min-height:430px;background:#e7ddc8}.illustrated-intro .intro-hero figure::after{background:linear-gradient(0deg,#163e34bd,transparent 38%)}.illustrated-intro .intro-hero figure img{object-position:68% center}.illustrated-intro .illustration-caption{font:400 14px/1.6 'Plotline Inter',sans-serif;letter-spacing:0;max-width:230px;left:25px;bottom:25px}.intro-learning-pattern{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px;padding:25px 0;border-bottom:1px solid var(--pl-line);margin-bottom:5px}.intro-learning-pattern>div{position:relative;padding:8px 25px 7px 0}.intro-learning-pattern>div+div{border-left:1px solid var(--pl-line);padding-left:25px}.intro-learning-pattern>div>span{position:absolute;right:10px;top:4px;font:400 30px 'Plotline Sora',sans-serif;color:var(--pl-muted);opacity:1}.intro-learning-pattern .pl-icon{width:22px;height:22px;color:var(--pl-link);margin-bottom:10px}.intro-learning-pattern strong{display:block;font-size:13px;font-weight:600}.intro-learning-pattern p{font-size:12px;line-height:1.8;color:var(--pl-muted);margin:7px 0 0;max-width:280px}
@media(max-width:740px){.illustrated-intro .intro-hero{display:flex;flex-direction:column}.illustrated-intro .intro-hero figure{display:block;order:-1;min-height:0;height:205px}.illustrated-intro .intro-hero figure img{object-position:center 44%}.illustrated-intro .intro-hero figure::after{display:none}.illustrated-intro .illustration-caption{display:none}.illustrated-intro .intro-hero h1{font-size:29px}.intro-learning-pattern{grid-template-columns:1fr;gap:0;padding:14px 0}.intro-learning-pattern>div,.intro-learning-pattern>div+div{padding:17px 36px 17px 0;border-left:0}.intro-learning-pattern>div+div{border-top:1px solid var(--pl-line)}.intro-learning-pattern>div>span{top:18px;font-size:22px}.intro-learning-pattern .pl-icon{float:left;margin:3px 15px 25px 0;width:19px;height:19px}.intro-learning-pattern p{margin-left:34px;max-width:none}}
</style>
