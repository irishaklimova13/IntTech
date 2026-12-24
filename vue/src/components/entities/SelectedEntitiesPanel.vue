<template>
  <aside
    class="selection-card"
    aria-label="Выбранные объекты"
    @mousedown.stop
    @mouseup.stop
    @wheel.stop
  >
    <div v-if="!entities.length" class="empty-selection">
      <strong>Ничего не выбрано</strong>
      <span>ЛКМ — выбрать юнита или здание</span>
    </div>

    <div v-else-if="singleEntity" class="single-card">
      <div class="card-header">
        <div class="entity-heading">
          <span
            class="owner-dot"
            :style="{ background: singleEntity.color }"
          ></span>
          <strong>{{ entityName(singleEntity) }}</strong>
        </div>

        <button
          v-if="singleEntity.kind === 'unit'"
          class="btn-destruct"
          type="button"
          :disabled="ordersBlocked"
          title="Самоуничтожение"
          @click="emit('self-destruct', singleEntity.id)"
        >
          ✕
        </button>
      </div>

      <div class="hp-track" :title="`${singleEntity.health} / ${singleEntity.maxHealth} HP`">
        <div
          class="hp-fill"
          :style="hpBarStyle(singleEntity)"
        ></div>
      </div>

      <div class="stat-line">
        <span>HP: {{ Math.ceil(singleEntity.health) }}/{{ singleEntity.maxHealth }}</span>
        <span v-if="singleEntity.kind === 'unit'" class="unit-status">
          {{ unitStatus(singleEntity) }}
        </span>
        <span v-else>
          Размер: {{ singleEntity.sizeTiles }}×{{ singleEntity.sizeTiles }}
        </span>
      </div>

      <div
        v-if="isWorker(singleEntity)"
        class="stat-detail"
      >
        Груз:
        {{
          singleEntity.worker.cargo.resourceType
            ? RESOURCE_NAMES[singleEntity.worker.cargo.resourceType]
            : 'Пусто'
        }}
        {{ singleEntity.worker.cargo.amount }}/{{ WORKER_CARGO_CAPACITY }}
      </div>

      <div
        v-else-if="singleEntity.kind === 'unit'"
        class="stat-detail"
      >
        {{ combatTypeLabel(singleEntity) }} ·
        Сила: {{ singleEntity.strength }} · Дальн.: {{ singleEntity.attackRange }} ·
        Атака/с: {{ singleEntity.attackSpeed }} · Скор.: {{ singleEntity.movementSpeed }}
      </div>

      <div v-else class="stat-detail">
        Юниты здания: {{ producerCount }}/{{ producerLimit }}
      </div>
    </div>

    <div v-else class="multi-card">
      <div class="multi-header">Выбрано: {{ entities.length }}</div>
      <div class="multi-list">
        <div
          v-for="entity in entities"
          :key="entity.id"
          class="multi-item"
        >
          <div class="multi-row">
            <span class="owner-dot" :style="{ background: entity.color }"></span>
            <span class="multi-name">{{ entityName(entity) }}</span>
            <button
              v-if="entity.kind === 'unit'"
              class="btn-destruct mini"
              type="button"
              :disabled="ordersBlocked"
              title="Самоуничтожение"
              @click="emit('self-destruct', entity.id)"
            >
              ✕
            </button>
          </div>
          <div class="hp-track thin">
            <div class="hp-fill" :style="hpBarStyle(entity)"></div>
          </div>
        </div>
      </div>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { CSSProperties } from 'vue';
import {
  isWorker,
  type Entity,
  type Unit,
} from '../../game/entities/entities';
import {
  COMBAT_TYPE_LABELS,
  getCombatType,
  WEAPONS,
} from '../../game/combat/weapons';
import { WORKER_CARGO_CAPACITY } from '../../game/entities/unitTypes';
import { RESOURCE_NAMES } from '../../game/resources/resources';

const props = defineProps<{
  entities: Entity[];
  unitStatus: (unit: Unit) => string;
  ordersBlocked?: boolean;
  producerCount?: number;
  producerLimit?: number;
}>();

const emit = defineEmits<{
  'self-destruct': [entityId: string];
}>();

const singleEntity = computed(() =>
  props.entities.length === 1 ? props.entities[0] : null,
);

const combatTypeLabel = (unit: Unit): string =>
  COMBAT_TYPE_LABELS[getCombatType(unit.weapon)];

const entityName = (entity: Entity): string => {
  if (isWorker(entity)) return 'Рабочий';
  if (entity.kind === 'unit') return WEAPONS[entity.weapon ?? 'spear'].name;
  return entity.spawnType === 'water' ? 'Причал' : entity.name;
};

const hpBarStyle = (entity: Entity): CSSProperties => {
  const ratio = Math.max(0, Math.min(1, entity.health / Math.max(1, entity.maxHealth)));
  const background = ratio > 0.5 ? '#4ade80' : ratio > 0.25 ? '#facc15' : '#f87171';
  return {
    width: `${ratio * 100}%`,
    background,
  };
};
</script>

<style scoped>
.selection-card {
  width: 268px;
  min-width: 230px;
  height: 100%;
  padding: 10px 12px;
  border: 1px solid #334155;
  border-radius: 8px;
  background: #1e2d40;
  color: #f8fafc;
  font-size: 12px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  overflow: hidden;
}

.empty-selection {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: #94a3b8;
}

.empty-selection strong {
  color: #cbd5e1;
}

.single-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.entity-heading {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
}

.owner-dot {
  display: inline-block;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  flex-shrink: 0;
}

.hp-track {
  width: 100%;
  height: 7px;
  border-radius: 4px;
  background: #0f172a;
  overflow: hidden;
}

.hp-track.thin {
  height: 4px;
}

.hp-fill {
  height: 100%;
  transition: width 0.12s ease;
}

.stat-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: #cbd5e1;
  font-size: 11px;
}

.unit-status {
  color: #86efac;
  white-space: nowrap;
}

.stat-detail {
  color: #94a3b8;
  font-size: 11px;
  line-height: 1.35;
}

.btn-destruct {
  padding: 2px 6px;
  border: 1px solid #f87171;
  border-radius: 4px;
  background: #7f1d1d;
  color: #fee2e2;
  font-size: 11px;
  line-height: 1.2;
  cursor: pointer;
}

.btn-destruct:disabled {
  cursor: not-allowed;
  opacity: 0.4;
}

.btn-destruct.mini {
  padding: 0 4px;
  font-size: 10px;
}

.multi-card {
  display: flex;
  flex-direction: column;
  gap: 5px;
  height: 100%;
}

.multi-header {
  color: #cbd5e1;
  font-size: 11px;
  font-weight: 600;
}

.multi-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
  overflow-y: auto;
  padding-right: 2px;
}

.multi-item {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 4px 6px;
  border-radius: 5px;
  background: #162231;
}

.multi-row {
  display: flex;
  align-items: center;
  gap: 4px;
}

.multi-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
}
</style>
