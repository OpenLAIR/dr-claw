import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkMath from 'remark-math';
import { describe, expect, it } from 'vitest';
import { normalizeLatexDelimiters } from '../latexNormalizer';

function renderMath(markdown: string) {
  return renderToStaticMarkup(
    <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>
      {normalizeLatexDelimiters(markdown)}
    </ReactMarkdown>,
  );
}

describe('normalizeLatexDelimiters', () => {
  it.each(['\\[x^2\\]', 'Before \\[x^2\\] after', 'Before\n\\[\nx^2\n\\]\nafter'])(
    'renders bracket math in display mode in %j',
    (markdown) => {
      const html = renderMath(markdown);
      expect(html).toContain('class="katex-display"');
      expect(html).toContain('encoding="application/x-tex">x^2</annotation>');
      if (markdown.startsWith('Before')) {
        expect(html).toContain('<p>Before</p>');
        expect(html).toContain('<p>after</p>');
      }
    },
  );

  it('renders parenthesized math inline', () => {
    const html = renderMath('Before \\(\\theta\\) after');
    expect(html).toContain('<p>Before <span class="katex">');
    expect(html).toContain('encoding="application/x-tex">\\theta</annotation>');
    expect(html).toContain(' after</p>');
  });

  it.each([
    '`\\(x\\)`',
    '``a ` \\[x\\]``',
    '````a `` \\(x\\)````',
    '```tex\n\\[x\\]\n```',
    '~~~~tex\n\\[x\\]\n~~~\n\\(y\\)\n~~~~',
    '    \\(x\\)\n    \\[y\\]',
    '> ```tex\n> \\(x\\)\n> ```',
  ])('preserves code verbatim and resumes math after %j', (code) => {
    expect(normalizeLatexDelimiters(code + '\n\n\\(z\\)')).toBe(code + '\n\n$z$');
  });

  it.each(['```js', '~~~', '````md\n```'])('protects an unfinished streaming fence %j', (opening) => {
    const markdown = opening + '\n\\[x\\] and \\(y\\)';
    expect(normalizeLatexDelimiters(markdown)).toBe(markdown);
  });

  it('leaves existing math, escaped delimiters and incomplete input alone', () => {
    const markdown = '$\\theta$ and $$\nx\n$$\n\\\\(literal\\\\) and \\[unfinished';
    expect(normalizeLatexDelimiters(markdown)).toBe(markdown);
  });
});
