<template>
  <div class="unit-shadow" :class="{ water: movementType === 'water' }"></div>
  <div v-if="isSelected" class="unit-ring" :class="{ holding: holding }"></div>
  <div
    class="unit-sprite"
    :class="spriteClasses"
    :data-direction="compass"
    :style="{ color }"
  >
    <svg v-if="movementType === 'water'" viewBox="0 0 48 56" aria-hidden="true">
      <g v-if="moving" class="wake" fill="none" stroke="#b9e3d9" stroke-width="1" opacity=".55">
        <ellipse cx="24" cy="43" rx="18" ry="7" />
      </g>
      <g :transform="`translate(0 ${moving ? Math.sin(phase) : 0})`">
        <polygon
          v-for="face in prism.faces"
          :key="face.kind"
          :points="face.points"
          :fill="boatFaceFill(face.kind)"
          stroke="#2c241d"
          stroke-width="1"
        />
        <polygon :points="prism.topPoints" fill="#bd9b67" stroke="#473728" stroke-width="1" />
        <line
          :x1="prism.topCenterX"
          :y1="prism.topCenterY"
          :x2="prism.topCenterX"
          :y2="prism.topCenterY - 22"
          stroke="#64523a"
          stroke-width="2"
        />
        <polygon
          :points="sailPoints"
          fill="#e8e1c9"
          stroke="#b8b19b"
          stroke-width=".8"
        />
        <circle :cx="prism.frontX" :cy="prism.frontY" r="2.6" fill="#fef3c7" stroke="#451a03" />
        <g class="weapon ranged">
          <line
            :x1="prism.frontX"
            :y1="prism.frontY - 2"
            :x2="weaponTip.x"
            :y2="weaponTip.y"
            stroke="#cbd5e1"
            stroke-width="1.8"
            stroke-linecap="round"
          />
        </g>
      </g>
    </svg>

    <svg v-else viewBox="0 0 48 56" aria-hidden="true">
      <g :transform="`translate(0 ${bob})`" class="upper-body">
        <g class="legs">
          <line
            :x1="21"
            :y1="38"
            :x2="21 + step * 0.7"
            :y2="46 + liftA"
            stroke="#334155"
            stroke-width="3.2"
            stroke-linecap="round"
          />
          <line
            :x1="27"
            :y1="38"
            :x2="27 - step * 0.7"
            :y2="46 + liftB"
            stroke="#475569"
            stroke-width="3.2"
            stroke-linecap="round"
          />
        </g>

        <g class="volumetric-body">
          <g v-for="face in prism.faces" :key="face.kind">
            <polygon
              :points="face.points"
              :fill="faceFill(face.kind)"
              stroke="#1e293b"
              stroke-width="1"
            />
            <g v-if="face.kind === 'front'">
              <circle :cx="face.centerX - 2.2" :cy="face.centerY - 2.5" r="1.2" fill="#0f172a" />
              <circle :cx="face.centerX + 2.2" :cy="face.centerY - 2.5" r="1.2" fill="#0f172a" />
              <rect
                :x="face.centerX - 3"
                :y="face.centerY + 1.2"
                width="6"
                height="2.4"
                rx="1"
                fill="#fde68a"
              />
            </g>
            <g v-else-if="face.kind === 'back'">
              <rect
                :x="face.centerX - 3.5"
                :y="face.centerY - 3.5"
                width="7"
                height="7"
                rx="1.2"
                :fill="ranged ? '#7c2d12' : '#334155'"
                stroke="#0f172a"
                stroke-width=".7"
              />
              <line
                :x1="face.centerX - 3"
                :y1="face.centerY - 3"
                :x2="face.centerX + 3"
                :y2="face.centerY + 3"
                stroke="#cbd5e1"
                stroke-width=".9"
              />
            </g>
            <g v-else-if="face.kind === 'left'">
              <polygon
                :points="sideBadge(face.centerX, face.centerY)"
                fill="#cbd5e1"
                stroke="#334155"
                stroke-width=".8"
              />
            </g>
            <g v-else-if="face.kind === 'right'">
              <line
                :x1="face.centerX - 2.5"
                :y1="face.centerY - 2.5"
                :x2="face.centerX + 2.5"
                :y2="face.centerY + 2.5"
                stroke="#f59e0b"
                stroke-width="2"
                stroke-linecap="round"
              />
            </g>
          </g>

          <polygon
            :points="prism.topPoints"
            :fill="ranged ? '#92400e' : '#94a3b8'"
            stroke="#1e293b"
            stroke-width="1"
          />
          <polygon
            :points="topArrowPoints"
            fill="#f8fafc"
            stroke="#0f172a"
            stroke-width=".7"
          />
        </g>

        <g class="head">
          <circle
            :cx="prism.topCenterX"
            :cy="prism.topCenterY - 5"
            r="5.2"
            fill="#e3ba92"
            stroke="#475569"
            stroke-width=".7"
          />
          <path
            :d="helmetPath"
            :fill="ranged ? color : '#8fa4ad'"
            stroke="#334155"
            stroke-width=".8"
          />
          <circle
            v-if="showsFrontFace"
            :cx="visorPoint.x"
            :cy="visorPoint.y"
            r="1.3"
            fill="#0f172a"
          />
        </g>

        <g v-if="weapon" class="weapon" :class="{ ranged }">
          <line
            :x1="weaponBase.x"
            :y1="weaponBase.y"
            :x2="weaponTip.x"
            :y2="weaponTip.y"
            :stroke="ranged ? '#b18853' : '#d2dcda'"
            :stroke-width="weapon === 'axe' || weapon === 'mace' ? 2.6 : 1.9"
            stroke-linecap="round"
          />
          <circle
            v-if="weapon === 'mace' || weapon === 'axe'"
            :cx="weaponTip.x"
            :cy="weaponTip.y"
            r="2.4"
            fill="#cbd5e1"
            stroke="#334155"
            stroke-width=".7"
          />
        </g>

        <g v-if="healing" class="drinking-hand">
          <rect x="29" y="10" width="6" height="9" rx="2" fill="#438f68" stroke="#c6e7b5" />
          <path d="M32 12 V17 M30 14 H34" stroke="white" />
        </g>
      </g>
    </svg>
  </div>
  <span v-if="holding" class="hold-mark" title="Удерживает позицию">◆</span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import {
  directionName,
  normalizeDirection,
  projectUnitPrism,
  type PrismFaceKind,
  type UnitPose,
} from '../../game/presentation/unitPresentation';
import { rangedWeapon, type WeaponType } from '../../game/combat/weapons';

