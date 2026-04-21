// src/validation/validators.ts — Reusable validation functions

import {
  type CreateRecipeInput,
  type UpdateRecipeInput,
  type ValidationError,
  type Day,
  type MealSlot,
  DAYS,
  MEAL_SLOTS,
} from '../types/domain';

/**
 * Validate a CreateRecipeInput. Returns an array of validation errors (empty if valid).
 */
export function validateCreateRecipeInput(input: CreateRecipeInput): ValidationError[] {
  const errors: ValidationError[] = [];

  if (!input.name || input.name.trim().length === 0) {
    errors.push({ code: 'VALIDATION_ERROR', message: 'Recipe name must not be empty', field: 'name' });
  }

  if (!Array.isArray(input.ingredients) || input.ingredients.length === 0) {
    errors.push({ code: 'VALIDATION_ERROR', message: 'Recipe must have at least one ingredient', field: 'ingredients' });
  } else {
    input.ingredients.forEach((ing, i) => {
      errors.push(...validateIngredient(ing, i));
    });
  }

  if (!isPositiveInteger(input.servingSize)) {
    errors.push({ code: 'VALIDATION_ERROR', message: 'Serving size must be a positive integer', field: 'servingSize' });
  }

  return errors;
}

/**
 * Validate an UpdateRecipeInput. Returns an array of validation errors (empty if valid).
 * Only validates fields that are present (partial update).
 */
export function validateUpdateRecipeInput(input: UpdateRecipeInput): ValidationError[] {
  const errors: ValidationError[] = [];

  if (input.name !== undefined && input.name.trim().length === 0) {
    errors.push({ code: 'VALIDATION_ERROR', message: 'Recipe name must not be empty', field: 'name' });
  }

  if (input.ingredients !== undefined) {
    if (!Array.isArray(input.ingredients) || input.ingredients.length === 0) {
      errors.push({ code: 'VALIDATION_ERROR', message: 'Recipe must have at least one ingredient', field: 'ingredients' });
    } else {
      input.ingredients.forEach((ing, i) => {
        errors.push(...validateIngredient(ing, i));
      });
    }
  }

  if (input.servingSize !== undefined && !isPositiveInteger(input.servingSize)) {
    errors.push({ code: 'VALIDATION_ERROR', message: 'Serving size must be a positive integer', field: 'servingSize' });
  }

  return errors;
}

/**
 * Validate a single ingredient entry.
 */
function validateIngredient(ing: { name: string; quantity: number; unit: string }, index: number): ValidationError[] {
  const errors: ValidationError[] = [];

  if (!ing.name || ing.name.trim().length === 0) {
    errors.push({ code: 'VALIDATION_ERROR', message: `Ingredient at index ${index} must have a non-empty name`, field: `ingredients[${index}].name` });
  }

  if (typeof ing.quantity !== 'number' || !isFinite(ing.quantity) || ing.quantity <= 0) {
    errors.push({ code: 'VALIDATION_ERROR', message: `Ingredient at index ${index} must have a positive finite quantity`, field: `ingredients[${index}].quantity` });
  }

  if (!ing.unit || ing.unit.trim().length === 0) {
    errors.push({ code: 'VALIDATION_ERROR', message: `Ingredient at index ${index} must have a non-empty unit`, field: `ingredients[${index}].unit` });
  }

  return errors;
}

/**
 * Validate that a serving size is a positive integer (>= 1).
 */
export function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

/**
 * Validate that a string is a valid Day enum value.
 */
export function isValidDay(value: string): value is Day {
  return DAYS.includes(value as Day);
}

/**
 * Validate that a string is a valid MealSlot enum value.
 */
export function isValidMealSlot(value: string): value is MealSlot {
  return MEAL_SLOTS.includes(value as MealSlot);
}

/**
 * Validate serving size and return a ValidationError if invalid, or null if valid.
 */
export function validateServingSize(value: unknown): ValidationError | null {
  if (!isPositiveInteger(value)) {
    return { code: 'VALIDATION_ERROR', message: 'Serving size must be a positive integer', field: 'servingSize' };
  }
  return null;
}

/**
 * Validate day parameter and return a ValidationError if invalid, or null if valid.
 */
export function validateDay(value: string): ValidationError | null {
  if (!isValidDay(value)) {
    return { code: 'VALIDATION_ERROR', message: `Invalid day: '${value}'. Must be one of: ${DAYS.join(', ')}`, field: 'day' };
  }
  return null;
}

/**
 * Validate slot parameter and return a ValidationError if invalid, or null if valid.
 */
export function validateMealSlot(value: string): ValidationError | null {
  if (!isValidMealSlot(value)) {
    return { code: 'VALIDATION_ERROR', message: `Invalid meal slot: '${value}'. Must be one of: ${MEAL_SLOTS.join(', ')}`, field: 'slot' };
  }
  return null;
}
