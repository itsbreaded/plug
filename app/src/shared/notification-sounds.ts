import type { NotificationEvent, NotificationKey, Settings } from '@plug/sdk';

export const tones = {
  Chime:   { notes: [659, 988], interval: 0.14, decay: 0.38 },
  Droplet: { notes: [1047, 784, 523], interval: 0.085, decay: 0.12 },
  Pulse:   { notes: [440, 440], interval: 0.14, decay: 0.12 },
  Knock:   { notes: [392, 494], interval: 0.17, decay: 0.085 },
  Warning: { notes: [740, 554, 740], interval: 0.16, decay: 0.15 },
  Fade:    { notes: [494, 330], interval: 0.18, decay: 0.36 },
} as const;

export type Tone = keyof typeof tones;
type Choice = Tone | 'System' | 'Silent';
export const notificationSounds: Choice[] = ['System', ...Object.keys(tones) as Tone[], 'Silent'];

const defaults: Record<NotificationEvent, Tone> = {
  done: 'Chime', blocked: 'Knock', error: 'Warning', exit: 'Fade',
};

export function notificationTone(value: unknown): Tone | undefined {
  return typeof value === 'string' && Object.hasOwn(tones, value) ? value as Tone : undefined;
}

export function pluginNotificationKey(pluginId: string, event: string): NotificationKey {
  return `plugin:${encodeURIComponent(pluginId)}:${encodeURIComponent(event)}`;
}

export function notificationChoice(settings: Settings['sounds'], event: NotificationKey): Choice {
  for (const value of [settings.events?.[event], settings.tone]) {
    if (value === 'System' || value === 'Silent') return value;
    const tone = notificationTone(value);
    if (tone) return tone;
  }
  return Object.hasOwn(defaults, event) ? defaults[event as NotificationEvent] : 'Chime';
}

export function notificationAudio(settings: Settings['sounds'], event: NotificationKey) {
  const choice = settings.enabled ? notificationChoice(settings, event) : 'Silent';
  return { tone: notificationTone(choice), silent: choice !== 'System' };
}
