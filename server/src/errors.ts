export class NotFoundError extends Error {
  override readonly name = 'NotFoundError';
  readonly status = 404;
}
export class ConflictError extends Error {
  override readonly name = 'ConflictError';
  readonly status = 409;
}
export class ValidationError extends Error {
  override readonly name = 'ValidationError';
  readonly status = 400;
}
export class AbortError extends Error {
  override readonly name = 'AbortError';
  readonly status = 499;
}
