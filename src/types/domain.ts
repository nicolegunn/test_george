// src/types/domain.ts — Domain types for MealPrep

export type Day = 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday';

export const DAYS: readonly Day[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;

export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export const MEAL_SLOTS: readonly MealSlot[] = ['breakfast', 'lunch', 'dinner', 'snack'] as const;

export interface Ingredient {
  name: string;       // non-empty string
  quantity: number;   // positive number
  unit: string;       // non-empty string (e.g. "g", "ml", "cup")
}

export interface Recipe {
  recipeId: string;
  userId: string;
  name: string;
  ingredients: Ingredient[];
  servingSize: number;    // positive integer
  instructions?: string;
  createdAt: string;      // ISO 8601
  updatedAt: string;      // ISO 8601
}

export interface MealPlanEntry {
  userId: string;
  weekKey: string;
  day: Day;
  slot: MealSlot;
  recipeId: string;
  recipeName: string;
  servingSize: number;    // positive integer
}

export interface GroceryItem {
  itemKey: string;        // deterministic: normalise(name)#normalise(unit)
  name: string;
  quantity: number;       // aggregated, scaled quantity
  unit: string;
  checked: boolean;
}

export interface GroceryList {
  weekKey: string;
  items: GroceryItem[];
}

export interface MealPlan {
  weekKey: string;
  entries: MealPlanEntry[];
}

// --- Service input/output types ---

export interface CreateRecipeInput {
  name: string;
  ingredients: Ingredient[];
  servingSize: number;
  instructions?: string;
}


export interface UpdateRecipeInput {
  name?: string;
  ingredients?: Ingredient[];
  servingSize?: number;
  instructions?: string;
}

export interface AssignSlotInput {
  weekKey: string;
  day: Day;
  slot: MealSlot;
  recipeId: string;
  servingSize: number;
}

export interface ScaledIngredient {
  name: string;       // normalised to lowercase-trimmed
  quantity: number;   // already scaled: (base_qty / recipe_serving_size) × slot_serving_size
  unit: string;       // normalised to lowercase-trimmed
}

export interface ValidationError {
  code: string;
  message: string;
  field: string;
}
