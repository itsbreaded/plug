import { moveIndex, pickerStyle } from '../../generated/bundled-ui.js';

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

  function action(id, content, onClick, selected, hint, icon, danger) {
    return UI.h(UI.Button, {
      'data-files-id': id, 'aria-label': typeof hint === 'string' && hint || id,
      title: contentTooltips && typeof hint === 'string' && hint || undefined,
      variant: 'ghost compact' + (danger ? ' danger' : ''), icon,
      'data-selected': selected || undefined, onClick: UI.bind(onClick),
    }, content);
  }

  function button(id, label, _palette, onClick, selected = false, hint = label) {
    return action(id, label, onClick, selected, hint);
  }

  function iconButton(id, icon, _palette, onClick, { selected, danger, hint = id } = {}) {
    return action(id, icon, onClick, selected, hint, true, danger);
  }

  function field(id, state, _palette, props = {}) {
    return UI.h('div', { 'data-files-id': id, style: { flex: '1 1 0%', minWidth: 0 } },
      UI.h(UI.Field, { ...props, state }));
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
