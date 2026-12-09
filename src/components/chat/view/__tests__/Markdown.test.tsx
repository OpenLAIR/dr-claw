import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { unescapeWithMathProtection } from '../../utils/chatFormatting';
import { Markdown } from '../subcomponents/Markdown';

describe('chat math', () => {
  it('renders raw streaming messages and finalized messages the same way', () => {
    const message = 'See \\(\\theta\\) and \\[\\nabla \\times \\rho\\]';
    const streamed = renderToStaticMarkup(<Markdown>{message}</Markdown>);
    const finalized = renderToStaticMarkup(<Markdown>{unescapeWithMathProtection(message)}</Markdown>);
    expect(streamed).toBe(finalized);
    expect(finalized).toContain('class="katex-display"');
    expect(finalized).toContain('encoding="application/x-tex">\\theta</annotation>');
    expect(finalized).toContain('encoding="application/x-tex">\\nabla \\times \\rho</annotation>');
  });

  it('unescapes prose while preserving TeX commands and code samples', () => {
    const protectedText = '$\\theta$ and ``\\(\\tau\\)``\n\n~~~tex\n\\[\\nabla\\]\n~~~';
    expect(unescapeWithMathProtection('a\\nb\\tc\\r' + protectedText)).toBe('a\nb\tc\r' + protectedText);
  });

  it('keeps a one-line fenced example as a code block', () => {
    const html = renderToStaticMarkup(<Markdown>{'```\n\\(x\\)\n```'}</Markdown>);
    expect(html).toContain('<pre');
    expect(html).toContain('\\(x\\)');
    expect(html).not.toContain('class="katex"');
  });
});
