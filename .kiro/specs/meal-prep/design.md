# Design Document: MealPrep

## Overview

MealPrep is a serverless REST API that enables busy professionals to manage a personal recipe library, plan weekly meals on a calendar, and automatically generate a consolidated, check-off-able grocery list. The MVP targets sub-5-minute weekly planning and covers six capability areas: recipe library management, weekly meal calendar, auto-generated grocery lists, grocery list check-off, serving size adjustment, and user authentication with data isolation.

The system is built on TypeScript/Node.js with a fully serverless AWS architecture. All business logic lives in Lambda functions exposed through API Gateway. PostgreSQL provides the persistence layer via Prisma as the ORM/query builder, using a normalized relational schema that maps naturally to the domain entities.

**Key design decisions:**

- **PostgreSQL + Prisma** — a normalized relational schema with foreign-key constraints and Prisma-generated type-safe client. This provides referential integrity (e.g. cascade deletes), familiar SQL semantics, and straightforward migration management via `prisma migrate`.
- **On-demand grocery list computation** — the grocery list is computed at request time by aggregating and scaling ingredients from the active meal plan. This avoids maintaining a separate derived data store and keeps the data model simple.
- **Stateless Lambda handlers** — each Lambda function is a thin adapter that validates input, delegates to a pure service layer, and returns a response. The service layer is independently testable.
- **JWT-based authentication via API Gateway authorizer** — a Lambda authorizer validates tokens on every request, extracting the `userId` that scopes all data operations.

---

## Architecture

```mermaid
graph TD
    Client["Client (Web / Mobile)"]
    APIGW["API Gateway (REST)"]
    Auth["Lambda Authorizer\n(JWT validation)"]
    RecipeFn["Recipe Lambda\n(CRUD)"]
    MealPlanFn["Meal Plan Lambda\n(CRUD)"]
    GroceryFn["Grocery List Lambda\n(compute + check-off)"]
    PG["PostgreSQL\n(RDS / Aurora Serverless)"]

    Client -->|HTTPS| APIGW
    APIGW -->|every request| Auth
    Auth -->|userId context| APIGW
    APIGW --> RecipeFn
    APIGW --> MealPlanFn
    APIGW --> GroceryFn
    RecipeFn -->|Prisma Client| PG
    MealPlanFn -->|Prisma Client| PG
    GroceryFn -->|Prisma Client| PG
```

### API Routes

| Method | Path | Lambda | Description |
|--------|------|--------|-------------|
| POST | `/recipes` | RecipeFn | Create recipe |
| GET | `/recipes` | RecipeFn | List user's recipes |
| GET | `/recipes/{recipeId}` | RecipeFn | Get single recipe |
| PUT | `/recipes/{recipeId}` | RecipeFn | Update recipe |
| DELETE | `/recipes/{recipeId}` | RecipeFn | Delete recipe (cascades to meal plan) |
| GET | `/meal-plan` | MealPlanFn | Get current week's meal plan |
| PUT | `/meal-plan/{day}/{slot}` | MealPlanFn | Assign or update a meal slot |
| DELETE | `/meal-plan/{day}/{slot}` | MealPlanFn | Clear a meal slot |
| GET | `/grocery-list` | GroceryFn | Compute and return grocery list |
| PATCH | `/grocery-list/items/{itemKey}/check` | GroceryFn | Toggle check-off state |
| POST | `/grocery-list/reset` | GroceryFn | Reset all items to unchecked |

---

## Components and Interfaces

### Lambda Authorizer

Validates the `Authorization: Bearer <token>` header on every API Gateway request. On success it returns an IAM policy that allows the request and injects `userId` into the request context. On failure it returns a 401 response.

```typescript
// src/authorizer/handler.ts
export async function handler(event: APIGatewayTokenAuthorizerEvent): Promise<APIGatewayAuthorizerResult>
```

### Recipe Service

Encapsulates all recipe library business logic. Operates on `userId`-scoped data.

