import { tones, type Tone } from '../../../shared/notification-sounds';

interface Playback {
  audio: AudioContext;
  until: number;
}
type Source = 'alert' | 'preview';
const active: Partial<Record<Source, Playback>> = {};

// Schedule adjacent alerts on the audio clock. Renderer timers can be throttled
// while minimized. Only a Settings preview can replace a previous preview.
export async function playTone(name: Tone, source: Source): Promise<void> {
  if (source === 'preview' && active.preview) {
    void active.preview.audio.close();
    delete active.preview;
  }
  const playback = active[source] ??= { audio: new AudioContext(), until: 0 };
  const { audio } = playback;
  const finish = () => {
    if (active[source] !== playback) return;
    delete active[source];
    void audio.close();
  };
  try {
    const { notes, interval, decay } = tones[name];
    const start = Math.max(audio.currentTime, playback.until) + 0.01;
    notes.forEach((frequency, index) => {
      const at = start + index * interval;
      const end = at + decay;
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(name === 'Fade' ? 0.07 : 0.12, at + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      oscillator.connect(gain).connect(audio.destination);
      if (index === notes.length - 1) {
        playback.until = end;
        oscillator.onended = () => {
          if (playback.until === end) finish();
        };
      }
      oscillator.start(at);
      oscillator.stop(end);
    });
    await audio.resume();
  } catch (error) {
    finish();
    throw error;
  }
}
