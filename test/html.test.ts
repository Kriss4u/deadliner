import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { escapeHtml, html, raw } from '../src/lib/html.js';

describe('html templates', () => {
  it('escapes interpolated values', () => {
    const name = '<script>alert("x")</script>';
    assert.equal(
      html`<p>${name}</p>`.value,
      '<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p>',
    );
  });

  it('does not double-escape nested templates', () => {
    const inner = html`<b>${'a & b'}</b>`;
    assert.equal(html`<p>${inner}</p>`.value, '<p><b>a &amp; b</b></p>');
  });

  it('renders arrays and skips null, undefined and false', () => {
    const items = ['x', 'y'].map((v) => html`<li>${v}</li>`);
    assert.equal(html`<ul>${items}${null}${undefined}${false}</ul>`.value, '<ul><li>x</li><li>y</li></ul>');
  });

  it('keeps zero and raw values', () => {
    assert.equal(html`${0}${raw('<hr>')}`.value, '0<hr>');
  });

  it('escapes quotes for attributes', () => {
    assert.equal(escapeHtml(`" onmouseover='x'`), '&quot; onmouseover=&#39;x&#39;');
  });
});