```typescript
// src/recipes/service.ts
export interface RecipeService {
  createRecipe(userId: string, input: CreateRecipeInput): Promise<Recipe>;
  getRecipe(userId: string, recipeId: string): Promise<Recipe>;
  listRecipes(userId: string): Promise<Recipe[]>;
  updateRecipe(userId: string, recipeId: string, input: UpdateRecipeInput): Promise<Recipe>;
  deleteRecipe(userId: string, recipeId: string): Promise<void>; // cascades meal plan entries
}
```

### Meal Plan Service

Manages weekly meal slot assignments. Validates that referenced recipes exist in the user's library.

```typescript
// src/meal-plan/service.ts
export interface MealPlanService {
  getMealPlan(userId: string, weekKey: string): Promise<MealPlan>;
  assignSlot(userId: string, input: AssignSlotInput): Promise<MealPlanEntry>;
  clearSlot(userId: string, day: Day, slot: MealSlot): Promise<void>;
}
```

### Grocery List Service

Computes the grocery list on demand by reading all meal plan entries for the current week, fetching the referenced recipes, scaling ingredient quantities, and aggregating by ingredient name + unit. Also manages check-off state.

```typescript
// src/grocery-list/service.ts
export interface GroceryListService {
  computeGroceryList(userId: string, weekKey: string): Promise<GroceryList>;
  setCheckedState(userId: string, weekKey: string, itemKey: string, checked: boolean): Promise<void>;
  resetCheckedState(userId: string, weekKey: string): Promise<void>;
}
```

### Ingredient Aggregator (pure function)

A pure, stateless function that takes a list of `ScaledIngredient` entries and returns a consolidated `GroceryItem[]`. This is the core computation logic and is the primary target for property-based testing.

```typescript
// src/grocery-list/aggregator.ts
export function aggregateIngredients(scaled: ScaledIngredient[]): GroceryItem[];

export interface ScaledIngredient {
  name: string;       // normalised to lowercase-trimmed
  quantity: number;   // base quantity × scaling factor
  unit: string;       // normalised to lowercase-trimmed
}
```

### Repository (Prisma-backed)

A single repository module wraps all Prisma Client operations. It is injected into services to allow mocking in tests. The Prisma Client is generated from the schema and provides full TypeScript type safety.

```typescript
// src/db/repository.ts
import { PrismaClient } from '@prisma/client';

export interface Repository {
  // Recipes
  createRecipe(data: CreateRecipeData): Promise<Recipe>;
  getRecipe(userId: string, recipeId: string): Promise<Recipe | null>;
  listRecipes(userId: string): Promise<Recipe[]>;
  updateRecipe(userId: string, recipeId: string, data: UpdateRecipeData): Promise<Recipe>;
  deleteRecipe(userId: string, recipeId: string): Promise<void>; // cascades via FK

  // Meal Plan
  getMealPlanEntries(userId: string, weekKey: string): Promise<MealPlanEntry[]>;
  upsertMealPlanEntry(data: UpsertMealPlanEntryData): Promise<MealPlanEntry>;
  deleteMealPlanEntry(userId: string, weekKey: string, day: Day, slot: MealSlot): Promise<void>;

  // Grocery Check-off
  getCheckedItems(userId: string, weekKey: string): Promise<GroceryCheckItem[]>;
  upsertCheckedItem(userId: string, weekKey: string, itemKey: string, checked: boolean): Promise<void>;
  resetCheckedItems(userId: string, weekKey: string): Promise<void>;
}
```

---

## Data Models

### Prisma Schema

The persistence layer uses a normalized relational schema managed by Prisma. Migrations are handled via `prisma migrate dev` (development) and `prisma migrate deploy` (production).

