export class AppError extends Error {
  constructor(
    public code: string,
    public status: number,
    message: string,
    public retryable = false,
    public details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export interface ErrorBody {
  error: {
    code: string;
    message: string;
    retryable: boolean;
    requestId: string;
    fieldErrors: Record<string, string>;
    details?: Record<string, unknown>;
  };
}

export function errorBody(err: AppError, requestId: string): ErrorBody {
  return {
    error: {
      code: err.code,
      message: err.message,
      retryable: err.retryable,
      requestId,
      fieldErrors: {},
      ...(Object.keys(err.details).length ? { details: err.details } : {}),
    },
  };
}
