// src/db/repository.ts — Prisma-backed repository layer

import { PrismaClient } from '@prisma/client';
import type {
  Recipe,
  Ingredient,
  Day,
  MealSlot,
  MealPlanEntry,
} from '../types/domain';

// --- Repository input types ---

export interface CreateRecipeData {
  userId: string;
  name: string;
  ingredients: Ingredient[];
  servingSize: number;
  instructions?: string;
}

export interface UpdateRecipeData {
  name?: string;
  ingredients?: Ingredient[];
  servingSize?: number;
  instructions?: string;
}

export interface UpsertMealPlanEntryData {
  userId: string;
  weekKey: string;
  day: Day;
  slot: MealSlot;
  recipeId: string;
  servingSize: number;
}

// --- Repository interface ---

export interface Repository {
  // Recipes
  createRecipe(data: CreateRecipeData): Promise<Recipe>;
  getRecipe(userId: string, recipeId: string): Promise<Recipe | null>;
  listRecipes(userId: string): Promise<Recipe[]>;
  updateRecipe(userId: string, recipeId: string, data: UpdateRecipeData): Promise<Recipe>;
  deleteRecipe(userId: string, recipeId: string): Promise<void>;

  // Meal Plan (stubs for later tasks)
  getMealPlanEntries(userId: string, weekKey: string): Promise<MealPlanEntry[]>;
  upsertMealPlanEntry(data: UpsertMealPlanEntryData): Promise<MealPlanEntry>;
  deleteMealPlanEntry(userId: string, weekKey: string, day: Day, slot: MealSlot): Promise<void>;

  // Grocery Check-off (stubs for later tasks)
  getCheckedItems(userId: string, weekKey: string): Promise<{ itemKey: string; checked: boolean }[]>;
  upsertCheckedItem(userId: string, weekKey: string, itemKey: string, checked: boolean): Promise<void>;
  resetCheckedItems(userId: string, weekKey: string): Promise<void>;
}

// --- Prisma model to domain type mapper ---

interface PrismaRecipeWithIngredients {
  id: string;
  userId: string;
  name: string;
  servingSize: number;
  instructions: string | null;
  createdAt: Date;
  updatedAt: Date;
  ingredients: {
    name: string;
    quantity: number;
    unit: string;
  }[];
}