```prisma
// prisma/schema.prisma

generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

model Recipe {
  id           String         @id @default(uuid())
  userId       String
  name         String
  servingSize  Int
  instructions String?
  createdAt    DateTime       @default(now())
  updatedAt    DateTime       @updatedAt
  ingredients  Ingredient[]
  mealPlanEntries MealPlanEntry[]

  @@index([userId])
}

model Ingredient {
  id       String  @id @default(uuid())
  recipeId String
  name     String
  quantity Float
  unit     String
  recipe   Recipe  @relation(fields: [recipeId], references: [id], onDelete: Cascade)

  @@index([recipeId])
}

model MealPlanEntry {
  id          String   @id @default(uuid())
  userId      String
  weekKey     String   // ISO week string, e.g. "2025-W28"
  day         String   // Day enum value
  slot        String   // MealSlot enum value
  recipeId    String
  servingSize Int
  recipe      Recipe   @relation(fields: [recipeId], references: [id], onDelete: Cascade)

  @@unique([userId, weekKey, day, slot])
  @@index([userId, weekKey])
}

model GroceryCheckItem {
  id      String  @id @default(uuid())
  userId  String
  weekKey String
  itemKey String  // deterministic: normalise(name)#normalise(unit)
  checked Boolean @default(false)

  @@unique([userId, weekKey, itemKey])
  @@index([userId, weekKey])
}
```

**Key schema decisions:**

- `Ingredient` rows are owned by a `Recipe` with `onDelete: Cascade` — deleting a recipe removes its ingredients automatically.
- `MealPlanEntry` has a foreign key to `Recipe` with `onDelete: Cascade` — deleting a recipe removes all meal plan entries that reference it, satisfying Requirement 1.5 without application-level batch deletes.
- The `@@unique([userId, weekKey, day, slot])` constraint on `MealPlanEntry` enforces one entry per slot and enables an `upsert` for slot assignment (Requirement 2.3).
- `GroceryCheckItem` stores only the check-off state; the grocery list itself is always computed on demand from `MealPlanEntry` + `Recipe` + `Ingredient`.

### TypeScript Domain Types

```typescript
// src/types/domain.ts

export type Day = 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday';
export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export interface Ingredient {
  name: string;       // non-empty string
  quantity: number;   // positive number
  unit: string;       // non-empty string (e.g. "g", "ml", "cup")
}

export interface Recipe {
  recipeId: string;
  userId: string;
  name: string;           // non-empty
  ingredients: Ingredient[];  // at least one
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
  recipeName: string;     // denormalised for read efficiency
  servingSize: number;    // positive integer, defaults to recipe's servingSize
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
```

### Ingredient Scaling Formula

Per Requirement 5.4:

```
scaledQuantity = (ingredient.quantity / recipe.servingSize) × mealPlanEntry.servingSize
```

Aggregation groups by `normalise(name) + normalise(unit)` where `normalise` trims whitespace and lowercases. Quantities within a group are summed.

### Validation Rules

| Field | Rule |
|-------|------|
| Recipe name | Non-empty string after trim |
| Recipe ingredients | Array with at least one element |
| Ingredient name | Non-empty string after trim |
| Ingredient quantity | Positive finite number |
| Ingredient unit | Non-empty string after trim |
| Recipe servingSize | Positive integer (≥ 1) |
| MealPlanEntry servingSize | Positive integer (≥ 1) |
| Day | One of the seven Day enum values |
| MealSlot | One of the four MealSlot enum values |

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

**Property reflection note:** Properties 5 and 6 from the initial analysis (ingredient scaling and ingredient aggregation) were consolidated into a single comprehensive property (Property 5 below) because both target the same `aggregateIngredients` pure function and one subsumes the other — a test that verifies correct scaled quantities for overlapping ingredients necessarily validates both the scaling formula and the deduplication behaviour.

---

### Property 1: Recipe persistence round-trip

*For any* valid recipe input (non-empty name, at least one ingredient, positive serving size), creating a recipe and then retrieving it by the returned identifier SHALL return a recipe with equivalent name, ingredients, and serving size.

**Validates: Requirements 1.2**

---

### Property 2: Recipe isolation

*For any* two distinct users, recipes created by one user SHALL NOT appear in the recipe list of the other user, and operations performed by one user SHALL NOT affect the other user's recipe data.

**Validates: Requirements 1.6, 6.3**

---

### Property 3: Recipe deletion cascades to meal plan

*For any* meal plan that contains one or more entries referencing a given recipe, deleting that recipe SHALL result in all those meal plan entries being removed and no other entries being affected.

**Validates: Requirements 1.5**

---

### Property 4: Meal slot assignment replaces without duplication

*For any* meal plan and any meal slot, assigning recipe A then assigning recipe B to the same slot SHALL result in exactly one entry for that slot containing recipe B, with no trace of recipe A remaining.

