import { tones, type Tone } from '../../../shared/notification-sounds';

let active: AudioContext | undefined;

// Use the same short envelope for previews and delivered alerts. Retire the
// preceding context so repeated previews cannot stack up or leave audio open.
export async function playTone(name: Tone): Promise<void> {
  if (active) void active.close();
  const audio = new AudioContext();
  active = audio;
  const finish = () => {
    if (active !== audio) return;
    active = undefined;
    void audio.close();
  };
  try {
    const { notes, interval, decay } = tones[name];
    const start = audio.currentTime + 0.01;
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
      if (index === notes.length - 1) oscillator.onended = finish;
      oscillator.start(at);
      oscillator.stop(end);
    });
    await audio.resume();
  } catch (error) {
    finish();
    throw error;
  }
}
