export default function create(plugBindings) {
const settings = plugBindings.actions.settings;


// One popup at a time, anchored under the button that opened it. These methods
// drive the panel instance; main.js mixes them into the View.
const popupManagerMethods = {
  popupPoint(event) {
    if (!event?.position) return null;
    const zoom = settings()?.zoom || 1;
    return {
      x: (event.position.x - this.popupOrigin.x) / zoom,
      y: (event.position.y - this.popupOrigin.y) / zoom,
    };
  },

  popupPlacement(kind) {
    const zoom = settings()?.zoom || 1;
    const panelWidth = (this.size?.width ?? 0) / zoom;
    // The compact "..." menu is 210 wide; placing it as a 360 card pushed its
    // keyboard-open position off the control it belongs to.
    const width = kind === "more" ? 210
      : kind === "repo-menu" ? 240
      : panelWidth ? Math.min(360, Math.max(220, panelWidth - 16)) : 360;
    if (kind === "repo-menu") {
      const width = Math.min(240, Math.max(180, panelWidth - 16));
      const anchor = this.repoMenuAnchor;
      if (!anchor) {
        // Keyboard open (Shift+F10): just below the 28 px strip.
        return { left: 8, top: 34 + 28 + 4, width };
      }
      const panelHeight = (this.size?.height ?? 0) / (settings().zoom || 1);
      const left = Math.min(Math.max(8, anchor.left + 2), Math.max(8, panelWidth - width - 8));
      const top = Math.max(8, Math.min(anchor.top + 2, Math.max(8, panelHeight - 140)));
      return { left, top, width };
    }
    if (kind === "directory") {
      if (this.directoryAnchor === "add") {
        // Adding from the strip or the Repositories list is not the path
        // chip's dropdown: give it the panel's width, below the strip.
        return { left: Math.max(8, panelWidth - width - 8), top: 68, width };
      }
      // The vault picker opens at the press that asked for it.
      const anchor = this.popup?.kind === kind ? this.popup.anchor : null;
      if (this.directoryAnchor === "cursor" && anchor) {
        const right = Math.max(8, panelWidth - width - 8);
        return {
          left: Math.min(Math.max(8, anchor.x - 8), right),
          top: Math.min(Math.max(36, anchor.y + 19), Math.max(36, (this.size?.height ?? 0) / zoom - 348)),
          width,
        };
      }
      // Anchor under the path chip, leaving room for a usable path input.
      if (this.directoryAnchor === "chip" && this.chipOrigin && this.chipSize) {
        const chipWidth = this.chipSize.width / zoom;
        const chipLeft = (this.chipOrigin.x - this.popupOrigin.x) / zoom;
        const pickerWidth = Math.min(Math.max(chipWidth, 360), Math.max(220, panelWidth - 16));
        const centered = chipLeft + (chipWidth - pickerWidth) / 2;
        const left = Math.min(Math.max(8, centered), Math.max(8, panelWidth - pickerWidth - 8));
        // A press from another popup leaves a mismatched origin; never let the
        // card land above the panel.
        const top = Math.max(36, (this.chipOrigin.y - this.popupOrigin.y + this.chipSize.height) / zoom + 6);
        return { left, top, width: pickerWidth };
      }
      const fallback = Math.max(8, panelWidth - width - 8);
      return { left: fallback, top: 40, width };
    }
    const anchor = this.popup?.kind === kind ? this.popup.anchor : null;
    const right = Math.max(8, panelWidth - width - 8);
    const left = anchor ? Math.min(Math.max(8, anchor.x + 13 - width), right) : right;
    return { left, top: anchor ? Math.max(36, anchor.y + 19) : 40, width };
  },

  // The panel sees every press that no popup absorbed; it closes the open
  // popup there. The press that did the closing can never reopen it.
  // Remember where the pointer is, so a popup opened by the next click lands there.
  trackPress(event) {
    if (event?.position && event.local_position) {
      this.popupOrigin = {
        x: event.position.x - event.local_position.x,
        y: event.position.y - event.local_position.y,
      };
    }
    const point = this.popupPoint(event);
    if (point) this.lastPress = point;
  },

  popupPress(event, cx) {
    this.popupSeq += 1;
    this.trackPress(event);
    if (!this.popup) return;
    const kind = this.popup.kind;
    this.closePopup(cx);
    this.popupDismissed = { kind, seq: this.popupSeq };
  },

  togglePopup(kind, event, cx, close) {
    if (event?.click_count && this.popupDismissed?.kind === kind && this.popupDismissed.seq === this.popupSeq) return false;
    if (this.popup?.kind === kind) {
      this.closePopup(cx);
      return false;
    }
    if (this.popup) this.closePopup(cx);
    // ClickEvent carries no position; the panel's press for this same click is the anchor.
    this.popup = { kind, trigger: event?.trigger, anchor: event ? (this.lastPress ?? null) : null, close };
    return true;
  },

  dismissPopup(cx) {
    const trigger = this.popup?.trigger;
    this.closePopup(cx);
    this.restoreTrigger(trigger);
  },

  restoreTrigger(trigger) {
    if (trigger?.isConnected && trigger.getClientRects().length) trigger.focus({ preventScroll: true });
    else this.handle.focus();
  },

  closePopup(cx) {
    const popup = this.popup;
    this.popup = null;
    if (popup) popup.close(cx);
  },
};

return { popupManagerMethods: popupManagerMethods };
}