**Validates: Requirements 2.3**

---

### Property 5: Grocery list computation correctness (scaling and aggregation)

*For any* set of meal plan entries with associated recipes and ingredients, the generated grocery list SHALL contain exactly one item per unique (normalised name, normalised unit) pair, where each item's quantity equals the sum of `(base_quantity / recipe_serving_size) × slot_serving_size` across all entries that contribute that ingredient.

**Validates: Requirements 3.1, 3.2, 3.5, 5.3, 5.4**

---

### Property 6: Empty meal plan yields empty grocery list

*For any* user with no assigned meal slots in the current week, requesting the grocery list SHALL return an empty items array.

**Validates: Requirements 3.3**

---

### Property 7: Grocery check-off toggle round-trip

*For any* grocery item, marking it checked then unchecked SHALL return the item to unchecked state, and marking it unchecked then checked SHALL return it to checked state — regardless of the item's initial state.

**Validates: Requirements 4.1, 4.2**

---

### Property 8: Grocery list reset clears all items

*For any* grocery list with any combination of checked and unchecked items, resetting the list SHALL set every item to unchecked.

**Validates: Requirements 4.5**

---

### Property 9: Invalid serving size is rejected

*For any* serving size value that is less than 1 or is not an integer (including 0, negative numbers, and non-integer floats), the system SHALL reject the update with a validation error and the stored serving size SHALL remain unchanged.

**Validates: Requirements 5.2**

---

### Property 10: Unauthenticated requests are rejected

*For any* API request made without a valid authentication token (missing, expired, or malformed), the system SHALL return HTTP 401 and SHALL NOT return or modify any user data.

**Validates: Requirements 6.1, 6.2**

---

## Error Handling

### Secrets Rotation & Credential Compromise Policy

*Added per security design review (NON_COMPLIANT finding).*

#### API Key Rotation
- API keys are stored in a DynamoDB table mapping `apiKey → userId`
- A rotation Lambda runs on a 90-day schedule (EventBridge rule) to generate new keys and notify users
- Old keys remain valid for a 7-day grace period after rotation, then are revoked
- An admin endpoint `POST /admin/api-keys/{userId}/revoke` immediately invalidates a key

#### DATABASE_URL Rotation
- `DATABASE_URL` is stored in AWS Secrets Manager with automatic rotation enabled
- Rotation Lambda uses the Secrets Manager RDS rotation template (alternating users strategy)
- Rotation interval: 30 days
- Prisma Client reconnects automatically on next invocation after rotation (Lambda cold start)

#### Credential Compromise Runbook
1. **Detection**: CloudWatch alarm on unusual API activity (spike in 401s, cross-user access attempts)
2. **Immediate response**: Revoke the compromised API key via admin endpoint; if DB credentials, trigger immediate Secrets Manager rotation
3. **Investigation**: Review CloudTrail and Lambda Powertools structured logs using correlation IDs
4. **Recovery**: Issue new credentials to affected users; verify no data exfiltration via audit log
5. **Post-incident**: Update rotation schedule if needed; document in Decision Log

### Validation Errors (HTTP 400)

Returned when request input fails domain validation rules. The response body includes a machine-readable `code` and a human-readable `message`.

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Recipe must have at least one ingredient",
    "field": "ingredients"
  }
}
```

Validation errors are produced by the service layer before any persistence operation, ensuring no partial writes occur.

### Not Found (HTTP 404)

Returned when a resource does not exist for the authenticated user. The same response is returned whether the resource does not exist or belongs to another user (to avoid information leakage).

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Recipe not found"
  }
}
```

### Conflict / Reference Error (HTTP 422)

Returned when a meal plan assignment references a recipe that does not exist in the user's library (Requirement 2.6).

```json
{
  "error": {
    "code": "INVALID_REFERENCE",
    "message": "Recipe 'abc123' does not exist in your recipe library"
  }
}
```

### Authentication Error (HTTP 401)

Returned by the Lambda authorizer when the token is missing, expired, or invalid.

```json
{
  "error": {
    "code": "UNAUTHORIZED",
    "message": "Invalid or missing authentication token"
  }
}
```

