// Two-pan analytical balance beneath an elevated room scan frame splitting electricity use from embodied manufacturing.
const { Cam, fit, proj, unproj, rrect, circ, rings, prism, hull, poly, open, seg, clamp, r2, spring, stepS, mk, solid, put, flatDot, place, facing, ringAt, disposer, register, pointer } = HL;

const BOX = (p, front, cx, cy, hw, hh, r, z0, z1) => prism(
  p, front,
  rrect(cx - hw, cy - hh, cx + hw, cy + hh, r, 3),
  rrect(cx - hw + 1.1, cy - hh + 1.1, cx + hw - 1.1, cy + hh - 1.1, Math.max(0.4, r - 0.8), 3),
  z0, z1
);

const DISC = (p, front, cx, cy, R, z0, z1) => {
  const mv = (rg) => rg.map((q) => ({ u: cx + q.u, v: cy + q.v, nu: q.nu, nv: q.nv }));
  return prism(p, front, mv(circ(R, 40)), mv(circ(Math.max(1, R - 1.1), 40)), z0, z1);
};

function slab(P, corners, dz) {
  const top = corners.map(([s, n, z]) => P(s, n, z + dz));
  const bot = corners.map(([s, n, z]) => P(s, n, z));
  return { sil: poly(hull(top.concat(bot))), crease: open([top[0], top[1], top[2]]) };
}

