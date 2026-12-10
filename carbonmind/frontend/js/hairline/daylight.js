// Cut-away corner lab pairing pivoting window louvers with ceiling LED troffers over two benches.
const { Cam, fit, proj, unproj, rrect, rings, prism, hull, poly, open, seg, clamp, lerp, spring, stepS, mk, solid, put, flatDot, place, facing, ringAt, disposer, register, pointer } = HL;

const BOX = (p, front, x0, y0, x1, y1, r, z0, z1) => prism(
  p, front,
  rrect(x0, y0, x1, y1, r, 3),
  rrect(x0 + 1.1, y0 + 1.1, x1 - 1.1, y1 - 1.1, Math.max(0.3, r - 0.8), 3),
  z0, z1
);

function bladePath(P, cx, cy, hw, tk, ang, z0, z1) {
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const pt = (lx, ly, z) => P(cx + lx * ca - ly * sa, cy + lx * sa + ly * ca, z);
  const top = [pt(-tk, -hw, z1), pt(tk, -hw, z1), pt(tk, hw, z1), pt(-tk, hw, z1)];
  const bot = [pt(-tk, -hw, z0), pt(tk, -hw, z0), pt(tk, hw, z0), pt(-tk, hw, z0)];
  return { sil: poly(hull(top.concat(bot))), crease: open([top[0], top[1], top[2], top[3]]) };
}

