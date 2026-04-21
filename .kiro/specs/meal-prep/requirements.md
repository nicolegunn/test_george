# Requirements Document

## Introduction

MealPrep is a weekly meal planning application that enables busy professionals to plan their week's meals in under 5 minutes and automatically generate a consolidated grocery list. The MVP covers a recipe library with custom recipe support, a weekly meal calendar, auto-generated grocery lists, grocery list check-off, and serving size adjustment.

**Hypothesis:** Busy professionals will use a meal planning app that saves 2+ hours per week.

**Success Metrics:**
- 40% weekly active users after 4 weeks
- 5+ meals planned per week per active user

## Glossary

- **User**: An authenticated person using the MealPrep application
- **Recipe**: A named collection of ingredients, serving size, and preparation instructions
- **Ingredient**: A named food item with a quantity and unit of measure
- **Meal_Plan**: A weekly schedule mapping meals to specific days and meal slots (breakfast, lunch, dinner, snack)
- **Meal_Slot**: A named position within a day (breakfast, lunch, dinner, snack)
- **Grocery_List**: An auto-generated, consolidated list of ingredients derived from the active Meal_Plan
- **Grocery_Item**: A single entry in the Grocery_List, representing an ingredient with aggregated quantity
- **Recipe_Library**: The collection of all Recipes belonging to a User
- **Serving_Size**: The number of portions a Recipe yields
- **Scaling_Factor**: A multiplier applied to ingredient quantities when adjusting Serving_Size

---

## Requirements

### Requirement 1: Recipe Library Management

**User Story:** As a busy professional, I want to add and manage custom recipes in a personal library, so that I can reuse them when planning my weekly meals.

#### Acceptance Criteria

1. THE Recipe_Library SHALL store Recipes belonging to the authenticated User.
2. WHEN a User submits a new Recipe with a name, at least one Ingredient, and a Serving_Size, THE Recipe_Library SHALL persist the Recipe and return a unique Recipe identifier.
3. IF a User submits a Recipe without a name or without at least one Ingredient, THEN THE Recipe_Library SHALL return a descriptive validation error and SHALL NOT persist the Recipe.
4. WHEN a User updates an existing Recipe, THE Recipe_Library SHALL replace the stored Recipe data and preserve the original Recipe identifier.
5. WHEN a User deletes a Recipe, THE Recipe_Library SHALL remove the Recipe and SHALL remove all Meal_Plan entries that reference the deleted Recipe.
6. WHEN a User requests their Recipe list, THE Recipe_Library SHALL return all Recipes belonging to that User and SHALL NOT return Recipes belonging to other Users.

---

### Requirement 2: Weekly Meal Calendar

**User Story:** As a busy professional, I want to assign recipes to specific days and meal slots in a weekly calendar, so that I can plan all my meals for the week at a glance.

#### Acceptance Criteria

1. THE Meal_Plan SHALL represent a 7-day week with four Meal_Slots per day: breakfast, lunch, dinner, and snack.
2. WHEN a User assigns a Recipe to a Meal_Slot, THE Meal_Plan SHALL record the Recipe identifier, the target day, the Meal_Slot, and the desired Serving_Size for that entry.
3. WHEN a User assigns a Recipe to a Meal_Slot that already contains a Recipe, THE Meal_Plan SHALL replace the existing entry with the new Recipe assignment.
4. WHEN a User removes a Recipe from a Meal_Slot, THE Meal_Plan SHALL clear that Meal_Slot and retain all other Meal_Slot assignments.
5. WHEN a User requests the current Meal_Plan, THE Meal_Plan SHALL return all assigned Meal_Slots for the current week, including the Recipe name and Serving_Size for each entry.
6. IF a User attempts to assign a Recipe identifier that does not exist in their Recipe_Library, THEN THE Meal_Plan SHALL return a descriptive error and SHALL NOT record the assignment.

---

### Requirement 3: Auto-Generated Grocery List

**User Story:** As a busy professional, I want a grocery list automatically generated from my meal plan, so that I can shop efficiently without manually compiling ingredients.

#### Acceptance Criteria

1. WHEN a User requests a Grocery_List, THE Grocery_List SHALL aggregate all Ingredients from all assigned Meal_Slots in the current Meal_Plan, scaled by the Serving_Size of each Meal_Slot entry.
2. WHEN multiple Meal_Slots contain the same Ingredient (by name and unit), THE Grocery_List SHALL combine those quantities into a single Grocery_Item rather than listing duplicates.
3. WHEN a User requests a Grocery_List for a Meal_Plan with no assigned Meal_Slots, THE Grocery_List SHALL return an empty list.
4. WHEN a User updates the Meal_Plan, THE Grocery_List SHALL reflect the updated Meal_Plan the next time it is requested.
5. THE Grocery_List SHALL include the ingredient name, aggregated quantity, and unit of measure for each Grocery_Item.

---

### Requirement 4: Grocery List Check-Off

**User Story:** As a busy professional, I want to check off items on my grocery list while shopping, so that I can track what I have already picked up.

#### Acceptance Criteria

1. WHEN a User marks a Grocery_Item as checked, THE Grocery_List SHALL record the checked state for that Grocery_Item.
2. WHEN a User marks a checked Grocery_Item as unchecked, THE Grocery_List SHALL record the unchecked state for that Grocery_Item.
3. WHILE a Grocery_List session is active, THE Grocery_List SHALL preserve the checked state of all Grocery_Items across page refreshes and navigation.
4. WHEN a User requests the Grocery_List, THE Grocery_List SHALL return the current checked state for each Grocery_Item.
5. WHEN a User resets the Grocery_List, THE Grocery_List SHALL set all Grocery_Items to unchecked.

---

### Requirement 5: Serving Size Adjustment

**User Story:** As a busy professional, I want to adjust the serving size for a meal in my plan, so that I can scale ingredient quantities to match the number of people I am cooking for.

#### Acceptance Criteria

1. WHEN a User sets the Serving_Size for a Meal_Slot entry to a positive integer, THE Meal_Plan SHALL store the updated Serving_Size for that entry.
2. IF a User sets the Serving_Size for a Meal_Slot entry to a value less than 1 or a non-integer value, THEN THE Meal_Plan SHALL return a descriptive validation error and SHALL NOT update the Serving_Size.
3. WHEN the Serving_Size of a Meal_Slot entry is updated, THE Grocery_List SHALL apply the new Scaling_Factor to all Ingredients of the affected Recipe the next time the Grocery_List is requested.
4. THE Grocery_List SHALL calculate each Ingredient quantity as: (base quantity ÷ Recipe Serving_Size) × Meal_Slot Serving_Size, where base quantity is the quantity stored in the Recipe.

---

### Requirement 6: User Authentication and Data Isolation

**User Story:** As a user, I want my recipes and meal plans to be private to my account, so that my personal data is not accessible to other users.

#### Acceptance Criteria

1. WHEN a User makes any request to the MealPrep API, THE API SHALL require a valid authentication token.
2. IF a request is made without a valid authentication token, THEN THE API SHALL return an HTTP 401 response and SHALL NOT return or modify any User data.
3. THE Recipe_Library SHALL enforce that all read, write, and delete operations on Recipes are scoped to the authenticated User's identifier.
4. THE Meal_Plan SHALL enforce that all read and write operations on Meal_Plan entries are scoped to the authenticated User's identifier.
