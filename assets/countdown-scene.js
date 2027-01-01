// Background of countdown-2027.html: a city by the water on New Year's Eve, with fireworks over it.
// While counting only a small one now and then at the side; the whole sky once `celebrate()` is called.
// Everything is drawn here, so the page needs no pictures.
// With `overPicture` the page brings its own background: only the gold dust is drawn, and fireworks from midnight on.
export function startScene(canvas, { overPicture = false } = {}) {
  const ctx = canvas.getContext('2d', { alpha: overPicture });
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const PALETTES = overPicture ? [['#ffc653', '#fff0c0'], ['#ffab2e', '#ffe2a0'], ['#ffe08a', '#ffffff'], ['#ff9eb5', '#fff0f3']] : [
    ['#ffc653', '#fff0c0'], ['#ffab2e', '#ffe2a0'], ['#ff4d6d', '#ffd0c8'],
    ['#3fa9ff', '#dcf1ff'], ['#b06bff', '#f0deff'], ['#2fe0c0', '#dcfff6']
  ];
  const TAU = Math.PI * 2, HORIZON = 0.85;
  const between = (low, high) => low + Math.random() * (high - low);
  const pick = list => list[Math.floor(Math.random() * list.length)];
  const streaks = new Map(PALETTES.map(([color, core]) => [color, layer(96, 16, c => {
    const tail = c.createLinearGradient(0, 0, 88, 0);
    tail.addColorStop(0, `${color}00`); tail.addColorStop(0.55, `${color}88`); tail.addColorStop(1, color);
    c.fillStyle = tail;
    c.beginPath(); c.moveTo(0, 8); c.lineTo(86, 5.4); c.arc(87, 8, 2.6, -Math.PI / 2, Math.PI / 2); c.closePath(); c.fill();
    const head = c.createRadialGradient(87, 8, 0, 87, 8, 8);
    head.addColorStop(0, '#ffffff'); head.addColorStop(0.28, core); head.addColorStop(0.45, `${color}77`); head.addColorStop(1, `${color}00`);
    c.fillStyle = head; c.fillRect(78, 0, 18, 16);
  })]));
  const speckle = layer(32, 32, c => {
    const spot = c.createRadialGradient(16, 16, 0, 16, 16, 16);
    spot.addColorStop(0, 'rgba(255,214,140,1)'); spot.addColorStop(0.35, 'rgba(255,196,110,.35)'); spot.addColorStop(1, 'rgba(255,196,110,0)');
    c.fillStyle = spot; c.fillRect(0, 0, 32, 32);
  });
  let W = 0, H = 0, unit = 1, ground = 0;
  let sky, city, mirror, dust = [], shells = [], nextAt = null, party = false;

  // Always the same skyline, whatever the window size.
  function seeded(seed) { return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }
  function layer(width, height, draw) {
    const surface = document.createElement('canvas');
    surface.width = Math.max(1, Math.round(width)); surface.height = Math.max(1, Math.round(height));
    draw(surface.getContext('2d'));
    return surface;
  }

  function paintSky(c) {
    const air = c.createLinearGradient(0, 0, 0, ground);
    [[0, '#050b26'], [0.3, '#0c1c56'], [0.58, '#2b2f8a'], [0.78, '#6a3f97'], [0.92, '#c2607f'], [1, '#f0a06a']].forEach(([at, color]) => air.addColorStop(at, color));
    c.fillStyle = air; c.fillRect(0, 0, W, ground);
    const random = seeded(77);
    for (let i = 0; i < 260; i += 1) {
      const high = random() ** 1.6;
      c.globalAlpha = (0.15 + random() * 0.75) * (1 - high * 0.85);
      c.fillStyle = random() > 0.8 ? '#ffe3b0' : '#dfe9ff';
      c.beginPath(); c.arc(random() * W, high * ground * 0.85, (0.35 + random() * 0.9) * unit, 0, TAU); c.fill();
    }
    c.globalAlpha = 1;
    c.save(); c.translate(W / 2, ground); c.scale(1, 0.3);
    const glow = c.createRadialGradient(0, 0, 0, 0, 0, W * 0.6);
    glow.addColorStop(0, 'rgba(255,196,120,.6)'); glow.addColorStop(1, 'rgba(255,176,110,0)');
    c.fillStyle = glow; c.fillRect(-W / 2, -W, W, W); c.restore();
  }

  function paintCity(c) {
    const rows = [
      { seed: 5, color: ['#46407f', '#8a5488'], low: 0.05, high: 0.15, wide: 34, lights: 0.1, light: 'rgba(255,222,170,.7)' },
      { seed: 21, color: ['#10143a', '#251d4e'], low: 0.035, high: 0.2, wide: 46, lights: 0.42, light: '#ffdc94' }
    ];
    rows.forEach(row => {
      const random = seeded(row.seed);
      for (let x = -10 * unit; x < W;) {
        const width = row.wide * unit * (0.55 + random() * 0.8);
        // Taller towards the sides, low in the middle, where the clock is.
        const side = Math.abs((x + width / 2) / W - 0.5) * 2;
        const height = H * (row.low + (row.high - row.low) * random() * (0.3 + 0.7 * side));
        const top = ground - height, kind = random();
        const fill = c.createLinearGradient(0, top, 0, ground);
        fill.addColorStop(0, row.color[0]); fill.addColorStop(1, row.color[1]);
        c.fillStyle = fill; c.fillRect(x, top, width + 1, height);
        if (kind > 0.72) {
          c.fillRect(x + width * 0.2, top - 8 * unit, width * 0.6, 8 * unit);
          c.fillRect(x + width * 0.49, top - 30 * unit, Math.max(1, 1.6 * unit), 24 * unit);
          if (row.lights > 0.2) { c.fillStyle = '#ff6b5e'; c.beginPath(); c.arc(x + width * 0.5, top - 31 * unit, 1.7 * unit, 0, TAU); c.fill(); }
        } else if (kind > 0.55) {
          c.beginPath(); c.moveTo(x, top + 1); c.lineTo(x + width, top - width * 0.35); c.lineTo(x + width, top + 1); c.fill();
        }
        const stepX = 6.2 * unit, stepY = 8.4 * unit;
        c.fillStyle = row.light;
        for (let wy = top + 7 * unit; wy < ground - 6 * unit; wy += stepY) for (let wx = x + 5 * unit; wx < x + width - 6 * unit; wx += stepX) {
          if (random() > row.lights) continue;
          c.globalAlpha = 0.25 + random() * 0.7;
          c.fillRect(wx, wy, 2.6 * unit, 3.8 * unit);
        }
        c.globalAlpha = 1;
        x += width + (random() > 0.7 ? 7 * unit : 0);
      }
    });
    const shore = c.createLinearGradient(0, ground - 5 * unit, 0, ground);
    shore.addColorStop(0, 'rgba(255,196,120,0)'); shore.addColorStop(1, 'rgba(255,206,140,.75)');
    c.fillStyle = shore; c.fillRect(0, ground - 5 * unit, W, 5 * unit);
  }

  function resize() {
    // Enough for a big TV and still smooth on an old laptop.
    const ratio = Math.min(devicePixelRatio || 1, 1600 / innerWidth);
    W = canvas.width = Math.max(1, Math.round(innerWidth * ratio)); H = canvas.height = Math.max(1, Math.round(innerHeight * ratio));
    unit = Math.max(0.55 * ratio, H / 900); ground = overPicture ? H : Math.round(H * HORIZON);
    if (!overPicture) {
      sky = layer(W, ground, paintSky);
      city = layer(W, ground, paintCity);
      mirror = layer(W / 3, (H - ground), () => {});
    }
    dust = Array.from({ length: 46 }, () => ({ x: Math.random(), y: Math.random(), r: between(1, 4.5), speed: between(0.006, 0.02), sway: between(0, TAU), glow: between(0.12, 0.5) }));
    shells = [];
  }

  /* ---------- Fireworks ---------- */
  function launch(now, side) {
    const x = party ? between(0.06, 0.94) : side ? between(0.72, 0.95) : between(0.05, 0.28);
    const y = between(0.1, party ? 0.48 : 0.4), size = party ? between(0.85, 1.45) : between(0.45, 0.65);
    const willow = Math.random() < 0.38, [color, core] = willow ? PALETTES[Math.floor(Math.random() * 2)] : pick(PALETTES);
    const count = Math.round((willow ? 120 : 170) * Math.min(1.2, size));
    const sparks = Array.from({ length: count }, () => {
      // Directions spread over a ball, seen from the front, so the burst looks round and deep.
      const angle = Math.random() * TAU, z = between(-1, 1), flat = Math.sqrt(1 - z * z), speed = between(0.86, 1.06);
      return [Math.cos(angle) * flat * speed, Math.sin(angle) * flat * speed];
    });
    shells.push({ x: x * W, y: y * H, born: now, rise: between(1, 1.35), willow, color, core, sparks,
      power: (willow ? 330 : 390) * size * unit, drag: willow ? 1.5 : 1.75, fall: (willow ? 62 : 44) * unit, life: willow ? 3.5 : 2.5, lean: between(-28, 28) * unit });
  }
  function drawShell(shell, now) {
    const age = now - shell.born;
    if (age < shell.rise) {   // a thin gold streak climbing from the city
      const at = Math.max(0, age / shell.rise), ease = t => 1 - (1 - t) ** 2.2;
      const spot = t => [shell.x + shell.lean * (1 - t), ground + (shell.y - ground) * ease(t)];
      const [x, y] = spot(at), [tx, ty] = spot(Math.max(0, at - 0.13));
      const tail = ctx.createLinearGradient(tx, ty, x, y);
      tail.addColorStop(0, 'rgba(255,200,120,0)'); tail.addColorStop(1, 'rgba(255,232,190,.85)');
      ctx.globalAlpha = 1 - at * 0.5; ctx.strokeStyle = tail; ctx.lineWidth = 1.8 * unit;
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(x, y); ctx.stroke();
      return true;
    }
    const t = age - shell.rise, left = 1 - t / shell.life;
    if (left <= 0) return false;
    const reach = time => (1 - Math.exp(-shell.drag * time)) / shell.drag;
    const drop = time => shell.fall * (time - reach(time)) / shell.drag * 2;
    const bright = Math.min(1, left * 1.5);
    const light = ctx.createRadialGradient(shell.x, shell.y, 0, shell.x, shell.y, shell.power * 1.5);
    light.addColorStop(0, shell.color); light.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = (0.55 * Math.exp(-t * 1.7) + 0.1 * left) * (overPicture ? 0.4 : 1); ctx.fillStyle = light;
    ctx.fillRect(shell.x - shell.power * 1.5, shell.y - shell.power * 1.5, shell.power * 3, Math.min(shell.power * 3, ground - shell.y + shell.power * 1.5));
    // Each spark is one small picture (a fading tail with a bright head) turned along its path:
    // far lighter for the computer than drawing hundreds of lines.
    const before = Math.max(0, t - (shell.willow ? 0.6 : 0.3));
    const a = reach(before) * shell.power, b = reach(t) * shell.power, da = drop(before), db = drop(t);
    const thick = (shell.willow ? 7 : 8) * unit * (0.55 + 0.45 * left), streak = streaks.get(shell.color);
    ctx.globalAlpha = bright;
    for (const [dx, dy] of shell.sparks) {
      if (left < 0.45 && Math.random() < 0.35) continue;   // crackle at the end
      const x = shell.x + dx * b, y = shell.y + dy * b + db, vx = dx * (b - a), vy = dy * (b - a) + db - da;
      const length = Math.hypot(vx, vy) || 0.01, cos = vx / length, sin = vy / length;
      ctx.setTransform(cos, sin, -sin, cos, x, y);
      ctx.drawImage(streak, -length - thick * 0.5, -thick / 2, length + thick, thick);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return true;
  }

  function drawWater(now) {
    const depth = H - ground, m = mirror.getContext('2d'), mw = mirror.width, mh = mirror.height;
    m.save(); m.translate(0, mh); m.scale(1, -1);
    m.drawImage(canvas, 0, ground - depth * 4, W, depth * 4, 0, 0, mw, mh);
    m.restore();
    ctx.fillStyle = '#060a1c'; ctx.fillRect(0, ground, W, depth);
    const step = Math.max(2, Math.round(4 * unit));
    ctx.globalAlpha = 0.8;
    for (let y = 0; y < depth; y += step) {
      const near = y / depth;
      const shift = (Math.sin(y / (5 * unit) - now * 1.5) + Math.sin(y / (13 * unit) + now * 0.9)) * (0.8 + near * 5) * unit;
      ctx.drawImage(mirror, 0, y, mw, Math.min(step, mh - y), shift - 8 * unit, ground + y, W + 16 * unit, step);
    }
    ctx.globalAlpha = 1;
    const deep = ctx.createLinearGradient(0, ground, 0, H);
    deep.addColorStop(0, 'rgba(5,8,24,.05)'); deep.addColorStop(1, 'rgba(4,6,24,.72)');
    ctx.fillStyle = deep; ctx.fillRect(0, ground, W, depth);
  }
  function drawDust(now) {
    ctx.globalCompositeOperation = 'lighter';
    dust.forEach(speck => {
      const y = ((speck.y - now * speck.speed) % 1 + 1) % 1, x = speck.x * W + Math.sin(now * 0.4 + speck.sway) * 16 * unit, r = speck.r * 2.4 * unit;
      ctx.globalAlpha = speck.glow * (0.55 + 0.45 * Math.sin(now * 1.3 + speck.sway));
      ctx.drawImage(speckle, x - r, y * H - r, r * 2, r * 2);
    });
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }

  let side = false;
  function frame(ms) {
    const now = ms / 1000;
    nextAt ??= now + 4;
    if (now > nextAt && (party || !overPicture) && shells.length < (party ? 13 : 1)) {
      side = !side;
      launch(now, side);
      if (party && Math.random() < 0.35) launch(now + 0.25, side);
      nextAt = now + (party ? between(0.18, 0.5) : between(12, 20));
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    if (overPicture) ctx.clearRect(0, 0, W, H); else ctx.drawImage(sky, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    shells = shells.filter(shell => drawShell(shell, now));
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    if (!overPicture) { ctx.drawImage(city, 0, 0); drawWater(now); }
    drawDust(now);
    if (!calm) requestAnimationFrame(frame);
  }
  resize();
  addEventListener('resize', () => { resize(); if (calm) still(); });
  // Without motion: one picture with a few open fireworks.
  function still() { if (!overPicture) [0, 1, 0].forEach((at, n) => { launch(-2.1 - n * 0.2, at); }); nextAt = Infinity; frame(0); }
  if (calm) still(); else requestAnimationFrame(frame);
  return { celebrate() {
    if (party) return;
    party = true; nextAt = 0;
    if (!calm) for (let n = 0; n < 6; n += 1) launch(performance.now() / 1000 + n * 0.12, n % 2);   // midnight opens with a volley
  } };
}
