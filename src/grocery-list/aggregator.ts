// src/grocery-list/aggregator.ts — Ingredient aggregation pure function

import { ScaledIngredient, GroceryItem } from '../types/domain';
import { normalise, itemKey } from '../utils/normalise';

/**
 * Aggregate a list of scaled ingredients into a consolidated grocery list.
 *
 * Groups by deterministic itemKey (normalise(name)#normalise(unit)),
 * sums quantities within each group, and returns GroceryItem[] with
 * checked defaulting to false.
 *
 * This is a pure function with no side effects.
 */
export function aggregateIngredients(scaled: ScaledIngredient[]): GroceryItem[] {
  const map = new Map<string, GroceryItem>();

  for (const ingredient of scaled) {
    const normName = normalise(ingredient.name);
    const normUnit = normalise(ingredient.unit);
    const key = itemKey(ingredient.name, ingredient.unit);

    const existing = map.get(key);
    if (existing) {
      existing.quantity += ingredient.quantity;
    } else {
      map.set(key, {
        itemKey: key,
        name: normName,
        quantity: ingredient.quantity,
        unit: normUnit,
        checked: false,
      });
    }
  }

  return Array.from(map.values());
}
