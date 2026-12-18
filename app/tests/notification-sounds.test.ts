import { expect, it } from 'vitest';
import { notificationAudio } from '../src/shared/notification-sounds';

it('uses exactly one delivery channel and respects mute and legacy preferences', () => {
  expect(notificationAudio({ enabled: true })).toEqual({ silent: false });
  for (const tone of ['System', 'invalid', '__proto__']) {
    expect(notificationAudio({ enabled: true, tone })).toEqual({ silent: false });
  }
  for (const tone of ['Chime', 'Droplet', 'Pulse']) {
    expect(notificationAudio({ enabled: true, tone })).toEqual({ silent: true, tone });
    expect(notificationAudio({ enabled: false, tone })).toEqual({ silent: true });
  }
});
