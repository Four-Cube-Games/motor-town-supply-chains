// Flow model for the Sankey view. A plain function with no page dependencies, so it also runs in node.
// buildFlow(G) -> { nodes:[{id,name,count,raw,aux}], links:[{s,t,v,items:[{label,v,boost,cargo}],aux,back,soft}] }
// Nodes are facility types. A link carries what the receiving type's recipes take in per hour when they
// all run flat out, split evenly over the facilities that can supply it.
function buildFlow(G) {
  const C = {}; for (const c of G.cargos) C[c.id] = c;
  const cn = id => C[id] ? C[id].name : id;
  const types = {};
  for (const f of G.facilities) {
    const name = f.cls === 'Resident' ? 'Residents' : f.clsName;
    const T = types[name] || (types[name] = { id: name, name, count: 0, raw: false, makes: false, sup: [], dem: [] });
    T.count++;
    for (const r of f.r) {
      if (r.k === 'relay') continue;
      const perH = n => r.t > 1 ? n * 3600 / r.t : 0;      // a 1-second recipe is an instant conversion: no rate of its own
      if (r.k === 'make') {
        T.makes = true;
        if (!r.i.length && !r.ig.length) T.raw = true;
        for (const [c] of r.o) T.sup.push({ set: [c], label: cn(c), group: false });
        for (const g of r.og) T.sup.push({ set: g.c, label: g.l, group: true });
      }
      const boost = r.k === 'boost';
      for (const [c, n] of r.i) T.dem.push({ set: [c], label: cn(c), v: perH(n), boost });
      for (const g of r.ig) T.dem.push({ set: g.c, label: g.l, v: perH(g.n), boost, group: true });
    }
    for (const p of f.ps) T.sup.push(p.c ? { set: [p.c], label: cn(p.c), group: false } : { set: p.g.c, label: p.g.l, group: true });
    for (const a of f.a) T.dem.push(a.c ? { set: [a.c], label: cn(a.c), v: 0, open: true } : { set: a.g.c, label: a.g.l, v: 0, open: true, group: true });
  }
  const nodes = Object.values(types);
  for (const T of nodes) {
    const m = new Map();
    for (const e of T.dem) {
      const k = e.label + (e.boost ? '|b' : '') + (e.open ? '|o' : '');
      const o = m.get(k); if (o) o.v += e.v; else m.set(k, { ...e });
    }
    const all = [...m.values()];
    // "accepts" entries: drop when a recipe already takes the same thing, and drop generic group drop-offs at places that make things
    T.dem = all.filter(e => !e.open || !(all.some(o => !o.open && o.set.some(c => e.set.includes(c))) || (e.group && T.makes)));
  }
  const links = new Map();
  for (const Q of nodes) for (const d of Q.dem) {
    const others = nodes.filter(P => P !== Q);
    const hits = (P, pred) => P.sup.filter(s => pred(s) && s.set.some(c => d.set.includes(c)));
    let ps = others.filter(P => hits(P, s => !s.group || (d.group && s.label === d.label)).length);
    if (!ps.length) ps = others.filter(P => hits(P, () => true).length);
    const tot = ps.reduce((a, P) => a + P.count, 0);
    for (const P of ps) {
      const aux = Q.raw, tid = aux ? Q.id + ' (inputs)' : Q.id, k = P.id + '>' + tid;
      const L = links.get(k) || { s: P.id, t: tid, v: 0, items: [], aux, back: false };
      const v = d.v * P.count / tot;
      const spec = hits(P, s => !s.group);
      const kind = d.label.replace(/^Any /, ''); const label = !d.group ? d.label : spec.length === 1 ? spec[0].label : spec.length > 1 ? (/food$/.test(kind) ? kind : kind.replace(/y$/, 'ie') + 's') : 'any ' + kind;
      const cargo = !d.group ? d.set[0] : spec.length ? spec[0].set[0] : d.set[0];
      const it = L.items.find(i => i.label === label && i.boost === !!d.boost);
      if (it) it.v += v; else L.items.push({ label, v, boost: !!d.boost, cargo });
      L.v += v; links.set(k, L);
    }
  }
  const out = [...links.values()];
  for (const L of out) { L.items.sort((a, b) => b.v - a.v); L.soft = !L.v && !L.aux && types[L.t].makes; }  // soft: a no-rate drop-off at a producer; it does not set column order
  // any remaining cycle: mark the closing link as a back link (not drawn)
  const adj = {}; for (const L of out) if (!L.soft) (adj[L.s] = adj[L.s] || []).push(L);
  const state = {};
  const visit = id => { state[id] = 1; for (const L of adj[id] || []) { if (state[L.t] === 1) L.back = true; else if (!state[L.t]) visit(L.t); } state[id] = 2; };
  for (const T of [...nodes].sort((a, b) => (b.raw - a.raw) || (a.dem.length - b.dem.length))) if (!state[T.id]) visit(T.id);
  const outNodes = nodes.map(T => ({ id: T.id, name: T.name, count: T.count, raw: T.raw, aux: false }));
  for (const T of nodes) if (T.raw && out.some(L => L.t === T.id + ' (inputs)')) outNodes.push({ id: T.id + ' (inputs)', name: T.name + ' (inputs)', count: T.count, raw: false, aux: true });
  const used = new Set(); for (const L of out) { used.add(L.s); used.add(L.t); }
  return { nodes: outNodes.filter(n => used.has(n.id)), links: out };
}
if (typeof module !== 'undefined') module.exports = { buildFlow };
