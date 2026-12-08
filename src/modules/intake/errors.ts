const statuses = {
  INVALID_INPUT: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  CSRF_REJECTED: 403,
  NOT_FOUND: 404,
  CONFLICT_VERSION: 409,
  INVALID_TRANSITION: 409,
  IDEMPOTENCY_KEY_REUSED: 409,
  DUPLICATE_EVENT: 409,
  BUSINESS_RULE_VIOLATION: 422,
  LEGAL_RULE_UNVERIFIED: 422,
  PUBLICATION_POLICY_UNVERIFIED: 422,
  INTERNAL_ERROR: 500,
} as const;

export class IntakeError extends Error {
  readonly status: number;

  constructor(readonly code: keyof typeof statuses, message: string) {
    super(message);
    this.status = statuses[code];
  }
}
