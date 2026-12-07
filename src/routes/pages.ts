import { Router } from 'express';
import { homePage, howItWorksPage } from '../views/pages.js';

export function pagesRouter(): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.type('html').send(homePage().value);
  });

  router.get('/how-it-works', (_req, res) => {
    res.type('html').send(howItWorksPage().value);
  });

  return router;
}
