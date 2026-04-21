# Living Spec: MealPrep

> **Last Updated**: 2026-04-21T13:00:00Z
> **Phase**: � Building
> **Current Stage**: Task Generation
> **Project Type**: Greenfield
> **Owner**: @NG
> **Drift Score**: 0%

## Current Status
- **Next Action**: Execute implementation tasks
- **Blockers**: None
- **Last Completed**: Security review findings incorporated, tasks generated

---

## 1. Intent

### Problem Statement
Busy professionals spend 2+ hours per week on meal planning and grocery list compilation. There is no streamlined tool that lets them plan a full week of meals in under 5 minutes and automatically generate a consolidated, deduplicated grocery list.

### Hypothesis
| Element | Description |
|---------|-------------|
| Problem | Weekly meal planning and grocery shopping is time-consuming and error-prone |
| Solution | A serverless API that manages recipes, weekly meal calendars, and auto-generated grocery lists |
| Customer | Busy professionals who cook at home |
| Value Prop | Plan your week's meals in 5 minutes, get a consolidated grocery list — save 2+ hours/week |

### Success Criteria
| Criteria | Target | Current | Status |
|----------|--------|---------|--------|
| 🎯 Weekly active users (4 weeks) | 40% | - | ⬚ |
| 🎯 Meals planned per week | 5+ | - | ⬚ |
| 📈 Time saved per user per week | 2+ hours | - | ⬚ |

### Failure Triggers
- [ ] Weekly active rate below 20% after 4 weeks
- [ ] Average meals planned per week below 3

### Scope
**In Scope:** Recipe library (CRUD), weekly meal calendar (7 days × 4 slots), auto-generated grocery list, grocery check-off, serving size adjustment, JWT authentication, data isolation
**Out of Scope:** Email notifications, social/sharing features, nutritional tracking, mobile app (API-only MVP)

---

## 2. Requirements

### ⚠️ QUESTIONNAIRE - ACTION REQUIRED

> **🛑 STOP: Complete this questionnaire before proceeding to Architecture approval.**

#### Q1: Recipe Complexity
**Question:** Should recipes support categories/tags for filtering, or is a flat list sufficient for MVP?
**Options:** A) Flat list only B) Add category field C) Add free-form tags
**Your Answer:** `B — Add category field`
**Status:** ✅ Answered

---

#### Q2: Meal Slot Flexibility
**Question:** The design uses 4 fixed slots (breakfast, lunch, dinner, snack). Should users be able to add custom meal slots?
**Options:** A) Fixed 4 slots B) Allow custom slots C) Fixed 4 + one "other" slot
**Your Answer:** `A — Fixed 4 slots`
**Status:** ✅ Answered
**Question:** Weeks start on Monday (ISO standard). Should users be able to configure their week start day?
**Options:** A) Always Monday B) Configurable (Monday/Sunday) C) Configurable (any day)
**Your Answer:** `A — Always Monday`
**Status:** ✅ Answered
**Question:** Currently the grocery list is computed on demand. Should we cache/persist the computed list for offline access?
**Options:** A) On-demand only (current design) B) Persist last computed list C) Full offline support
**Your Answer:** `A — On-demand only`
**Status:** ✅ Answered

---

#### Q5: Identity Provider
**Question:** Which identity provider should the Lambda Authorizer validate against?
**Options:** A) AWS Cognito B) Auth0 C) Any OIDC provider (keep generic) D) Simple API key for MVP
**Your Answer:** `D — Simple API key for MVP`
**Status:** ✅ Answered

---

#### Q6: Unit Normalization
**Question:** Should the system attempt to normalize compatible units (e.g., merge "g" and "grams", or "cup" and "cups")?
**Options:** A) Exact match only (user responsibility) B) Basic plural normalization C) Full unit conversion (g ↔ kg, ml ↔ l)
**Your Answer:** `B — Basic plural normalization`
**Status:** ✅ Answered

---

