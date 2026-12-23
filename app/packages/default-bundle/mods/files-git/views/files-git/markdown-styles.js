// Scoped to the preview's shadow root.
export const styles = `
:host { color:var(--plug-foreground); user-select:text; line-height:1.55; overflow-wrap:anywhere }
article { padding:12px; }
article > :first-child { margin-top:0 }
p, ul, ol, pre, table, blockquote { margin:0 0 .72em }
h1, h2, h3, h4, h5, h6 { margin:1.1em 0 .5em; line-height:1.28 }
h1,h2 { border-bottom:1px solid var(--plug-border); padding-bottom:.28em }
h1 { font-size:1.7em } h2 { font-size:1.44em }
a, button { color:var(--plug-accent); cursor:pointer }
button { font:inherit; background:transparent; border:1px solid var(--plug-border); border-radius:5px; padding:3px 8px }
blockquote, .embed { display:block; padding-left:.9em; border-left:3px solid var(--plug-accent) }
[data-callout] { background:color-mix(in srgb, var(--plug-accent) 9%, transparent); padding:.7em; border-radius:5px }
[data-callout]::before { content:attr(data-callout); display:block; color:var(--plug-accent); font-weight:600; text-transform:capitalize }
blockquote > :last-child { margin-bottom:0 }
ul, ol { padding-inline-start:1.6em } .task-list-item { list-style:none } input { accent-color:var(--plug-accent) }
table { display:block; max-width:100%; overflow:auto; border-collapse:collapse }
td, th { padding:4px 8px; border:1px solid var(--plug-border); text-align:left }
tr:nth-child(even), th, pre, code:not(pre code) { background:color-mix(in srgb,currentColor 6%, transparent) }
code, pre { font: .94em/1.6 var(--plug-font-mono, monospace) }
pre { overflow:auto; padding:.75em; border-radius:5px; tab-size:4 }
code:not(pre code) { padding:.14em .32em; border-radius:3px }
.shiki, .shiki span { color:var(--shiki-dark) }
.light .shiki, .light .shiki span { color:var(--shiki-light) }
hr { border:0; border-top:1px solid var(--plug-border) }
img { max-width:100%; max-height:620px; object-fit:contain; cursor:zoom-in; vertical-align:middle }
[data-image-slot]:empty { display:inline-flex; align-items:center; justify-content:center; vertical-align:middle;
  min-height:5em; width:min(100%, 20em); border-radius:5px; background:color-mix(in srgb,currentColor 6%,transparent) }
[data-image-slot]:empty::before { content:attr(data-loading); padding:8px; color:var(--plug-dim); font-size:.9em }
[data-retry]::before { content:attr(data-retry) }
.katex-display, .diagram { overflow:auto; max-width:100%; margin-block:.7em }
.diagram { background:var(--plug-surface); border-radius:5px; padding:8px }
.diagram svg { background:transparent !important }
.diagram :is(text,tspan,.label) { fill:var(--plug-foreground) !important; color:var(--plug-foreground) !important }
.diagram :is(.node rect,.node polygon,.node circle,.node ellipse,.node path,.cluster rect,.actor,rect.labelBox,.edgeLabel rect) { fill:var(--plug-raised) !important; stroke:var(--plug-accent) !important }
.diagram :is(line,.flowchart-link,.edgePath path,.relation,.messageLine0,.messageLine1) { stroke:var(--plug-foreground) !important }
.diagram marker path { stroke:var(--plug-foreground) !important; fill:var(--plug-foreground) !important }
.missing { color:var(--plug-dim); font-size:.9em; font-style:italic }
mark { background:var(--plug-accent); color:var(--plug-background); }
`;
