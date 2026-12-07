<template>
  <aside
    class="factions-overlay"
    aria-label="Управление фракциями"
    @mousedown.stop
    @mouseup.stop
    @wheel.stop
  >
    <button
      class="factions-toggle"
      :class="{ open: isOpen }"
      type="button"
      @click="isOpen = !isOpen"
    >
      <span class="toggle-icon">≡</span>
      <span>Фракции ({{ game.factionParticipantCount.value }})</span>
    </button>

    <section v-if="isOpen" class="factions-drawer">
      <div
        v-for="faction in game.factions.value"
        :key="faction.id"
        class="faction-card"
      >
        <div class="faction-header">
          <div class="faction-title">
            <span class="faction-dot" :style="{ background: faction.color }"></span>
            <strong>{{ faction.name }}</strong>
            <span
              class="faction-role"
              :class="roleClass(faction.id, faction.isEnemy)"
            >
              {{ roleLabel(faction.id, faction.isEnemy) }}
            </span>
          </div>
          <span class="faction-units">
            Юнитов: {{ game.factionUnitCounts.value[faction.id] ?? 0 }}
          </span>
        </div>

        <div class="faction-resources">
          <span
            v-for="resource in resourceTypes"
            :key="resource"
            :title="RESOURCE_NAMES[resource]"
          >
            {{ resourceIcons[resource] }}
            {{ game.nationResourceStocks.value[faction.id]?.[resource] ?? 0 }}
          </span>
        </div>

        <div class="faction-actions">
          <button
            class="faction-btn"
            type="button"
            :disabled="!game.canSpawnFactionUnits.value"
            :title="spawnFactionTitle"
            @click="game.spawnFactionUnit(faction.id)"
          >
            + Юнит
          </button>

          <button
            class="faction-btn"
            type="button"
            :disabled="faction.id === game.playerFactionId.value"
            @click="toggleFactionRole(faction.id, faction.isEnemy)"
          >
            {{ faction.isEnemy ? 'Союз' : 'Война' }}
          </button>

          <button
            v-if="faction.id !== game.playerFactionId.value"
            class="faction-remove"
            type="button"
            aria-label="Удалить фракцию"
            title="Удалить фракцию"
            @click="game.removeFaction(faction.id)"
          >
            ×
          </button>
        </div>
      </div>

      <div v-if="nonPlayerPairs.length" class="diplomacy-section">
        <div class="diplomacy-title">Дипломатия между фракциями</div>
        <div
          v-for="pair in nonPlayerPairs"
          :key="pair.key"
          class="diplomacy-row"
        >
          <span class="pair-names">
            <span class="mini-dot" :style="{ background: pair.first.color }"></span>
            {{ pair.first.name }} ↔
            <span class="mini-dot" :style="{ background: pair.second.color }"></span>
            {{ pair.second.name }}
          </span>
          <button
            class="relation-btn"
            :class="pair.relation"
            type="button"
            @click="togglePairRelation(pair.first.id, pair.second.id, pair.relation)"
          >
            {{ pair.relation === 'allied' ? 'Союзники' : 'Враги' }}
          </button>
        </div>
      </div>

      <button class="add-faction" type="button" @click="game.addFaction">
        + Добавить фракцию
      </button>
    </section>
  </aside>

  <div
    v-if="statusBanner"
    class="game-message"
    role="status"
    :class="`message-${game.gameStatus.value}`"
  >
    {{ statusBanner }}
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { useRtsGame } from '../../composables/useRtsGame';
import type { FactionRelation } from '../../game/diplomacy/relations';
import type { ResourceType } from '../../game/entities/entities';
import type { Faction, FactionId } from '../../game/nations/types';
import { RESOURCE_NAMES } from '../../game/resources/resources';

type RtsGame = ReturnType<typeof useRtsGame>;

const props = defineProps<{ game: RtsGame }>();

const isOpen = ref(false);

const resourceTypes: readonly ResourceType[] = ['wood', 'stone', 'ore', 'gold'];

const resourceIcons: Record<ResourceType, string> = {
  wood: '🌲',
  stone: '🪨',
  ore: '⛏',
  gold: '🟡',
};

const spawnFactionTitle = computed(() =>
  props.game.canSpawnFactionUnits.value
    ? 'Добавить юнита на карту до запуска сценария'
    : 'Во время игры создание персонажей доступно только из выбранного здания',
);

const statusBanner = computed(() =>
  props.game.factionPlacementMessage.value ||
  (props.game.gameStatus.value !== 'running' ? props.game.gameMessage.value : ''),
);

const roleLabel = (factionId: FactionId, isEnemy: boolean): string => {
  if (factionId === props.game.playerFactionId.value) return 'Вы';
  return isEnemy ? 'Враг' : 'Союзник';
};

