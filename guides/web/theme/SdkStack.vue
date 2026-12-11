<script setup lang="ts">
import { withBase } from 'vitepress';
</script>

<template>
  <svg class="sdk-stack" viewBox="0 0 560 360" fill="none" aria-hidden="true">
    <defs>
      <pattern id="grid" width="16" height="16" patternUnits="userSpaceOnUse">
        <circle cx="8" cy="8" r="1" fill="currentColor" opacity=".17" />
      </pattern>
      <pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse">
        <path d="M-1 1 1-1M0 5 5 0M4 6 6 4" stroke="currentColor" opacity=".42" />
      </pattern>
      <g id="layer" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">
        <path d="M122 108v19q0 5 8 9l138 74q12 6 24 0l138-74q8-4 8-9v-19" />
        <path d="M280 194v19l150-77q8-4 8-9v-19Z" fill="url(#hatch)" stroke="none" />
        <path d="M130 99 268 25q12-6 24 0l138 74q16 9 0 18l-138 74q-12 6-24 0l-138-74q-16-9 0-18Z" />
        <path d="M150 137l24 13" stroke-width="3" stroke-linecap="round" />
        <path d="M180 153l6 3m6 3 6 3" stroke-width="5" stroke-linecap="round" />
      </g>
      <g id="port" stroke="currentColor" stroke-width="1.5">
        <circle r="6" fill="var(--vp-c-bg)" />
        <circle r="2" fill="currentColor" stroke="none" />
      </g>
      <g id="traces" stroke="currentColor" stroke-width="1.4">
        <path d="M44 145h34l44 24H240M76 217l56-30H240M34 255h42l52-28H240M109 87l150 81" />
        <use href="#port" x="44" y="145" />
        <use href="#port" x="76" y="217" />
        <use href="#port" x="34" y="255" />
        <use href="#port" x="109" y="87" />
      </g>
    </defs>
    <rect width="560" height="360" fill="url(#grid)" />
    <path d="M33 40h14m-7-7v14m473-7h14m-7-7v14M33 312h14m-7-7v14m473-7h14m-7-7v14"
      stroke="currentColor" opacity=".5" />
    <use href="#traces" />
    <use href="#traces" transform="translate(560 360) rotate(180)" />
    <path d="M122 239 280 154l158 85-158 85Z" transform="translate(0 16)" fill="url(#hatch)" />
    <g transform="translate(0 112)">
      <use href="#layer" fill="var(--vp-c-bg)" />
      <path class="led" d="M192 159l6 3" />
    </g>
    <g class="middle-layer">
      <use href="#layer" y="56" fill="#3b82f6" />
      <path class="led" d="M180 209l6 3" />
    </g>
    <path class="guides" d="M122 178v42m316-42v42M122 124v40m316-40v40M280 210v40m0 16v40"
      stroke="currentColor" stroke-dasharray="3 4" />
    <g class="top-layer">
      <use href="#layer" fill="var(--vp-c-bg)" />
      <path class="led" d="M180 153l6 3" />
      <image :href="withBase('/logos/itd-api-logo-transparent.svg')" width="512" height="512"
        transform="matrix(.31 -.166 .31 .166 119 110)" />
    </g>
  </svg>
</template>

<style scoped>
.sdk-stack {
  width: 100%;
  color: var(--vp-c-text-1);
}

image {
  filter: hue-rotate(55deg);
}

.dark image {
  filter: invert(1) hue-rotate(235deg);
}

.led {
  stroke: #38bdf8;
  stroke-linecap: round;
  stroke-width: 3;
}

.middle-layer .led {
  stroke: white;
}

.dark .led {
  stroke: #2563eb;
}

@media (prefers-reduced-motion: no-preference) {
  .led {
    animation: activity 3.8s linear infinite;
  }

  .middle-layer .led {
    animation-delay: -1.2s;
  }

  .top-layer .led {
    animation-delay: -2.6s;
  }

  @keyframes activity {
    0%, 8%, 18%, 100% { opacity: .2; }
    3%, 14% { opacity: 1; }
  }

  .middle-layer,
  .top-layer {
    animation: assemble 800ms cubic-bezier(.22, 1, .36, 1);
    transition: transform 450ms cubic-bezier(.22, 1, .36, 1);
  }

  .middle-layer {
    --offset: 36px;
  }

  .top-layer {
    --offset: 72px;
  }

  @keyframes assemble {
    from { transform: translateY(var(--offset)); }
  }

  @media (hover: hover) {
    .sdk-stack:hover :is(.middle-layer, .top-layer) {
      transform: translateY(var(--offset));
    }

    .guides {
      transition: opacity .15s;
    }

    .sdk-stack:hover .guides {
      opacity: 0;
    }
  }
}
</style>
