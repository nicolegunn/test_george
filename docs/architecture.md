# MealPrep — Architecture Design

> Exported from Living Spec · April 21, 2026
> Source: `.kiro/specs/00-meal-prep-living.md`

---

## Table of Contents

1. [System Overview](#system-overview)
2. [System Components and Responsibilities](#system-components-and-responsibilities)
3. [Data Flow Between Components](#data-flow-between-components)
4. [Authentication and Authorization](#authentication-and-authorization)
5. [Data Storage and Encryption Strategy](#data-storage-and-encryption-strategy)
6. [External Integrations](#external-integrations)

---

## System Overview

MealPrep is a serverless REST API built on TypeScript/Node.js and AWS. It enables busy professionals to manage a personal recipe library (with category filtering), plan weekly meals on a 7-day × 4-slot calendar, and automatically generate a consolidated grocery list with basic plural normalization and serving size scaling.

```mermaid
graph TD
    Client["Client (Web / Mobile)"]
    APIGW["API Gateway (REST)\n+ API Key Auth"]
    RecipeFn["Recipe Lambda\n(CRUD + categories)"]
    MealPlanFn["Meal Plan Lambda\n(CRUD)"]
    GroceryFn["Grocery List Lambda\n(compute + check-off)"]
    PG["PostgreSQL\n(RDS / Aurora Serverless)"]

    Client -->|HTTPS + x-api-key| APIGW
    APIGW --> RecipeFn
    APIGW --> MealPlanFn
    APIGW --> GroceryFn
    RecipeFn -->|Prisma Client| PG
    MealPlanFn -->|Prisma Client| PG
    GroceryFn -->|Prisma Client| PG
```

### Key Design Decisions (All Approved)

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Persistence | PostgreSQL + Prisma | FK cascade deletes, type-safe client, SQL semantics, migration management |
| Grocery list | On-demand computation | No derived data store, simple data model, acceptable MVP latency |
| Authentication | Simple API key (MVP) | Fastest path; JWT planned post-MVP |
| Architecture | Thin Lambda handlers + pure service layer | Independently testable services, pure aggregator for PBT |

---

## System Components and Responsibilities

### API Gateway

- Single HTTPS entry point for all client traffic
- Enforces API key authentication via `x-api-key` header on every request
- Routes requests to the appropriate Lambda function based on method + path
- Returns HTTP 401 if the API key is missing or invalid

### Recipe Lambda (`RecipeFn`)

Handles all recipe library operations including the category field for filtering:

| Method | Path | Action |
|--------|------|--------|
| POST | `/recipes` | Create a new recipe (with optional category) |
| GET | `/recipes` | List all recipes for the authenticated user (filterable by category) |
| GET | `/recipes/{recipeId}` | Fetch a single recipe |
| PUT | `/recipes/{recipeId}` | Update a recipe (name, ingredients, serving size, category) |
| DELETE | `/recipes/{recipeId}` | Delete a recipe and cascade-remove meal plan entries |

Responsibilities:
- Input validation (non-empty name, at least one ingredient, positive serving size)
- User-scoped data access — all queries filter by `userId` resolved from API key
- Delegates persistence to the Prisma-backed Repository

### Meal Plan Lambda (`MealPlanFn`)

Handles weekly meal calendar operations with fixed 4 slots and Monday-start weeks:

| Method | Path | Action |
|--------|------|--------|
| GET | `/meal-plan` | Get the current week's full meal plan |
| PUT | `/meal-plan/{day}/{slot}` | Assign or replace a recipe in a meal slot |
| DELETE | `/meal-plan/{day}/{slot}` | Clear a meal slot |

Responsibilities:
- Validates that the referenced recipe exists in the user's recipe library before assignment
- Uses upsert semantics — assigning to an occupied slot replaces the existing entry atomically
- Validates serving size (positive integer >= 1) on assignment
- Week boundary: always Monday (ISO standard), not configurable

### Grocery List Lambda (`GroceryFn`)

Handles grocery list computation and shopping check-off:

| Method | Path | Action |
|--------|------|--------|
| GET | `/grocery-list` | Compute and return the grocery list for the current week |
| PATCH | `/grocery-list/items/{itemKey}/check` | Toggle the checked state of a grocery item |
| POST | `/grocery-list/reset` | Reset all items to unchecked |

Responsibilities:
- Computes the grocery list on demand (no caching/persistence of computed list)
- Reads all meal plan entries, fetches referenced recipes, scales ingredient quantities, and aggregates by `(normalised name, normalised unit)`
- Scaling formula: `scaledQuantity = (ingredient.quantity / recipe.servingSize) × mealPlanEntry.servingSize`
- Basic plural normalization: merges "cup"/"cups", "gram"/"grams", etc.
- Merges duplicate ingredients across slots into a single line item
- Persists and retrieves check-off state from `GroceryCheckItem` table

### Ingredient Aggregator (pure function)

A stateless, side-effect-free function within the Grocery List Lambda:

```
aggregateIngredients(ScaledIngredient[]) → GroceryItem[]
```

- Groups ingredients by `normalise(name) + normalise(unit)` (lowercase, trimmed, basic plural normalization)
- Sums quantities within each group
- Produces a deterministic `itemKey` per group for stable check-off state
- Primary target for property-based testing

### Repository (Prisma-backed)

A single data-access module injected into all service layers:

- Wraps all Prisma Client operations behind a typed interface
- Enables dependency injection and mock substitution in unit/PBT tests
- Handles all SQL via Prisma's generated, type-safe query builder

---

## Data Flow Between Components

### Recipe Creation

```
Client
  → POST /recipes (HTTPS + x-api-key)
  → API Gateway (validates API key, resolves userId)
  → Recipe Lambda
      → validate input (name, ingredients, servingSize, category)
      → Repository.createRecipe(userId, data)
      → Prisma INSERT into Recipe + Ingredient tables
  ← 201 Created { recipeId, ... }
```

### Meal Slot Assignment

```
Client
  → PUT /meal-plan/{day}/{slot} (HTTPS + x-api-key)
  → API Gateway (validates API key, resolves userId)
  → Meal Plan Lambda
      → validate day (mon-sun), slot (breakfast/lunch/dinner/snack), servingSize
      → Repository.getRecipe(userId, recipeId)  ← verify recipe exists
      → Repository.upsertMealPlanEntry(...)      ← atomic replace-or-create
  ← 200 OK { entry }
```

### Grocery List Generation

```
Client
  → GET /grocery-list (HTTPS + x-api-key)
  → API Gateway (validates API key, resolves userId)
  → Grocery List Lambda
      → Repository.getMealPlanEntries(userId, weekKey)
      → for each entry: fetch Recipe + Ingredients via Prisma join
      → scale each ingredient: (qty / recipeServingSize) × slotServingSize
      → normalise units (basic plural normalization)
      → aggregateIngredients(scaledList)         ← pure function
      → Repository.getCheckedItems(userId, weekKey)
      → merge checked state onto aggregated items
  ← 200 OK { weekKey, items: [...] }
```

### Grocery Item Check-Off

```
Client
  → PATCH /grocery-list/items/{itemKey}/check (HTTPS + x-api-key)
  → API Gateway (validates API key, resolves userId)
  → Grocery List Lambda
      → Repository.upsertCheckedItem(userId, weekKey, itemKey, checked)
  ← 200 OK { itemKey, checked }
```

### Recipe Deletion (with cascade)

```
Client
  → DELETE /recipes/{recipeId} (HTTPS + x-api-key)
  → API Gateway (validates API key, resolves userId)
  → Recipe Lambda
      → Repository.deleteRecipe(userId, recipeId)
      → Prisma DELETE Recipe row
          → PostgreSQL FK onDelete: Cascade removes Ingredient rows
          → PostgreSQL FK onDelete: Cascade removes MealPlanEntry rows
  ← 204 No Content
```

---

## Authentication and Authorization

### Mechanism (MVP)

Simple API key authentication enforced at the API Gateway layer. Each API key maps to a `userId`. No JWT, no OIDC — this is the fastest path to a working MVP. JWT-based authentication is planned for post-MVP.

### How It Works

1. Client sends `x-api-key` header with every request
2. API Gateway validates the key against a usage plan
3. A Lambda authorizer (or request mapping) resolves the API key to a `userId`
4. `userId` is injected into the Lambda event context
5. All downstream service calls are scoped to that `userId`

If the API key is missing or invalid, API Gateway returns HTTP 401 immediately — no Lambda is invoked.

### Authorization Model

All data operations are scoped to the authenticated `userId`:

- **Recipe Lambda** — all queries include `WHERE userId = :userId`. A user cannot read, modify, or delete another user's recipes.
- **Meal Plan Lambda** — all meal plan entries are keyed by `userId`. Cross-user access is structurally impossible via the query layer.
- **Grocery List Lambda** — check-off state is stored and retrieved by `(userId, weekKey)`. Grocery list computation only reads meal plan entries and recipes belonging to the authenticated user.

Not-found responses are returned for both missing resources and resources belonging to other users (no information leakage via 403 vs 404 distinction).

### Error Responses

| Condition | HTTP Status | Error Code |
|-----------|-------------|------------|
| Missing or invalid API key | 401 | `UNAUTHORIZED` |
| Resource not found or belongs to another user | 404 | `NOT_FOUND` |
| Invalid input | 400 | `VALIDATION_ERROR` |
| Recipe reference doesn't exist | 422 | `INVALID_REFERENCE` |

### Post-MVP Auth Upgrade Path

Replace API key auth with JWT Lambda Authorizer:
1. Add JWKS endpoint configuration
2. Validate JWT signature, expiry, and issuer
3. Extract `userId` from `sub` claim
4. No service layer changes needed — `userId` injection point stays the same

---

## Data Storage and Encryption Strategy

### Database

**PostgreSQL 16** hosted on AWS RDS or Aurora Serverless v2.

The schema uses four normalized tables managed by Prisma:

| Table | Purpose | Key Constraints |
|-------|---------|-----------------|
| `Recipe` | User's recipe library — name, category, serving size, instructions | `@@index([userId])` |
| `Ingredient` | Ingredients belonging to a recipe — name, quantity, unit | `FK → Recipe (onDelete: Cascade)` |
| `MealPlanEntry` | Weekly meal slot assignments — day, slot, recipe, serving size | `@@unique([userId, weekKey, day, slot])`, `FK → Recipe (onDelete: Cascade)` |
| `GroceryCheckItem` | Persistent check-off state per grocery item per week | `@@unique([userId, weekKey, itemKey])` |

Key behaviors enforced by the schema:
- Deleting a recipe automatically removes its ingredients and all meal plan entries referencing it (FK cascade)
- One recipe per meal slot enforced by unique constraint, enabling atomic upsert
- Grocery check-off state is keyed by a deterministic `itemKey` derived from `normalise(name)#normalise(unit)`

### Encryption at Rest

- RDS / Aurora encryption at rest enabled using **AWS KMS** (AES-256)
- All database volumes, automated backups, and snapshots encrypted under a customer-managed KMS key

### Encryption in Transit

- All client-to-API communication over **HTTPS/TLS 1.2+** enforced by API Gateway
- Lambda-to-RDS connections use **SSL/TLS** enforced via the `DATABASE_URL` connection string (`?sslmode=require`)
- The `DATABASE_URL` secret is stored in **AWS Secrets Manager** and injected into Lambda environment variables at runtime — never hardcoded or committed to source control

### Data Isolation

- All queries are parameterized via Prisma's query builder — no raw SQL string interpolation, eliminating SQL injection risk
- `userId` is always sourced from the verified API key context, never from client-supplied request body or query parameters

### Secrets Management

| Secret | Storage |
|--------|---------|
| `DATABASE_URL` (PostgreSQL connection string) | AWS Secrets Manager |
| API key → userId mapping | API Gateway usage plan + DynamoDB or Secrets Manager |
| AWS credentials for Lambda execution | IAM role (no static credentials) |

---

## External Integrations

### AWS API Gateway

- **Role:** HTTPS entry point, request routing, API key validation
- **Integration type:** Lambda proxy integration
- **Protocol:** REST API with API key requirement on all routes
- **Auth:** API key validated via usage plan; userId resolved from key mapping

### AWS Lambda

- **Role:** Stateless compute for all business logic
- **Runtime:** Node.js 20.x
- **Deployment:** Serverless Framework or AWS SAM
- **Cold start mitigation:** Prisma Client instantiated at module level (singleton) to reuse connections across warm invocations

### AWS RDS / Aurora Serverless v2

- **Role:** Persistent relational data store
- **Engine:** PostgreSQL 16
- **Connectivity:** Lambda functions connect via VPC private subnet; RDS is not publicly accessible
- **Connection pooling:** RDS Proxy recommended for production to manage connection limits under Lambda concurrency (tracked as TD-002)

### AWS KMS

- **Role:** Encryption key management for RDS at-rest encryption
- **Key type:** Customer-managed symmetric key (CMK)

### AWS Secrets Manager

- **Role:** Secure storage and rotation of the `DATABASE_URL` connection string
- **Access:** Lambda execution role granted `secretsmanager:GetSecretValue` for the specific secret ARN

### Prisma ORM

- **Role:** Type-safe database access, schema management, and migration tooling
- **Client generation:** `prisma generate` produces a typed client from `prisma/schema.prisma`
- **Migrations:** `prisma migrate deploy` applies pending migrations during CI/CD deployment
- **No runtime dependency on Prisma CLI** — only the generated `@prisma/client` package is bundled with Lambda functions

### Deferred Integrations

| Integration | Status | Trigger |
|-------------|--------|---------|
| JWT/OIDC Identity Provider (Cognito, Auth0) | Deferred to post-MVP | When API key auth is insufficient |
| Email notification service | Deferred to post-MVP | User feature request |
| Full unit conversion library | Deferred to post-MVP | User feedback on unit mismatches |
| RDS Proxy (connection pooling) | Deferred to production | Lambda concurrency > 50 |
