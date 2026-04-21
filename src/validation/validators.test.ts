import { describe, it, expect } from 'vitest';
import {
  validateCreateRecipeInput,
  validateUpdateRecipeInput,
  isPositiveInteger,
  isValidDay,
  isValidMealSlot,
  validateServingSize,
  validateDay,
  validateMealSlot,
} from './validators';

describe('validateCreateRecipeInput', () => {
  const validInput = {
    name: 'Pasta',
    ingredients: [{ name: 'Flour', quantity: 200, unit: 'g' }],
    servingSize: 2,
  };

  it('returns no errors for valid input', () => {
    expect(validateCreateRecipeInput(validInput)).toEqual([]);
  });

  it('returns error for empty name', () => {
    const errors = validateCreateRecipeInput({ ...validInput, name: '' });
    expect(errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'VALIDATION_ERROR', field: 'name' })]),
    );
  });

  it('returns error for whitespace-only name', () => {
    const errors = validateCreateRecipeInput({ ...validInput, name: '   ' });
    expect(errors.some(e => e.field === 'name')).toBe(true);
  });

  it('returns error for empty ingredients array', () => {
    const errors = validateCreateRecipeInput({ ...validInput, ingredients: [] });
    expect(errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'VALIDATION_ERROR', field: 'ingredients' })]),
    );
  });

  it('returns error for ingredient with empty name', () => {
    const errors = validateCreateRecipeInput({
      ...validInput,
      ingredients: [{ name: '', quantity: 1, unit: 'g' }],
    });
    expect(errors.some(e => e.field === 'ingredients[0].name')).toBe(true);
  });

  it('returns error for ingredient with zero quantity', () => {
    const errors = validateCreateRecipeInput({
      ...validInput,
      ingredients: [{ name: 'Flour', quantity: 0, unit: 'g' }],
    });
    expect(errors.some(e => e.field === 'ingredients[0].quantity')).toBe(true);
  });

  it('returns error for ingredient with negative quantity', () => {
    const errors = validateCreateRecipeInput({
      ...validInput,
      ingredients: [{ name: 'Flour', quantity: -5, unit: 'g' }],
    });
    expect(errors.some(e => e.field === 'ingredients[0].quantity')).toBe(true);
  });

  it('returns error for ingredient with Infinity quantity', () => {
    const errors = validateCreateRecipeInput({
      ...validInput,
      ingredients: [{ name: 'Flour', quantity: Infinity, unit: 'g' }],
    });
    expect(errors.some(e => e.field === 'ingredients[0].quantity')).toBe(true);
  });

  it('returns error for ingredient with empty unit', () => {
    const errors = validateCreateRecipeInput({
      ...validInput,
      ingredients: [{ name: 'Flour', quantity: 1, unit: '' }],
    });
    expect(errors.some(e => e.field === 'ingredients[0].unit')).toBe(true);
  });

  it('returns error for non-integer serving size', () => {
    const errors = validateCreateRecipeInput({ ...validInput, servingSize: 1.5 });
    expect(errors.some(e => e.field === 'servingSize')).toBe(true);
  });

  it('returns error for zero serving size', () => {
    const errors = validateCreateRecipeInput({ ...validInput, servingSize: 0 });
    expect(errors.some(e => e.field === 'servingSize')).toBe(true);
  });

  it('returns error for negative serving size', () => {
    const errors = validateCreateRecipeInput({ ...validInput, servingSize: -2 });
    expect(errors.some(e => e.field === 'servingSize')).toBe(true);
  });
});

describe('validateUpdateRecipeInput', () => {
  it('returns no errors for empty update (no fields)', () => {
    expect(validateUpdateRecipeInput({})).toEqual([]);
  });

  it('returns error when name is set to empty string', () => {
    const errors = validateUpdateRecipeInput({ name: '' });
    expect(errors.some(e => e.field === 'name')).toBe(true);
  });

  it('returns no errors when only valid servingSize is provided', () => {
    expect(validateUpdateRecipeInput({ servingSize: 4 })).toEqual([]);
  });

  it('returns error for invalid servingSize in update', () => {
    const errors = validateUpdateRecipeInput({ servingSize: 0.5 });
    expect(errors.some(e => e.field === 'servingSize')).toBe(true);
  });
});

describe('isPositiveInteger', () => {
  it('returns true for 1', () => expect(isPositiveInteger(1)).toBe(true));
  it('returns true for 100', () => expect(isPositiveInteger(100)).toBe(true));
  it('returns false for 0', () => expect(isPositiveInteger(0)).toBe(false));
  it('returns false for -1', () => expect(isPositiveInteger(-1)).toBe(false));
  it('returns false for 1.5', () => expect(isPositiveInteger(1.5)).toBe(false));
  it('returns false for NaN', () => expect(isPositiveInteger(NaN)).toBe(false));
  it('returns false for string', () => expect(isPositiveInteger('1')).toBe(false));
  it('returns false for null', () => expect(isPositiveInteger(null)).toBe(false));
});

describe('isValidDay', () => {
  it('accepts all valid days', () => {
    const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
    days.forEach(d => expect(isValidDay(d)).toBe(true));
  });

  it('rejects invalid day', () => {
    expect(isValidDay('funday')).toBe(false);
  });
});

describe('isValidMealSlot', () => {
  it('accepts all valid slots', () => {
    const slots = ['breakfast', 'lunch', 'dinner', 'snack'];
    slots.forEach(s => expect(isValidMealSlot(s)).toBe(true));
  });

  it('rejects invalid slot', () => {
    expect(isValidMealSlot('brunch')).toBe(false);
  });
});

describe('validateServingSize', () => {
  it('returns null for valid serving size', () => {
    expect(validateServingSize(4)).toBeNull();
  });

  it('returns error for invalid serving size', () => {
    const err = validateServingSize(0);
    expect(err).toEqual(expect.objectContaining({ code: 'VALIDATION_ERROR', field: 'servingSize' }));
  });
});

describe('validateDay', () => {
  it('returns null for valid day', () => {
    expect(validateDay('monday')).toBeNull();
  });

  it('returns error for invalid day', () => {
    const err = validateDay('notaday');
    expect(err).toEqual(expect.objectContaining({ code: 'VALIDATION_ERROR', field: 'day' }));
  });
});

describe('validateMealSlot', () => {
  it('returns null for valid slot', () => {
    expect(validateMealSlot('lunch')).toBeNull();
  });

  it('returns error for invalid slot', () => {
    const err = validateMealSlot('brunch');
    expect(err).toEqual(expect.objectContaining({ code: 'VALIDATION_ERROR', field: 'slot' }));
  });
});
