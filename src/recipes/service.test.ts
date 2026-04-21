// src/recipes/service.test.ts — Unit tests for RecipeService

import { describe, it, expect, beforeEach } from 'vitest';
import { createRecipeService, type RecipeService } from './service';
import { ValidationError, NotFoundError } from '../errors';
import type { Repository } from '../db/repository';
import type { Recipe, CreateRecipeInput, UpdateRecipeInput } from '../types/domain';

// --- In-memory repository for testing ---

function createInMemoryRepository(): Repository & { recipes: Map<string, Recipe> } {
  const recipes = new Map<string, Recipe>();
  let idCounter = 0;

  return {
    recipes,

    async createRecipe(data) {
      const id = `recipe-${++idCounter}`;
      const now = new Date().toISOString();
      const recipe: Recipe = {
        recipeId: id,
        userId: data.userId,
        name: data.name,
        ingredients: data.ingredients,
        servingSize: data.servingSize,
        instructions: data.instructions,
        createdAt: now,
        updatedAt: now,
      };
      recipes.set(id, recipe);
      return recipe;
    },

    async getRecipe(userId, recipeId) {
      const recipe = recipes.get(recipeId);
      if (recipe && recipe.userId === userId) return recipe;
      return null;
    },

    async listRecipes(userId) {
      return [...recipes.values()].filter((r) => r.userId === userId);
    },

    async updateRecipe(userId, recipeId, data) {
      const recipe = recipes.get(recipeId);
      if (!recipe || recipe.userId !== userId) {
        throw new Error('Record not found');
      }
      const updated: Recipe = {
        ...recipe,
        name: data.name ?? recipe.name,
        ingredients: data.ingredients ?? recipe.ingredients,
        servingSize: data.servingSize ?? recipe.servingSize,
        instructions: data.instructions !== undefined ? data.instructions : recipe.instructions,
        updatedAt: new Date().toISOString(),
      };
      recipes.set(recipeId, updated);
      return updated;
    },

    async deleteRecipe(userId, recipeId) {
      const recipe = recipes.get(recipeId);
      if (!recipe || recipe.userId !== userId) {
        throw new Error('Record not found');
      }
      recipes.delete(recipeId);
    },

    // Stubs for unrelated methods
    async getMealPlanEntries() { return []; },
    async upsertMealPlanEntry() { throw new Error('Not implemented'); },
    async deleteMealPlanEntry() { throw new Error('Not implemented'); },
    async getCheckedItems() { return []; },
    async upsertCheckedItem() { throw new Error('Not implemented'); },
    async resetCheckedItems() { throw new Error('Not implemented'); },
  };
}

// --- Tests ---

