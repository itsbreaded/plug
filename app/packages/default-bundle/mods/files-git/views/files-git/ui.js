export default function create(plugBindings) {
const div = plugBindings.kit.div;

const h_resizable = plugBindings.base.h_resizable;
const Input = plugBindings.base.Input;
const resizable_panel = plugBindings.base.resizable_panel;

const panelSettings = plugBindings.module2.panelSettings;


// GPUI hover is geometric: an element behind a popup still receives hover, so
// its tooltip would appear over the popup. The panel turns content tooltips off
// while one of its popups is open; buttons and custom tooltips both honor it.
let contentTooltips = true;

function setContentTooltips(enabled) {
  contentTooltips = enabled !== false;
}

function tooltipsAllowed() {
  return contentTooltips;
}

function tip(element, text) {
  return contentTooltips && text ? element.tooltip(text) : element;
}

function fileSplit(id, width, list, detail, listMinWidth = 120) {
  // The list grows with the panel up to the configured maximum; the detail
  // takes everything past it.
  const listMaxWidth = Math.max(listMinWidth, panelSettings().fileListMax);
  return h_resizable(id).flex_1().min_h(0).min_w(0)
    .child(resizable_panel().size(width).size_range(listMinWidth, listMaxWidth).child(list.size_full()))
    .child(resizable_panel().size_range(160).child(detail.size_full()));
}

function activate(element, label, onClick) {
  return element.role("button").tab_index(0).accessibility_label(label)
    .on_key_down((event, cx) => {
      if (event.is_held || !["enter", "space", " "].includes(event.key)) return;
      cx.stop_propagation();
      onClick(event, cx);
    }).on_click(onClick);
}

function button(id, label, palette, onClick, selected = false, hint = label) {
  const element = div().id(id).flex_none().flex().items_center().justify_center().h(25).px(7).rounded(4)
    .text_size(12).text_color(selected ? palette.foreground : palette.muted).bg(selected ? palette.selected : palette.background)
    .cursor_pointer().hover(style => style.bg(palette.hover))
    .active(style => style.bg(palette.selected).text_color(palette.foreground))
    .child(label);
  return activate(contentTooltips && hint ? element.tooltip(hint) : element, hint || id, onClick);
}

// Square, label-less action: icon only, with a clear hover and a danger tint for destructive ones.
function iconButton(id, icon, palette, onClick, { selected = false, danger = false, hint = id } = {}) {
  const element = div().id(id).flex_none().w(26).h(26).flex().items_center().justify_center().rounded(6)
    .bg(selected ? palette.raised : palette.background).text_color(selected ? palette.foreground : palette.muted)
    .cursor_pointer()
    .hover(style => style.bg(danger ? `${palette.ansi1}22` : palette.hover).text_color(danger ? palette.ansi1 : palette.foreground))
    .active(style => style.bg(danger ? `${palette.ansi1}22` : palette.selected).text_color(danger ? palette.ansi1 : palette.foreground))
    .child(icon);
  return activate(contentTooltips && hint ? element.tooltip(hint) : element, hint || id, onClick);
}

function moveIndex(index, key, length) {
  if (!length) return -1;
  if (key === "down") return index < 0 ? 0 : (index + 1) % length;
  return index < 0 ? length - 1 : (index + length - 1) % length;
}

function field(id, state, palette) {
  return div().id(id).flex_1().min_w(0).h(27).px(6).rounded(4).border_1().border_color(palette.border)
    .child(Input.new(state).h_full().text_size(12).text_color(palette.foreground));
}

function message(text, palette) {
  return div().px(10).py(8).text_size(12).text_color(palette.dim).child(text);
}

// Repository names and commit subjects are untrusted; keep control and bidi
// format characters out of labels and confirmations.
function cleanLabel(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/[\r\n\t]+/g, " ");
}

return { setContentTooltips: setContentTooltips, tooltipsAllowed: tooltipsAllowed, tip: tip, fileSplit: fileSplit, activate: activate, button: button, iconButton: iconButton, moveIndex: moveIndex, field: field, message: message, cleanLabel: cleanLabel };
}
