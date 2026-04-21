// src/grocery-list/aggregator.test.ts — Unit tests for aggregateIngredients

import { describe, it, expect } from 'vitest';
import { aggregateIngredients } from './aggregator';
import { ScaledIngredient } from '../types/domain';

describe('aggregateIngredients', () => {
  it('returns an empty array for empty input', () => {
    expect(aggregateIngredients([])).toEqual([]);
  });

  it('returns a single item for a single ingredient', () => {
    const input: ScaledIngredient[] = [
      { name: 'Flour', quantity: 200, unit: 'g' },
    ];
    const result = aggregateIngredients(input);
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      itemKey: 'flour#g',
      name: 'flour',
      quantity: 200,
      unit: 'g',
      checked: false,
    });
  });

  it('sums quantities for matching (name, unit) pairs', () => {
    const input: ScaledIngredient[] = [
      { name: 'flour', quantity: 200, unit: 'g' },
      { name: 'flour', quantity: 150, unit: 'g' },
    ];
    const result = aggregateIngredients(input);
    expect(result).toHaveLength(1);
    expect(result[0].quantity).toBe(350);
  });

  it('normalises name and unit before grouping (trim + lowercase)', () => {
    const input: ScaledIngredient[] = [
      { name: '  Flour ', quantity: 100, unit: ' G ' },
      { name: 'flour', quantity: 50, unit: 'g' },
    ];
    const result = aggregateIngredients(input);
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      itemKey: 'flour#g',
      name: 'flour',
      quantity: 150,
      unit: 'g',
      checked: false,
    });
  });

  it('keeps different units as separate items', () => {
    const input: ScaledIngredient[] = [
      { name: 'milk', quantity: 500, unit: 'ml' },
      { name: 'milk', quantity: 2, unit: 'cup' },
    ];
    const result = aggregateIngredients(input);
    expect(result).toHaveLength(2);
    const keys = result.map((r) => r.itemKey).sort();
    expect(keys).toEqual(['milk#cup', 'milk#ml']);
  });

  it('keeps different names as separate items', () => {
    const input: ScaledIngredient[] = [
      { name: 'sugar', quantity: 100, unit: 'g' },
      { name: 'salt', quantity: 5, unit: 'g' },
    ];
    const result = aggregateIngredients(input);
    expect(result).toHaveLength(2);
  });

  it('derives deterministic itemKey as normalise(name)#normalise(unit)', () => {
    const input: ScaledIngredient[] = [
      { name: '  Brown Sugar  ', quantity: 50, unit: '  Tbsp  ' },
    ];
    const result = aggregateIngredients(input);
    expect(result[0].itemKey).toBe('brown sugar#tbsp');
  });

  it('defaults checked to false for all items', () => {
    const input: ScaledIngredient[] = [
      { name: 'egg', quantity: 3, unit: 'pcs' },
      { name: 'butter', quantity: 100, unit: 'g' },
    ];
    const result = aggregateIngredients(input);
    for (const item of result) {
      expect(item.checked).toBe(false);
    }
  });

  it('handles multiple ingredients with mixed grouping', () => {
    const input: ScaledIngredient[] = [
      { name: 'Chicken', quantity: 500, unit: 'g' },
      { name: 'Rice', quantity: 200, unit: 'g' },
      { name: 'chicken', quantity: 300, unit: 'g' },
      { name: 'Soy Sauce', quantity: 2, unit: 'tbsp' },
      { name: 'rice', quantity: 100, unit: 'g' },
      { name: 'soy sauce', quantity: 1, unit: 'tbsp' },
    ];
    const result = aggregateIngredients(input);
    expect(result).toHaveLength(3);

    const chicken = result.find((r) => r.name === 'chicken');
    expect(chicken?.quantity).toBe(800);

    const rice = result.find((r) => r.name === 'rice');
    expect(rice?.quantity).toBe(300);

    const soy = result.find((r) => r.name === 'soy sauce');
    expect(soy?.quantity).toBe(3);
  });
});
