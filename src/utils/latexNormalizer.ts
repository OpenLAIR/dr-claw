import { fromMarkdown } from 'mdast-util-from-markdown';

// Include native dollar math so chat can unescape prose without touching TeX.
const MATH_DELIMITERS = /(?<!\\)(?:\\\[([\s\S]+?)(?<!\\)\\\]|\\\(([^\r\n]+?)(?<!\\)\\\)|\$\$[\s\S]*?\$\$|\$[^$\r\n]+\$)/g;

export function normalizeLatexDelimiters(input: string, transformProse?: (text: string) => string): string {
  if (!transformProse && !input.includes('\\[') && !input.includes('\\(')) return input;

  let output = '';
  let cursor = 0;

  function appendProse(end: number) {
    const text = input.slice(cursor, end);
    output += transformProse ? transformProse(text) : text;
  }

  function appendMarkdown(end: number) {
    const start = cursor;
    for (const match of input.slice(start, end).matchAll(MATH_DELIMITERS)) {
      const [raw, display, inline] = match;
      const offset = start + match.index;
      appendProse(offset);
      cursor = offset + raw.length;
      if (display !== undefined) {
        // remark-math requires both display fences on lines of their own.
        if (offset > 0 && input[offset - 1] !== '\n') output += '\n';
        output += '$$\n' + display.trim() + '\n$$';
        if (cursor < input.length && input[cursor] !== '\n') output += '\n';
      } else {
        output += inline !== undefined ? '$' + inline + '$' : raw;
      }
    }
    appendProse(end);
  }

  // Use the same CommonMark source offsets as ReactMarkdown. This also covers
  // nested code, arbitrary fence lengths and fences still open during streaming.
  function visit(nodes: ReturnType<typeof fromMarkdown>['children']) {
    for (const node of nodes) {
      if ('children' in node) {
        visit(node.children);
      } else if (node.type === 'code' || node.type === 'inlineCode') {
        const start = node.position?.start.offset;
        const end = node.position?.end.offset;
        if (start === undefined || end === undefined) continue;
        appendMarkdown(start);
        output += input.slice(start, end);
        cursor = end;
      }
    }
  }

  if (/`|~~~| {4}|\t/.test(input)) visit(fromMarkdown(input).children);
  appendMarkdown(input.length);
  return output;
}
