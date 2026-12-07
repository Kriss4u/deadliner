import assert from 'node:assert/strict';

/** A tiny browser: keeps cookies between requests and never follows redirects. */
export class Browser {
  cookies = new Map<string, string>();
  constructor(readonly base: string) {}

  async request(path: string, form?: Record<string, string>) {
    const res = await fetch(this.base + path, {
      method: form ? 'POST' : 'GET',
      redirect: 'manual',
      headers: {
        cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
        ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
      },
      ...(form ? { body: new URLSearchParams(form).toString() } : {}),
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(';');
      const [name, value = ''] = pair!.split('=');
      if (attrs.some((a) => /max-age=0\b/i.test(a.trim())) || value === '') this.cookies.delete(name!.trim());
      else this.cookies.set(name!.trim(), value);
    }
    const body = await res.text();
    return { status: res.status, location: res.headers.get('location'), body };
  }

  get = (path: string) => this.request(path);
  post = (path: string, form: Record<string, string>) => this.request(path, form);
}

export function csrfFrom(body: string): string {
  const m = body.match(/name="_csrf" value="([^"]+)"/);
  assert.ok(m, 'page has a CSRF field');
  return m[1]!;
}

