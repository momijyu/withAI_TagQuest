import { encounterEntries } from './settings';
import type { EncounterSettings } from './settings';

// URLには地名・推奨Lvを追加せず、出現する敵と割合から地域の目安を復元する。
const regions = [
  { min: 1, max: 6, enemies: [[1, 50], [2, 30], [3, 20]] },
  { min: 7, max: 12, enemies: [[6, 40], [7, 30], [18, 20], [3, 10]] },
  { min: 13, max: 18, enemies: [[8, 40], [19, 35], [7, 20], [10, 5]] },
  { min: 18, max: 24, enemies: [[8, 50], [19, 30], [14, 20]] },
  { min: 20, max: 26, enemies: [[8, 60], [14, 40]] },
  { min: 25, max: 35, enemies: [[20, 45], [21, 35], [13, 20]] },
] as const;

export function encounterRecommendation(settings: EncounterSettings | undefined): { min: number; max: number } | null {
  if (!settings?.enabled || settings.rate === 0) return null;
  const entries = encounterEntries(settings), total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  const region = regions.find(region => {
    const regionTotal = region.enemies.reduce((sum, [, weight]) => sum + weight, 0);
    return entries.length === region.enemies.length && region.enemies.every(([id, weight]) => {
      const entry = entries.find(entry => entry.enemyId === id);
      return entry !== undefined && entry.weight * regionTotal === weight * total;
    });
  });
  return region ? { min: region.min, max: region.max } : null;
}
