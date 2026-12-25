<template>
  <aside
    class="selection-card"
    aria-label="Выбранные объекты"
    @mousedown.stop
    @mouseup.stop
    @wheel.stop
  >
    <div v-if="!entities.length" class="selection-card__empty-selection">
      <strong>Ничего не выбрано</strong>
      <span>ЛКМ — выбрать юнита или здание</span>
    </div>

    <div v-else-if="singleEntity" class="selection-card__single-card">
      <div class="selection-card__card-header">
        <div class="selection-card__entity-heading">
          <span
            class="ui-owner-dot"
            :style="{ background: singleEntity.color }"
          ></span>
          <strong>{{ entityName(singleEntity) }}</strong>
        </div>

        <button
          v-if="singleEntity.factionId === playerFactionId"
          class="selection-card__btn-destruct"
          type="button"
          :disabled="ordersBlocked"
          title="Самоуничтожение"
          @click="emit('self-destruct', singleEntity.id)"
        >
          ✕
        </button>
      </div>

      <div class="selection-card__hp-track" :title="`${singleEntity.health} / ${singleEntity.maxHealth} HP`">
        <div
          class="selection-card__hp-fill"
          :style="hpBarStyle(singleEntity)"
        ></div>
      </div>

      <div class="selection-card__stat-line">
        <span>HP: {{ Math.ceil(singleEntity.health) }}/{{ singleEntity.maxHealth }}</span>
        <span v-if="singleEntity.kind === 'unit'" class="selection-card__unit-status">
          {{ unitStatus(singleEntity) }}
        </span>
        <span v-else>
          Размер: {{ singleEntity.sizeTiles }}×{{ singleEntity.sizeTiles }}
        </span>
      </div>

      <div
        v-if="isWorker(singleEntity)"
        class="selection-card__stat-detail"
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
        class="selection-card__stat-detail"
      >
        {{ combatTypeLabel(singleEntity) }} ·
        Сила: {{ singleEntity.strength }} · Дальн.: {{ singleEntity.attackRange }} ·
        Атака/с: {{ singleEntity.attackSpeed }} · Скор.: {{ singleEntity.movementSpeed }}
      </div>

      <div v-else class="selection-card__stat-detail">
        Юниты здания: {{ producerCount }}/{{ producerLimit }}
      </div>
    </div>

    <div v-else class="selection-card__multi-card">
      <div class="selection-card__multi-header">Выбрано: {{ entities.length }}</div>
      <div class="selection-card__multi-list">
        <div
          v-for="entity in entities"
          :key="entity.id"
          class="selection-card__multi-item"
        >
          <div class="selection-card__multi-row">
            <span class="ui-owner-dot" :style="{ background: entity.color }"></span>
            <span class="selection-card__multi-name">{{ entityName(entity) }}</span>
            <button
              v-if="entity.factionId === playerFactionId"
              class="selection-card__btn-destruct selection-card__btn-destruct--mini"
              type="button"
              :disabled="ordersBlocked"
              title="Самоуничтожение"
              @click="emit('self-destruct', entity.id)"
            >
              ✕
            </button>
          </div>
          <div class="selection-card__hp-track selection-card__hp-track--thin">
            <div class="selection-card__hp-fill" :style="hpBarStyle(entity)"></div>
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
  playerFactionId: number;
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

<style lang="scss" scoped>
.selection-card {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  max-height: 100px;
  padding: 6px 8px;

  @media (min-width: 768px) {
    width: 268px;
    min-width: 230px;
    height: 100%;
    max-height: none;
    padding: 10px 12px;
  }
  border: 1px solid var(--ui-border-subtle);
  border-radius: 8px;
  background: var(--ui-panel);
  color: var(--ui-text);
  font-size: 12px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  overflow: hidden;

  &__empty-selection {
    display: flex;
    flex-direction: column;
    gap: 4px;
    color: var(--ui-text-muted);
  }

  &__empty-selection strong {
    color: var(--ui-text-secondary);
  }

  &__single-card {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  &__card-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  &__entity-heading {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 13px;
  }

  &__hp-track {
    width: 100%;
    height: 7px;
    border-radius: 4px;
    background: var(--ui-deep);
    overflow: hidden;
  }

  &__hp-track.selection-card__hp-track--thin {
    height: 4px;
  }

  &__hp-fill {
    height: 100%;
    transition: width 0.12s ease;
  }

  &__stat-line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    color: var(--ui-text-secondary);
    font-size: 11px;
  }

  &__unit-status {
    color: var(--ui-success-text);
    white-space: nowrap;
  }

  &__stat-detail {
    color: var(--ui-text-muted);
    font-size: 11px;
    line-height: 1.35;
  }

  &__btn-destruct {
    padding: 2px 6px;
    border: 1px solid var(--ui-danger-border);
    border-radius: 4px;
    background: #7f1d1d;
    color: #fee2e2;
    font-size: 11px;
    line-height: 1.2;
    cursor: pointer;
  }

  &__btn-destruct:disabled {
    cursor: not-allowed;
    opacity: 0.4;
  }

  &__btn-destruct.selection-card__btn-destruct--mini {
    padding: 0 4px;
    font-size: 10px;
  }

  &__multi-card {
    display: flex;
    flex-direction: column;
    gap: 5px;
    height: 100%;
  }

  &__multi-header {
    color: var(--ui-text-secondary);
    font-size: 11px;
    font-weight: 600;
  }

  &__multi-list {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 5px;
    overflow-y: auto;
    padding-right: 2px;
  }

  &__multi-item {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 4px 6px;
    border-radius: 5px;
    background: #162231;
  }

  &__multi-row {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  &__multi-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
  }
}
</style>
