// Step 3: shape the normalized dataset into the compact, facility-centred data the page loads.
//
// Output:
//   cargos:     [{ id, name, type, sp (cargo spaces), w [min,max kg], vol, pay (per km), base, tags, used }]
//   facilities: [{ id, name, cls, clsName, kind, x, y, pts, r (recipes), a (accepts), ps (delivery jobs), st (storage), ... }]
//   recipe:     { i [[cargo,n]], ig [groups], o [[cargo,n]], og [groups], t (seconds), s (speed multiplier), k }
//               k is "make", "relay" (same cargo in and out), "boost" (consumes cargo for a speed multiplier) or "use"
//   group:      { l (label), c [cargo ids], n }   an input or output given as a cargo type instead of one cargo

// World-map texture bounds in world units. The texture covers a 2,200,000-unit square, y pointing down.
const MAP = { minX: -1280000, minY: -320000, size: 2200000 };

const words = s => s.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
const TYPE_LABEL = { SmallPackage: 'small package', LargePackage: 'large package', FinalProduct: 'final product', MilitarySupply: 'military supply' };
const TAG_LABEL = { 'Cargo.GeneralPallet': 'general pallet', 'Cargo.FoodIngredients': 'food ingredient', 'Cargo.WarehouseStore': 'warehouse-stocked product' };
// Display names for blueprint classes whose own names read badly.
const CLASS_LABEL = { Factory_Lumbermil: 'Lumbermill', Farm_Ranch: 'Ranch', Mine_LimestoneRockQuarry: 'Limestone quarry', Mine_CopperOre: 'Copper mine', LogSupply: 'Logging camp', LogSupply_Oak: 'Oak logging camp', Storage_Fuel: 'Fuel storage', Store_Furniture: 'Furniture store', Store_LiveFishRestaurant: 'Live fish restaurant', Export_Harbor: 'Harbor export', Export_Coal: 'Coal export', WarehouseDoor: 'Warehouse', GrainExport: 'Grain export', LogExport: 'Log export', BurgerCounter: 'Burger shop', PizzaCounter: 'Pizza shop', CourierService: 'Courier depot', Container_ExportImport: 'Container terminal' };