function mount({ stage, svg, read }, value = 15) {
  const bag = disposer();
  let modeVal = value;
  const C = Cam(45, 0.5, 2.02);
  fit(C, [[0, 0, -5], [94, 0, -5], [0, 84, -5], [94, 84, -5], [0, 0, 56], [94, 84, 56]], 200, 174);
  const P = proj(C), front = facing(C);

  const layerFloor = mk("g", {}, svg);
  const layerWall = mk("g", {}, svg);
  const layerBenches = mk("g", {}, svg);
  const layerCeiling = mk("g", {}, svg);

  // Room floor slab & perimeter crease
  const [fOut, fIn] = rings(0, 0, 92, 82, 5, 1.5);
  put(solid(layerFloor), prism(P, front, fOut, fIn, -4, 0));
  mk("path", { d: poly(ringAt(P, rrect(6, 6, 86, 76, 3, 3), 0.15)), class: "nf lo" }, layerFloor);
  const floorRays = mk("path", { class: "nf dash" }, layerFloor);

  // Window wall frame (back-left along x = 0..4) + pivoting louver blades
  put(solid(layerWall), BOX(P, front, 0, 8, 4.2, 74, 1.1, 0, 10));
  put(solid(layerWall), BOX(P, front, 0, 8, 4.2, 13.5, 1.0, 10, 40));
  put(solid(layerWall), BOX(P, front, 0, 68.5, 4.2, 74, 1.0, 10, 40));
  const louvers = [22.5, 41, 59.5].map((cy) => ({ cy, sol: solid(layerWall), sp: spring(0.14, { k: 130, c: 20, eps: 0.004 }) }));
  const lintel = solid(layerWall);
  put(lintel, BOX(P, front, -0.4, 7.6, 5.2, 74.4, 1.4, 40, 45.5));
  const winDot = flatDot(layerWall, C, 2.0, "dot off");
  place(winDot, P(5.2, 41, 42.8));

  // Two lab benches with monitors & desk daylight guide strip
  [[20, 18, 44, 64], [56, 18, 80, 64]].forEach(([x0, y0, x1, y1]) => {
    put(solid(layerBenches), BOX(P, front, x0, y0, x1, y1, 2.2, 0, 13));
    put(solid(layerBenches), BOX(P, front, x0 + 3, y0 + 10, x0 + 11, y1 - 10, 1.2, 13, 21.5));
    mk("path", { d: seg(P(x0 + 12.5, y0 + 6, 13.2), P(x0 + 12.5, y1 - 6, 13.2)), class: "nf lo" }, layerBenches);
  });
  const deskRays = mk("path", { class: "nf dash" }, layerBenches);

  // 4 suspended ceiling troffers in strict ascending (x + y) back-to-front painter's order
  const trofCoords = [[32, 24, true], [32, 56, true], [66, 24, false], [66, 56, false]];
  const troffers = trofCoords.map(([cx, cy, winSide]) => {
    const grp = mk("g", {}, layerCeiling);
    const rods = mk("path", { class: "nf lo" }, grp);
    const sol = solid(grp);
    const led = flatDot(grp, C, 2.0, "dot");
    return { cx, cy, winSide, rods, sol, led, zSp: spring(38.5, { k: 120, c: 19, eps: 0.02 }) };
  });

  let hoverZone = "rest", activeTrof = -1;

  const setHi = (sol, on) => {
    sol.sil.classList.toggle("hi", on);
    sol.cr.classList.toggle("hi", on);
    sol.cr.classList.toggle("lo", !on);
  };

  function targets(px, py, isRest) {
    const standby = modeVal >= 22;
    const bias = clamp((modeVal - 8) / 15, 0, 1);
    let act = -1, zone = "rest";
    if (!isRest) {
      const [ux, uy] = unproj(C, px, py, 12);
      zone = ux < 36 ? "daylight" : standby ? "standby" : "led";
      let best = 1e9;
      troffers.forEach((t, i) => {
        const d = Math.hypot(ux - t.cx, uy - t.cy);
        if (d < best) { best = d; act = i; }
      });
    }
    hoverZone = zone;
    activeTrof = act;

    louvers.forEach((lv, k) => {
      if (isRest) lv.sp.t = standby ? 1.18 : lerp(0.10, 0.24, bias);
      else if (zone === "daylight") lv.sp.t = 1.32 - k * 0.04;
      else lv.sp.t = standby ? 1.18 : 0.22;
    });

    troffers.forEach((t, i) => {
      const parked = t.winSide && (standby || zone === "daylight");
      const restZ = standby && !t.winSide ? 40.5 : 38.5;
      t.zSp.t = parked ? 48.5 : (!isRest && i === act) ? 43.0 : restZ;
    });
  }

  function draw() {
    const standby = modeVal >= 22;
    const resting = hoverZone === "rest";
    let floorD = "", deskD = "";
    louvers.forEach((lv) => {
      put(lv.sol, bladePath(P, 2.1, lv.cy, 6.2, 0.9, lv.sp.x, 10.6, 39.4));
      const openK = clamp((lv.sp.x - 0.1) / 1.22, 0, 1);
      if (openK > 0.12) {
        floorD += seg(P(4.5, lv.cy, 0.2), P(4.5 + openK * 14.5, lv.cy + 2, 0.2));
        deskD += seg(P(34, lv.cy + 2, 13.3), P(34 + openK * 9.5, lv.cy + 3, 13.3));
      }
    });
    floorRays.setAttribute("d", floorD);
    deskRays.setAttribute("d", deskD);

    const winHi = (resting && standby) || hoverZone === "daylight";
    setHi(lintel, winHi);
    louvers.forEach((lv) => setHi(lv.sol, winHi));
    winDot.setAttribute("class", winHi ? "dot" : standby ? "dot m" : "dot off");

    troffers.forEach((t, i) => {
      const z = t.zSp.x;
      put(t.sol, BOX(P, front, t.cx - 10.5, t.cy - 9.5, t.cx + 10.5, t.cy + 9.5, 1.6, z, z + 2.8));
      t.rods.setAttribute("d", seg(P(t.cx - 6, t.cy - 5, z + 2.8), P(t.cx - 6, t.cy - 5, 53.5))
        + seg(P(t.cx + 6, t.cy + 5, z + 2.8), P(t.cx + 6, t.cy + 5, 53.5)));
      place(t.led, P(t.cx, t.cy, z + 2.9));
      const litHi = resting ? (!standby && i === 0) : (!winHi && i === activeTrof);
      setHi(t.sol, litHi);
      const off = t.winSide && (standby || hoverZone === "daylight");
      t.led.setAttribute("class", off ? "dot off" : litHi ? "dot" : "dot m");
    });
  }

  const B = register(stage, (dt) => {
    let moving = false;
    for (const lv of louvers) if (stepS(lv.sp, dt)) moving = true;
    for (const t of troffers) if (stepS(t.zSp, dt)) moving = true;
    draw();
    return moving;
  });
  bag.add(B.unregister);

  const label = () => {
    if (hoverZone === "rest") return "rest";
    if (hoverZone === "daylight") return "daylight · −216 kg";
    if (hoverZone === "standby") return "standby · 0 W";
    return "led bank · 320 W";
  };

  bag.add(pointer(stage, {
    move([px, py]) { targets(px, py, false); read.textContent = label(); B.wake(); },
    leave() { targets(0, 0, true); read.textContent = "rest"; B.wake(); }
  }));
  bag.add(() => svg.replaceChildren());

  targets(0, 0, true);
  read.textContent = "rest";
  draw();

  return {
    set(v) { modeVal = v; targets(0, 0, hoverZone === "rest"); B.wake(); },
    destroy: bag.dispose
  };
}

hairline({
  name: "daylight",
  means: "Window louvers pivot open while window-side LED troffers enter standby",
  rules: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  range: [8, 15, 23],
  tour: [[118, 165], [250, 185], [210, 225], null],
  mount
});
