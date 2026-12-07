import type { ErrorRequestHandler, RequestHandler } from 'express';
import { GUEST, type ViewContext } from '../views/context.js';
import { errorPage } from '../views/pages.js';

/** Error with an HTTP status that is safe to show to the user. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const notFound: RequestHandler = (_req, res) => {
  const ctx: ViewContext = res.locals.view ?? GUEST;
  res.status(404).type('html').send(errorPage(ctx, 404, 'This page does not exist or was moved.').value);
};

export function errorHandler(options: { isProduction: boolean }): ErrorRequestHandler {
  return (err, req, res, next) => {
    if (res.headersSent) return next(err);

    const status = err instanceof HttpError ? err.status : 500;
    if (status >= 500) {
      console.error(`[${req.method} ${req.originalUrl}]`, err);
    }
    const message =
      err instanceof HttpError
        ? err.message
        : options.isProduction
          ? 'An unexpected error occurred. Please try again later.'
          : String(err?.stack ?? err);

    if (req.path.startsWith('/api/')) {
      res.status(status).json({ error: message });
      return;
    }
    const ctx: ViewContext = res.locals.view ?? GUEST;
    res.status(status).type('html').send(errorPage(ctx, status, message).value);
  };
}
