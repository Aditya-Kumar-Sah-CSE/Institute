export type StoreCategory = 'character' | 'weapon' | 'cloth' | 'vehicle';

export type CharacterSkinId = 'spirit' | 'kitsune' | 'robospark' | 'phoenix' | 'ninja';
export type WeaponId = 'wand' | 'saber' | 'bow' | 'hammer';
export type ClothId = 'leaf' | 'cape' | 'parka' | 'cybersuit';
export type VehicleId = 'hoverboard' | 'buggy' | 'tank' | 'jet';

export interface StoreItem {
  id: string;
  category: StoreCategory;
  name: string;
  description: string;
  perk: string;
  perkLabel: string;
  price: number;
  emoji: string;
  badge: string;
  accent: string;
  defaultUnlocked?: boolean;
}

export interface EquippedLoadout {
  character: CharacterSkinId;
  weapon: WeaponId;
  cloth: ClothId;
  vehicle: VehicleId;
}

export const DEFAULT_LOADOUT: EquippedLoadout = {
  character: 'spirit',
  weapon: 'wand',
  cloth: 'leaf',
  vehicle: 'hoverboard',
};

export const STORE_ITEMS: StoreItem[] = [
  // Characters
  { id: 'spirit', category: 'character', name: 'Forest Spirit', description: 'Cozy woodland guardian with nimble bounce control.', perk: 'Balanced Core', perkLabel: 'Balanced Core', price: 0, emoji: '🌿', badge: '🌿', accent: '#67b875', defaultUnlocked: true },
  { id: 'kitsune', category: 'character', name: 'Cyber Kitsune', description: 'Twin-tailed neon fox spirit with agile reflexes.', perk: '+10% Score Combo Spark', perkLabel: '+10% Score Combo', price: 150, emoji: '🦊', badge: '🦊', accent: '#f97316' },
  { id: 'robospark', category: 'character', name: 'Robo Spark', description: 'Chrome-plated arcade bot with dual optic sensors.', perk: '+15 Max Mascot HP', perkLabel: '+15 Mascot HP', price: 320, emoji: '🤖', badge: '🤖', accent: '#38bdf8' },
  { id: 'phoenix', category: 'character', name: 'Phoenix Chick', description: 'Radiant golden sky guardian forged in solar embers.', perk: 'Longer Fire Dash (+2s)', perkLabel: '+2s Fire Dash', price: 550, emoji: '🔥', badge: '🔥', accent: '#fbbf24' },
  { id: 'ninja', category: 'character', name: 'Shadow Shinobi', description: 'Stealth sky master wielding precision shadow hops.', perk: '+5% Ball Speed & Crit Trail', perkLabel: '+5% Speed & Crit', price: 850, emoji: '🥷', badge: '🥷', accent: '#a855f7' },
  // Weapons
  { id: 'wand', category: 'weapon', name: 'Acorn Wand', description: 'Classic wooden spirit staff for reliable bird strikes.', perk: 'Standard Strike', perkLabel: 'Standard Strike', price: 0, emoji: '🪄', badge: '🪄', accent: '#a3e635', defaultUnlocked: true },
  { id: 'saber', category: 'weapon', name: 'Plasma Saber', description: 'Glowing cyan energy blade slicing near projectiles.', perk: '+4px Hit Reach', perkLabel: '+4px Hit Reach', price: 200, emoji: '⚔️', badge: '⚔️', accent: '#22d3ee' },
  { id: 'bow', category: 'weapon', name: 'Solar Bow', description: 'Radiant sky bow dealing bonus damage on strong birds.', perk: '2x Damage Every 3rd Hit', perkLabel: '2x Every 3rd Hit', price: 420, emoji: '🏹', badge: '🏹', accent: '#fbbf24' },
  { id: 'hammer', category: 'weapon', name: 'Thunder Hammer', description: 'Shockwave storm mallet rattling nearby birds on KO.', perk: 'AoE Shockwave Burst', perkLabel: 'AoE Shockwave', price: 700, emoji: '🔨', badge: '🔨', accent: '#c084fc' },
  // Cloths / Outfits
  { id: 'leaf', category: 'cloth', name: 'Leaf Cloak', description: 'Natural woodland leaf crown and cozy cream tunic.', perk: 'Featherweight Style', perkLabel: 'Featherweight', price: 0, emoji: '🍃', badge: '🍃', accent: '#4ade80', defaultUnlocked: true },
  { id: 'cape', category: 'cloth', name: 'Hero Royal Cape', description: 'Fluttering crimson champion cape with golden clasp.', perk: '+15% Coin Drop Bonus', perkLabel: '+15% Coin Drop', price: 180, emoji: '🦸', badge: '🦸', accent: '#f43f5e' },
  { id: 'parka', category: 'cloth', name: 'Arctic Parka', description: 'Fluffy frost hood & winter scarf built for snow peaks.', perk: 'Ice Attack Resist (-5 DMG)', perkLabel: '-5 Ice DMG', price: 340, emoji: '🧥', badge: '🧥', accent: '#7dd3fc' },
  { id: 'cybersuit', category: 'cloth', name: 'Neon Cyber Suit', description: 'Luminescent Tron-style visor armor and synth stripes.', perk: '-4 Mascot Damage Taken', perkLabel: '-4 Mascot DMG', price: 580, emoji: '🦾', badge: '🦾', accent: '#00f0ff' },
  // Base Vehicles
  { id: 'hoverboard', category: 'vehicle', name: 'Aero Hoverboard', description: 'Sleek anti-gravity board powered by neon thrusters.', perk: '100 Base HP • Agile', perkLabel: '100 HP • Agile', price: 0, emoji: '🛸', badge: '🛸', accent: '#06b6d4', defaultUnlocked: true },
  { id: 'buggy', category: 'vehicle', name: 'Sky Buggy', description: 'All-terrain dune rover with bouncy shock springs.', perk: '120 Base HP • +8 Width', perkLabel: '120 HP • +8 Width', price: 220, emoji: '🚙', badge: '🚙', accent: '#fb923c' },
  { id: 'tank', category: 'vehicle', name: 'Cyber Tank', description: 'Reinforced heavy armor treads absorbing bird attacks.', perk: '150 Base HP • Heavy Armor', perkLabel: '150 HP • Armor', price: 480, emoji: '🚜', badge: '🚜', accent: '#10b981' },
  { id: 'jet', category: 'vehicle', name: 'Interceptor Jet', description: 'Twin-afterburner supersonic wing with hyper steering.', perk: '125 Base HP • +25% Speed', perkLabel: '125 HP • +25% Speed', price: 800, emoji: '✈️', badge: '✈️', accent: '#a855f7' },
];

