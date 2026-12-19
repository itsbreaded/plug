// The imported panel tracks focus and selection through a textarea-shaped ref.
export function sourceEditor(React, input) {
  const Surface = React.forwardRef(function Surface({ documentState: state, ...props }, ref) {
    const host = React.useRef(null);
    const instance = React.useRef(null);
    const latest = React.useRef(props);
    latest.current = props;
    const [failed, fail] = React.useState(false);

    React.useLayoutEffect(() => {
      if (failed) {
        state.element = ref.current;
        return;
      }
      const element = host.current;
      let cancelled = false;
      let selection;
      let focus = false;
      ref.current = {
        focus() { focus = true; element.focus(); },
        blur() { focus = false; element.blur(); },
        contains: target => element.contains(target),
        setSelectionRange(start, end) { selection = [start, end]; },
      };
      import('./engine.js').then(engine => {
        if (cancelled) return;
        const shadow = element.shadowRoot ?? element.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = engine.css;
        const container = document.createElement('div');
        container.style.cssText = 'position:absolute;inset:0';
        shadow.replaceChildren(style, container);
        const editor = engine.mount(container, state, value =>
          latest.current.onChange({ target: { value } }));
        instance.current = editor;
        editor.contains = target => element.contains(target);
        if (state.element === ref.current) state.element = editor;
        ref.current = editor;
        update(editor, element);
        if (selection) editor.setSelectionRange(...selection);
        if (focus && document.activeElement === element) editor.focus();
      }).catch(error => {
        if (cancelled) return;
        console.error('Files & Git editor unavailable', error);
        fail(true);
      });
      return () => {
        cancelled = true;
        instance.current?.dispose();
        instance.current = null;
        ref.current = null;
      };
    }, [state, failed]);

    React.useLayoutEffect(() => {
      if (instance.current) update(instance.current, host.current);
    });
    if (failed) return React.createElement('textarea', { ...props, ref });
    return React.createElement('div', {
      ref: host, tabIndex: 0, 'data-gpui': props['data-gpui'],
      style: { ...props.style, position: 'relative', padding: 0, overflow: 'hidden' },
      onBlur: props.onBlur, onFocus: props.onFocus,
    });
  });
  return { new(state) {
    const field = input(state, true);
    // The import leaves mixed endings read-only. Monaco normalizes them on load.
    if (!state.text.includes('\r')) {
      field.tag = Surface;
      field.props.documentState = state;
    }
    return field;
  } };
}

function update(editor, element) {
  const style = getComputedStyle(element);
  const hex = (name, fallback) => {
    const color = style.getPropertyValue('--plug-' + name).trim();
    return /^#[0-9a-f]{6}$/i.test(color) ? color : fallback;
  };
  editor.update(parseFloat(style.fontSize), hex('background', '#0b0f14'), hex('foreground', '#dadfe5'));
}
