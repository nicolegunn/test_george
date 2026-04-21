// src/utils/normalise.ts — String normalisation utilities

/**
 * Normalise a string by trimming whitespace and converting to lowercase.
 */
export function normalise(str: string): string {
  return str.trim().toLowerCase();
}

/**
 * Derive a deterministic key for a grocery item from its name and unit.
 * Format: normalise(name) + '#' + normalise(unit)
 */
export function itemKey(name: string, unit: string): string {
  return normalise(name) + '#' + normalise(unit);
}
