import { panelControls, moveIndex, pickerStyle, pickerInput } from '../../generated/bundled-ui.js';

export default function create(plugBindings) {
  const UI = plugBindings.ui;
  const { PanelToolbar, PanelButton } = panelControls(plugBindings.ctx.React);
  function panelButton(id, action, onClick, label) {
    return UI.h(PanelButton, {
      'data-files-id':id, action, label, tooltip:contentTooltips, onClick:UI.bind(onClick),
    });
  }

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

  function fileSplit(mode, width, list, detail, visible, toggle) {
    const rail = iconButton(mode + '-list-toggle',
      UI.h('span', { style: { width: 14, height: 14 } }, UI.icon('mods/workspace-chrome/chevron-right.svg')),
      null, toggle, { selected: true, hint: 'Expand file list' });
    return UI.split(
      'git-' + mode + '-expanded',
      width,
      UI.decorate(list, { style: { width: '100%', height: '100%' } }),
      UI.decorate(detail, { style: { width: '100%', height: '100%' } }),
      { rail, collapsed: !visible, onCollapse: () => UI.invoke(toggle) },
    );
  }

  function activate(element, label, onClick) {
    return UI.h(UI.Button, { variant: 'bare', ...element.props, 'aria-label': label, onClick: UI.bind(onClick) });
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
    fileSplit,
    pickerInput,
    activate: activate,
    button: button,
    iconButton: iconButton,
    panelButton, PanelToolbar,
    moveIndex: moveIndex,
    field: field,
    pickerStyle,
    message: message,
    cleanLabel: cleanLabel,
  };
}
