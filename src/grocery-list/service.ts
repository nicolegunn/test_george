// src/grocery-list/service.ts — Grocery list service layer

import type { Repository } from '../db/repository';
import type { GroceryList, ScaledIngredient } from '../types/domain';
import { normalise } from '../utils/normalise';
import { aggregateIngredients } from './aggregator';

export interface GroceryListService {
  computeGroceryList(userId: string, weekKey: string): Promise<GroceryList>;
  setCheckedState(userId: string, weekKey: string, itemKey: string, checked: boolean): Promise<void>;
  resetCheckedState(userId: string, weekKey: string): Promise<void>;
}

export function createGroceryListService(repo: Repository): GroceryListService {
  return {
    async computeGroceryList(userId: string, weekKey: string): Promise<GroceryList> {
      // 1. Fetch all meal plan entries for the user's week
      const entries = await repo.getMealPlanEntries(userId, weekKey);

      // If meal plan is empty, return empty grocery list
      if (entries.length === 0) {
        return { weekKey, items: [] };
      }

      // 2. Collect unique recipe IDs and fetch each recipe once
      const uniqueRecipeIds = [...new Set(entries.map((e) => e.recipeId))];
      const recipeMap = new Map<string, { servingSize: number; ingredients: { name: string; quantity: number; unit: string }[] }>();

      for (const recipeId of uniqueRecipeIds) {
        const recipe = await repo.getRecipe(userId, recipeId);
        if (recipe) {
          recipeMap.set(recipeId, {
            servingSize: recipe.servingSize,
            ingredients: recipe.ingredients,
          });
        }
      }

      // 3. Scale ingredients for each meal plan entry
      const scaledIngredients: ScaledIngredient[] = [];

      for (const entry of entries) {
        const recipe = recipeMap.get(entry.recipeId);
        if (!recipe) continue;

        for (const ingredient of recipe.ingredients) {
          const scaledQuantity = (ingredient.quantity / recipe.servingSize) * entry.servingSize;
          scaledIngredients.push({
            name: normalise(ingredient.name),
            quantity: scaledQuantity,
            unit: normalise(ingredient.unit),
          });
        }
      }

      // 4. Aggregate into consolidated grocery items
      const items = aggregateIngredients(scaledIngredients);

      // 5. Fetch checked items and merge check-off state
      const checkedItems = await repo.getCheckedItems(userId, weekKey);
      const checkedMap = new Map(checkedItems.map((ci) => [ci.itemKey, ci.checked]));

      for (const item of items) {
        const checked = checkedMap.get(item.itemKey);
        if (checked !== undefined) {
          item.checked = checked;
        }
      }

      // 6. Return the grocery list
      return { weekKey, items };
    },

    async setCheckedState(userId: string, weekKey: string, itemKey: string, checked: boolean): Promise<void> {
      await repo.upsertCheckedItem(userId, weekKey, itemKey, checked);
    },

    async resetCheckedState(userId: string, weekKey: string): Promise<void> {
      await repo.resetCheckedItems(userId, weekKey);
    },
  };
}
