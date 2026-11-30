<template>
  <aside
    v-if="entities.length"
    class="object-panel"
    aria-label="Выбранные объекты"
    @mousedown.stop
    @mousemove.stop
    @mouseup.stop
    @wheel.stop
    @contextmenu.stop.prevent
  >
    <section v-for="entity in entities" :key="entity.id">
      <strong>{{ entityName(entity) }}</strong>
      <div>Здоровье: {{ entity.health }} / {{ entity.maxHealth }}</div>

      <template v-if="entity.kind === 'unit'">
        <div class="unit-status">{{ unitStatus(entity) }}</div>
        <div>{{ weaponFor(entity).role }}</div>
        <div>
          Сила: {{ entity.strength }} · Дальность: {{ entity.attackRange }}
        </div>
        <div>Скорость передвижения: {{ entity.movementSpeed }}</div>
        <div>Скорость атаки: {{ entity.attackSpeed }}</div>
        <button
          type="button"
          :disabled="ordersBlocked"
          @click="emit('self-destruct', entity.id)"
        >
          Самоуничтожение
        </button>
      </template>

      <div v-else>Размер: {{ entity.sizeTiles }}×{{ entity.sizeTiles }}</div>
    </section>
  </aside>
</template>

<script setup lang="ts">
import type { Entity, Unit } from '../../game/entities/entities';
import { WEAPONS } from '../../game/combat/weapons';

defineProps<{
  entities: Entity[];
  unitStatus: (unit: Unit) => string;
  ordersBlocked?: boolean;
}>();

const emit = defineEmits<{
  'self-destruct': [entityId: string];
}>();

const weaponFor = (unit: Unit) => WEAPONS[unit.weapon ?? 'spear'];

const entityName = (entity: Entity): string =>
  entity.kind === 'unit' ? weaponFor(entity).name : entity.name;
</script>

<style scoped>
.object-panel {
  position: absolute;
  right: 16px;
  bottom: 16px;
  z-index: 20;
  max-height: 50%;
  overflow: auto;
  padding: 14px;
  border: 1px solid #475569;
  border-radius: 6px;
  background: #1e293b;
  font-size: 13px;
  line-height: 1.7;
}

.object-panel section + section {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid #475569;
}

.unit-status {
  color: #bde4ac;
}

.object-panel button:disabled {
  cursor: not-allowed;
  opacity: .45;
}

.object-panel button {
  margin-top: 8px;
  padding: 6px 10px;
  border: 1px solid #f87171;
  border-radius: 4px;
  background: #991b1b;
  color: white;
  cursor: pointer;
}
</style>