### Questionnaire Status
| Total | Answered | Ready to Proceed? |
|-------|----------|-------------------|
| 6 | 6 | ✅ Yes |

### Project-Level Requirements
| ID | Requirement | Priority | Status |
|----|-------------|----------|--------|
| PR-001 | Recipe Library Management — CRUD with validation, user-scoped | HIGH | ✅ |
| PR-002 | Weekly Meal Calendar — 7-day × 4-slot plan with assignment/removal | HIGH | ✅ |
| PR-003 | Auto-Generated Grocery List — aggregate, deduplicate, scale ingredients | HIGH | ✅ |
| PR-004 | Grocery List Check-Off — persistent checked state, reset | MEDIUM | ✅ |
| PR-005 | Serving Size Adjustment — per-slot scaling with formula | HIGH | ✅ |
| PR-006 | User Authentication & Data Isolation — API key auth, HTTP 401, per-user scoping | HIGH | ✅ |
| PR-007 | Secrets Rotation & Credential Compromise — API key rotation policy, DATABASE_URL rotation via Secrets Manager, documented credential compromise procedure | HIGH | ✅ |

### Related Kiro Specs
| Spec | Path | Phase | Description |
|------|------|-------|-------------|
| meal-prep | `.kiro/specs/meal-prep/` | 🔵 Planning | Full MVP — recipes, meal plan, grocery list, auth |

### Traceability Matrix
| Req ID | Design Ref | Task IDs | Test IDs | Status |
|--------|------------|----------|----------|--------|
| PR-001 | §RecipeService, §Prisma Recipe model | - | P1, P2, P3 | 🔄 Designed |
| PR-002 | §MealPlanService, §MealPlanEntry model | - | P4 | 🔄 Designed |
| PR-003 | §GroceryListService, §aggregateIngredients | - | P5, P6 | 🔄 Designed |
| PR-004 | §GroceryListService, §GroceryCheckItem model | - | P7, P8 | 🔄 Designed |
| PR-005 | §Scaling Formula, §MealPlanEntry.servingSize | - | P5, P9 | 🔄 Designed |
| PR-006 | §Lambda Authorizer | - | P10 | 🔄 Designed |
| PR-007 | §Secrets Rotation, §Credential Compromise Runbook | - | - | 🔄 Designed |

---

## 3. Architecture

### Approval Gate
> ⚠️ **APPROVAL REQUIRED** before Building phase.
> Status: ✅ Approved (2026-04-21T12:30:00Z)

### System Overview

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

### Key Decisions

#### Decision: PostgreSQL + Prisma over DynamoDB
- **Timestamp**: 2026-04-21T11:00:00Z
- **Context**: Need a persistence layer for recipes, meal plans, and grocery check-off state
- **Options**: 1) DynamoDB single-table 2) PostgreSQL + Prisma
- **Choice**: PostgreSQL + Prisma
- **Rationale**: Normalized relational schema with FK cascade deletes, type-safe Prisma client, familiar SQL semantics, straightforward migration management
- **Approval**: ✅ Approved

#### Decision: On-demand grocery list computation
- **Timestamp**: 2026-04-21T11:00:00Z
- **Context**: Grocery list could be pre-computed and cached, or computed at request time
- **Options**: 1) Pre-compute on meal plan change 2) Compute on demand at request time
- **Choice**: On-demand computation
- **Rationale**: Avoids maintaining a derived data store, keeps data model simple, acceptable latency for MVP scale
- **Approval**: ✅ Approved

#### Decision: Simple API Key Authentication for MVP
- **Timestamp**: 2026-04-21T12:30:00Z
- **Context**: Need authentication and per-user data isolation; JWT is overkill for MVP
- **Options**: 1) JWT Lambda Authorizer 2) Simple API key 3) In-handler auth
- **Choice**: Simple API key via API Gateway API key + usage plan
- **Rationale**: Fastest path to MVP; API key identifies the user, middleware extracts userId from key lookup. JWT can be added post-MVP.
- **Approval**: ✅ Approved

