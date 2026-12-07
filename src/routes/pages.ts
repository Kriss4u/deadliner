import { Router } from 'express';
import { noticeFromQuery } from '../views/components.js';
import { homePage, howItWorksPage } from '../views/pages.js';

export function pagesRouter(): Router {
  const router = Router();

  router.get('/', (req, res) => {
    res.type('html').send(homePage(res.locals.view, noticeFromQuery(req.query)).value);
  });

  router.get('/how-it-works', (_req, res) => {
    res.type('html').send(howItWorksPage(res.locals.view).value);
  });

  return router;
}
