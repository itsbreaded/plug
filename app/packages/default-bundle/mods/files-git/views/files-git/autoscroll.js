export default function create(plugBindings) {
  const UI = plugBindings.ui;

  const settings = plugBindings.actions.settings;

  const DEAD_ZONE = 10;
  const INTERVAL = 30;

  function axis(scroll, size, coordinate, step, reveal) {
    const viewport = scroll.viewport_size()[size];
    if (!viewport || scroll.content_size()[size] <= viewport + 1) return null;
    return { scroll, size, coordinate, step, reveal, pending: 0, distance: 0 };
  }

  class AutoScroll {
    constructor(focus, isVisible) {
      this.focus = focus;
      this.isVisible = isVisible;
    }

    stop(cx) {
      if (!this.active) return false;
      this.active = null;
      this.timer.cancel();
      cx.notify();
      return true;
    }

    start(id, scroll, height, horizontal, event, cx) {
      const wasActive = this.active?.id === id;
      if (this.active) this.stop(cx);
      if (wasActive) return true;
      if (!event.local_position) return false;
      const vertical = axis(scroll, 'height', 'y', height, (index) => scroll.scroll_to_item(index));
      const across =
        horizontal &&
        axis(horizontal.handle, 'width', 'x', horizontal.step, (index) => horizontal.scrollTo(index));
      const axes = [vertical, across].filter(Boolean);
      if (!axes.length) return false;
      const zoom = settings().zoom || 1;
      this.active = {
        id,
        axes,
        zoom,
        anchor: event.position,
        marker: { x: event.local_position.x / zoom, y: event.local_position.y / zoom },
      };
      this.timer = cx.timer.every(INTERVAL, (task) => {
        if (this.isVisible()) this.step(task);
        else this.stop(task);
      });
      this.focus.focus();
      cx.notify();
      return true;
    }

    move(id, event) {
      const state = this.active;
      if (state?.id !== id) return;
      for (const axis of state.axes) {
        const distance = (event.position[axis.coordinate] - state.anchor[axis.coordinate]) / state.zoom;
        if (Math.sign(distance) !== Math.sign(axis.distance) || Math.abs(distance) <= DEAD_ZONE) axis.pending = 0;
        axis.distance = distance;
        if (event.pressed_button === 'middle' && Math.abs(distance) > DEAD_ZONE) state.dragged = true;
      }
    }

    step(cx) {
      let moved = false;
      for (const axis of this.active.axes) moved = this.advance(axis) || moved;
      if (moved) cx.notify();
    }

    advance(axis) {
      const { distance, scroll, size, coordinate, step, reveal } = axis;
      const excess = Math.abs(distance) - DEAD_ZONE;
      if (excess <= 0) return;
      const direction = Math.sign(distance);
      const viewport = scroll.viewport_size()[size];
      const content = scroll.content_size()[size];
      const offset = scroll.offset()[coordinate];
      if (direction < 0 ? offset <= 0.5 : offset + viewport >= content - 0.5) return;
      // The runtime can reveal whole items. Accumulate pixels to slow down near the anchor.
      axis.pending += Math.min(96, 1.5 + excess * 0.22);
      const rows = Math.floor(axis.pending / step);
      if (!rows) return;
      axis.pending -= rows * step;
      // Both kinds of list reveal the requested item with the smallest scroll.
      const index =
        direction < 0
          ? Math.ceil((offset - 0.5) / step) - rows
          : Math.floor((offset + viewport + 0.5) / step) + rows - 1;
      const count = coordinate === 'x' ? Math.ceil(content / step) : Math.round(content / step);
      reveal(Math.max(0, Math.min(count - 1, index)));
      return true;
    }

    bind(region, id, scroll, height, palette, horizontal) {
      const marker = this.active?.id === id ? this.active.marker : null;
      const glyph = this.active?.axes.length === 2 ? '↔↕' : this.active?.axes[0]?.coordinate === 'x' ? '↔' : '↕';
      const cancel = (_event, cx) => {
        if (this.active?.id === id) this.stop(cx);
      };
      return UI.when(
        UI.decorate(region, {
          onMouseDown: UI.bind((event, cx) => {
            if (this.start(id, scroll, height, horizontal, event, cx)) cx.stop_propagation();
          }, 'middle'),
          onMouseMove: UI.bind((event) => this.move(id, event)),
          onMouseUp: UI.both(
            UI.both(
              UI.bind((event, cx) => {
                if (this.active?.dragged) cancel(event, cx);
              }, 'middle'),
              UI.bind(cancel, 'left'),
            ),
            UI.bind(cancel, 'right'),
          ),
          ref: marker ? UI.outside(cancel) : null,
          onWheel: UI.bind(cancel),
        }),
        !!marker,
        (node) =>
          UI.decorate(
            node,
            { style: { cursor: 'move' } },
            UI.h(
              'div',
              {
                style: {
                  position: 'absolute',
                  left: marker.x - 9,
                  top: marker.y - 9,
                  width: 18,
                  height: 18,
                  borderRadius: 999,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  border: '1px solid',
                  borderColor: palette.muted,
                  background: palette.raised,
                  color: palette.foreground,
                  fontSize: 10,
                },
              },
              glyph,
            ),
          ),
      );
    }
  }

  return { AutoScroll: AutoScroll };
}
