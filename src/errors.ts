// src/errors.ts — Custom domain error classes

import type { ValidationError as ValidationErrorDetail } from './types/domain';

/**
 * Thrown when input validation fails.
 * Contains one or more validation error details with code, message, and field.
 */
export class ValidationError extends Error {
  public readonly errors: ValidationErrorDetail[];

  constructor(errors: ValidationErrorDetail[]) {
    const message = errors.map((e) => e.message).join('; ');
    super(message);
    this.name = 'ValidationError';
    this.errors = errors;
  }
}

/**
 * Thrown when a requested resource is not found (or not accessible by the user).
 */
export class NotFoundError extends Error {
  public readonly code = 'NOT_FOUND';
  public readonly resource: string;

  constructor(resource: string, id: string) {
    super(`${resource} not found`);
    this.name = 'NotFoundError';
    this.resource = resource;
  }
}

/**
 * Thrown when a referenced resource does not exist (e.g. assigning a non-existent recipe to a meal slot).
 * Maps to HTTP 422.
 */
export class InvalidReferenceError extends Error {
  public readonly code = 'INVALID_REFERENCE';

  constructor(message: string) {
    super(message);
    this.name = 'InvalidReferenceError';
  }
}
