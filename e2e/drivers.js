// Fast-forward drivers injected into the page by e2e/smoke.mjs.
// They call the real GameSession.update with fixed 1/60 steps (no fake state changes).
  window.__wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  window.__autopilot = (session, maxSeconds, stopDist) => {
    const v = session.vehicle, path = session.path;
    const tmp = { x: 0, y: 0, z: 0, heading: 0, s: 0, tx: 0, tz: 0, rx: 0, rz: 0 };
    const fo = { x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade: 0, surface: 'packed_snow', s: 0, tx: 0, tz: 0, rx: 0, rz: 0 };
    const startS = session.s;
    let off = 0, maxLat = 0;
    for (let i = 0; i < 260 && session.state === 'countdown'; i++) session.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
    for (let i = 0; i < 60 * maxSeconds; i++) {
      if (session.state !== 'running') break;
      if (stopDist && session.s - startS >= stopDist) break;
      const yaw = Math.atan2(-v.forward.x, -v.forward.z);
      const sp = Math.max(0, v.speed);
      path.frameAt(Math.min(path.length - 5, session.s + 6 + sp * 0.55), tmp);
      let kmax = 0;
      for (let d = 4; d < 14 + sp * 2.2; d += 6) { path.frameAt(Math.min(path.length - 5, session.s + d), fo); kmax = Math.max(kmax, Math.abs(fo.curvature)); }
      const vt = Math.min(46, Math.sqrt(4.2 / Math.max(kmax, 0.0006)));
      const delta = window.__wrap(tmp.heading - yaw) + Math.atan(1.6 * session.lateral / (sp + 3));
      session.update(1 / 60, { throttle: sp < vt - 0.5 ? 1 : 0, brake: sp > vt + 1 ? Math.min(1, (sp - vt) / 5) : 0, steer: Math.max(-1, Math.min(1, delta / 0.24)), handbrake: 0 });
      maxLat = Math.max(maxLat, Math.abs(session.lateral));
      if (!v.onRoad) off++;
    }
    return { state: session.state, reason: session.finishReason, timer: +session.timer.toFixed(2), s: +session.s.toFixed(1), kmh: +v.speedKmh.toFixed(1), splits: session.splits.length, off, maxLat: +maxLat.toFixed(2) };
  };
  window.__driftRun = (session) => {
    const s = session, v = s.vehicle;
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    for (let i = 0; i < 260 && s.state === 'countdown'; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
    // Handbrake-initiated left donuts, a short acceleration to regain speed, then repeat.
    let t = 0, peakSlip = 0, phase = 'accel', tAcc = 0, tDrift = 0;
    while (s.state === 'running' && t < 30) {
      let th = 1, st = 0, hb = 0;
      if (phase === 'accel') {
        tAcc += 1 / 60;
        if (v.speedKmh > 45 || tAcc > 7) { phase = 'init'; tDrift = 0; }
      } else if (phase === 'init') {
        tDrift += 1 / 60;
        th = 0.6; st = 0.8; hb = tDrift < 0.3 ? 1 : 0;
        if (tDrift > 0.35) phase = 'hold';
      } else {
        tDrift += 1 / 60;
        const d = v.driftAngle;
        st = clamp(0.55 - 0.8 * d - 0.18 * v.yawRate, -0.65, 0.8);
        th = d > 0.15 ? 0.7 : 1;
        if (v.speedKmh < 24 || tDrift > 5.5) { phase = 'accel'; tAcc = 0; }
      }
      s.update(1 / 60, { throttle: th, brake: 0, steer: st, handbrake: hb });
      peakSlip = Math.max(peakSlip, Math.abs(v.driftAngle) * 57.3);
      t += 1 / 60;
    }
    // Let the 90-second clock run out.
    for (let i = 0; i < 60 * 70 && s.state === 'running'; i++) s.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0 });
    return { state: s.state, reason: s.finishReason, score: Math.round(s.score), driftCount: s.driftCount, peakSlip: +peakSlip.toFixed(1), timer: +s.timer.toFixed(1) };
  };