#### Decision: Secrets Rotation & Credential Compromise Policy
- **Timestamp**: 2026-04-21T13:00:00Z
- **Context**: Security design review found NON_COMPLIANT: no rotation policies for secrets, no procedure for compromised credentials
- **Options**: 1) Document rotation policies only 2) Implement automated rotation + runbook 3) Defer to post-MVP
- **Choice**: Implement automated rotation + documented runbook
- **Rationale**: API keys and DATABASE_URL are secrets that require rotation policies. Secrets Manager supports automatic rotation for RDS credentials. API keys need a revocation endpoint and rotation schedule. A credential compromise runbook ensures rapid response.
- **Approval**: ✅ Approved

#### Decision: Stateless Lambda handlers with pure service layer
- **Timestamp**: 2026-04-21T11:00:00Z
- **Context**: Need testable business logic separated from infrastructure
- **Options**: 1) Monolithic handlers 2) Thin handler + service layer
- **Choice**: Thin handler + pure service layer
- **Rationale**: Service layer is independently testable, pure aggregateIngredients function is primary PBT target
- **Approval**: ✅ Approved

### Technology Stack
| Layer | Technology | Rationale |
|-------|------------|-----------|
| Language | TypeScript / Node.js 20.x | Type safety, serverless ecosystem |
| Compute | AWS Lambda | Serverless, pay-per-use, no infra management |
| API | API Gateway (REST) | HTTPS entry point, Lambda authorizer support |
| Database | PostgreSQL 16 (RDS / Aurora Serverless v2) | Relational integrity, FK cascades, Prisma support |
| ORM | Prisma | Type-safe client, migration management |
| Auth | API Key via API Gateway | Simple userId lookup, JWT post-MVP |
| Testing | Vitest + fast-check | PBT for correctness properties |
| Logging | AWS Lambda Powertools for TypeScript | Structured logs, correlation IDs |

---

## 4. Implementation

### Phase Gate: Planning → Building
> - [x] Intent complete
> - [x] Questionnaire answered (all ✅)
> - [x] Architecture approved
> - [x] **Comprehension gate passed** (skipped — user requested direct transition)
> - [x] Security review findings incorporated (PR-007)

### Execution Plan
| Stage | Name | Goal | Status |
|-------|------|------|--------|
| 1 | Project Setup | TypeScript project, Prisma schema, dev tooling | ⬚ |
| 2 | Domain Types & Validation | Shared types, validation functions | ⬚ |
| 3 | Repository Layer | Prisma-backed repository implementation | ⬚ |
| 4 | Recipe Service + Lambda | Recipe CRUD with cascade delete | ⬚ |
| 5 | Meal Plan Service + Lambda | Weekly calendar with slot upsert | ⬚ |
| 6 | Grocery List Service + Lambda | Aggregator, computation, check-off | ⬚ |
| 7 | API Key Auth Middleware | API key validation, userId extraction | ⬚ |
| 8 | Secrets Rotation & Compromise Runbook | API key rotation, DB credential rotation, compromise procedure | ⬚ |
| 9 | Property-Based Tests | All 10 correctness properties via fast-check | ⬚ |
| 10 | Integration Tests | End-to-end flows against local PostgreSQL | ⬚ |

### Component Map
| Component | Location | Description |
|-----------|----------|-------------|
| Domain Types | `src/types/domain.ts` | Day, MealSlot, Recipe, Ingredient, etc. |
| Recipe Service | `src/recipes/service.ts` | Recipe CRUD business logic |
| Meal Plan Service | `src/meal-plan/service.ts` | Slot assignment/removal logic |
| Grocery List Service | `src/grocery-list/service.ts` | List computation + check-off |
| Ingredient Aggregator | `src/grocery-list/aggregator.ts` | Pure scaling + dedup function |
| Repository | `src/db/repository.ts` | Prisma-backed data access |
| Lambda Authorizer | `src/authorizer/handler.ts` | API key validation |
| Prisma Schema | `prisma/schema.prisma` | Database schema definition |

