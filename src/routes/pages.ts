import { Router } from 'express';
import { howItWorksPage } from '../views/pages.js';

export function pagesRouter(): Router {
  const router = Router();

  router.get('/how-it-works', (_req, res) => {
    res.type('html').send(howItWorksPage(res.locals.view).value);
  });

  return router;
}
