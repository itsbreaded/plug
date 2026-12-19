import { reading } from './views/files-git/exploration.js';
import { feedbackActions } from './feedback.js';
import { editorStyles } from './workers.js';

// The panel tracks focus and selection through a textarea-shaped ref.
export function sourceEditor(React) {
  const Surface = React.forwardRef(function Surface({ documentState: state, ...props }, ref) {
    const host = React.useRef(null);
    const instance = React.useRef(null);
    const latest = React.useRef(props);
    latest.current = props;
    const [crumb, setCrumb] = React.useState('');
    const [failed, fail] = React.useState(false);

    React.useLayoutEffect(() => {
      if (failed) {
        state.element = ref.current;
        return;
      }
      const element = host.current;
      let cancelled = false;
      let releaseFeedback;
      let selection;
      let focus = false;
      ref.current = {
        focus() { focus = true; element.focus(); },
        blur() { focus = false; element.blur(); },
        ownerDocument: element.ownerDocument,
        contains: target => element.contains(target),
        setSelectionRange(start, end) { selection = [start, end]; },
      };
      import('./generated/engine.js').then(engine => {
        if (cancelled) return;
        const shadow = element.shadowRoot ?? element.attachShadow({ mode: 'open' });
        const doc = element.ownerDocument;
        engine.prepareWindow(doc.defaultView);
        const style = doc.createElement('style');
        style.textContent = editorStyles(engine.css, doc) + `
          .plug-blame { opacity: .7; font-style: italic; }
          .plug-added { border-left: 3px solid var(--plug-success, #42a875); }
          .plug-changed { border-left: 3px solid var(--plug-accent, #539adb); }
          .plug-removed { border-bottom: 3px solid var(--plug-danger, #df6868); }
        `;
        const container = doc.createElement('div');
        container.style.cssText = 'position:absolute;inset:0';
        shadow.replaceChildren(style, container);
        const editor = engine.mount(container, state, value =>
          latest.current.onChange({ target: { value } }), latest.current.workspace);
        instance.current = editor;
        const workspace = latest.current.workspace;
        if (workspace) releaseFeedback = feedbackActions(editor.view, workspace.relative, workspace.feedback);
        editor.reading = reading(engine, editor.view, state.sourceModel, setCrumb);
        editor.reading.update(workspace);
        editor.ownerDocument = doc;
        editor.contains = target => element.contains(target);
        if (state.element === ref.current) state.element = editor;
        ref.current = editor;
        update(editor, element);
        if (selection) editor.setSelectionRange(...selection);
        if (focus && doc.activeElement === element) editor.focus();
      }).catch(error => {
        if (cancelled) return;
        console.error('Files & Git editor unavailable', error);
        fail(true);
      });
      return () => {
        cancelled = true;
        releaseFeedback?.();
        instance.current?.reading?.dispose();
        instance.current?.dispose();
        instance.current = null;
        ref.current = null;
      };
    }, [state, failed]);

    React.useLayoutEffect(() => {
      instance.current?.reading?.update(props.workspace);
      if (instance.current) update(instance.current, host.current);
    });
    if (failed) return React.createElement('textarea', { ...props, ref });
    return React.createElement(React.Fragment, null,
      crumb && React.createElement('button', {
        type: 'button', 'data-files-id': 'source-outline', title: 'Go to Symbol (Ctrl+Shift+O)',
        onClick: () => {
          instance.current?.focus();
          instance.current?.view.getAction('editor.action.quickOutline')?.run();
        },
        style: { color: 'var(--plug-muted)', background: 'transparent', textAlign: 'left', border: 0,
          fontSize: 11, cursor: 'pointer', padding: '3px 10px', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' },
      }, crumb),
      React.createElement('div', {
      ref: host, tabIndex: 0, 'data-files-id': props['data-files-id'],
      style: { ...props.style, position: 'relative', padding: 0, overflow: 'hidden' },
      'data-plug-keys-local': '',
      onBlur: props.onBlur, onFocus: props.onFocus,
    }));
  });
  return Surface;
}

function update(editor, element) {
  const style = getComputedStyle(element);
  const hex = (name, fallback) => {
    const color = style.getPropertyValue('--plug-' + name).trim();
    return /^#[0-9a-f]{6}$/i.test(color) ? color : fallback;
  };
  editor.update(parseFloat(style.fontSize), hex('background', '#0b0f14'), hex('foreground', '#dadfe5'));
}
