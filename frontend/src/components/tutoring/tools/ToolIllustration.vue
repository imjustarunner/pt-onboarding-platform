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
    <g v-else-if="id === ids.frames || id === ids.arrays">
      <rect x="60" y="8" width="100" height="48" rx="4" fill="#f7fbfa" stroke="#7da7ab"/>
      <g v-for="i in (id===ids.frames?10:12)" :key="i"><rect :x="61+((i-1)%(id===ids.frames?5:4))*(id===ids.frames?19.6:24.5)" :y="9+Math.floor((i-1)/(id===ids.frames?5:4))*(id===ids.frames?23:15.5)" :width="id===ids.frames?19.6:24.5" :height="id===ids.frames?23:15.5" stroke="#a2bec0" fill="none"/><circle v-if="i<8" :cx="61+((i-1)%(id===ids.frames?5:4)+.5)*(id===ids.frames?19.6:24.5)" :cy="9+(Math.floor((i-1)/(id===ids.frames?5:4))+.5)*(id===ids.frames?23:15.5)" :r="id===ids.frames?7:5.5" :fill="i<5?'#287b85':'#edb657'"/></g>
    </g>
    <g v-else-if="id===ids.clock"><circle cx="110" cy="32" r="27" fill="#fff" stroke="#76a2ab" stroke-width="2"/><text v-for="(h,i) in [12,3,6,9]" :key="h" :x="110+20*Math.sin(i*Math.PI/2)" :y="34-20*Math.cos(i*Math.PI/2)" text-anchor="middle" font-size="8" fill="#244d5c">{{h}}</text><path d="M110 32L121 39 M110 32V12" stroke="#287b85" stroke-width="3" stroke-linecap="round"/><circle cx="110" cy="32" r="3" fill="#244d5c"/></g>
    <g v-else-if="id===ids.wordBuilder"><g v-for="(t,i) in ['ch','a','t']" :key="i"><rect :x="55+i*38" y="16" width="34" height="32" rx="5" fill="#dceef6" stroke="#82acbb"/><text :x="72+i*38" y="36" text-anchor="middle" font-weight="600" fill="#234e5b">{{t}}</text></g></g>
    <g v-else-if="id===ids.wordChain"><rect x="42" y="8" width="136" height="20" rx="5" fill="#ecf6f7" stroke="#b7d7db"/><rect x="42" y="36" width="136" height="20" rx="5" fill="#e0f2eb" stroke="#a7cec2"/><text x="110" y="22" font-size="12" font-weight="600" text-anchor="middle" fill="#2d586b">sh | i | p</text><text x="110" y="50" font-size="12" font-weight="600" text-anchor="middle" fill="#2d586b">sh | o | p</text></g>
    <g v-else-if="id===ids.heart"><g v-for="(t,i) in ['s','ai','d']" :key="i"><rect :x="56+i*37" y="14" width="32" height="35" rx="5" :fill="i===1?'#f7d8dd':'#dceef6'" :stroke="i===1?'#c68591':'#82acbb'"/><text :x="72+i*37" y="36" text-anchor="middle" fill="#25495b" font-size="14" font-weight="600">{{t}}</text></g><path d="M109 51c-10-7-5-15 1-10c6-5 11 3 1 10z" fill="#ba4a63"/></g>
    <g v-else-if="id===ids.syllables||id===ids.morphology||id===ids.sentence"><g v-for="(t,i) in (id===ids.syllables?['sun','set']:id===ids.morphology?['un','help','ful']:['We','can','go.'])" :key="i"><rect :x="44+i*45" y="14" width="41" height="33" rx="4" :fill="['#d6eaf5','#f3dfaa','#cde9e0'][i]" stroke="#8caeb7"/><text :x="64.5+i*45" y="35" text-anchor="middle" fill="#25495b" font-size="12" font-weight="600">{{t}}</text></g></g>
    <g v-else-if="id===ids.blending"><g v-for="(t,i) in ['sh','i','·']" :key="i"><rect :x="56+i*37" y="10" width="32" height="35" rx="4" :fill="i===2?'#f1f5f6':'#d2ece3'" stroke="#8bb7ad"/><text :x="72+i*37" y="32" text-anchor="middle" font-size="14" fill="#25495b">{{t}}</text></g><path d="M56 52H162 M155 47L162 52L155 57" stroke="#318c80" stroke-width="2" stroke-linecap="round"/></g>
    <g v-else-if="id===ids.dictation"><circle cx="78" cy="30" r="18" fill="#d9eee9"/><path d="M69 27h4l7-6v18l-7-6h-4z M84 25q7 5 0 10" stroke="#398779" stroke-width="2"/><rect x="105" y="19" width="69" height="24" rx="5" fill="#fff" stroke="#a3c2c8"/><text x="113" y="34" font-size="12" fill="#638492">rain|</text></g>
    <g v-else-if="id===ids.decodable"><rect x="49" y="6" width="122" height="52" rx="5" fill="#fff" stroke="#bfd4da"/><rect x="104" y="12" width="32" height="11" rx="2" fill="#f5dd99"/><text x="56" y="20" font-size="8" fill="#36596a">Jay and May play</text><text x="56" y="34" font-size="8" fill="#36596a">in the rain. They</text><text x="56" y="48" font-size="8" fill="#36596a">wait for the train.</text></g>
    <g v-else-if="id===ids.algebra"><rect x="52" y="9" width="42" height="42" rx="3" fill="#b9e4dc" stroke="#75ab9d"/><text x="73" y="34" text-anchor="middle" font-size="13" fill="#236c61">x²</text><rect x="101" y="9" width="14" height="42" rx="2" fill="#b9e4dc" stroke="#75ab9d"/><text x="108" y="34" text-anchor="middle" font-size="10" fill="#236c61">x</text><rect x="128" y="9" width="14" height="14" rx="2" fill="#b9e4dc" stroke="#75ab9d"/><rect x="128" y="29" width="14" height="14" rx="2" fill="#f0bec5" stroke="#c47d8c"/><text x="135" y="20" text-anchor="middle" font-size="9" fill="#236c61">+1</text><text x="135" y="40" text-anchor="middle" font-size="9" fill="#9e344c">−1</text></g>
    <g v-else-if="id===ids.balance"><path d="M110 12V53 M96 53H124 M60 19H160" stroke="#385d6d" stroke-width="3" stroke-linecap="round"/><path d="M75 19L52 45H98Z M145 19L122 45H168Z" stroke="#92b4b9"/><path d="M51 45H99Q75 59 51 45 M121 45H169Q145 59 121 45" fill="#c8e7dc" stroke="#539787"/><text x="75" y="41" text-anchor="middle" fill="#315f72" font-size="12">x</text><text x="145" y="41" text-anchor="middle" fill="#315f72" font-size="12">3</text></g>
    <g v-else-if="id===ids.coordinates"><rect x="83" y="5" width="54" height="54" fill="#fff" stroke="#b7ced3"/><path v-for="n in 5" :key="n" :d="`M${83+n*9} 5V59 M83 ${5+n*9}H137`" stroke="#d5e4e6"/><path d="M110 5V59 M83 32H137" stroke="#678b98"/><path d="M92 50L128 14" stroke="#4286bc" stroke-width="2"/><circle cx="92" cy="50" r="3" fill="#217d88"/><circle cx="128" cy="14" r="3" fill="#217d88"/></g>
    <g v-else-if="id===ids.placeValue"><g v-for="(d,i) in ['H','T','O']" :key="d"><rect :x="58+i*35" y="7" width="34" height="50" fill="#f2f8f8" stroke="#bfd6db"/><text :x="75+i*35" y="20" text-anchor="middle" fill="#517485" font-size="9">{{d}}</text><rect :x="64+i*35" y="25" width="22" height="25" rx="3" fill="#cce9df"/><text :x="75+i*35" y="42" text-anchor="middle" fill="#275b54" font-size="14" font-weight="600">{{[3,4,2][i]}}</text></g></g>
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
