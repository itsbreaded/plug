import { unified } from 'unified';
import parse from 'remark-parse';
import gfm from 'remark-gfm';
import math from 'remark-math';
import frontmatter from 'remark-frontmatter';
import wikiLinks from 'remark-wiki-link';
import breaks from 'remark-breaks';
import rehype from 'remark-rehype';
import sanitize, { defaultSchema } from 'rehype-sanitize';
import katex from 'rehype-katex';
import stringify from 'rehype-stringify';
import { parseDocument } from 'yaml';
import { visit } from 'unist-util-visit';
import { findAndReplace } from 'mdast-util-find-and-replace';
import 'katex/dist/katex.min.css';

const text = value => ({ type: 'text', value });
const element = (tagName, children, properties = {}) => ({ type: 'element', tagName, properties, children });
function metadata(_state, node) {
  const yaml = parseDocument(node.value, { schema: 'core' });
  if (yaml.errors.length || !Array.isArray(yaml.contents?.items))
    return element('pre', [text(node.value)]);
  return element('table', [element('tbody', yaml.contents.items.map(pair =>
    element('tr', [element('th', [text(String(pair.key ?? ''))]), element('td', [text(String(pair.value ?? 'null'))])])
  ))]);
}

function obsidian() {
  return tree => {
    // The Markdown image tokenizer consumes the ! prefix before remark-wiki-link.
    // Process only prose nodes, never code spans, fenced samples or raw HTML.
    findAndReplace(tree, [/\!\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]/g, (_match, target, alias) => ({
      type: 'link', url: '#', children: [text(alias || target)],
      data: { hProperties: { dataWiki: target, dataEmbed: 'yes' } },
    })]);
    visit(tree, (node, index, parent) => {
      if (node.type === 'wikiLink') {
        const alias = node.data.alias || node.value;
        parent.children[index] = {
          type: 'link', url: '#', children: [text(alias)],
          data: { hProperties: { dataWiki: node.value, dataEmbed: 'no' } },
        };
      } else if (node.type === 'blockquote') {
        const first = node.children[0]?.children?.[0];
        const marker = first?.type === 'text' && /^\[!([\w-]+)\][+-]?/.exec(first.value);
        if (marker) {
          node.data = { hProperties: { dataCallout: marker[1].toLowerCase() } };
          first.value = first.value.slice(marker[0].length).trimStart() || marker[1];
        }
      } else if (node.type === 'text') {
        node.value = node.value.replace(/%%[\s\S]*?%%/g, '').replace(/\{color(?::[^}\r\n]*)?\}/g, '');
      } else if (node.type === 'html' && /^<br\s*\/?>$/i.test(node.value)) {
        parent.children[index] = { type: 'break' };
      }
    });
  };
}

// All attachment paths go through Plug's per-machine resolver, never a browser fetch.
function attachments() {
  return tree => visit(tree, 'element', node => {
    if (node.tagName !== 'img') return;
    const { alt, src } = node.properties;
    Object.assign(node, element('span', [text(alt || '')], { dataAttachment: src }));
  });
}

const attrs = defaultSchema.attributes;
const schema = {
  ...defaultSchema,
  clobberPrefix: '',
  attributes: {
    ...attrs,
    a: [...attrs.a, 'dataWiki', 'dataEmbed'],
    span: [...(attrs.span ?? []), 'dataAttachment'],
    blockquote: ['dataCallout'],
    code: [['className', /^language-/, 'math-inline', 'math-display']],
  },
};
function pipeline(softBreaks) {
  const parser = unified().use(parse).use(gfm).use(frontmatter, ['yaml'])
    .use(math).use(wikiLinks, { aliasDivider: '|' }).use(obsidian);
  if (softBreaks) parser.use(breaks);
  return parser.use(rehype, { handlers: { yaml: metadata } })
    .use(attachments).use(sanitize, schema)
    .use(katex, { trust: false, maxExpand: 500, maxSize: 20, output: 'html' })
    .use(stringify);
}
const processors = [pipeline(false), pipeline(true)];
export function compile(source, softBreaks) {
  return String(processors[softBreaks ? 1 : 0].processSync(source));
}
