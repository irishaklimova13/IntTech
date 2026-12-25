<template>
  <div class="house__building-footprint" :style="footprintStyle"></div>
  <div class="house__building-shadow" :style="shadowStyle"></div>
  <div
    class="house__building-ring"
    v-if="isSelected"
    :style="ringStyle"
  ></div>

  <div
    class="house"
    :class="{ 'house--hit': hit }"
    :style="houseStyle"
  >
    <div class="house__base"></div>
    <div class="house__wall-left">
      <div class="house__wall-door"></div>
      <div class="house__wall-window"></div>
    </div>
    <div class="house__wall-right">
      <div class="house__wall-window"></div>
    </div>
    <svg
      class="house__roof"
      viewBox="0 0 72 46"
      aria-hidden="true"
    >
      <polygon class="house__roof-face-left" points="3,28 36,1 36,45 -1,28" />
      <polygon class="house__roof-face-right" points="36,1 69,28 65,28 36,45" />
      <path class="house__roof-ridge" d="M36 1 V45" />
      <path class="house__roof-eave" d="M-1 28 L36 45 L65 28" />
    </svg>
    <span
      v-if="smoke"
      class="house__heart-smoke"
      aria-hidden="true"
    >♥</span>
    <div class="house__chimney">
      <div class="house__chimney-top"></div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{
  isSelected: boolean;
  smoke?: boolean;
  hit?: boolean;
  sizeTiles: number;
  color: string;
}>();

const buildingScale = computed(() => 1 + (props.sizeTiles - 1) * 0.45);

const houseStyle = computed(() => ({
  transform: `scale(${buildingScale.value})`,
  transformOrigin: 'bottom center',
  '--building-color': props.color,
}));

const footprintStyle = computed(() => ({
  width: `${64 * props.sizeTiles}px`,
  height: `${32 * props.sizeTiles}px`,
  left: `${-32 * props.sizeTiles}px`,
  bottom: `${-16 * props.sizeTiles}px`,
  backgroundColor: 'rgba(0, 0, 0, 0.16)',
}));

const shadowStyle = computed(() => ({
  width: `${64 * buildingScale.value + 10}px`,
  height: `${32 * buildingScale.value + 8}px`,
  left: `${-32 * buildingScale.value + 12}px`,
  bottom: '-10px',
}));

const ringStyle = computed(() => {
  const width = 64 * buildingScale.value;
  const height = 17 * buildingScale.value;
  return {
    width: `${width}px`,
    height: `${height}px`,
    left: `${-width / 2}px`,
    top: `${-height / 2}px`,
  };
});
</script>

<style lang="scss" scoped>
.house {
  position: absolute;
  width: 64px;
  height: 64px;
  bottom: -8px;
  left: -32px;

  &__building-footprint,
  &__building-shadow {
    position: absolute;
    transform: rotate(26.565deg) skewX(-36.87deg) scaleY(0.707);
    transform-origin: center;
  }

  &__building-footprint {
    opacity: 0.28;
    filter: blur(1px);
  }

  &__building-shadow {
    background: rgb(0 0 0 / 22%);
    border-radius: 48%;
    filter: blur(5px);
    pointer-events: none;
  }

  &__building-ring {
    position: absolute;
    border: 1.5px solid var(--map-selection-ring);
    border-radius: 50%;
    box-shadow: 0 0 0 2px rgb(32 58 44 / 50%);
    box-sizing: border-box;
    pointer-events: none;
  }

  &__base {
    position: absolute;
    width: 64px;
    height: 32px;
    bottom: 8px;
    left: 0;
    background: #52525b;
    clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%);
    box-shadow: inset 0 0 0 1px #71717a;
  }

  &__wall-left,
  &__wall-right {
    position: absolute;
    width: 34px;
    height: 26px;
    bottom: 0;
    box-sizing: border-box;
    background: var(--building-color, #eab308);
  }

  &__wall-left {
    left: -1px;
    border-left: 1px solid #a16207;
    border-bottom: 1px solid #a16207;
    transform-origin: bottom left;
    transform: skewY(26.56deg);
  }

  &__wall-right {
    right: -1px;
    filter: brightness(0.8);
    border-right: 1px solid #854d0e;
    border-bottom: 1px solid #854d0e;
    transform-origin: bottom right;
    transform: skewY(-26.56deg);
  }

  &__wall-door {
    position: absolute;
    bottom: 0;
    left: 13px;
    width: 8px;
    height: 15px;
    background: #451a03;
    border-radius: 4px 4px 0 0;
    border: 1px solid #270f01;
  }

  &__wall-window {
    position: absolute;
    top: 6px;
    left: 5px;
    width: 6px;
    height: 6px;
    background: #fef08a;
    border: 1px solid #451a03;
    box-shadow: 0 0 8px #fef08a;
  }

  &__wall-right .house__wall-window {
    left: auto;
    right: 9px;
  }

  &__roof {
    position: absolute;
    left: -3px;
    top: 11px;
    width: 72px;
    height: 46px;
    overflow: visible;
    z-index: 2;
    pointer-events: none;
  }

  &__roof-face-left,
  &__roof-face-right {
    fill: var(--building-color, #eab308);
    stroke: rgb(35 35 35 / 35%);
    stroke-width: 1;
    stroke-linejoin: round;
  }

  &__roof-face-right {
    filter: brightness(0.78);
  }

  &__roof-ridge,
  &__roof-eave {
    fill: none;
    stroke: #7f1d1d;
    stroke-width: 1.2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  &__chimney {
    position: absolute;
    width: 8px;
    height: 16px;
    left: 11px;
    top: 20px;
    box-sizing: border-box;
    background: linear-gradient(90deg, #85858b 0 45%, #62626a 46% 100%);
    border: 1px solid #414149;
    border-bottom: 0;
    z-index: 3;
  }

  &__chimney-top {
    position: absolute;
    top: -4px;
    left: -3px;
    width: 12px;
    height: 5px;
    box-sizing: border-box;
    background: #a1a1aa;
    border: 1px solid #414149;
    border-radius: 1px;
    transform: skewX(-26.56deg);
    box-shadow: 0 1px 1px rgb(0 0 0 / 25%);
  }

  &__heart-smoke {
    @media (prefers-reduced-motion: reduce) {
      animation: none;
    }

    position: absolute;
    left: 12px;
    bottom: 53px;
    z-index: 5;
    color: #fda4af;
    font-size: 18px;
    pointer-events: none;
    animation: heart-smoke 1.5s ease-out forwards;
  }

  &.house--hit {
    animation: building-hit 0.35s ease-out;
    @media (prefers-reduced-motion: reduce) {
      animation: none;
    }
  }
}

@keyframes heart-smoke {
  0% {
    opacity: 0;
    transform: scale(.4);
  }

  20% {
    opacity: .85;
  }

  100% {
    opacity: 0;
    transform: translate(10px,-38px) scale(1.3);
  }
}

@keyframes building-hit {
  25% {
    filter: brightness(1.4);
  }
}

</style>