function mount({ stage, svg, read }, value = 13) {
  const bag = disposer();
  let spanVal = value;
  const C = Cam(45, 0.5, 2.35), Q = Math.SQRT1_2;
  const P = proj(C);
  const Ps = (s, n, z) => P((s + n) * Q, (n - s) * Q, z);
  const front = facing(C);

  fit(C, [
    [-44, -44, -6], [44, 44, -6], [-44, 44, 24], [44, -44, 24],
    [-30, -30, 42], [30, 30, 42]
  ], 200, 174);

  const layerBg = mk("g", {}, svg);
  const layerFrame = mk("g", {}, svg);
  const layerFulcrum = mk("g", {}, svg);
  const layerLeft = mk("g", {}, svg);
  const layerRight = mk("g", {}, svg);
  const layerBeam = mk("g", {}, svg);

  // Plinth & surface guide rings
  const [pOut, pIn] = rings(-42, -42, 42, 42, 6, 1.5);
  put(solid(layerBg), prism(P, front, pOut, pIn, -5, 0));
  mk("path", { d: poly(ringAt(P, rrect(-36, -36, 36, 36, 4, 3), 0.15)), class: "nf lo" }, layerBg);
  mk("path", { d: seg(Ps(0, -18, 0.2), Ps(-34, 0, 0.2)) + seg(Ps(0, -18, 0.2), Ps(34, 0, 0.2)), class: "nf dash" }, layerBg);
  mk("path", { d: poly(ringAt(P, circ(12, 36).map((q) => ({ u: -24.5 + q.u, v: 24.5 + q.v })), 0.2)), class: "nf lo" }, layerBg);
  mk("path", { d: poly(ringAt(P, circ(12, 36).map((q) => ({ u: 24.5 + q.u, v: -24.5 + q.v })), 0.2)), class: "nf lo" }, layerBg);

  // Rear room-photo aperture frame & sliding optical carriage
  put(solid(layerFrame), slab(Ps, [[-28, -22, 6], [28, -22, 6], [28, -18, 6], [-28, -18, 6]], 29));
  mk("path", { d: poly([Ps(-24, -17.8, 10), Ps(24, -17.8, 10), Ps(24, -17.8, 31), Ps(-24, -17.8, 31)]), class: "nf lo" }, layerFrame);
  mk("path", {
    d: poly([Ps(-18, -17.7, 13), Ps(-4, -17.7, 13), Ps(-4, -17.7, 25), Ps(-18, -17.7, 25)])
      + poly([Ps(6, -17.7, 13), Ps(20, -17.7, 13), Ps(20, -17.7, 27), Ps(6, -17.7, 27)]),
    class: "nf dash"
  }, layerFrame);
  const carriage = solid(layerFrame);
  const lensDot = flatDot(layerFrame, C, 2.2, "dot off");

  // Central fulcrum pedestal & pointer needle
  put(solid(layerFulcrum), BOX(P, front, 0, 0, 7.5, 7.5, 2.5, 0, 4.5));
  put(solid(layerFulcrum), slab(Ps, [[-3.8, -2.8, 4.5], [3.8, -2.8, 4.5], [3.8, 2.8, 4.5], [-3.8, 2.8, 4.5]], 18));
  const needle = mk("path", { class: "nf lo" }, layerFulcrum);
  const pivotDot = flatDot(layerFulcrum, C, 2.4, "dot off");
  place(pivotDot, Ps(0, 3.2, 22.5));

  // Left pan (use: circular meter wafers) & Right pan (build: stepped chassis blocks)
  const panLBase = solid(layerLeft), wafer1 = solid(layerLeft), wafer2 = solid(layerLeft), wafer3 = solid(layerLeft);
  const hangerL = mk("path", { class: "nf lo" }, layerLeft);
  const panRBase = solid(layerRight), blk1 = solid(layerRight), blk2 = solid(layerRight), blk3 = solid(layerRight);
  const hangerR = mk("path", { class: "nf lo" }, layerRight);

  // Rocker beam & end caps
  const beam = solid(layerBeam);
  const capL = solid(layerBeam), capR = solid(layerBeam);
  const scanRay = mk("path", { class: "nf dash" }, layerBeam);

  const restTilt = () => -0.0105 * spanVal;
  const tiltSp = spring(restTilt(), { k: 130, c: 20, eps: 0.0005 });
  const scanSp = spring(0, { k: 150, c: 21, eps: 0.02 });
  const liftSp = spring(clamp((spanVal - 7) / 12, 0, 1), { k: 110, c: 19, eps: 0.002 });
  let resting = true, zone = "rest";

  const setClass = (sol, on) => {
    sol.sil.classList.toggle("hi", on);
    sol.cr.classList.toggle("hi", on);
    sol.cr.classList.toggle("lo", !on);
  };

  function draw() {
    const a = tiltSp.x, ca = Math.cos(a), sa = Math.sin(a);
    const zp = 22.5, L = 34.5;
    const sx = clamp(scanSp.x, -21, 21);

    const rot = (s, n, dz) => [s * ca - dz * sa, n, zp + s * sa + dz * ca];
    put(beam, slab(Ps, [rot(-L, -2.3, -1.6), rot(L, -2.3, -1.6), rot(L, 2.3, -1.6), rot(-L, 2.3, -1.6)], 3.2));

    const lTip = rot(-L, 0, 0), rTip = rot(L, 0, 0);
    const lCx = -24.5, lCy = 24.5, rCx = 24.5, rCy = -24.5;
    const lZ = lTip[2] - 11.5, rZ = rTip[2] - 11.5;

    put(panLBase, DISC(P, front, lCx, lCy, 11.2, lZ, lZ + 2.2));
    put(wafer1, DISC(P, front, lCx, lCy, 8.2, lZ + 2.2, lZ + 4.8));
    put(wafer2, DISC(P, front, lCx, lCy, 5.8, lZ + 4.8, lZ + 7.4));
    put(wafer3, DISC(P, front, lCx, lCy, 3.2, lZ + 7.4, lZ + 9.4));
    hangerL.setAttribute("d", seg(Ps(lTip[0], -2, lTip[2]), Ps(-34.6, -1, lZ + 2.2)) + seg(Ps(lTip[0], 2, lTip[2]), Ps(-34.6, 1, lZ + 2.2)));

    put(panRBase, BOX(P, front, rCx, rCy, 10.6, 10.6, 2.2, rZ, rZ + 2.2));
    put(blk1, BOX(P, front, rCx - 1.2, rCy + 1.2, 6.8, 6.8, 1.4, rZ + 2.2, rZ + 5.8));
    put(blk2, BOX(P, front, rCx + 1.8, rCy - 1.8, 4.6, 4.6, 1.1, rZ + 5.8, rZ + 9.8));
    put(blk3, BOX(P, front, rCx + 2.8, rCy - 2.8, 2.6, 4.2, 0.8, rZ + 9.8, rZ + 14.2));
    hangerR.setAttribute("d", seg(Ps(rTip[0], -2, rTip[2]), Ps(34.6, -1, rZ + 2.2)) + seg(Ps(rTip[0], 2, rTip[2]), Ps(34.6, 1, rZ + 2.2)));

    put(capL, slab(Ps, [[lTip[0] - 2.2, -2.5, lTip[2] - 0.8], [lTip[0] + 2.2, -2.5, lTip[2] - 0.8], [lTip[0] + 2.2, 2.5, lTip[2] - 0.8], [lTip[0] - 2.2, 2.5, lTip[2] - 0.8]], 2.2));
    put(capR, slab(Ps, [[rTip[0] - 2.2, -2.5, rTip[2] - 0.8], [rTip[0] + 2.2, -2.5, rTip[2] - 0.8], [rTip[0] + 2.2, 2.5, rTip[2] - 0.8], [rTip[0] - 2.2, 2.5, rTip[2] - 0.8]], 2.2));

    const cz = 18.5 + liftSp.x * 2.5;
    put(carriage, slab(Ps, [[sx - 3.6, -17.6, cz], [sx + 3.6, -17.6, cz], [sx + 3.6, -15.4, cz], [sx - 3.6, -15.4, cz]], 7.5));
    place(lensDot, Ps(sx, -15.2, cz + 3.8));
    needle.setAttribute("d", seg(Ps(0, 3.2, zp), Ps(-Math.sin(a) * 10, 3.2, zp - 9.5)));

    const hiLeft = !resting && zone === "use";
    const hiPoise = !resting && zone === "poise";
    const hiRight = resting || zone === "build";
    [wafer1, wafer2, wafer3].forEach((s) => setClass(s, hiLeft));
    [blk1, blk2, blk3].forEach((s) => setClass(s, hiRight));
    setClass(carriage, hiPoise);
    pivotDot.setAttribute("class", hiPoise ? "dot" : "dot off");
    lensDot.setAttribute("class", resting ? "dot off" : "dot");
    scanRay.setAttribute("d", resting ? "" : seg(Ps(sx, -16, cz), Ps(hiLeft ? -34.6 : hiRight ? 34.6 : 0, 0, hiPoise ? zp : (hiLeft ? lZ + 9 : rZ + 12))));
  }

  const B = register(stage, (dt) => {
    const a = stepS(tiltSp, dt), b = stepS(scanSp, dt), c = stepS(liftSp, dt);
    draw();
    return a || b || c;
  });
  bag.add(B.unregister);

  const label = () => (resting ? "rest" : zone === "use" ? "use · 1.0k/yr" : zone === "build" ? "build · 7.5k" : "poise · 0.45");

  bag.add(pointer(stage, {
    move([px, py]) {
      const [ux, uy] = unproj(C, px, py, 12);
      const s = clamp((ux - uy) * Q, -38, 38);
      const n = s / 38;
      resting = false;
      scanSp.t = s * 0.54;
      zone = n < -0.22 ? "use" : n > 0.22 ? "build" : "poise";
      tiltSp.t = zone === "poise" ? 0 : clamp(-n * (0.0125 * spanVal), -0.22, 0.21);
      liftSp.t = 0.7 + clamp((spanVal - 7) / 12, 0, 1) * 0.3;
      read.textContent = label();
      B.wake();
    },
    leave() {
      resting = true;
      zone = "rest";
      scanSp.t = 0;
      tiltSp.t = restTilt();
      liftSp.t = clamp((spanVal - 7) / 12, 0, 1);
      read.textContent = label();
      B.wake();
    }
  }));
  bag.add(() => svg.replaceChildren());

  read.textContent = "rest";
  draw();

  return {
    set(v) {
      spanVal = v;
      if (resting) tiltSp.t = restTilt();
      liftSp.t = clamp((spanVal - 7) / 12, 0, 1);
      B.wake();
    },
    destroy: bag.dispose
  };
}

hairline({
  name: "split-beam",
  means: "Room frame split into annual use and embodied build ledgers",
  rules: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  range: [7, 13, 19],
  tour: [[108, 178], [200, 162], [292, 178], null],
  mount
});