function buildGuide(D, build) {
  const group = (type, q) => {
    const ids = D.cargos.filter(c => !c.deprecated && c.type === type && (!q || (q.mode === 'ANY' ? q.tags.some(t => c.tags.includes(t)) : q.tags.every(t => c.tags.includes(t))))).map(c => c.key);
    const label = 'Any ' + (q ? q.tags.map(t => TAG_LABEL[t] || words(t.split('.').pop()).toLowerCase()).join(' + ') : (TYPE_LABEL[type] || words(type).toLowerCase()));
    return { l: label, c: ids };
  };
  const recipe = r => {
    const o = {
      i: r.in.map(e => [e.cargo, e.n]), ig: r.inTypes.map(e => ({ ...group(e.type, e.q), n: e.n })),
      o: r.out.map(e => [e.cargo, e.n]), og: r.outTypes.map(e => ({ ...group(e.type, e.q), n: e.n })),
      t: r.time, s: r.speed, f: r.food || 0,
    };
    const hasOutput = o.o.length || o.og.length;
    o.k = !hasOutput ? (o.s !== 1 ? 'boost' : 'use')
      : (o.i.length === 1 && o.o.length === 1 && !o.ig.length && !o.og.length && o.i[0][0] === o.o[0][0]) ? 'relay' : 'make';
    return o;
  };
  const ref = d => d.cargo ? { c: d.cargo } : { g: group(d.type) };
  const dedupe = a => { const seen = new Set(); return a.filter(x => { const k = JSON.stringify(x); if (seen.has(k)) return false; seen.add(k); return true; }); };

  // ---- group sites into facilities: a drop-off point that shares another site's input stock belongs to it ----
  const sites = D.sites.filter(s => s.cls !== 'Resident');
  const byId = Object.fromEntries(sites.map(s => [s.id, s]));
  const parent = {};
  const find = a => (parent[a] === undefined || parent[a] === a) ? a : (parent[a] = find(parent[a]));
  for (const s of sites) for (const t of s.share) if (byId[t]) parent[find(s.id)] = find(t);
  const groups = {};
  for (const s of sites) (groups[find(s.id)] = groups[find(s.id)] || []).push(s);

  const classLabel = c => {
    let m;
    if (CLASS_LABEL[c]) return CLASS_LABEL[c];
    if ((m = /^Factory_(.+)$/.exec(c))) return words(m[1]) + ' factory';
    if ((m = /^Farm_(.+)$/.exec(c))) return words(m[1]) + ' farm';
    if ((m = /^Mine_(.+)$/.exec(c))) return words(m[1]) + ' mine';
    return words(c);
  };
  const facilities = Object.values(groups).map(members => {
    const main = members.find(s => s.share.length) || members.find(s => s.recipes.length) || members[0];
    const accepts = [];
    members.forEach((s, pi) => {
      for (const d of s.demandConfigs) accepts.push({ ...ref(d), max: d.maxStorage, mult: d.payMult, p: pi });
      for (const d of s.demands) accepts.push({ g: group(d.type), p: pi });
    });
    return {
      id: main.id, name: main.name, cls: main.cls, clsName: classLabel(main.cls), kind: main.pointType,
      x: main.x, y: main.y,
      pts: members.map(s => ({ n: s.name, x: s.x, y: s.y, cls: s.cls })),
      r: dedupe(members.flatMap(s => s.recipes.filter(r => !r.hidden).map(recipe))),
      a: dedupe(accepts),
      ps: dedupe(members.flatMap(s => s.passive.map(d => ({ ...ref(d), min: d.min, max: d.max })))),
      st: dedupe(members.flatMap(s => s.storage.map(d => ({ ...ref(d), max: d.maxStorage })))),
      maxStorage: main.maxStorage, payMult: main.payMult,
      contracts: main.contracts,
    };
  });

  // every house is the same kind of site, so they collapse into one facility with a list of positions
  const houses = D.sites.filter(s => s.cls === 'Resident');
  if (houses.length) {
    const c = houses[0];
    facilities.push({
      id: 'res', name: `Residents (${houses.length} houses)`, cls: 'Resident', clsName: 'Resident', kind: 'Resident',
      x: c.x, y: c.y, pts: [], houses: houses.map(s => [s.x, s.y]),
      r: c.recipes.map(recipe), a: c.demandConfigs.map(d => ({ ...ref(d), max: d.maxStorage, mult: d.payMult, p: 0 })),
      ps: [], st: [], contracts: [],
    });
  }
  // a class with a single facility is labelled with that facility's own name
  const perClass = {};
  for (const f of facilities) (perClass[f.cls] = perClass[f.cls] || []).push(f);
  for (const f of facilities) if (perClass[f.cls].length === 1 && f.cls !== 'Resident') f.clsName = f.name;

  // ---- cargos: keep current ones, plus deprecated ones a facility still refers to ----
  const used = new Set();
  for (const f of facilities) {
    for (const r of f.r) { [...r.i, ...r.o].forEach(e => used.add(e[0])); [...r.ig, ...r.og].forEach(g => g.c.forEach(c => used.add(c))); }
    [...f.a, ...f.ps, ...f.st].forEach(e => { if (e.c) used.add(e.c); if (e.g) e.g.c.forEach(c => used.add(c)); });
  }
  const displayName = n => (/\s/.test(n) || !/[a-z][A-Z]|_/.test(n)) ? n : n.replace(/^lHBeam/, 'H-Beam').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/Pallete/g, 'Pallet');
  const cargos = D.cargos.filter(c => !c.deprecated || used.has(c.key)).map(c => ({
    id: c.key, name: displayName(c.name), type: c.type, sp: c.spaces, w: c.weight, vol: c.volume, pay: c.payPerKm, base: c.basePay, tags: c.tags, used: used.has(c.key),
  }));

  return { build, map: MAP, cargos, facilities };
}

module.exports = { buildGuide };
