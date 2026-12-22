import { layerCss, formCss } from './generated/bundled-ui.js';

export const style = `
@scope ([data-scheduler]) {
  ${formCss}
  ${layerCss}
  :scope { position:absolute; inset:0; display:flex; flex-direction:column; color:var(--plug-foreground);
    font:12px/1.5 var(--plug-font-ui); container-type:inline-size; background:var(--plug-panel-chrome,var(--plug-detached-chrome,var(--plug-chrome))); }
  :scope { anchor-name:--scheduler-panel; }
  :scope[data-floating=true] { position:relative; height:100%; }
  .sc-summary { flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; text-align:right; padding-right:4px; }
  * { box-sizing:border-box; min-width:0; }
  header, .sc-block { display:grid; gap:10px; padding:12px; align-content:start; }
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
  nav, article, .sc-scroll { overflow:auto; overscroll-behavior:contain; flex:1; }
  .sc-filters { grid-template-columns:minmax(0,1fr) auto; }
  .sc-item { display:grid; gap:5px; padding:9px 12px; border-bottom:1px solid var(--plug-border); }
  .sc-item-head { display:flex; gap:10px; align-items:center; }
  .sc-title.plug-btn { display:flex; gap:7px; padding:4px; margin-left:-4px; height:auto; text-align:left;
    white-space:normal; overflow-wrap:anywhere; font-weight:600; justify-content:flex-start; }
  .sc-title::before, .sc-run .sc-job::before, summary::before { content:''; flex:none; width:5px; height:5px; border:solid var(--plug-muted);
    border-width:0 1px 1px 0; transform:rotate(-45deg); margin-right:2px; }
  .sc-title[aria-expanded=true]::before, .sc-run .sc-job[aria-expanded=true]::before, details[open] > summary::before {
    transform:rotate(45deg); border-color:var(--plug-accent); }
  .sc-child, details[open]::details-content {
    margin-inline-start:2px; padding:9px 10px 9px 13px; border-inline-start:2px solid var(--plug-accent);
    background:color-mix(in srgb,var(--plug-accent) 7%,transparent); border-radius:0 5px 5px 0; }
  details[open]::details-content { margin-top:5px; }
  .sc-run { border-bottom:1px solid var(--plug-border); }
  .sc-run-head { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; }
  .sc-run-head .danger { margin-right:12px; height:26px; }
  .sc-run .sc-job.plug-btn { grid-template-columns:auto minmax(0,1fr) auto; column-gap:7px; border:0; padding-inline:12px; }
  .sc-run .sc-job::before { align-self:center; }
  .sc-run small { grid-column:2; }
  .sc-run .sc-status { grid-area:1 / 3 / 3 / 4; align-self:center; }
  .sc-run .sc-job[aria-expanded=true], .sc-title[aria-expanded=true] { color:var(--plug-accent); }
  .sc-run-details { display:grid; gap:9px; margin:0 12px 10px 14px; }
  .sc-toggle.plug-appearance-row { margin-left:auto; padding:0; min-height:27px; flex:none; gap:7px; color:var(--plug-muted); }
  .sc-job-actions .plug-btn { padding-inline:7px; }
  .sc-job-actions > span { margin-right:auto; }
  .sc-job-actions { column-gap:3px; }
  .sc-next { display:block; }
  @container (min-width:660px) {
    .sc-next { display:inline; }
    .sc-next::before { content:' \\00b7 '; }
  }
  .sc-job-details { display:grid; gap:7px; }
  .sc-job-details h4 { margin:0; }
  .sc-job-details .sc-row { justify-content:flex-end; }
  .sc-job-details .plug-btn { color:var(--plug-danger); }
  .sc-job.plug-btn { display:grid; justify-content:stretch; white-space:normal; width:100%; text-align:left; height:auto;
    border:none; border-radius:0; padding:10px 13px; gap:4px; border-left:2px solid transparent; overflow-wrap:anywhere; }
  .sc-machine .sc-title { font:inherit; max-width:100%; }
  .sc-machine-jobs { padding:0; }
  .sc-machine-jobs .sc-job { border-left:0; }
  .sc-machine-jobs .sc-job + .sc-job { border-top:1px solid var(--plug-border); }
  .sc-job b { flex:1; }
  .sc-job small, .sc-muted { font-size:11px; color:var(--plug-muted); overflow-wrap:anywhere; }
  .sc-status { color:var(--plug-accent); font-size:11px; font-weight:600; }
  .sc-status::first-letter { text-transform:uppercase; }
  .sc-build { color:var(--plug-muted); }
  .sc-build[data-build=current], .sc-status[data-state=succeeded] { color:var(--plug-success,var(--plug-accent)); }
  .sc-status[data-state=paused], .sc-status[data-state=skipped] { color:var(--plug-muted); }
  summary { display:flex; align-items:center; gap:7px; cursor:pointer; color:var(--plug-muted); }
  details[open] > summary { color:var(--plug-accent); }
  [role=alert], [data-state=failed], [data-state=unknown], [data-state=invalid] { color:var(--plug-danger); overflow-wrap:anywhere; }
  [role=alert] { padding:8px 12px; user-select:text; }
  pre, textarea.sc-code { font:12px/1.55 var(--plug-font-mono,monospace); }
  pre { padding:10px; margin:0; background:var(--plug-surface); border-radius:6px; white-space:pre-wrap; overflow-wrap:anywhere; user-select:text; }
  pre.sc-command { padding:0; background:transparent; }
  textarea.plug-input { height:auto; resize:vertical; padding:8px; }
  .sc-nav .primary { margin-left:auto; }
  .sc-empty { text-align:center; padding:12% 16px; }
  .sc-editor,.sc-service { margin:0 auto; width:min(100%,650px); padding:18px 22px; }
  .sc-editor { flex:1; min-height:0; display:flex; flex-direction:column; gap:16px; }
  .sc-editor .sc-scroll { padding:3px 4px 14px; outline:none; }
  .sc-heading .plug-segments { width:110px; }
  fieldset.sc-stack { padding:0; margin:0; border:0; }
  .sc-execution.sc-stack { gap:4px; }
  .sc-execution .sc-row { justify-content:space-between; }
  .sc-execution .plug-segments { flex:0 1 252px; }
  .sc-execution .plug-segments .plug-btn { height:32px; }
  .sc-option { display:inline-flex; align-items:center; justify-content:center; gap:7px; }
  .sc-option svg { flex:none; }
  @container (max-width:340px) {
    .sc-execution .plug-segments { flex:1 0 100%; }
    .sc-option { gap:4px; font-size:11px; }
  }
  .sc-draft { overflow-wrap:anywhere; display:grid; gap:5px; }
  .sc-schedule h4 { margin:0; color:inherit; }
  .sc-schedule, .sc-upcoming { border-top:1px solid var(--plug-border); padding-top:12px; }
  .sc-stack { display:grid; gap:12px; align-content:start; }
  .sc-retention,.sc-action,.sc-remove,.sc-save { border-top:1px solid var(--plug-border); padding-top:16px; }
  .sc-action .plug-segments .plug-btn { height:36px; }
  .sc-editor .plug-appearance-row { padding-inline:0; }
  .sc-link { justify-self:start; }
  .sc-editor summary { color:var(--plug-foreground); }
  .sc-save .plug-btn:first-child { margin-right:auto; }
  .sc-save .plug-btn { height:32px; }
  .sc-upcoming { max-height:32%; overflow:auto; padding-inline:4px; }
  .sc-upcoming b { color:var(--plug-accent); }
  .sc-upcoming summary { margin-top:5px; font-size:11px; }
  .sc-upcoming time { overflow-wrap:anywhere; }
  .sc-times { display:flex; flex-wrap:wrap; justify-content:space-between; padding:5px 0; }
  .sc-times span,dt,.sc-remove p,.sc-empty p { color:var(--plug-muted); }
  dl { display:grid; grid-template-columns:auto 1fr; gap:14px 20px; margin:6px 0; }
  dd { margin:0; user-select:text; overflow-wrap:anywhere; }
  .sc-retention .sc-grid { grid-template-columns:repeat(3, minmax(0, 1fr)); }
  .sc-retention .sc-row { justify-content:space-between; }
  .sc-remove p { flex:1; }
  .sc-remove button { color:var(--plug-danger); }
  .sc-dialog[open] { display:grid; gap:14px; position:fixed; position-anchor:--scheduler-panel; inset:auto; margin:0;
    top:anchor(center); left:anchor(center); translate:-50% -50%; width:min(420px,anchor-size(width) - 24px);
    max-height:calc(anchor-size(height) - 24px); overflow:auto; padding:18px; overflow-wrap:anywhere; }
  .sc-dialog footer { justify-content:flex-end; }
  .sc-folders { height:min(34vh,300px); overflow:auto; }
  .sc-folders .sc-job { padding:6px 8px; }
  .sc-folder.plug-btn { grid-template-columns:1fr auto; }
  .sc-folder::after { content:'›'; color:var(--plug-muted); font-size:16px; }
  .sc-status[data-state=running] { color:var(--plug-success,var(--plug-accent)); }
  @container (max-width:440px) {
    .sc-editor,.sc-service { padding:12px; gap:12px; }
    .sc-nav { gap:2px; }
    .sc-nav .plug-btn { padding-inline:6px; }
  }
  .sc-terminal { position:absolute; inset:0; display:flex; flex-direction:column; z-index:2; background:var(--plug-background); }
}`;
