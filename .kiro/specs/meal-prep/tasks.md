# Implementation Plan: MealPrep

## Overview

Implement the MealPrep serverless REST API incrementally: start with shared types and Prisma schema, then build each service layer (recipes → meal plan → grocery list) with its Lambda handler, followed by the authorizer, security infrastructure for credential rotation, and finally integration wiring. Each service is built with its handler and tested before moving to the next, ensuring no orphaned code.

## Tasks

- [x] 1. Set up project structure, shared types, and Prisma schema
  - [x] 1.1 Initialize the TypeScript project with dependencies
    - Initialize `package.json` with TypeScript, Prisma, `@prisma/client`, `fast-check`, `vitest` (or Jest), and AWS Lambda type definitions
    - Configure `tsconfig.json` for Node.js 18+ Lambda target
    - _Requirements: None (infrastructure)_
  - [x] 1.2 Define domain types and validation utilities
    - Create `src/types/domain.ts` with `Day`, `MealSlot`, `Ingredient`, `Recipe`, `MealPlanEntry`, `GroceryItem`, `GroceryList` types
    - Create `src/validation/validators.ts` with reusable validation functions for recipe input, serving size, day/slot enums
    - Create `src/utils/normalise.ts` with the `normalise(str)` function (trim + lowercase) and `itemKey(name, unit)` derivation
    - _Requirements: 1.2, 1.3, 2.2, 5.1, 5.2_
  - [x] 1.3 Create Prisma schema and generate client
    - Create `prisma/schema.prisma` with `Recipe`, `Ingredient`, `MealPlanEntry`, and `GroceryCheckItem` models as specified in the design
    - Run `prisma generate` to produce the typed client
    - _Requirements: 1.1, 2.1, 4.1_

- [x] 2. Implement Recipe service and Lambda handler
  - [x] 2.1 Implement the Repository layer for recipes
    - Create `src/db/repository.ts` with Prisma-backed implementations of `createRecipe`, `getRecipe`, `listRecipes`, `updateRecipe`, `deleteRecipe`
    - Ensure `deleteRecipe` relies on Prisma's `onDelete: Cascade` for ingredients and meal plan entries
    - _Requirements: 1.2, 1.4, 1.5_
  - [x] 2.2 Implement RecipeService
    - Create `src/recipes/service.ts` implementing `createRecipe`, `getRecipe`, `listRecipes`, `updateRecipe`, `deleteRecipe`
    - Enforce validation: non-empty name, at least one ingredient, positive integer serving size
    - Scope all operations to the authenticated `userId`
    - Return descriptive validation errors for invalid input
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6, 6.3_
  - [x] 2.3 Implement Recipe Lambda handler
    - Create `src/recipes/handler.ts` mapping API Gateway events to `RecipeService` methods
    - Extract `userId` from the authorizer context
    - Map Prisma `P2025` errors to HTTP 404, validation errors to HTTP 400
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6_

  - [ ]* 2.4 Write property test: Recipe persistence round-trip (Property 1)
    - **Property 1: Recipe persistence round-trip**
    - Use `fc.record` to generate arbitrary valid recipe inputs (non-empty name, ≥1 ingredient, positive serving size)
    - Assert that creating then retrieving returns equivalent data
    - **Validates: Requirements 1.2**
  - [ ]* 2.5 Write property test: Recipe isolation (Property 2)
    - **Property 2: Recipe isolation**
    - Generate two distinct `userId` strings; create recipes for each; assert listing for one user never returns the other's recipes
    - **Validates: Requirements 1.6, 6.3**
  - [ ]* 2.6 Write property test: Recipe deletion cascades to meal plan (Property 3)
    - **Property 3: Recipe deletion cascades to meal plan**
    - Create a recipe, assign it to arbitrary meal plan slots, delete the recipe, assert all referencing meal plan entries are removed and others are untouched
    - **Validates: Requirements 1.5**
  - [ ]* 2.7 Write unit tests for RecipeService
    - Test specific validation error messages (correct `code` and `field` values)
    - Test edge cases: recipe with exactly one ingredient, ingredient with quantity boundary values
    - _Requirements: 1.2, 1.3_

