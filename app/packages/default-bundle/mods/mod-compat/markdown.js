// Marked 18.4.2, browser ESM from the npm archive, with its license in vendor/.
// Use only the lexer. Never insert generated HTML or fetch a document's URLs.
import { lexer } from './vendor/marked.esm.js';

const block = { margin: '0 0 .72em' };
const border = '1px solid var(--plug-border)';
const background = 'color-mix(in srgb, currentColor 9%, transparent)';
const mono = { fontFamily: 'Consolas, monospace', fontSize: '.91em' };
const headingSizes = [1.65, 1.38, 1.18, 1.07, 1, 1];

// The input to the browser entity decoder can only be one character reference.
function decode(text) {
  return text.replace(/&(?:#[0-9]+|#x[\da-f]+|[a-z][\da-z]+);/gi, (ref) => {
    const decoder = document.createElement('textarea');
    decoder.innerHTML = ref;
    return decoder.value;
  });
}

export function renderMarkdown(h, text, openLink) {
  function runs(tokens) {
    return tokens.map((token, key) => {
      const children = () => (token.tokens ? runs(token.tokens) : decode(token.text));
      switch (token.type) {
        case 'space':
          return null;
        case 'heading':
          return h(
            'h' + token.depth,
            {
              key,
              style: {
                margin: (key ? '.85em' : '0') + ' 0 .48em',
                fontWeight: 600,
                fontSize: headingSizes[token.depth - 1] + 'em',
                lineHeight: 1.3,
              },
            },
            children(),
          );
        case 'paragraph':
          return h('p', { key, style: block }, children());
        case 'list':
          return h(
            token.ordered ? 'ol' : 'ul',
            {
              key,
              start: token.ordered ? token.start : undefined,
              style: { margin: '.23em 0 .45em', paddingInlineStart: '1.5em' },
            },
            runs(token.items),
          );
        case 'list_item':
          return h(
            'li',
            { key, style: { marginBlock: '.2em', listStyle: token.task ? 'none' : undefined } },
            children(),
          );
        case 'checkbox':
          return h('span', { key, style: { marginLeft: '-1.3em' } }, token.checked ? '☑ ' : '☐ ');
        case 'blockquote':
          return h(
            'blockquote',
            { key, style: { ...block, borderLeft: '3px solid var(--plug-accent)', paddingLeft: '.9em' } },
            children(),
          );
        case 'hr':
          return h('hr', { key, style: { border: 0, borderTop: border, marginBlock: '1em' } });
        case 'code':
          return h(
            'pre',
            {
              key,
              style: {
                ...block,
                background,
                padding: '.75em',
                borderRadius: 5,
                whiteSpace: 'pre',
                overflowX: 'auto',
              },
            },
            h('code', { style: mono }, token.text),
          );
        case 'codespan':
          return h(
            'code',
            {
              key,
              style: {
                ...mono,
                background,
                padding: '1px .28em',
                borderRadius: 3,
                whiteSpace: 'break-spaces',
              },
            },
            token.text,
          );
        case 'table': {
          const row = (cells, index, tag) =>
            h(
              'tr',
              { key: index },
              cells.map((cell, i) =>
                h(
                  tag,
                  {
                    key: i,
                    style: {
                      border,
                      textAlign: token.align[i] || 'left',
                      padding: '.35em .65em',
                      background: tag === 'th' ? background : undefined,
                    },
                  },
                  runs(cell.tokens),
                ),
              ),
            );
          return h(
            'div',
            { key, style: { ...block, overflowX: 'auto' } },
            h(
              'table',
              { style: { borderCollapse: 'collapse', font: 'inherit' } },
              h('thead', null, row(token.header, 0, 'th')),
              h(
                'tbody',
                null,
                token.rows.map((cells, i) => row(cells, i, 'td')),
              ),
            ),
          );
        }
        case 'em':
        case 'strong':
        case 'del':
          return h(token.type, { key }, children());
        case 'br':
          return h('br', { key });
        case 'link':
          return h(
            'button',
            {
              key,
              title: token.href,
              style: {
                display: 'inline',
                border: 0,
                padding: 0,
                background: 'transparent',
                color: 'var(--plug-accent)',
                textDecoration: 'underline',
                font: 'inherit',
                textAlign: 'inherit',
                cursor: 'pointer',
              },
              type: 'button',
              onClick: (e) => openLink(token.href, e),
            },
            children(),
          );
        case 'text':
          return children();
        case 'html':
        case 'escape':
        case 'image':
          return token.text;
        default:
          return token.raw;
      }
    });
  }
  return runs(lexer(text, { gfm: true }));
}
