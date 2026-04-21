// src/meal-plan/service.ts — Meal plan service layer

import type { Repository } from '../db/repository';
import type {
  MealPlan,
  MealPlanEntry,
  AssignSlotInput,
  Day,
  MealSlot,
} from '../types/domain';
import { validateDay, validateMealSlot, validateServingSize } from '../validation/validators';
import { ValidationError, InvalidReferenceError } from '../errors';

export interface MealPlanService {
  getMealPlan(userId: string, weekKey: string): Promise<MealPlan>;
  assignSlot(userId: string, input: AssignSlotInput): Promise<MealPlanEntry>;
  clearSlot(userId: string, weekKey: string, day: Day, slot: MealSlot): Promise<void>;
}

export function createMealPlanService(repo: Repository): MealPlanService {
  return {
    async getMealPlan(userId: string, weekKey: string): Promise<MealPlan> {
      const entries = await repo.getMealPlanEntries(userId, weekKey);
      return { weekKey, entries };
    },

    async assignSlot(userId: string, input: AssignSlotInput): Promise<MealPlanEntry> {
      // Validate inputs
      const errors = [];

      const dayError = validateDay(input.day);
      if (dayError) errors.push(dayError);

      const slotError = validateMealSlot(input.slot);
      if (slotError) errors.push(slotError);

      const servingError = validateServingSize(input.servingSize);
      if (servingError) errors.push(servingError);

      if (errors.length > 0) {
        throw new ValidationError(errors);
      }

      // Verify the recipe exists in the user's library
      const recipe = await repo.getRecipe(userId, input.recipeId);
      if (!recipe) {
        throw new InvalidReferenceError(
          `Recipe '${input.recipeId}' does not exist in your recipe library`,
        );
      }

      return repo.upsertMealPlanEntry({
        userId,
        weekKey: input.weekKey,
        day: input.day,
        slot: input.slot,
        recipeId: input.recipeId,
        servingSize: input.servingSize,
      });
    },

    async clearSlot(userId: string, weekKey: string, day: Day, slot: MealSlot): Promise<void> {
      await repo.deleteMealPlanEntry(userId, weekKey, day, slot);
    },
  };
}
