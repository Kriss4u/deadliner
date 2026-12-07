import { html, type SafeHtml } from '../lib/html.js';
import { avatar, csrfField } from './components.js';
import type { ViewContext } from './context.js';

export interface LayoutOptions {
  ctx: ViewContext;
  title: string;
  body: SafeHtml;
  /** Highlights the matching link in the top navigation. */
  nav?: 'feed' | 'leaderboard' | 'how';
  description?: string;
}

const DEFAULT_DESCRIPTION =
  'Set a goal with a deadline, ship it, and let other developers vote on whether it is done.';

function navLink(href: string, label: string, active: boolean): SafeHtml {
  return html`<a href="${href}" class="nav-link" ${active ? html`aria-current="page"` : ''}>${label}</a>`;
}

function headerActions(ctx: ViewContext): SafeHtml {
  if (!ctx.user) {
    return html`<a href="/login" class="btn btn-primary btn-sm">${githubIcon()} Sign in with GitHub</a>`;
  }
  const user = ctx.user;
  return html`<details class="user-menu">
    <summary aria-label="Account menu">${avatar(user.avatarUrl, user.login, 30)}<span class="user-login">${user.login}</span></summary>
    <div class="menu" role="menu">
      <a href="/settings" role="menuitem">Settings</a>
      <form method="post" action="/logout">
        ${csrfField(ctx.csrfToken)}
        <button type="submit" role="menuitem">Sign out</button>
      </form>
    </div>
  </details>`;
}

export function githubIcon(): SafeHtml {
  return html`<svg viewBox="0 0 16 16" class="icon" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>`;
}

export function layout({ ctx, title, body, nav, description }: LayoutOptions): SafeHtml {
  const pageTitle = title === 'Deadliner' ? title : `${title} · Deadliner`;
  return html`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${pageTitle}</title>
  <meta name="description" content="${description ?? DEFAULT_DESCRIPTION}">
  <meta name="color-scheme" content="light dark">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500&display=swap">
  <link rel="stylesheet" href="/css/app.css">
  <script src="/js/app.js" defer></script>
</head>
<body>
  <a class="skip-link" href="#main">Skip to content</a>
  <header class="site-header">
    <div class="container header-inner">
      <a href="/" class="brand" aria-label="Deadliner home">
        <svg class="brand-mark" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7v5l3.5 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        <span>Deadliner</span>
      </a>
      <nav class="site-nav" aria-label="Main">
        ${navLink('/', 'Feed', nav === 'feed')}
        ${navLink('/leaderboard', 'Leaderboard', nav === 'leaderboard')}
        ${navLink('/how-it-works', 'How it works', nav === 'how')}
      </nav>
      <div class="header-actions">
        ${headerActions(ctx)}
      </div>
    </div>
  </header>
  <main id="main" class="site-main">
    ${body}
  </main>
  <footer class="site-footer">
    <div class="container footer-inner">
      <span>© ${new Date().getFullYear()} Deadliner</span>
      <nav aria-label="Footer">
        <a href="/how-it-works">Rules</a>
        <a href="/legal/privacy">Privacy</a>
        <a href="/legal/imprint">Imprint</a>
      </nav>
    </div>
  </footer>
</body>
</html>`;
}
