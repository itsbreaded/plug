import { expect, it } from 'vitest';
import { allowsNotification, notificationDefaults as defaults, notificationPreferences, popupBounds } from '../src/shared/notification-preferences';
import { desktopSuppressed } from '../src/main/notification-state';

it('preserves independent event routes through partial writes and master mute', () => {
  const plugin = 'plugin:review:ready';
  const first = notificationPreferences(defaults, { events: { done: { inApp: false }, [plugin]: { desktop: false } } });
  const muted = notificationPreferences(first, { enabled: false, events: { done: { desktop: false } } });
  expect(allowsNotification(muted, 'inApp', plugin)).toBe(false);
  const active = notificationPreferences(muted, { enabled: true });
  expect(allowsNotification(active, 'inApp', 'done')).toBe(false);
  expect(allowsNotification(active, 'desktop', 'done')).toBe(false);
  expect(allowsNotification(active, 'desktop', plugin)).toBe(false);
  expect(allowsNotification(active, 'inApp', plugin)).toBe(true);
  expect(allowsNotification(active, 'desktop', 'exit')).toBe(true);
  expect(defaults.events).toEqual({});
});

it('rejects unusable preferences from disk', () => {
  expect(notificationPreferences(defaults, { limit: 0, duration: -1, private: 'false', events: [],
    size: 'giant', display: 'missing', position: 'middle', animation: 1 })).toEqual(defaults);
});

it('uses the work area origin on secondary monitors and keeps every corner inset', () => {
  const area = { x: -1920, y: -70, width: 1920, height: 1040 };
  for (const [position,x,y] of [['top-left',-1906,-56],['top-right',-394,-56],
    ['bottom-left',-1906,896],['bottom-right',-394,896]] as const) {
    expect(popupBounds(area, 60, { ...defaults, position })).toEqual({ x, y, width: 380, height: 60 });
  }
  expect(popupBounds({ ...area, width: 350 }, 2000, { ...defaults, size:'large' }))
    .toMatchObject({ width:322, height:1012 });
});

it('checks fullscreen and Windows quiet state independently and skips disabled checks', () => {
  const quiet = () => true;
  const fullscreen = () => true;
  const fail = () => { throw Error('Disabled check ran'); };
  expect(desktopSuppressed(defaults, { quiet, fullscreen: fail })).toBe(true);
  expect(desktopSuppressed({ respectDnd:false, suppressFullscreen:true }, { quiet:fail, fullscreen })).toBe(true);
  expect(desktopSuppressed({ respectDnd:true, suppressFullscreen:false }, { quiet:()=>false, fullscreen:fail })).toBe(false);
  expect(desktopSuppressed({ respectDnd:false, suppressFullscreen:false }, { quiet:fail, fullscreen:fail })).toBe(false);
});
