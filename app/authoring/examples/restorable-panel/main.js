import { createPanelWindow } from './ui/panel-window.js';

const title = 'Sample panel';
const panel = createPanelWindow({ title, storageKey:'placement', placementKey:'sample', width:700, height:500 });

function Panel({ ctx, dock }) {
  const { useState, useRef, useLayoutEffect, createElement: h } = ctx.React;
  const { child, frame } = panel.useWindow(ctx, dock);
  // A portal moves the editor to another document. Keep the draft above
  // the portal and restore native input state only after a transfer.
  const [draft, setDraft] = useState('');
  const input = useRef(null);
  const saved = useRef(null);
  // Capture before React removes the old node. After removal scrollTop is zero.
  function beforeMove() {
    const el = input.current;
    saved.current = {
      start:el.selectionStart, end:el.selectionEnd, direction:el.selectionDirection,
      top:el.scrollTop, left:el.scrollLeft, focused:el.ownerDocument.activeElement === el,
    };
  }
  useLayoutEffect(() => {
    const el = input.current;
    if (!saved.current) return;
    const { start, end, direction, top, left, focused } = saved.current;
    saved.current = null;
    if (focused) el.focus({ preventScroll:true });
    el.setSelectionRange(start, end, direction);
    el.scrollTop = top;
    el.scrollLeft = left;
  }, [child]);
  return frame(h('label', { className:'plug-field' }, 'Session draft',
    h('textarea', { ref:input, className:'plug-textarea', 'data-plug-pane-focus':'', rows:6,
      value:draft, onChange:e => setDraft(e.target.value) })), beforeMove);
}

export default {
  activate: panel.activate,
  panels: {
    sample: {
      title, slot:'workspace.right', searchIcon:'info', keepMounted:true, unframed:true,
      restoreOnStartup:panel.restoreOnStartup,
      render:(ctx, placement) => ctx.React.createElement(Panel, { ctx, dock:placement.dock }),
    },
  },
};
