import type { NextFunction, Request, Response } from 'express';
import type { ZodType } from 'zod';

// Validates req.body against a Zod schema.
// On success, req.body is REPLACED with the parsed result, so the controller
// only ever sees clean data (trimmed, lowercased, unknown fields stripped).
// On failure, the ZodError is passed to errorHandler, which returns a 400.
export function validateBody<T>(schema: ZodType<T>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) return next(result.error);
    req.body = result.data;
    next();
  };
}
