<template>
  <svg viewBox="0 0 220 64" aria-hidden="true" fill="none">
    <g v-if="id === ids.line" stroke="#196f75">
      <path d="M22 42H198" stroke-width="2" />
      <path v-for="n in 9" :key="n" :d="'M' + (30 + (n - 1) * 20) + ' 37v10'" />
      <path d="M50 35Q78 -1 109 35" stroke="#e59344" stroke-width="3" />
      <circle cx="110" cy="42" r="5" fill="#196f75" />
    </g>
    <g v-else-if="id === ids.pegs">
      <circle
        v-for="n in 24"
        :key="n"
        :cx="67 + ((n - 1) % 6) * 17"
        :cy="9 + Math.floor((n - 1) / 6) * 15"
        r="2"
        fill="#658382"
      />
      <path d="M84 24L152 9L135 54L84 39Z" stroke="#116c72" fill="#27ac9b33" stroke-width="3" />
    </g>
    <g v-else-if="id === ids.fractions">
      <rect x="46" y="12" width="128" height="10" rx="2" fill="#d86d72" />
      <rect
        v-for="n in 2"
        :key="n"
        :x="46 + (n - 1) * 65"
        y="26"
        width="63"
        height="10"
        rx="2"
        fill="#e5a24f"
      />
      <rect
        v-for="n in 4"
        :key="n"
        :x="46 + (n - 1) * 32.5"
        y="40"
        width="30.5"
        height="10"
        rx="2"
        fill="#72ad83"
      />
    </g>
    <g v-else-if="id === ids.timer">
      <path
        d="M89 8H131Q128 26 114 32Q129 41 131 57H89Q91 42 106 32Q91 21 89 8Z"
        stroke="#365a6a"
        fill="#fff"
        stroke-width="2"
      />
      <path d="M96 16H124L110 29Z M94 52L110 42L127 52Z" fill="#dd9957" />
    </g>
    <g v-else-if="id === ids.counters">
      <circle
        v-for="n in 8"
        :key="n"
        :cx="48 + ((n - 1) % 4) * 28"
        :cy="20 + Math.floor((n - 1) / 4) * 24"
        r="10"
        :fill="n < 6 ? '#ebbc50' : '#d56868'"
        stroke="#886448"
      />
    </g>
    <g v-else-if="id === ids.labels">
      <path d="M70 53L112 8L155 53Z" fill="#b8e4d6" stroke="#217b78" stroke-width="2" />
      <circle cx="112" cy="8" r="5" fill="#27668a" />
      <rect x="143" y="26" width="29" height="13" rx="6" fill="#e6b263" />
    </g>
    <g v-else-if="id === ids.sounds">
      <rect
        v-for="n in 3"
        :key="n"
        :x="55 + (n - 1) * 38"
        y="16"
        width="34"
        height="32"
        rx="6"
        stroke="#39847d"
        fill="white"
      />
      <text
        v-for="(t, i) in ['sh', 'i', 'p']"
        :key="t"
        :x="72 + i * 38"
        y="37"
        text-anchor="middle"
        fill="#194658"
      >
        {{ t }}
      </text>
    </g>
    <g v-else-if="id === ids.blocks" stroke="#357693" stroke-width=".7">
      <rect x="55" y="10" width="42" height="42" rx="2" fill="#9dd7ee"/>
      <path v-for="n in 9" :key="n" :d="'M'+(55+n*4.2)+' 10v42 M55 '+(10+n*4.2)+'h42'"/>
      <g v-for="n in 3" :key="n"><rect :x="107+n*9" y="10" width="6" height="42" fill="#58b8b1"/><path v-for="j in 9" :key="j" :d="'M'+(107+n*9)+' '+(10+j*4.2)+'h6'"/></g>
      <rect v-for="n in 4" :key="n" :x="153+((n-1)%2)*10" :y="34+Math.floor((n-1)/2)*10" width="7" height="7" fill="#f2c55d"/>
    </g>
    <g v-else>
      <path d="M60 51H160" stroke="#79a4ad" />
      <rect
        v-for="n in 4"
        :key="n"
        :x="65 + (n - 1) * 24"
        :y="51 - n * 8"
        width="16"
        :height="n * 8"
        rx="2"
        fill="#53a99e"
      />
    </g>
  </svg>
</template>
<script setup>
import { ids } from '../../../config/teachingTools/catalog.js';
defineProps({ id: String });
</script>
