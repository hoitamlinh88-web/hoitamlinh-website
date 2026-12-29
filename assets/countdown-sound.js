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
  // An explosion is only noise, no tone at all: a hard crack, then a body that gets darker, then a long uneven rumble.
  const makeBoom = () => {
    const body = between(700, 1300), hold = between(7, 11), rumble = between(2.2, 3.2);
    return sound(3, 1, data => {
      let a = 0, b = 0, deep = 0, deeper = 0, sway = 0, target = 0;
      for (let i = 0; i < data.length; i += 1) {
        const t = i / rate, noise = Math.random() * 2 - 1;
        const limit = 9000 * Math.exp(-t * 55) + body * Math.exp(-t * 3.2) + 110, k = 1 - Math.exp(-2 * Math.PI * limit / rate);
        a += k * (noise - a); b += k * (a - b);
        deep += 0.013 * (noise - deep); deeper += 0.013 * (deep - deeper);
        if (i % 900 === 0) target = between(0.35, 1.25);   // the rumble comes in uneven waves
        sway += 0.0012 * (target - sway);
        const crack = noise * Math.exp(-t * 130) * 0.9;
        const main = b * (3.2 * Math.exp(-t * 24) + 3 * Math.exp(-t * hold));
        const low = deeper * 13 * (Math.exp(-t * 4) + 0.3 * sway * Math.exp(-t * rumble));
        data[i] = Math.tanh((crack + main + low) * 1.5) * Math.min(1, t / 0.0012) * Math.min(1, (3 - t) / 0.3);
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
  const booms = Array.from({ length: 8 }, makeBoom), crackles = Array.from({ length: 3 }, makeCrackle);

  // everything -> echo between the buildings -> limiter -> master
  const master = context.createGain(), limiter = context.createDynamicsCompressor(), dry = context.createGain(), echo = context.createConvolver(), wet = context.createGain();
  limiter.threshold.value = -7; limiter.ratio.value = 12; limiter.knee.value = 6; limiter.attack.value = 0.003; limiter.release.value = 0.12;
  echo.buffer = sound(2.8, 2, data => {
    let low = 0;
    for (let i = 0; i < data.length; i += 1) {
      const t = i / rate;
      low += 0.16 * (Math.random() * 2 - 1 - low);
      data[i] = t < 0.03 ? 0 : low * Math.exp(-t * 2.1);
    }
    for (let n = 0; n < 9; n += 1) {
      const start = Math.floor(between(0.09, 1.1) * rate), power = 1.6 * Math.exp(-start / rate * 2.4);
      for (let i = 0; i < rate * 0.012; i += 1) data[start + i] += (Math.random() * 2 - 1) * power * Math.exp(-i / rate * 260);
    }
  });
  wet.gain.value = 0.3; dry.connect(limiter); dry.connect(echo); echo.connect(wet); wet.connect(limiter);
  limiter.connect(master); master.gain.value = 0.85; master.connect(context.destination);

  function play(buffer, when, volume, x, speed = 1) {
    const source = context.createBufferSource(), gain = context.createGain(), pan = context.createStereoPanner();
    source.buffer = buffer; source.playbackRate.value = speed; gain.gain.value = volume; pan.pan.value = (x - 0.5) * 1.3;
    source.connect(gain); gain.connect(pan); pan.connect(dry); source.start(Math.max(context.currentTime, when));
  }
  return {
    // One firework: leaves the ground in `delay` seconds and opens `rise` seconds later. x: 0 is left, 1 is right.
    shell({ delay = 0, rise = 1.1, x = 0.5, size = 1, willow = false, near = Math.random() < 0.45 }) {
      const start = context.currentTime + delay, open = start + rise;
      play(pick(booms), start, 0.1, x, 1.35);   // the dull thud of the mortar
      // Some burst close by and some far away, so that single shots stay clear in the thick of it.
      play(pick(booms), open, near ? Math.min(1, 0.7 * size) : between(0.12, 0.28), x, (near ? between(0.85, 1.15) : between(0.6, 0.8)) / Math.sqrt(size));
      if (willow || Math.random() < 0.3) play(pick(crackles), open + (willow ? 0.7 : 0.4), 0.3, x, between(0.85, 1.1));
    },
    fadeOut(seconds) {
      const now = context.currentTime;
      master.gain.setValueAtTime(master.gain.value, now); master.gain.linearRampToValueAtTime(0, now + seconds);
    }
  };
}