- [x] 3. Implement Meal Plan service and Lambda handler
  - [x] 3.1 Implement the Repository layer for meal plan
    - Add `getMealPlanEntries`, `upsertMealPlanEntry`, `deleteMealPlanEntry` to `src/db/repository.ts`
    - Use Prisma `upsert` with the `@@unique([userId, weekKey, day, slot])` constraint for atomic replace-or-create
    - _Requirements: 2.1, 2.2, 2.3, 2.4_
  - [x] 3.2 Implement MealPlanService
    - Create `src/meal-plan/service.ts` implementing `getMealPlan`, `assignSlot`, `clearSlot`
    - Validate that the referenced `recipeId` exists in the user's recipe library before assignment (return HTTP 422 if not)
    - Validate `day` is a valid Day enum, `slot` is a valid MealSlot enum
    - Validate `servingSize` is a positive integer
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 5.1, 5.2_
  - [x] 3.3 Implement Meal Plan Lambda handler
    - Create `src/meal-plan/handler.ts` mapping API Gateway events to `MealPlanService` methods
    - Extract `userId` from authorizer context; parse `day` and `slot` from path parameters
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_
  - [ ]* 3.4 Write property test: Meal slot assignment replaces without duplication (Property 4)
    - **Property 4: Meal slot assignment replaces without duplication**
    - Assign recipe A to a slot, then assign recipe B to the same slot; assert exactly one entry exists for that slot containing recipe B
    - **Validates: Requirements 2.3**
  - [ ]* 3.5 Write property test: Invalid serving size is rejected (Property 9)
    - **Property 9: Invalid serving size is rejected**
    - Generate serving sizes < 1, 0, negative, and non-integer floats via `fc.oneof`; assert validation error and no state change
    - **Validates: Requirements 5.2**
  - [ ]* 3.6 Write unit tests for MealPlanService
    - Test error when assigning a non-existent recipe (HTTP 422)
    - Test clearing a slot preserves other slots
    - Test `weekKey` computation for boundary dates (Sunday/Monday rollover)
    - _Requirements: 2.3, 2.4, 2.6_

- [x] 4. Checkpoint
  - Ensure all tests pass, ask the user if questions arise.

- [x] 5. Implement Grocery List service and Lambda handler
  - [x] 5.1 Implement the ingredient aggregator pure function
    - Create `src/grocery-list/aggregator.ts` with `aggregateIngredients(scaled: ScaledIngredient[]): GroceryItem[]`
    - Normalise ingredient name and unit (trim + lowercase) before grouping
    - Sum quantities for matching `(name, unit)` pairs
    - Derive deterministic `itemKey` as `normalise(name)#normalise(unit)`
    - _Requirements: 3.1, 3.2, 3.5, 5.4_
  - [ ]* 5.2 Write property test: Grocery list computation correctness (Property 5)
    - **Property 5: Grocery list computation correctness (scaling and aggregation)**
    - Generate arbitrary meal plan entries with overlapping ingredients and varying serving sizes
    - Assert exactly one item per unique `(normalised name, normalised unit)` pair with correct summed quantity: `Σ (base_qty / recipe_serving_size) × slot_serving_size`
    - **Validates: Requirements 3.1, 3.2, 3.5, 5.3, 5.4**
  - [ ]* 5.3 Write property test: Empty meal plan yields empty grocery list (Property 6)
    - **Property 6: Empty meal plan yields empty grocery list**
    - Assert that an empty meal plan always produces an empty items array
    - **Validates: Requirements 3.3**
  - [x] 5.4 Implement the Repository layer for grocery check-off
    - Add `getCheckedItems`, `upsertCheckedItem`, `resetCheckedItems` to `src/db/repository.ts`
    - _Requirements: 4.1, 4.2, 4.3, 4.5_
  - [x] 5.5 Implement GroceryListService
    - Create `src/grocery-list/service.ts` implementing `computeGroceryList`, `setCheckedState`, `resetCheckedState`
    - `computeGroceryList`: fetch meal plan entries → fetch referenced recipes → scale ingredients → call `aggregateIngredients` → merge check-off state
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 4.1, 4.2, 4.3, 4.4, 4.5, 5.3, 5.4_
  - [x] 5.6 Implement Grocery List Lambda handler
    - Create `src/grocery-list/handler.ts` mapping API Gateway events to `GroceryListService` methods
    - `GET /grocery-list` → `computeGroceryList`
    - `PATCH /grocery-list/items/{itemKey}/check` → `setCheckedState`
    - `POST /grocery-list/reset` → `resetCheckedState`
    - _Requirements: 3.1, 4.1, 4.2, 4.5_
  - [ ]* 5.7 Write property test: Grocery check-off toggle round-trip (Property 7)
    - **Property 7: Grocery check-off toggle round-trip**
    - Mark an item checked then unchecked (and vice versa); assert final state matches the last operation regardless of initial state
    - **Validates: Requirements 4.1, 4.2**
  - [ ]* 5.8 Write property test: Grocery list reset clears all items (Property 8)
    - **Property 8: Grocery list reset clears all items**
    - Generate arbitrary sets of checked/unchecked items; reset; assert all items are unchecked
    - **Validates: Requirements 4.5**
  - [ ]* 5.9 Write unit tests for GroceryListService and aggregator
    - Test `normalise` function: whitespace, casing, special characters
    - Test aggregator with single ingredient, multiple same-name ingredients, mixed units
    - Test grocery list reflects updated meal plan on next request
    - _Requirements: 3.1, 3.2, 3.4, 3.5_

