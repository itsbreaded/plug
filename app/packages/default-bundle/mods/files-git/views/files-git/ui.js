export default function create(plugBindings) {
  const UI = plugBindings.ui;

  const panelSettings = plugBindings.panelSettings.panelSettings;

  let contentTooltips = true;

  function setContentTooltips(enabled) {
    contentTooltips = enabled !== false;
  }

  function tooltipsAllowed() {
    return contentTooltips;
  }

  function tip(element, text) {
    return contentTooltips && text ? UI.decorate(element, { title: text }) : element;
  }

  function fileSplit(id, width, list, detail, listMinWidth = 120) {
    return UI.split(
      id,
      width,
      listMinWidth,
      Math.max(listMinWidth, panelSettings().fileListMax),
      UI.decorate(list, { style: { width: '100%', height: '100%' } }),
      UI.decorate(detail, { style: { width: '100%', height: '100%' } }),
    );
  }

  function activate(element, label, onClick) {
    return UI.decorate(element, {
      role: 'button',
      tabIndex: 0,
      'aria-label': label,
      onKeyDown: UI.bind((event, cx) => {
        if (event.is_held || !['enter', 'space', ' '].includes(event.key)) return;
        cx.stop_propagation();
        onClick(event, cx);
      }),
      onClick: UI.bind(onClick),
    });
  }

  function button(id, label, palette, onClick, selected = false, hint = label) {
    const element = UI.h(
      'div',
      {
        'data-files-id': id,
        style: {
          flex: 'none',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: 25,
          paddingInline: 7,
          borderRadius: 4,
          fontSize: 12,
          color: selected ? palette.foreground : palette.muted,
          background: selected ? palette.selected : palette.background,
          cursor: 'pointer',
          '--fg-hover-background': palette.hover,
          '--fg-active-background': palette.selected,
          '--fg-active-color': palette.foreground,
        },
      },
      label,
    );
    return activate(
      contentTooltips && hint ? UI.decorate(element, { title: hint }) : element,
      hint || id,
      onClick,
    );
  }

  // Square, label-less action: icon only, with a clear hover and a danger tint for destructive ones.
  function iconButton(id, icon, palette, onClick, { selected = false, danger = false, hint = id } = {}) {
    const element = UI.h(
      'div',
      {
        'data-files-id': id,
        style: {
          flex: 'none',
          width: 26,
          height: 26,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 6,
          background: selected ? palette.raised : palette.background,
          color: selected ? palette.foreground : palette.muted,
          cursor: 'pointer',
          '--fg-hover-background': danger ? `${palette.ansi1}22` : palette.hover,
          '--fg-hover-color': danger ? palette.ansi1 : palette.foreground,
          '--fg-active-background': danger ? `${palette.ansi1}22` : palette.selected,
          '--fg-active-color': danger ? palette.ansi1 : palette.foreground,
        },
      },
      icon,
    );
    return activate(
      contentTooltips && hint ? UI.decorate(element, { title: hint }) : element,
      hint || id,
      onClick,
    );
  }

  function moveIndex(index, key, length) {
    if (!length) return -1;
    if (key === 'down') return index < 0 ? 0 : (index + 1) % length;
    return index < 0 ? length - 1 : (index + length - 1) % length;
  }

  function pickerStyle(palette, { left, top, width, position = 'absolute' }, limit = 340) {
    return {
      display: 'flex', flexDirection: 'column', position, left, top, width,
      maxHeight: typeof top === 'number' ? 'min(' + limit + 'px, calc(100% - ' + (top + 8) + 'px))' : limit,
      maxWidth: '100%', overflowY: 'auto', overscrollBehavior: 'contain',
      border: '1px solid ' + palette.border, borderRadius: 6, boxShadow: '0 4px 14px #0003',
      background: palette.popover, color: palette.foreground, fontSize: 12, fontWeight: 400, padding: 6, gap: 4,
    };
  }

  function field(id, state, palette, props = {}) {
    return UI.h(
      'div',
      {
        'data-files-id': id,
        style: {
          flex: '1 1 0%',
          minWidth: 0,
          height: 27,
          paddingInline: 6,
          borderRadius: 4,
          border: '1px solid',
          borderColor: palette.border,
        },
      },
      UI.h(UI.Field, { ...props, state: state, style: { height: '100%', fontSize: 12, color: palette.foreground } }),
    );
  }

  function message(text, palette) {
    return UI.h('div', { style: { paddingInline: 10, paddingBlock: 8, fontSize: 12, color: palette.dim } }, text);
  }

  // Repository names and commit subjects are untrusted; keep control and bidi
  // format characters out of labels and confirmations.
  function cleanLabel(value) {
    return String(value ?? '')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '')
      .replace(/[\r\n\t]+/g, ' ');
  }

  return {
    setContentTooltips: setContentTooltips,
    tooltipsAllowed: tooltipsAllowed,
    tip: tip,
    fileSplit: fileSplit,
    activate: activate,
    button: button,
    iconButton: iconButton,
    moveIndex: moveIndex,
    field: field,
    pickerStyle,
    message: message,
    cleanLabel: cleanLabel,
  };
}
