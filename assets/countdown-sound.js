// The sound of the midnight fireworks of countdown-2027.html. Every sound is made here, there are no recordings.
// `context` is an AudioContext (or an OfflineAudioContext, to check the sound without speakers).
export function fireworksSound(context) {
  const rate = context.sampleRate, between = (low, high) => low + Math.random() * (high - low);
  const pick = list => list[Math.floor(Math.random() * list.length)];

  function sound(seconds, channels, fill) {
    const buffer = context.createBuffer(channels, Math.ceil(seconds * rate), rate);
    for (let c = 0; c < channels; c += 1) fill(buffer.getChannelData(c));
    return buffer;
  }
  function normalize(data) {
    let peak = 0;
    for (const value of data) peak = Math.max(peak, Math.abs(value));
    if (peak) for (let i = 0; i < data.length; i += 1) data[i] /= peak;
  }
  // Noise through a low-pass filter whose limit falls: a sharp crack that turns into a rumble.
  const makeBoom = () => {
    const top = between(2200, 4200), deep = between(62, 88), length = between(0.32, 0.5);
    return sound(2.2, 1, data => {
      let a = 0, b = 0, phase = 0;
      for (let i = 0; i < data.length; i += 1) {
        const t = i / rate, limit = 130 + top * Math.exp(-t * 16), k = 1 - Math.exp(-2 * Math.PI * limit / rate);
        a += k * (Math.random() * 2 - 1 - a); b += k * (a - b);
        phase += 2 * Math.PI * (34 + deep * Math.exp(-t * 9)) / rate;
        const attack = Math.min(1, t / 0.003);
        data[i] = attack * (b * (1.5 * Math.exp(-t * 11) + 2.6 * Math.exp(-t / length)) + Math.sin(phase) * 0.75 * Math.exp(-t * 6.5));
      }
      normalize(data);
    });
  };
  // Many tiny pops, thinning out.
  const makeCrackle = () => sound(2, 1, data => {
    for (let n = 0; n < 150; n += 1) {
      const start = Math.floor((0.05 + 1.75 * Math.random() ** 1.3) * rate), power = between(0.15, 1) * (1 - start / data.length * 0.6), fade = between(500, 1500);
      for (let i = 0; i < rate * 0.012 && start + i < data.length; i += 1) data[start + i] += (Math.random() * 2 - 1) * power * Math.exp(-i / rate * fade);
    }
    normalize(data);
  });
  const makeWhistle = () => {
    const low = between(650, 900), high = between(1900, 2700);
    return sound(1.1, 1, data => {
      let phase = 0;
      for (let i = 0; i < data.length; i += 1) {
        const at = i / data.length;
        phase += 2 * Math.PI * (low + (high - low) * at ** 0.6 + 28 * Math.sin(at * 70)) / rate;
        data[i] = (Math.sin(phase) * 0.8 + (Math.random() * 2 - 1) * 0.2) * Math.sin(Math.PI * at) ** 0.8;
      }
    });
  };
  const booms = Array.from({ length: 6 }, makeBoom), crackles = Array.from({ length: 3 }, makeCrackle), whistles = Array.from({ length: 3 }, makeWhistle);

  // booms and whistles -> echo between the buildings -> limiter -> master
  const master = context.createGain(), limiter = context.createDynamicsCompressor(), dry = context.createGain(), echo = context.createConvolver(), wet = context.createGain();
  limiter.threshold.value = -12; limiter.ratio.value = 12; limiter.knee.value = 8; limiter.attack.value = 0.002; limiter.release.value = 0.22;
  echo.buffer = sound(2.8, 2, data => {
    let low = 0;
    for (let i = 0; i < data.length; i += 1) {
      const t = i / rate;
      low += 0.16 * (Math.random() * 2 - 1 - low);
      data[i] = t < 0.03 ? 0 : low * Math.exp(-t * 2.1);
    }
  });
  wet.gain.value = 0.55; dry.connect(limiter); dry.connect(echo); echo.connect(wet); wet.connect(limiter);
  limiter.connect(master); master.gain.value = 0.85; master.connect(context.destination);

  function play(buffer, when, volume, x, speed = 1) {
    const source = context.createBufferSource(), gain = context.createGain(), pan = context.createStereoPanner();
    source.buffer = buffer; source.playbackRate.value = speed; gain.gain.value = volume; pan.pan.value = (x - 0.5) * 1.3;
    source.connect(gain); gain.connect(pan); pan.connect(dry); source.start(Math.max(context.currentTime, when));
  }
  return {
    // One firework: leaves the ground in `delay` seconds and opens `rise` seconds later. x: 0 is left, 1 is right.
    shell({ delay = 0, rise = 1.1, x = 0.5, size = 1, willow = false }) {
      const start = context.currentTime + delay, open = start + rise;
      play(pick(booms), start, 0.12, x, 1.9);
      if (Math.random() < 0.35) play(pick(whistles), start + 0.05, 0.07, x, 1.05 / rise);
      play(pick(booms), open, Math.min(1, 0.62 * size), x, between(0.85, 1.2) / Math.sqrt(size));
      if (willow || Math.random() < 0.3) play(pick(crackles), open + (willow ? 0.9 : 0.5), 0.2, x, between(0.85, 1.1));
    },
    fadeOut(seconds) {
      const now = context.currentTime;
      master.gain.setValueAtTime(master.gain.value, now); master.gain.linearRampToValueAtTime(0, now + seconds);
    }
  };
}