export const STORE_OWN_PREFIX = 'store_own:';
export const STORE_EQ_PREFIX: Record<StoreCategory, string> = {
  character: 'store_eq_character:',
  weapon: 'store_eq_weapon:',
  cloth: 'store_eq_cloth:',
  vehicle: 'store_eq_vehicle:',
};

export function parseStoreStateFromMilestones(milestones: string[] = []): {
  unlockedIds: string[];
  equipped: EquippedLoadout;
} {
  const defaultIds = STORE_ITEMS.filter((i) => i.defaultUnlocked).map((i) => i.id);
  const owned = new Set<string>(defaultIds);
  const equipped: EquippedLoadout = { ...DEFAULT_LOADOUT };

  for (const entry of milestones) {
    if (entry.startsWith(STORE_OWN_PREFIX)) {
      const id = entry.slice(STORE_OWN_PREFIX.length);
      if (STORE_ITEMS.some((i) => i.id === id)) {
        owned.add(id);
      }
    } else if (entry.startsWith(STORE_EQ_PREFIX.character)) {
      const id = entry.slice(STORE_EQ_PREFIX.character.length) as CharacterSkinId;
      if (STORE_ITEMS.some((i) => i.category === 'character' && i.id === id)) {
        equipped.character = id;
      }
    } else if (entry.startsWith(STORE_EQ_PREFIX.weapon)) {
      const id = entry.slice(STORE_EQ_PREFIX.weapon.length) as WeaponId;
      if (STORE_ITEMS.some((i) => i.category === 'weapon' && i.id === id)) {
        equipped.weapon = id;
      }
    } else if (entry.startsWith(STORE_EQ_PREFIX.cloth)) {
      const id = entry.slice(STORE_EQ_PREFIX.cloth.length) as ClothId;
      if (STORE_ITEMS.some((i) => i.category === 'cloth' && i.id === id)) {
        equipped.cloth = id;
      }
    } else if (entry.startsWith(STORE_EQ_PREFIX.vehicle)) {
      const id = entry.slice(STORE_EQ_PREFIX.vehicle.length) as VehicleId;
      if (STORE_ITEMS.some((i) => i.category === 'vehicle' && i.id === id)) {
        equipped.vehicle = id;
      }
    }
  }

  // Ensure equipped items are valid & owned
  if (!owned.has(equipped.character)) equipped.character = DEFAULT_LOADOUT.character;
  if (!owned.has(equipped.weapon)) equipped.weapon = DEFAULT_LOADOUT.weapon;
  if (!owned.has(equipped.cloth)) equipped.cloth = DEFAULT_LOADOUT.cloth;
  if (!owned.has(equipped.vehicle)) equipped.vehicle = DEFAULT_LOADOUT.vehicle;

  return { unlockedIds: Array.from(owned), equipped };
}

