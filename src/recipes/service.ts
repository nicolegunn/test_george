// src/recipes/service.ts — Recipe service layer

import type { Repository } from '../db/repository';
import type { Recipe, CreateRecipeInput, UpdateRecipeInput } from '../types/domain';
import { validateCreateRecipeInput, validateUpdateRecipeInput } from '../validation/validators';
import { ValidationError, NotFoundError } from '../errors';

export interface RecipeService {
  createRecipe(userId: string, input: CreateRecipeInput): Promise<Recipe>;
  getRecipe(userId: string, recipeId: string): Promise<Recipe>;
  listRecipes(userId: string): Promise<Recipe[]>;
  updateRecipe(userId: string, recipeId: string, input: UpdateRecipeInput): Promise<Recipe>;
  deleteRecipe(userId: string, recipeId: string): Promise<void>;
}

export function createRecipeService(repo: Repository): RecipeService {
  return {
    async createRecipe(userId: string, input: CreateRecipeInput): Promise<Recipe> {
      const errors = validateCreateRecipeInput(input);
      if (errors.length > 0) {
        throw new ValidationError(errors);
      }

      return repo.createRecipe({
        userId,
        name: input.name,
        ingredients: input.ingredients,
        servingSize: input.servingSize,
        instructions: input.instructions,
      });
    },

    async getRecipe(userId: string, recipeId: string): Promise<Recipe> {
      const recipe = await repo.getRecipe(userId, recipeId);
      if (!recipe) {
        throw new NotFoundError('Recipe', recipeId);
      }
      return recipe;
    },

    async listRecipes(userId: string): Promise<Recipe[]> {
      return repo.listRecipes(userId);
    },

    async updateRecipe(userId: string, recipeId: string, input: UpdateRecipeInput): Promise<Recipe> {
      const errors = validateUpdateRecipeInput(input);
      if (errors.length > 0) {
        throw new ValidationError(errors);
      }

      // Verify the recipe exists and belongs to this user
      const existing = await repo.getRecipe(userId, recipeId);
      if (!existing) {
        throw new NotFoundError('Recipe', recipeId);
      }

      return repo.updateRecipe(userId, recipeId, {
        name: input.name,
        ingredients: input.ingredients,
        servingSize: input.servingSize,
        instructions: input.instructions,
      });
    },

    async deleteRecipe(userId: string, recipeId: string): Promise<void> {
      // Verify the recipe exists and belongs to this user
      const existing = await repo.getRecipe(userId, recipeId);
      if (!existing) {
        throw new NotFoundError('Recipe', recipeId);
      }

      await repo.deleteRecipe(userId, recipeId);
    },
  };
}
