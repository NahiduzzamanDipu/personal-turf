export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what = "Resource") => new AppError("NOT_FOUND", `${what} not found`, 404);
export const forbidden = (msg = "You do not have permission to do this") => new AppError("FORBIDDEN", msg, 403);
export const unauthorized = () => new AppError("UNAUTHORIZED", "Please sign in", 401);
export const conflict = (msg: string, details?: unknown) => new AppError("CONFLICT", msg, 409, details);
export const badRequest = (msg: string, details?: unknown) => new AppError("BAD_REQUEST", msg, 400, details);
