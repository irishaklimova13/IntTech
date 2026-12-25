<template>
  <div class="unit-sprite__shadow" :class="{ 'unit-sprite__shadow--water': water }"></div>
  <div
    v-if="isSelected"
    class="unit-sprite__ring"
    :class="{ 'unit-sprite__ring--holding': holding }"
  ></div>
  <div
    class="unit-sprite"
    :class="spriteClasses"
    :data-direction="compass"
    :style="spriteStyle"
  >
    <div class="unit-sprite__figure">
      <div class="unit-sprite__body">
        <span class="unit-sprite__face unit-sprite__face--front"></span>
        <span class="unit-sprite__face unit-sprite__face--back"></span>
        <span class="unit-sprite__face unit-sprite__face--left"></span>
        <span class="unit-sprite__face unit-sprite__face--right"></span>
        <span class="unit-sprite__face unit-sprite__face--top"></span>
      </div>
      <span v-if="water" class="unit-sprite__sail"></span>
      <template v-else>
        <span class="unit-sprite__head"></span>
        <span class="unit-sprite__leg unit-sprite__leg--left"></span>
        <span class="unit-sprite__leg unit-sprite__leg--right"></span>
      </template>
      <span class="unit-sprite__weapon" :class="weaponClass"></span>
      <span v-if="healing" class="unit-sprite__medicine">+</span>
    </div>
  </div>
  <span
    v-if="holding"
    class="unit-sprite__hold"
    title="Удерживает позицию"
  >◆</span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import {
  directionName,
  normalizeDirection,
  type UnitPose,
} from '../../game/presentation/unitPresentation';
import { rangedWeapon, type WeaponType } from '../../game/combat/weapons';

const props = defineProps<{
  color: string;
  isSelected: boolean;
  movementType?: 'land' | 'water';
  weapon?: WeaponType;
  pose?: UnitPose;
  holding?: boolean;
  ultimate?: boolean;
  healing?: boolean;
  facingDirection?: number;
  hit?: boolean;
  strike?: boolean;
}>();

const water = computed(() => props.movementType === 'water');
const moving = computed(() => Boolean(props.pose?.moving) && !props.healing);
const direction = computed(() => normalizeDirection(
  !moving.value && props.facingDirection !== undefined
    ? props.facingDirection
    : props.pose?.direction ?? 1,
));
const compass = computed(() => directionName(direction.value));
const spriteStyle = computed(() => ({
  '--unit-color': props.color,
  '--unit-turn': `${90 - direction.value * 45}deg`,
  '--unit-step': `${moving.value ? Math.sin(props.pose?.phase ?? 0) * 2 : 0}px`,
}));
const spriteClasses = computed(() => ({
  'unit-sprite--water': water.value,
  'unit-sprite--hit': props.hit,
  'unit-sprite--striking': props.strike,
  'unit-sprite--ultimate': props.ultimate,
}));
const weaponClass = computed(() => !props.weapon
  ? 'unit-sprite__weapon--worker'
  : rangedWeapon(props.weapon) ? 'unit-sprite__weapon--ranged' : '');
</script>

<style lang="scss" scoped>
.unit-sprite {
  position: absolute;
  left: -19px;
  top: -43px;
  width: 38px;
  height: 45px;
  pointer-events: none;

  &__shadow {
    position: absolute;
    left: -15px;
    top: -6px;
    width: 30px;
    height: 12px;
    border-radius: 50%;
    background: #081b18;
    opacity: 0.3;
    pointer-events: none;

    &--water {
      width: 37px;
      left: -18px;
      background: #83c6cb;
      opacity: 0.2;
    }
  }

  &__ring {
    position: absolute;
    left: -20px;
    top: -8px;
    width: 40px;
    height: 17px;
    border: 1.5px solid var(--map-selection-ring);
    border-radius: 50%;
    pointer-events: none;

    &--holding {
      border-style: dashed;
    }
  }

  &__figure {
    position: absolute;
    left: 50%;
    bottom: 8px;
    width: 24px;
    height: 30px;
    transform: translateX(-50%);
  }

  // Five visible faces of a simple CSS cuboid; a turn is one of eight 45° steps.
  &__body {
    position: absolute;
    left: 6px;
    top: 10px;
    width: 12px;
    height: 15px;
    transform-style: preserve-3d;
    transform: rotateX(-25deg) rotateY(var(--unit-turn));
  }

  &__face {
    position: absolute;
    inset: 0;
    box-sizing: border-box;
    border: 1px solid #334155;
    backface-visibility: hidden;

    &--front {
      background: var(--unit-color);
      transform: translateZ(6px);
    }

    &--back {
      background: #334155;
      transform: rotateY(180deg) translateZ(6px);
    }

    &--left {
      background: #475569;
      transform: rotateY(-90deg) translateZ(6px);
    }

    &--right {
      background: #64748b;
      transform: rotateY(90deg) translateZ(6px);
    }

    &--top {
      height: 12px;
      background: #94a3b8;
      transform: rotateX(90deg) translateZ(6px);
    }
  }

  &__head {
    position: absolute;
    left: 8px;
    top: 1px;
    width: 9px;
    height: 10px;
    border: 1px solid #334155;
    border-top: 4px solid #94a3b8;
    border-radius: 50%;
    background: #e3ba92;
  }

  &__leg {
    position: absolute;
    bottom: 0;
    width: 4px;
    height: 8px;
    border-radius: 2px;
    background: #334155;

    &--left {
      left: 7px;
      transform: translateY(var(--unit-step));
    }

    &--right {
      right: 7px;
      transform: translateY(calc(-1 * var(--unit-step)));
    }
  }

  &__weapon {
    position: absolute;
    right: 1px;
    top: 10px;
    width: 3px;
    height: 17px;
    background: #cbd5e1;
    border: 1px solid #475569;
    border-radius: 2px;
    transform: rotate(35deg);

    &--ranged {
      width: 7px;
      border-radius: 50%;
      border: 2px solid #b18853;
      background: transparent;
    }

    &--worker {
      background: #b18853;
      border-top: 5px solid #94a3b8;
    }
  }

  &__medicine {
    position: absolute;
    right: 0;
    top: 0;
    padding: 0 2px;
    border-radius: 2px;
    background: #438f68;
    color: white;
  }

  &__sail {
    position: absolute;
    top: 1px;
    left: 12px;
    width: 12px;
    height: 16px;
    border-left: 2px solid #64523a;
    background: #e8e1c9;
    clip-path: polygon(0 0, 100% 100%, 0 100%);
  }

  &__hold {
    position: absolute;
    left: -3px;
    top: 5px;
    color: #e6d8a4;
    font-size: 9px;
    pointer-events: none;
  }

  &--water &__body {
    top: 17px;
    height: 9px;
    transform: rotateX(-35deg) rotateY(var(--unit-turn)) scaleX(1.6);
  }

  &--water &__face--top {
    background: #bd9b67;
  }

  &--hit &__figure {
    animation: unit-hit 0.3s ease-out;
  }

  &--striking &__weapon {
    animation: unit-strike 0.4s ease-out;
  }

  &--ultimate &__weapon {
    filter: drop-shadow(0 0 2px #e6bf67);
  }

  @media (prefers-reduced-motion: reduce) {
    &__figure,
    &__weapon {
      animation: none;
    }
  }
}

@keyframes unit-hit {
  30% {
    opacity: 0.5;
  }
}

@keyframes unit-strike {
  50% {
    transform: rotate(75deg);
  }
}
</style>