### Technical Debt Register
| ID | Description | Trigger | Severity |
|----|-------------|---------|----------|
| TD-001 | Full unit conversion (g↔kg, ml↔l) — MVP does basic plural normalization only | User feedback on unit mismatches | ⚠️ Medium |
| TD-002 | No connection pooling (RDS Proxy) | Lambda concurrency > 50 | ⚠️ Medium |
| TD-003 | Email notifications deferred | Post-MVP feature request | ℹ️ Low |

---

## 5. Metrics

### Phase Gate: Building → Operating
> - [ ] All stages complete
> - [ ] Tests passing
> - [ ] **Comprehension gate passed**

### Business Metrics
| Metric | Target | Current | Status |
|--------|--------|---------|--------|
| Weekly active users (4 weeks) | 40% | - | ⬚ |
| Meals planned per week | 5+ | - | ⬚ |
| Time saved per user per week | 2+ hours | - | ⬚ |

### Technical Metrics
| Metric | Target | Current | Status |
|--------|--------|---------|--------|
| API latency (p99) | < 500ms | - | ⬚ |
| Error rate | < 1% | - | ⬚ |
| PBT properties passing | 10/10 | - | ⬚ |
| Cold start time | < 3s | - | ⬚ |

---

## 6. Decision Log

| Timestamp | Decision | Phase | Context | Outcome |
|-----------|----------|-------|---------|---------|
| 2026-04-21T10:00:00Z | Created Living Spec | 🔵 | Consolidating from Kiro Spec format | - |
| 2026-04-21T10:30:00Z | Requirements drafted (6 requirements, EARS format) | 🔵 | Initial requirements via Kiro Spec workflow | Approved |
| 2026-04-21T11:00:00Z | Design drafted — PostgreSQL + Prisma, serverless Lambda | 🔵 | Switched from DynamoDB to PostgreSQL per user request | Pending approval |
| 2026-04-21T11:30:00Z | Architecture export created | 🔵 | Exported to docs/architecture.md | Complete |
| 2026-04-21T12:00:00Z | Switched to Living Spec format | 🔵 | User requested consolidation into single spec | - |
| 2026-04-21T12:30:00Z | Questionnaire completed (6/6) | 🔵 | B: category field, A: fixed slots, A: Monday, A: on-demand, D: API key, B: basic plurals | - |
| 2026-04-21T12:30:00Z | Architecture approved | 🔵 | All 4 decisions approved; auth changed from JWT to API key for MVP | Approved |
| 2026-04-21T13:00:00Z | Security review findings incorporated | 🔵→🟢 | NON_COMPLIANT: added PR-007 for secrets rotation, API key revocation, credential compromise runbook | Approved |
| 2026-04-21T13:00:00Z | Phase transition: Planning → Building | 🟢 | All gates passed, security requirements added, tasks generated | - |

---

## 7. Next Actions

### Current Focus
- [ ] **HIGH**: Execute implementation tasks (Stages 1-10)

### Backlog
- [ ] Implement basic plural normalization in aggregator
- [ ] Add recipe category field to Prisma schema and service layer

### Blocked
None

### Completed
- [x] Draft requirements (6 requirements with EARS acceptance criteria)
- [x] Draft design (PostgreSQL + Prisma, serverless architecture, 10 correctness properties)
- [x] Export architecture document to `docs/architecture.md`
- [x] Complete Requirements Questionnaire (6/6)
- [x] Approve Architecture decisions (4/4 + 1 security decision)
- [x] Incorporate security review findings (PR-007: secrets rotation & credential compromise)
- [x] Transition to 🟢 Building phase
- [x] Generate implementation tasks

---

## Comprehension Tracking

| Date | Gate | Score | Notes |
|------|------|-------|-------|
| 2026-04-21 | Planning → Building | Skipped | User requested direct transition to Building with security review findings |