describe('RecipeService', () => {
  let service: RecipeService;
  let repo: ReturnType<typeof createInMemoryRepository>;
  const userId = 'user-1';

  beforeEach(() => {
    repo = createInMemoryRepository();
    service = createRecipeService(repo);
  });

  const validInput: CreateRecipeInput = {
    name: 'Pasta Carbonara',
    ingredients: [{ name: 'Spaghetti', quantity: 200, unit: 'g' }],
    servingSize: 2,
  };

  // --- createRecipe ---

  describe('createRecipe', () => {
    it('creates a recipe with valid input and returns it with an id', async () => {
      const recipe = await service.createRecipe(userId, validInput);
      expect(recipe.recipeId).toBeDefined();
      expect(recipe.userId).toBe(userId);
      expect(recipe.name).toBe('Pasta Carbonara');
      expect(recipe.ingredients).toEqual([{ name: 'Spaghetti', quantity: 200, unit: 'g' }]);
      expect(recipe.servingSize).toBe(2);
    });

    it('throws ValidationError when name is empty', async () => {
      const input = { ...validInput, name: '' };
      await expect(service.createRecipe(userId, input)).rejects.toThrow(ValidationError);
      try {
        await service.createRecipe(userId, input);
      } catch (e) {
        const err = e as ValidationError;
        expect(err.errors).toHaveLength(1);
        expect(err.errors[0].field).toBe('name');
        expect(err.errors[0].code).toBe('VALIDATION_ERROR');
      }
    });

    it('throws ValidationError when ingredients array is empty', async () => {
      const input = { ...validInput, ingredients: [] };
      await expect(service.createRecipe(userId, input)).rejects.toThrow(ValidationError);
      try {
        await service.createRecipe(userId, input);
      } catch (e) {
        const err = e as ValidationError;
        expect(err.errors.some((e) => e.field === 'ingredients')).toBe(true);
      }
    });

    it('throws ValidationError when servingSize is not a positive integer', async () => {
      const input = { ...validInput, servingSize: 0 };
      await expect(service.createRecipe(userId, input)).rejects.toThrow(ValidationError);
      try {
        await service.createRecipe(userId, input);
      } catch (e) {
        const err = e as ValidationError;
        expect(err.errors.some((e) => e.field === 'servingSize')).toBe(true);
      }
    });

    it('throws ValidationError with multiple errors for completely invalid input', async () => {
      const input: CreateRecipeInput = {
        name: '',
        ingredients: [],
        servingSize: -1,
      };
      try {
        await service.createRecipe(userId, input);
      } catch (e) {
        const err = e as ValidationError;
        expect(err.errors.length).toBeGreaterThanOrEqual(3);
      }
    });

    it('does not persist recipe when validation fails', async () => {
      const input = { ...validInput, name: '' };
      await expect(service.createRecipe(userId, input)).rejects.toThrow(ValidationError);
      const recipes = await service.listRecipes(userId);
      expect(recipes).toHaveLength(0);
    });
  });

  // --- getRecipe ---

  describe('getRecipe', () => {
    it('returns a recipe that exists for the user', async () => {
      const created = await service.createRecipe(userId, validInput);
      const fetched = await service.getRecipe(userId, created.recipeId);
      expect(fetched.recipeId).toBe(created.recipeId);
      expect(fetched.name).toBe(created.name);
    });

    it('throws NotFoundError for a non-existent recipe', async () => {
      await expect(service.getRecipe(userId, 'no-such-id')).rejects.toThrow(NotFoundError);
    });

    it('throws NotFoundError when recipe belongs to another user', async () => {
      const created = await service.createRecipe(userId, validInput);
      await expect(service.getRecipe('other-user', created.recipeId)).rejects.toThrow(NotFoundError);
    });
  });

  // --- listRecipes ---

  describe('listRecipes', () => {
    it('returns empty array when user has no recipes', async () => {
      const recipes = await service.listRecipes(userId);
      expect(recipes).toEqual([]);
    });

    it('returns only recipes belonging to the requesting user', async () => {
      await service.createRecipe(userId, validInput);
      await service.createRecipe('other-user', { ...validInput, name: 'Other Recipe' });
      const recipes = await service.listRecipes(userId);
      expect(recipes).toHaveLength(1);
      expect(recipes[0].name).toBe('Pasta Carbonara');
    });
  });

  // --- updateRecipe ---

  describe('updateRecipe', () => {
    it('updates recipe name', async () => {
      const created = await service.createRecipe(userId, validInput);
      const updated = await service.updateRecipe(userId, created.recipeId, { name: 'New Name' });
      expect(updated.name).toBe('New Name');
      expect(updated.recipeId).toBe(created.recipeId);
    });

    it('throws NotFoundError when recipe does not exist', async () => {
      await expect(service.updateRecipe(userId, 'no-such-id', { name: 'X' })).rejects.toThrow(NotFoundError);
    });

    it('throws NotFoundError when recipe belongs to another user', async () => {
      const created = await service.createRecipe(userId, validInput);
      await expect(service.updateRecipe('other-user', created.recipeId, { name: 'X' })).rejects.toThrow(NotFoundError);
    });

    it('throws ValidationError when updating name to empty string', async () => {
      const created = await service.createRecipe(userId, validInput);
      await expect(service.updateRecipe(userId, created.recipeId, { name: '' })).rejects.toThrow(ValidationError);
    });

    it('throws ValidationError when updating servingSize to non-positive', async () => {
      const created = await service.createRecipe(userId, validInput);
      await expect(service.updateRecipe(userId, created.recipeId, { servingSize: 0 })).rejects.toThrow(ValidationError);
    });

    it('throws ValidationError when updating ingredients to empty array', async () => {
      const created = await service.createRecipe(userId, validInput);
      await expect(service.updateRecipe(userId, created.recipeId, { ingredients: [] })).rejects.toThrow(ValidationError);
    });
  });

  // --- deleteRecipe ---

  describe('deleteRecipe', () => {
    it('deletes an existing recipe', async () => {
      const created = await service.createRecipe(userId, validInput);
      await service.deleteRecipe(userId, created.recipeId);
      await expect(service.getRecipe(userId, created.recipeId)).rejects.toThrow(NotFoundError);
    });

    it('throws NotFoundError when recipe does not exist', async () => {
      await expect(service.deleteRecipe(userId, 'no-such-id')).rejects.toThrow(NotFoundError);
    });

    it('throws NotFoundError when recipe belongs to another user', async () => {
      const created = await service.createRecipe(userId, validInput);
      await expect(service.deleteRecipe('other-user', created.recipeId)).rejects.toThrow(NotFoundError);
    });
  });
});
