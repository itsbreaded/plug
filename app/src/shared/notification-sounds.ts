export const tones = {
  Chime: [659, 988],
  Droplet: [1047, 784, 523],
  Pulse: [440, 440],
} as const;

export type Tone = keyof typeof tones;

export function notificationTone(value: unknown): Tone | undefined {
  return typeof value === 'string' && Object.hasOwn(tones, value) ? value as Tone : undefined;
}

export function notificationAudio(settings: { enabled: boolean; tone?: string }) {
  const tone = settings.enabled ? notificationTone(settings.tone) : undefined;
  return { tone, silent: !settings.enabled || !!tone };
}
