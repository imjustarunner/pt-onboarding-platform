<template>
  <g aria-hidden="true">
    <template v-if="value === 1000">
      <path d="M0 0l14 -12h60L60 0Z" :fill="color" fill-opacity=".64" stroke="#234957" stroke-width=".8" />
      <path d="M60 0l14 -12v60L60 60Z" :fill="color" stroke="#234957" stroke-width=".8" />
      <path v-for="n in 9" :key="'depth'+n" :d="`M${n*6} 0l14 -12 M60 ${n*6}l14 -12`" stroke="white" stroke-opacity=".5" stroke-width=".6" />
    </template>
    <rect :width="value === 1 ? 6 : 60" :height="value >= 100 ? 60 : 6" rx=".8" :fill="color" :stroke="selected ? '#173c50' : '#234957'" :stroke-width="selected ? 1.8 : .7" />
    <path v-for="n in value >= 10 ? 9 : 0" :key="n" :d="`M${6*n} 0v${value>=100?60:6}${value>=100?' M0 '+(6*n)+'h60':''}`" stroke="white" stroke-opacity=".8" stroke-width=".6" />
    <path :d="`M1 1h${value===1?4:58}`" stroke="white" stroke-opacity=".45" stroke-width="1" />
    <rect v-if="selected" x="-4" y="-4" :width="value===1?14:68" :height="value>=100?68:14" rx="3" fill="none" stroke="#167b80" stroke-dasharray="3 2" stroke-width="1.2" />
  </g>
</template>
<script setup>
defineProps({value:Number,color:String,selected:Boolean});
</script>
