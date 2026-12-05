// Shared data and helpers. Reads window.MT_GUIDE (app/data/guide.js) and builds the lookups every view uses.
(function () {
  'use strict';
  const G = window.MT_GUIDE;
  if (!G) return;   // app.js shows the "no data" message

  const html = htm.bind(React.createElement);
  const C = Object.fromEntries(G.cargos.map(c => [c.id, c]));
  const F = Object.fromEntries(G.facilities.map(f => [f.id, f]));
  const cname = id => C[id] ? C[id].name : id;
  const words = s => s.replace(/([a-z])([A-Z])/g, '$1 $2');
  const fmtT = t => t >= 3600 ? (t / 3600).toFixed(t % 3600 ? 1 : 0) + ' h' : t >= 120 ? Math.round(t / 60) + ' min' : t + ' s';

  // ---------- indexes ----------
  // prod / cons: cargo id -> every way a facility supplies or takes that cargo
  //   { f (facility), how, n (units), t (seconds), via (group label), r (recipe) }
  // classes: facility class -> its distinct "make" recipes and its end uses, for the chain diagram
  const prod = {}, cons = {}, classes = {};
  const add = (m, c, e) => (m[c] = m[c] || []).push(e);
  for (const f of G.facilities) {
    const K = classes[f.cls] = classes[f.cls] || { id: f.cls, name: f.clsName, make: [], ends: {}, fs: [] };
    K.fs.push(f);
    for (const r of f.r) {
      const ins = [...r.i.map(([c, n]) => ({ c, n })), ...r.ig.flatMap(g => g.c.map(c => ({ c, n: g.n, via: g.l })))];
      const outs = [...r.o.map(([c, n]) => ({ c, n })), ...r.og.flatMap(g => g.c.map(c => ({ c, n: g.n, via: g.l })))];
      if (r.k === 'make') {
        for (const o of outs) add(prod, o.c, { f, how: 'make', n: o.n, t: r.t, via: o.via, r });
        for (const i of ins) add(cons, i.c, { f, how: 'input', n: i.n, t: r.t, via: i.via, r });
        const key = JSON.stringify([r.i, r.o, r.ig.map(g => g.l), r.og.map(g => g.l)]);
        if (!K.make.some(m => m.key === key)) K.make.push({ key, r });
      } else if (r.k === 'relay') {
        add(prod, r.i[0][0], { f, how: 'relay', r }); add(cons, r.i[0][0], { f, how: 'store', r });
      } else {
        for (const i of ins) { add(cons, i.c, { f, how: r.k, n: i.n, t: r.t, via: i.via, r }); if (!i.via) K.ends[i.c] = r.k; }
      }
    }
    for (const p of f.ps) for (const c of (p.c ? [p.c] : p.g.c)) add(prod, c, { f, how: 'job', via: p.g && p.g.l, min: p.min, max: p.max });
    for (const a of f.a) for (const c of (a.c ? [a.c] : a.g.c)) add(cons, c, { f, how: 'accept', via: a.g && a.g.l, max: a.max, mult: a.mult, pt: f.pts[a.p] });
  }
  // one entry per facility, most relevant "how" first
  const rank = { make: 0, job: 1, relay: 2, input: 0, use: 1, boost: 2, accept: 3, store: 4 };
  const perFac = list => {
    const m = new Map();
    for (const e of (list || []).slice().sort((a, b) => rank[a.how] - rank[b.how])) {
      if (!m.has(e.f.id)) m.set(e.f.id, { ...e, all: [e] }); else m.get(e.f.id).all.push(e);
    }
    return [...m.values()];
  };

  // index sections: 0 raw resources, 1 processed goods, 2 everything that is not produced by a recipe
  const ROLES = ['Raw resources', 'Processed goods', 'Parcels, containers and other jobs'];
  const role = c => {
    const p = (prod[c.id] || []).filter(e => e.how === 'make');
    if (!p.length) return 2;
    return p.some(e => e.r.i.length || e.r.ig.length) && !p.some(e => !e.r.i.length && !e.r.ig.length) ? 1 : 0;
  };

  const byName = (a, b) => a.name.localeCompare(b.name);
  const makers = c => perFac(prod[c]).filter(e => e.how === 'make').map(e => e.f).sort(byName);
  const sources = c => perFac(prod[c]).map(e => e.f).filter(f => !f.houses).sort(byName);
  const sinks = c => perFac(cons[c]).map(e => e.f).sort(byName);

  // ---------- map ----------
  // The map image covers a square of G.map.size world units. It is drawn 1500 units wide inside an
  // 1100 x 1560 viewBox, shifted so the island fills the frame.
  const MAP_W = 1100, MAP_H = 1560, IMG = 1500, OFF_X = 190, OFF_Y = 30;
  const mx = x => (x - G.map.minX) / G.map.size * IMG - OFF_X;
  const my = y => (y - G.map.minY) / G.map.size * IMG - OFF_Y;
  const mapImageStyle = { width: (IMG / MAP_W * 100) + '%', height: (IMG / MAP_H * 100) + '%', left: (-OFF_X / MAP_W * 100) + '%', top: (-OFF_Y / MAP_H * 100) + '%', objectFit: 'fill' };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const km = d => (d / 100000).toFixed(1) + ' km';   // world units are centimetres

  const houseCount = G.facilities.reduce((n, f) => n + (f.houses ? f.houses.length : 0), 0);
  // Enter or Space activates SVG elements that act as buttons
  const onKey = fn => e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(e); } };

  window.MT = {
    G, C, F, html, cname, words, fmtT, prod, cons, classes, rank, perFac, ROLES, role, byName, makers, sources, sinks,
    MAP_W, MAP_H, mx, my, mapImageStyle, dist, km, houseCount, onKey,
  };
})();