const props = defineProps<{
  color: string;
  isMoving: boolean;
  isSelected: boolean;
  movementType?: 'land' | 'water';
  weapon?: WeaponType;
  pose?: UnitPose;
  healthRatio?: number;
  holding?: boolean;
  ultimate?: boolean;
  healing?: boolean;
  facingLeft?: boolean;
  facingDirection?: number;
  hit?: boolean;
  rest?: boolean;
  strike?: boolean;
}>();

const moving = computed(() => Boolean(props.pose?.moving) && !props.healing);
const phase = computed(() => props.pose?.phase ?? 0);
const step = computed(() => (moving.value ? Math.sin(phase.value) * 2.4 : 0));
const liftA = computed(() => (moving.value ? -Math.max(0, Math.cos(phase.value)) * 1.8 : 0));
const liftB = computed(() => (moving.value ? -Math.max(0, -Math.cos(phase.value)) * 1.8 : 0));
const bob = computed(() => (moving.value ? -Math.abs(Math.sin(phase.value)) * 1.1 : 0));
const ranged = computed(() => rangedWeapon(props.weapon));

const direction = computed(() => {
  if (!moving.value && props.facingDirection !== undefined) {
    return normalizeDirection(props.facingDirection);
  }
  return normalizeDirection(props.pose?.direction ?? 1);
});

const compass = computed(() => directionName(direction.value));
const prism = computed(() => projectUnitPrism(direction.value, props.movementType === 'water'));
const yaw = computed(() => (direction.value * Math.PI) / 4);
const showsFrontFace = computed(() => Math.sin(yaw.value) >= -0.05);

const spriteClasses = computed(() => ({
  'is-hit': props.hit,
  'is-striking': props.strike,
  'is-ultimate': props.ultimate,
  'is-healing': props.healing,
  'is-idle': !moving.value && !props.strike && !props.healing,
  water: props.movementType === 'water',
}));

const faceFill = (kind: PrismFaceKind): string => {
  if (kind === 'front') return props.color;
  if (kind === 'back') return '#1e293b';
  if (kind === 'left') return '#475569';
  return '#64748b';
};

const boatFaceFill = (kind: PrismFaceKind): string => {
  if (kind === 'front') return props.color;
  if (kind === 'back') return '#452c1e';
  if (kind === 'left') return '#654b32';
  return '#7c5d3f';
};

const sideBadge = (cx: number, cy: number): string =>
  `${cx},${cy - 3} ${cx + 2.8},${cy} ${cx},${cy + 3.2} ${cx - 2.8},${cy}`;