function mapPrismaRecipeToDomain(r: PrismaRecipeWithIngredients): Recipe {
  return {
    recipeId: r.id,
    userId: r.userId,
    name: r.name,
    ingredients: r.ingredients.map((i) => ({
      name: i.name,
      quantity: i.quantity,
      unit: i.unit,
    })),
    servingSize: r.servingSize,
    instructions: r.instructions ?? undefined,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

// --- Singleton PrismaClient with reconnection support ---
//
// After a Secrets Manager rotation the cached DATABASE_URL becomes stale.
// On the next Lambda cold start the env var is refreshed automatically, but
// a *warm* invocation may still hold the old PrismaClient.  `resetPrismaClient`
// discards the cached instance so the next call to `getPrismaClient` creates a
// fresh connection with the current credentials.
//
// `withPrismaReconnect` wraps a database operation and transparently retries
// once after resetting the client when a connection-level error is detected
// (e.g. invalid password after rotation).

let prismaInstance: PrismaClient | null = null;

export function getPrismaClient(): PrismaClient {
  if (!prismaInstance) {
    prismaInstance = new PrismaClient();
  }
  return prismaInstance;
}

/**
 * Discard the cached PrismaClient so the next `getPrismaClient()` call
 * creates a fresh instance.  Call this when credentials have been rotated
 * and the existing connection is no longer valid.
 */
export async function resetPrismaClient(): Promise<void> {
  if (prismaInstance) {
    try {
      await prismaInstance.$disconnect();
    } catch {
      // best-effort disconnect; the connection may already be broken
    }
    prismaInstance = null;
  }
}

/** Error codes that indicate a stale / invalid database connection. */
const CONNECTION_ERROR_CODES = new Set([
  'P1001', // Can't reach database server
  'P1002', // Database server timed out
  'P1003', // Database does not exist (can surface during user swap)
  'P1008', // Operations timed out
  'P1017', // Server has closed the connection
]);

function isConnectionError(error: unknown): boolean {
  if (error && typeof error === 'object' && 'code' in error) {
    return CONNECTION_ERROR_CODES.has((error as { code: string }).code);
  }
  return false;
}

/**
 * Execute a database operation with automatic reconnection on credential
 * rotation errors.  If the first attempt fails with a connection-level
 * Prisma error the client is reset and the operation is retried once.
 */
export async function withPrismaReconnect<T>(
  operation: (prisma: PrismaClient) => Promise<T>,
): Promise<T> {
  try {
    return await operation(getPrismaClient());
  } catch (error) {
    if (isConnectionError(error)) {
      await resetPrismaClient();
      return await operation(getPrismaClient());
    }
    throw error;
  }
}

// --- PrismaRepository implementation ---

export class PrismaRepository implements Repository {
  constructor(private readonly prisma: PrismaClient) {}

  async createRecipe(data: CreateRecipeData): Promise<Recipe> {
    const recipe = await this.prisma.recipe.create({
      data: {
        userId: data.userId,
        name: data.name,
        servingSize: data.servingSize,
        instructions: data.instructions,
        ingredients: {
          create: data.ingredients.map((i) => ({
            name: i.name,
            quantity: i.quantity,
            unit: i.unit,
          })),
        },
      },
      include: { ingredients: true },
    });
    return mapPrismaRecipeToDomain(recipe);
  }

  async getRecipe(userId: string, recipeId: string): Promise<Recipe | null> {
    const recipe = await this.prisma.recipe.findFirst({
      where: { id: recipeId, userId },
      include: { ingredients: true },
    });
    return recipe ? mapPrismaRecipeToDomain(recipe) : null;
  }

  async listRecipes(userId: string): Promise<Recipe[]> {
    const recipes = await this.prisma.recipe.findMany({
      where: { userId },
      include: { ingredients: true },
      orderBy: { createdAt: 'desc' },
    });
    return recipes.map(mapPrismaRecipeToDomain);
  }

  async updateRecipe(userId: string, recipeId: string, data: UpdateRecipeData): Promise<Recipe> {
    // Delete existing ingredients and recreate if new ingredients are provided
    const updateData: Record<string, unknown> = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.servingSize !== undefined) updateData.servingSize = data.servingSize;
    if (data.instructions !== undefined) updateData.instructions = data.instructions;

    if (data.ingredients !== undefined) {
      // Delete old ingredients and create new ones in a transaction
      const recipe = await this.prisma.$transaction(async (tx) => {
        await tx.ingredient.deleteMany({ where: { recipeId } });
        return tx.recipe.update({
          where: { id: recipeId, userId },
          data: {
            ...updateData,
            ingredients: {
              create: data.ingredients!.map((i) => ({
                name: i.name,
                quantity: i.quantity,
                unit: i.unit,
              })),
            },
          },
          include: { ingredients: true },
        });
      });
      return mapPrismaRecipeToDomain(recipe);
    }

    const recipe = await this.prisma.recipe.update({
      where: { id: recipeId, userId },
      data: updateData,
      include: { ingredients: true },
    });
    return mapPrismaRecipeToDomain(recipe);
  }

  async deleteRecipe(userId: string, recipeId: string): Promise<void> {
    // Cascade handles ingredients and meal plan entries via onDelete: Cascade
    await this.prisma.recipe.delete({
      where: { id: recipeId, userId },
    });
  }

  // --- Meal Plan ---

  async getMealPlanEntries(userId: string, weekKey: string): Promise<MealPlanEntry[]> {
    const entries = await this.prisma.mealPlanEntry.findMany({
      where: { userId, weekKey },
      include: { recipe: true },
    });
    return entries.map((e) => ({
      userId: e.userId,
      weekKey: e.weekKey,
      day: e.day as Day,
      slot: e.slot as MealSlot,
      recipeId: e.recipeId,
      recipeName: e.recipe.name,
      servingSize: e.servingSize,
    }));
  }

  async upsertMealPlanEntry(data: UpsertMealPlanEntryData): Promise<MealPlanEntry> {
    const entry = await this.prisma.mealPlanEntry.upsert({
      where: {
        userId_weekKey_day_slot: {
          userId: data.userId,
          weekKey: data.weekKey,
          day: data.day,
          slot: data.slot,
        },
      },
      update: {
        recipeId: data.recipeId,
        servingSize: data.servingSize,
      },
      create: {
        userId: data.userId,
        weekKey: data.weekKey,
        day: data.day,
        slot: data.slot,
        recipeId: data.recipeId,
        servingSize: data.servingSize,
      },
      include: { recipe: true },
    });
    return {
      userId: entry.userId,
      weekKey: entry.weekKey,
      day: entry.day as Day,
      slot: entry.slot as MealSlot,
      recipeId: entry.recipeId,
      recipeName: entry.recipe.name,
      servingSize: entry.servingSize,
    };
  }

  async deleteMealPlanEntry(userId: string, weekKey: string, day: Day, slot: MealSlot): Promise<void> {
    await this.prisma.mealPlanEntry.delete({
      where: {
        userId_weekKey_day_slot: {
          userId,
          weekKey,
          day,
          slot,
        },
      },
    });
  }

  // --- Grocery Check-off ---

  async getCheckedItems(userId: string, weekKey: string): Promise<{ itemKey: string; checked: boolean }[]> {
    const items = await this.prisma.groceryCheckItem.findMany({
      where: { userId, weekKey },
      select: { itemKey: true, checked: true },
    });
    return items.map((i) => ({ itemKey: i.itemKey, checked: i.checked }));
  }

  async upsertCheckedItem(userId: string, weekKey: string, itemKey: string, checked: boolean): Promise<void> {
    await this.prisma.groceryCheckItem.upsert({
      where: {
        userId_weekKey_itemKey: { userId, weekKey, itemKey },
      },
      update: { checked },
      create: { userId, weekKey, itemKey, checked },
    });
  }

  async resetCheckedItems(userId: string, weekKey: string): Promise<void> {
    await this.prisma.groceryCheckItem.deleteMany({
      where: { userId, weekKey },
    });
  }
}