### Internal Server Error (HTTP 500)

Unexpected errors are caught at the Lambda handler boundary, logged (with correlation ID), and returned as a generic 500 to avoid leaking implementation details.

### Error Handling Strategy

- All validation is performed in the service layer before any database write.
- Prisma's `upsert` is used for slot assignment, ensuring atomic replace-or-create behaviour without a separate read-then-write.
- Cascade deletes are handled at the database level via Prisma's `onDelete: Cascade` foreign-key constraint on `MealPlanEntry` and `Ingredient`. No application-level batch delete logic is required.
- All Lambda handlers wrap execution in a try/catch and emit structured logs via AWS Lambda Powertools for TypeScript.
- Prisma `P2025` (record not found) errors are mapped to HTTP 404 responses at the handler boundary.

---

## Testing Strategy

### Dual Testing Approach

The testing strategy combines **unit/property-based tests** for pure business logic and **integration tests** for infrastructure wiring.

### Property-Based Testing

The property-based testing library is **[fast-check](https://github.com/dubzzz/fast-check)** (TypeScript-native, actively maintained, no external dependencies).

Each correctness property from the design document is implemented as a single `fc.assert(fc.property(...))` test configured to run a minimum of **100 iterations**.

Each test is tagged with a comment in the format:
```
// Feature: meal-prep, Property N: <property text>
```

**Primary PBT targets:**

| Property | Target module | Generator strategy |
|----------|--------------|-------------------|
| P1 Recipe round-trip | `RecipeService` (with mock repo) | `fc.record` with arbitrary strings/numbers |
| P2 Recipe isolation | `RecipeService` (with mock repo) | Two arbitrary `userId` strings |
| P3 Cascade delete | `RecipeService` + `MealPlanService` (mock repo) | Arbitrary recipe + meal plan entries |
| P4 Slot replacement | `MealPlanService` (mock repo) | Arbitrary slot + two recipe IDs |
| P5 Grocery list computation | `aggregateIngredients` (pure) | Arbitrary meal plan entries with overlapping ingredients and varying serving sizes |
| P6 Empty plan → empty list | `GroceryListService` (mock repo) | Empty meal plan |
| P7 Check-off toggle | `GroceryListService` (mock repo) | Arbitrary item keys |
| P8 Reset clears all | `GroceryListService` (mock repo) | Arbitrary checked/unchecked item sets |
| P9 Invalid serving size | `MealPlanService` / `RecipeService` (mock repo) | `fc.oneof(fc.float({max: 0.99}), fc.double({noNaN: true, noDefaultInfinity: true}))` filtered to non-integers |
| P10 Unauthenticated rejection | Lambda authorizer | Arbitrary malformed/missing tokens |

### Unit Tests

Unit tests cover:
- Specific validation error messages (correct `field` and `code` values)
- Edge cases: ingredient with quantity 0, recipe with exactly one ingredient, meal plan with all 28 slots filled
- The `normalise` function for ingredient key derivation (whitespace, casing)
- The `weekKey` computation for boundary dates (Sunday/Monday rollover)

### Integration Tests

Integration tests run against a local PostgreSQL instance (via Docker — `docker run --rm -e POSTGRES_PASSWORD=test -p 5432:5432 postgres:16`) and verify:
- End-to-end API flows: create recipe → assign to meal plan → generate grocery list
- Cascade delete removes meal plan entries and ingredients from PostgreSQL (via FK constraint)
- Authentication: requests with valid vs. invalid tokens against a deployed API Gateway + Lambda authorizer
- Grocery list check-off state persists across separate Lambda invocations
- Prisma migrations apply cleanly to a fresh database (`prisma migrate deploy`)

### Test File Structure

```
src/
  recipes/
    service.test.ts        # unit + PBT
  meal-plan/
    service.test.ts        # unit + PBT
  grocery-list/
    aggregator.test.ts     # unit + PBT (pure function, primary PBT target)
    service.test.ts        # unit + PBT
  authorizer/
    handler.test.ts        # unit + PBT
  __integration__/
    recipes.integration.ts
    meal-plan.integration.ts
    grocery-list.integration.ts
```
