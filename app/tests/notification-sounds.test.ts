import { expect, it } from 'vitest';
import { notificationAudio, notificationChoice, notificationSounds, tones } from '../src/shared/notification-sounds';

const events = ['done', 'blocked', 'error', 'exit'] as const;

it('distinguishes every event and retains legacy shared sounds until overridden', () => {
  const settings = { enabled: true };
  expect(events.map(event => notificationChoice(settings, event))).toEqual(['Chime', 'Knock', 'Warning', 'Fade']);
  for (const event of events) {
    for (const tone of ['System', 'Pulse']) {
      expect(notificationChoice({ ...settings, tone }, event)).toBe(tone);
      expect(notificationChoice({ ...settings, tone, events: { [event]: 'invalid' } }, event)).toBe(tone);
    }
  }
  expect(notificationChoice({ ...settings, tone: '__proto__' }, 'done')).toBe('Chime');
});

it('routes every choice on every event without doubling sound, including when muted', () => {
  expect(notificationSounds).toEqual(['System', ...Object.keys(tones), 'Silent']);
  for (const event of events) {
    for (const choice of notificationSounds) {
      const settings = { enabled: true, tone: 'Pulse', events: { [event]: choice } };
      expect(notificationChoice(settings, event)).toBe(choice);
      expect(notificationAudio(settings, event)).toEqual({
        tone: Object.hasOwn(tones, choice) ? choice : undefined,
        silent: choice !== 'System',
      });
      expect(notificationAudio({ ...settings, enabled: false }, event)).toEqual({ silent: true });
    }
  }
});