const roleClass = (factionId: FactionId, isEnemy: boolean): string => {
  if (factionId === props.game.playerFactionId.value) return 'role-player';
  return isEnemy ? 'role-enemy' : 'role-ally';
};

const toggleFactionRole = (factionId: FactionId, isEnemy: boolean) => {
  props.game.updateFaction(factionId, { isEnemy: !isEnemy });
};

const nonPlayerPairs = computed(() => {
  const others = props.game.factions.value.filter(
    (faction) => faction.id !== props.game.playerFactionId.value,
  );
  const pairs: {
    key: string;
    first: Faction;
    second: Faction;
    relation: FactionRelation;
  }[] = [];

  for (let i = 0; i < others.length; i++) {
    for (let j = i + 1; j < others.length; j++) {
      const first = others[i]!;
      const second = others[j]!;
      pairs.push({
        key: `${first.id}:${second.id}`,
        first,
        second,
        relation: props.game.getRelation(first.id, second.id) ?? 'rival',
      });
    }
  }
  return pairs;
});

const togglePairRelation = (
  first: FactionId,
  second: FactionId,
  current: FactionRelation,
) => {
  props.game.setFactionRelation(
    first,
    second,
    current === 'allied' ? 'rival' : 'allied',
  );
};
</script>

<style scoped>
.factions-overlay {
  position: absolute;
  top: 12px;
  left: 12px;
  z-index: 25;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}

.factions-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border: 1px solid #475569;
  border-radius: 7px;
  background: rgba(23, 35, 52, 0.92);
  color: #f8fafc;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.35);
  cursor: pointer;
}

.factions-toggle:hover,
.factions-toggle.open {
  border-color: #93c5fd;
  background: rgba(30, 46, 68, 0.96);
}

.toggle-icon {
  font-size: 15px;
  line-height: 1;
}

.factions-drawer {
  width: 310px;
  max-height: calc(100vh - 230px);
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 1px solid #475569;
  border-radius: 8px;
  background: rgba(23, 35, 52, 0.96);
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.48);
  font-size: 12px;
}

.faction-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border: 1px solid #334155;
  border-radius: 6px;
  background: #1e2d40;
}

.faction-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.faction-title {
  display: flex;
  align-items: center;
  gap: 6px;
}

.faction-dot,
.mini-dot {
  display: inline-block;
  width: 9px;
  height: 9px;
  border-radius: 50%;
}

.faction-role {
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
}

.role-player {
  background: rgba(59, 130, 246, 0.25);
  color: #93c5fd;
}

.role-ally {
  background: rgba(34, 197, 94, 0.22);
  color: #86efac;
}

.role-enemy {
  background: rgba(239, 68, 68, 0.22);
  color: #fca5a5;
}

.faction-units {
  color: #cbd5e1;
  font-size: 11px;
}

.faction-resources {
  display: flex;
  gap: 10px;
  color: #cbd5e1;
  font-size: 11px;
}

.faction-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.faction-btn,
.faction-remove,
.relation-btn,
.add-faction {
  padding: 4px 8px;
  border: 1px solid #475569;
  border-radius: 5px;
  background: #334155;
  color: #f8fafc;
  font: inherit;
  cursor: pointer;
}

.faction-btn:hover:not(:disabled),
.relation-btn:hover {
  border-color: #94a3b8;
  background: #3f5069;
}

.faction-btn:disabled {
  cursor: not-allowed;
  opacity: 0.4;
}

.faction-remove {
  margin-left: auto;
  color: #fca5a5;
  font-weight: 700;
}

.diplomacy-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 6px;
  border-top: 1px solid #334155;
}

.diplomacy-title {
  color: #94a3b8;
  font-size: 11px;
  font-weight: 600;
}

.diplomacy-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.pair-names {
  display: flex;
  align-items: center;
  gap: 4px;
  color: #e2e8f0;
  font-size: 11px;
}

.relation-btn.allied {
  border-color: #22c55e;
  background: #166534;
}

.relation-btn.rival {
  border-color: #ef4444;
  background: #7f1d1d;
}

.add-faction {
  border-color: #2563eb;
  background: #1d4ed8;
  font-weight: 600;
}

.add-faction:hover {
  background: #1e40af;
}

.game-message {
  position: absolute;
  top: 12px;
  left: 50%;
  z-index: 24;
  padding: 7px 14px;
  border: 1px solid #64748b;
  border-radius: 7px;
  background: rgba(15, 23, 42, 0.92);
  color: #f8fafc;
  font-size: 13px;
  white-space: nowrap;
  pointer-events: none;
  transform: translateX(-50%);
}

.message-won {
  border-color: #22c55e;
}

.message-lost {
  border-color: #ef4444;
}

.message-paused {
  border-color: #eab308;
}
</style>
