<script setup lang="ts">
import { withBase } from 'vitepress';
import { computed, onMounted, onUnmounted, ref } from 'vue';
import SdkStack from './SdkStack.vue';

const features = ['Простота', 'Типизация', 'Расширяемость'];

const controls = ref<HTMLElement>();
const preview = ref<number>();
const pinned = ref<number>();
const active = computed(() => preview.value ?? pinned.value);

function toggle(index: number) {
  preview.value = undefined;
  pinned.value = pinned.value === index ? undefined : index;
}

function dismiss() {
  preview.value = undefined;
  pinned.value = undefined;
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || active.value === undefined) return;
  if (controls.value?.contains(document.activeElement)) {
    controls.value.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus();
  }
  dismiss();
}

function dismissOutside(event: Event) {
  if (!controls.value?.contains(event.target as Node)) dismiss();
}

onMounted(() => {
  document.addEventListener('pointerdown', dismissOutside);
  document.addEventListener('focusin', dismissOutside);
  document.addEventListener('keydown', onKeydown);
});

onUnmounted(() => {
  document.removeEventListener('pointerdown', dismissOutside);
  document.removeEventListener('focusin', dismissOutside);
  document.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <div class="projection">
    <section ref="controls" aria-label="Возможности SDK" @pointerleave="preview = undefined">
      <div class="selectors">
        <button
          v-for="(feature, index) in features"
          :key="feature"
          type="button"
          :aria-expanded="active === index"
          aria-controls="feature-info"
          @pointerenter="$event.pointerType === 'mouse' && (preview = index)"
          @click="toggle(index)"
        >
          {{ feature }}
        </button>
      </div>
      <svg class="rays" viewBox="0 0 500 100" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="light" x2="0" y2="1">
            <stop stop-color="currentColor" stop-opacity=".03" />
            <stop offset="1" stop-color="currentColor" stop-opacity=".23" />
          </linearGradient>
        </defs>
        <path d="M22 0H478L250 99Z" fill="url(#light)" />
        <path d="M76 0 250 99 410 0M230 0 250 99" stroke="currentColor" opacity=".55" fill="none" />
        <path d="M22 0 250 99 478 0M130 0 250 99 344 0" stroke="currentColor" stroke-dasharray="3 4" opacity=".35" fill="none" />
      </svg>
      <div v-show="active !== undefined" id="feature-info" class="detail" aria-live="polite">
        <template v-if="active === 0">
          Один <a :href="withBase('/reference/client')">ItdClient</a> для всех ресурсов и событий.
          Клиент сам <a :href="withBase('/authentication/')">продлевает сессию</a>.
        </template>
        <template v-else-if="active === 1">
          Редактор подсказывает <a :href="withBase('/api/')">типы параметров</a>,
          поля ответов и структуру событий.
        </template>
        <template v-else>
          <a :href="withBase('/plugins/')">Плагины</a> меняют обработку запросов,
          а <a :href="withBase('/features/')">модули</a> добавляют новые методы API.
        </template>
      </div>
    </section>
    <SdkStack />
  </div>
</template>

<style scoped>
.projection {
  --beam: #3b82f6;
  --stack-width: 100cqi;
  --tint: color-mix(in srgb, var(--beam) 8%, var(--vp-c-bg));
  width: 100%;
  max-width: 560px;
  margin-inline: auto;
  container-type: inline-size;
}

section {
  /* Центр проектора на верхней панели в координатах SVG. */
  --source-y: 48;
  --source: calc(var(--stack-width) * var(--source-y) / 560);
  position: relative;
  z-index: 1;
  padding-bottom: 86px;
}

.selectors {
  display: grid;
  grid-template-columns: 1fr 1fr 1.25fr;
  gap: 2cqi;
}

button {
  min-height: 44px;
  position: relative;
  border-bottom: 1px solid color-mix(in srgb, var(--beam) 55%, transparent);
  background: linear-gradient(var(--vp-c-bg), var(--tint));
  color: var(--vp-c-brand-1);
  font-size: clamp(13px, 3.5cqi, 15px);
  font-weight: 600;
  letter-spacing: -.02em;
}

button::after {
  content: '';
  position: absolute;
  inset: auto 35% -1px;
  height: 2px;
  background: var(--beam);
  box-shadow: 0 0 8px var(--beam);
}

button:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

button[aria-expanded='true'] {
  border-color: var(--beam);
  background: var(--vp-c-brand-soft);
  box-shadow: 0 4px 16px color-mix(in srgb, var(--beam) 18%, transparent);
}

.rays {
  position: absolute;
  top: 44px;
  width: 100%;
  height: calc(100% - 44px + var(--source));
  color: var(--beam);
  pointer-events: none;
}

section::after {
  content: '';
  position: absolute;
  top: calc(100% + var(--source));
  left: 50%;
  transform: translate(-50%, -50%);
  width: calc(var(--stack-width) * .07);
  height: calc(var(--stack-width) * .025);
  border-radius: 50%;
  border: 1px solid var(--beam);
  background: radial-gradient(white 10%, #60a5fa 45%, transparent 70%);
  box-shadow: 0 0 12px #3b82f680;
  pointer-events: none;
}

.detail {
  position: absolute;
  z-index: 1;
  inset: 54px 0 auto;
  margin: auto;
  width: min(100%, 360px);
  padding: 9px 14px;
  background: repeating-linear-gradient(transparent 0 3px, #3b82f60a 3px 4px), var(--tint);
  border: 1px solid color-mix(in srgb, var(--beam) 50%, transparent);
  border-radius: 3px;
  box-shadow: 0 8px 24px #2563eb12;
  text-align: center;
  font-size: 14px;
  line-height: 1.45;
}

.projection .detail a {
  text-decoration: underline;
  text-underline-offset: 3px;
  color: var(--vp-c-brand-1);
  font-weight: 500;
}

.projection .detail a:hover {
  color: var(--vp-c-brand-2);
}

.sdk-stack {
  max-width: var(--stack-width);
  margin: auto;
}

@media (max-width: 889px) {
  .projection {
    --stack-width: min(100cqi, clamp(160px, 100svh - 506px, 400px));
  }
}

@container (max-width: 360px) {
  .selectors {
    grid-template-columns: auto auto auto;
    gap: 4px;
  }

  .detail {
    padding-inline: 8px;
  }
}

@media (prefers-reduced-motion: no-preference) {
  .rays, section::after {
    animation: illuminate 500ms 350ms backwards;
  }

  @keyframes illuminate {
    from { opacity: 0; }
  }

  @media (hover: hover) {
    .rays, section::after {
      transition: height 450ms cubic-bezier(.22, 1, .36, 1), top 450ms cubic-bezier(.22, 1, .36, 1);
    }

    .projection:has(.sdk-stack:hover) section {
      --source-y: 120;
    }
  }

  .detail {
    transform-origin: bottom;
    animation: project 220ms ease-out;
  }

  @keyframes project {
    from { opacity: 0; transform: translateY(10px) scale(.94); }
  }
}
</style>
