import { createBuilding, createUnit, type Entity } from '../entities/entities';
import { WEAPONS, type WeaponType } from '../combat/weapons';
import { assignFaction, opponentFaction, playerFaction } from '../nations/factions';
import { createResourceSource, type ResourceSource } from '../resources/resources';

const startingCamps = [
  { faction: playerFaction, side: 1 },
  { faction: opponentFaction, side: -1 },
];

/** Camps are related by a half-turn, just like the river and its bridges. */
export function createStartingEntities(): Entity[] {
  return startingCamps.flatMap(({ faction, side }) => {
    const { color } = faction;
    const fighter = (x: number, y: number, weapon: WeaponType) => {
      const profile = WEAPONS[weapon];

      return createUnit(
        x * side,
        y * side,
        color,
        weapon === 'harpoon' ? 'water' : 'land',
        {
          weapon,
          health: profile.health,
          maxHealth: profile.health,
          strength: profile.strength,
          movementSpeed: profile.speed,
          attackSpeed: profile.attackSpeed,
        },
      );
    };

    const hut = createBuilding(
      -7 * side,
      -7 * side,
      {
        name: 'Хижина',
        color,
      },
    );

    const secondHut = createBuilding(
      -4 * side,
      -8 * side,
      {
        name: 'Хижина',
        color,
      },
    );

    const harbor = createBuilding(
      -3 * side,
      -3 * side,
      {
        name: 'Причал',
        color,
      },
    );

    harbor.spawnType = 'water';

    const boat = fighter(-3, -1, 'harpoon');

    const passengers = [
      fighter(-3, -1, 'spear'),
      fighter(-3, -1, 'bow'),
    ];

    passengers.forEach((unit) => {
      unit.transportId = boat.id;
    });

    const camp = [
      hut,
      secondHut,
      harbor,
      fighter(-7, -5, 'spear'),
      fighter(-5, -6, 'bow'),
      boat,
      ...passengers,
    ];
    return camp.map((entity) => assignFaction(entity, faction));
  });
}

/** Starting resource sources for both camps. */
export function createStartingResources(): ResourceSource[] {
  return ([1, -1] as const).flatMap((side) => {
    const suffix = side === 1 ? '1' : '2';

    return [
      createResourceSource(
        `wood_${suffix}`,
        'wood',
        -10 * side,
        -7 * side,
        100,
      ),

      createResourceSource(
        `stone_${suffix}`,
        'stone',
        -7 * side,
        -10 * side,
        100,
      ),

      createResourceSource(
        `ore_${suffix}`,
        'ore',
        -4 * side,
        -11 * side,
        100,
      ),

      createResourceSource(
        `gold_${suffix}`,
        'gold',
        -11 * side,
        -4 * side,
        100,
      ),
    ];
  });
}
