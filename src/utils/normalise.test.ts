import { describe, it, expect } from 'vitest';
import { normalise, itemKey } from './normalise';

describe('normalise', () => {
  it('trims whitespace and lowercases', () => {
    expect(normalise('  Hello World  ')).toBe('hello world');
  });

  it('handles already normalised input', () => {
    expect(normalise('flour')).toBe('flour');
  });

  it('handles empty string', () => {
    expect(normalise('')).toBe('');
  });

  it('handles tabs and newlines', () => {
    expect(normalise('\t Milk \n')).toBe('milk');
  });

  it('handles mixed casing', () => {
    expect(normalise('OLIVE OIL')).toBe('olive oil');
  });
});

describe('itemKey', () => {
  it('produces normalised name#unit format', () => {
    expect(itemKey('Flour', 'Cup')).toBe('flour#cup');
  });

  it('trims and lowercases both parts', () => {
    expect(itemKey('  Olive Oil  ', '  ML  ')).toBe('olive oil#ml');
  });

  it('handles already normalised inputs', () => {
    expect(itemKey('sugar', 'g')).toBe('sugar#g');
  });
});