- [x] 6. Checkpoint
  - Ensure all tests pass, ask the user if questions arise.

- [x] 7. Implement Lambda Authorizer
  - [x] 7.1 Implement JWT validation Lambda authorizer
    - Create `src/authorizer/handler.ts` that validates `Authorization: Bearer <token>` header
    - On valid token: return IAM Allow policy with `userId` injected into request context
    - On invalid/missing/expired token: return 401 Unauthorized
    - _Requirements: 6.1, 6.2_
  - [ ]* 7.2 Write property test: Unauthenticated requests are rejected (Property 10)
    - **Property 10: Unauthenticated requests are rejected**
    - Generate arbitrary malformed, missing, and expired tokens; assert all return 401 and no data is returned or modified
    - **Validates: Requirements 6.1, 6.2**
  - [ ]* 7.3 Write unit tests for Lambda authorizer
    - Test valid token returns Allow policy with correct `userId`
    - Test expired token returns 401
    - Test missing Authorization header returns 401
    - Test malformed token (not JWT format) returns 401
    - _Requirements: 6.1, 6.2_

- [x] 8. Implement security infrastructure for credential rotation
  - [x] 8.1 Implement API key rotation Lambda and DynamoDB table
    - Create DynamoDB table definition for `apiKey → userId` mapping with TTL attribute
    - Create `src/security/api-key-rotation.ts` Lambda that generates new API keys, stores them in DynamoDB, and marks old keys with a 7-day TTL grace period
    - Create EventBridge rule to trigger rotation Lambda on a 90-day schedule
    - _Requirements: Design — Secrets Rotation & Credential Compromise Policy (API Key Rotation)_
  - [x] 8.2 Implement admin API key revocation endpoint
    - Create `POST /admin/api-keys/{userId}/revoke` handler that immediately deletes the API key from DynamoDB
    - Ensure the endpoint is restricted to admin-authenticated callers
    - _Requirements: Design — API Key Rotation (immediate revocation)_
  - [x] 8.3 Configure DATABASE_URL rotation via AWS Secrets Manager
    - Create Secrets Manager secret resource for `DATABASE_URL` with automatic rotation enabled
    - Configure rotation Lambda using the Secrets Manager RDS rotation template (alternating users strategy)
    - Set rotation interval to 30 days
    - Ensure Prisma Client reconnects on next Lambda cold start after rotation
    - _Requirements: Design — DATABASE_URL Rotation_
  - [ ]* 8.4 Write unit tests for API key rotation and revocation
    - Test rotation Lambda generates a new key and sets TTL on the old key
    - Test revocation endpoint deletes the key immediately
    - Test expired keys (past TTL) are not resolved during authentication
    - _Requirements: Design — API Key Rotation_

- [x] 9. Checkpoint
  - Ensure all tests pass, ask the user if questions arise.

- [x] 10. Integration wiring and final validation
  - [x] 10.1 Wire API Gateway routes to Lambda handlers
    - Configure API Gateway REST API with all routes from the design (recipes, meal-plan, grocery-list, admin)
    - Attach the Lambda authorizer to all non-admin routes
    - Configure CORS and request/response mappings
    - _Requirements: 6.1, 6.2_
  - [ ]* 10.2 Write integration tests
    - Test end-to-end flow: create recipe → assign to meal plan → generate grocery list → check off items → reset
    - Test cascade delete: create recipe → assign to meal plan → delete recipe → verify meal plan entries removed
    - Test authentication: valid token succeeds, invalid token returns 401
    - Test grocery list check-off state persists across separate Lambda invocations
    - Test Prisma migrations apply cleanly to a fresh database
    - _Requirements: 1.2, 1.5, 2.2, 3.1, 4.1, 4.5, 6.1, 6.2_

- [x] 11. Final checkpoint
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP
- Each task references specific requirements for traceability
- Checkpoints ensure incremental validation
- Property tests validate universal correctness properties from the design document
- Unit tests validate specific examples and edge cases
- Security tasks (8.x) cover API key rotation with grace period and DB credential rotation via Secrets Manager as requested
