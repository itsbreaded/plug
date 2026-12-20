import { formCss } from './generated/bundled-ui.js';

export const style = `
@scope ([data-scheduler]) {
  ${formCss}
  :scope { position:absolute; inset:0; display:flex; flex-direction:column; color:var(--plug-foreground);
    font:12px/1.5 var(--plug-font-ui); container-type:inline-size; }
  * { box-sizing:border-box; min-width:0; }
  header, .sc-block, .sc-editor { display:grid; gap:10px; padding:12px; align-content:start; }
  header, .sc-block { border-bottom:1px solid var(--plug-border); }
  header { gap:7px; }
  header select, .sc-row input { flex:1 1 100px; }
  h3,h4,p { margin:0; overflow-wrap:anywhere; }
  h3 { font-size:14px; font-weight:600; }
  h4 { color:var(--plug-muted); font-weight:600; margin-top:5px; }
  .sc-row { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
  .sc-row h3 { flex:1; }
  .sc-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr)); gap:10px; }
  .sc-field { display:grid; gap:4px; color:var(--plug-muted); }
  .sc-field > *, .sc-editor textarea { width:100%; }
  .sc-row .plug-btn { height:27px; }
  .sc-body { display:flex; flex:1; min-height:0; }
  nav, article, .sc-scroll { overflow:auto; overscroll-behavior:contain; flex:1; }
  nav { flex:0 0 35%; border-right:1px solid var(--plug-border); }
  .sc-job.plug-btn { display:grid; justify-content:stretch; white-space:normal; width:100%; text-align:left; height:auto;
    border:none; border-radius:0; padding:10px 13px; gap:4px; border-left:2px solid transparent; overflow-wrap:anywhere; }
  .sc-job.plug-btn[aria-pressed=true] { border-color:var(--plug-accent); }
  .sc-job b { flex:1; }
  .sc-job small, .sc-muted { font-size:11px; color:var(--plug-muted); overflow-wrap:anywhere; }
  .sc-status { color:var(--plug-accent); font-size:11px; font-weight:600; }
  .sc-status::first-letter { text-transform:uppercase; }
  .sc-status[data-state=succeeded] { color:var(--plug-success,var(--plug-accent)); }
  .sc-status[data-state=paused], .sc-status[data-state=skipped] { color:var(--plug-muted); }
  summary { cursor:pointer; color:var(--plug-muted); }
  details[open] pre { margin-top:6px; }
  [role=alert], [data-state=failed], [data-state=unknown], [data-state=invalid] { color:var(--plug-danger); overflow-wrap:anywhere; }
  [role=alert] { padding:8px 12px; user-select:text; }
  pre, textarea.sc-code { font:12px/1.55 var(--plug-font-mono,monospace); }
  pre { padding:10px; margin:0; background:var(--plug-surface); border-radius:6px; white-space:pre-wrap; overflow-wrap:anywhere; user-select:text; }
  textarea.plug-input { height:auto; resize:vertical; padding:8px; }
  .sc-save { position:sticky; bottom:0; background:var(--plug-background); padding:8px 0; justify-content:flex-end; }
  .sc-terminal { position:absolute; inset:0; display:flex; flex-direction:column; z-index:2; background:var(--plug-background); }
  .sc-back { display:none; }
  @container (max-width:620px) {
    nav { flex:1; border:0; }
    .sc-body[data-detail=true] nav, .sc-body[data-detail=false] article { display:none; }
    .sc-back { display:flex; }
  }
}`;