const topArrowPoints = computed(() => {
  const cx = prism.value.topCenterX;
  const cy = prism.value.topCenterY;
  const dx = Math.cos(yaw.value);
  const dy = Math.sin(yaw.value) * 0.5;
  const tipX = cx + dx * 5.2;
  const tipY = cy + dy * 5.2;
  const leftX = cx - dx * 2.2 - dy * 3.2;
  const leftY = cy - dy * 2.2 + dx * 1.6;
  const rightX = cx - dx * 2.2 + dy * 3.2;
  const rightY = cy - dy * 2.2 - dx * 1.6;
  return `${tipX.toFixed(1)},${tipY.toFixed(1)} ` +
    `${leftX.toFixed(1)},${leftY.toFixed(1)} ` +
    `${rightX.toFixed(1)},${rightY.toFixed(1)}`;
});

const helmetPath = computed(() => {
  const cx = prism.value.topCenterX;
  const cy = prism.value.topCenterY - 5;
  return `M${cx - 5.5} ${cy} Q${cx} ${cy - 7.5} ${cx + 5.5} ${cy} Z`;
});

const visorPoint = computed(() => ({
  x: prism.value.topCenterX + Math.cos(yaw.value) * 2.6,
  y: prism.value.topCenterY - 4.2 + Math.sin(yaw.value) * 1.3,
}));

const weaponBase = computed(() => ({
  x: prism.value.rightX,
  y: prism.value.rightY,
}));

const weaponTip = computed(() => {
  const reach = props.movementType === 'water' ? 12 : ranged.value ? 10 : 12;
  const origin = props.movementType === 'water'
    ? { x: prism.value.frontX, y: prism.value.frontY - 2 }
    : weaponBase.value;
  return {
    x: origin.x + Math.cos(yaw.value) * reach,
    y: origin.y + Math.sin(yaw.value) * reach * 0.5 - 3,
  };
});

const sailPoints = computed(() => {
  const cx = prism.value.topCenterX;
  const cy = prism.value.topCenterY;
  const dirX = Math.cos(yaw.value) * 11;
  const dirY = Math.sin(yaw.value) * 4;
  return `${cx},${cy - 21} ${(cx + dirX).toFixed(1)},${(cy - 6 + dirY).toFixed(1)} ${cx},${cy - 5}`;
});
</script>

<style scoped>
.unit-shadow {
  position: absolute;
  left: -15px;
  top: -6px;
  width: 30px;
  height: 12px;
  border-radius: 50%;
  background: #081b18;
  opacity: 0.3;
  pointer-events: none;
}

.unit-shadow.water {
  width: 37px;
  left: -18px;
  background: #83c6cb;
  opacity: 0.2;
}

.unit-sprite {
  position: absolute;
  left: -19px;
  top: -43px;
  width: 38px;
  height: 45px;
  pointer-events: none;
}

.unit-sprite svg {
  width: 100%;
  height: 100%;
  overflow: visible;
}

.unit-ring {
  position: absolute;
  left: -20px;
  top: -8px;
  width: 40px;
  height: 17px;
  border: 1.5px solid #b6e3a4;
  border-radius: 50%;
  box-shadow: 0 0 0 2px #203a2c80;
}

.unit-ring.holding {
  border-style: dashed;
}

.hold-mark {
  position: absolute;
  left: -3px;
  top: 5px;
  color: #e6d8a4;
  font-size: 9px;
  pointer-events: none;
}

.weapon {
  transform-origin: 24px 30px;
}

.is-striking .weapon:not(.ranged) {
  animation: thrust 0.4s ease-out;
}

.is-striking .weapon.ranged {
  animation: recoil 0.25s ease-out;
}

.is-ultimate .weapon:not(.ranged) {
  animation: finisher 0.3s ease-out;
}

.is-ultimate .weapon {
  filter: drop-shadow(0 0 1px #e6bf67);
}

.is-hit .head {
  animation: hit 0.3s ease-out;
}

.drinking-hand {
  transform-origin: 32px 27px;
  animation: sip 0.7s ease-in-out infinite alternate;
}

.is-idle .upper-body {
  animation: breathe 3s ease-in-out infinite;
  transform-origin: 24px 36px;
}

@keyframes breathe {
  50% { transform: translateY(-0.5px); }
}

@keyframes thrust {
  35% { transform: scale(1.12) translateY(1px); }
  55% { transform: scale(1.22) translateY(-2px); }
}

@keyframes recoil {
  40% { transform: translateY(-2px); }
}

@keyframes finisher {
  30% { transform: scale(1.05); }
  65% { transform: scale(1.3) translateY(-3px); }
}

@keyframes hit {
  30% { transform: translateX(-1.5px); }
}

@keyframes sip {
  to { transform: rotate(-7deg); }
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation: none !important;
  }
}
</style>
