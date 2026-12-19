/** Errors with a message written for the owner and the HTTP status the API answers with. */
export abstract class AppError extends Error {
  abstract readonly status: number;
}
export class NotFoundError extends AppError {
  override readonly name = 'NotFoundError';
  readonly status = 404;
}
export class ConflictError extends AppError {
  override readonly name = 'ConflictError';
  readonly status = 409;
}
export class ValidationError extends AppError {
  override readonly name = 'ValidationError';
  readonly status = 400;
}
export class AbortError extends AppError {
  override readonly name = 'AbortError';
  readonly status = 499;
}
export class ProviderAuthError extends AppError {
  override readonly name = 'ProviderAuthError';
  readonly status = 502;
}
