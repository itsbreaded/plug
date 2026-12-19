import mermaid from 'mermaid';
import DOMPurify from 'dompurify';

mermaid.initialize({
  startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true,
  maxTextSize: 30000, maxEdges: 300, htmlLabels: false,
});
let serial = 0;
export async function diagram(code) {
  // Prevent document control of configuration, navigation and remote media.
  if (/^\s*---|%%\{|(?:https?|data|file|javascript):|<[^>]+>|^\s*click\s/im.test(code))
    throw Error('Unsupported interactive diagram');
  const id = 'filesGitDiagram' + ++serial;
  const { svg } = await mermaid.render(id, code);
  return DOMPurify.sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['a', 'image', 'foreignObject', 'script', 'animate', 'set'],
    FORBID_ATTR: ['href', 'xlink:href'],
  });
}
