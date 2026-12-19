import type { NotificationPreferences, NotificationKey } from '@plug/sdk';

export const notificationDefaults: NotificationPreferences = {
  enabled: true, inApp: true, desktop: true, suppressFullscreen: true, respectDnd: true, private: false,
  position: 'bottom-right', display: 'window', duration: 7, limit: 4, animation: 'slide', size: 'standard',
  pauseHover: true, focused: false, group: true, sticky: false, dismissFocus: true, events: {},
};

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function notificationPreferences(base: NotificationPreferences, patch: unknown): NotificationPreferences {
  if (!record(patch)) return base;
  const next = { ...base, events: { ...base.events } };
  for (const key of Object.keys(notificationDefaults) as (keyof NotificationPreferences)[]) {
    if (typeof notificationDefaults[key] === 'boolean' && typeof patch[key] === 'boolean')
      Object.assign(next, { [key]: patch[key] });
  }
  const { position, display, duration, limit, animation, size, events } = patch;
  if (position === 'top-left' || position === 'top-right' || position === 'bottom-left' || position === 'bottom-right')
    next.position = position;
  if (typeof display === 'string' && /^(window|primary|cursor|-?\d+)$/.test(display)) next.display = display;
  if (typeof duration === 'number' && [3, 5, 7, 10, 15, 30].includes(duration)) next.duration = duration;
  if (typeof limit === 'number' && Number.isInteger(limit) && limit >= 1 && limit <= 6) next.limit = limit;
  if (animation === 'slide' || animation === 'fade' || animation === 'none') next.animation = animation;
  if (size === 'compact' || size === 'standard' || size === 'large') next.size = size;
  if (record(events)) for (const [id, row] of Object.entries(events)) {
    if (!record(row) || !/^(done|blocked|exit|error|plugin:.+:.+)$/.test(id)) continue;
    const key = id as NotificationKey;
    const route = { ...next.events[key] };
    if (typeof row.inApp === 'boolean') route.inApp = row.inApp;
    if (typeof row.desktop === 'boolean') route.desktop = row.desktop;
    next.events[key] = route;
  }
  return next;
}

export function allowsNotification(prefs: NotificationPreferences, channel: 'inApp' | 'desktop', key?: NotificationKey) {
  return prefs.enabled && prefs[channel] && (!key || prefs.events[key]?.[channel] !== false);
}

export function popupBounds(area: { x: number; y: number; width: number; height: number }, height: number,
  prefs: NotificationPreferences) {
  const width = Math.min({ compact: 320, standard: 380, large: 440 }[prefs.size], area.width - 28);
  height = Math.max(1, Math.min(Math.ceil(height), area.height - 28));
  return {
    x: area.x + (prefs.position.endsWith('left') ? 14 : area.width - width - 14),
    y: area.y + (prefs.position.startsWith('top') ? 14 : area.height - height - 14),
    width, height,
  };
}
