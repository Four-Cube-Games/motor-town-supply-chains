// Step 2: turn the raw JSON written by the extractor into one normalized dataset:
// every cargo, every delivery-point class (with inherited defaults merged in), and every placed site.
const fs = require('fs'), path = require('path');

function normalize(rawDir) {
  const dpDir = path.join(rawDir, 'MotorTown/Content/Objects/Mission/Delivery/DeliveryPoint');
  const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));
  const en = s => (typeof s === 'string' && s.includes('::')) ? s.split('::')[1] : s;   // "EType::Value" -> "Value"
  const txt = t => t ? (t.LocalizedString || t.SourceString || t.CultureInvariantString || '') : '';

  // ---------- cargos ----------
  const cargos = {};   // lower-case key -> cargo
  for (const [table, deprecated] of [['Cargos_01', false], ['Cargos_Deprecated', true]]) {
    const rows = readJson(path.join(rawDir, 'MotorTown/Content/DataAsset', table + '.json'))[0].Rows;
    for (const [key, r] of Object.entries(rows)) {
      cargos[key.toLowerCase()] = {
        key, name: txt(r.Name) || key, type: en(r.CargoType),
        spaces: (r.CargoSpaceTypes || []).map(en),
        volume: r.VolumeSize, weight: [r.WeightRange.X, r.WeightRange.Y],
        payPerKm: r.PaymentPer1Km, basePay: r.BasePayment,
        tags: (r.GameplayTags || []).map(g => g.TagName || g),
        deprecated: deprecated || !!r.bDepcreated,   // "bDepcreated" is the game's own spelling
      };
    }
  }
  const unknown = new Set();
  const cargoKey = k => { const c = cargos[String(k).toLowerCase()]; if (!c) { unknown.add(k); return String(k); } return c.key; };

  // ---------- config structs ----------
  const tagQuery = q => {
    if (!q || !q.TagDictionary || !q.TagDictionary.length) return null;
    const m = /(ALL|ANY|NONE)\(/.exec(q.AutoDescription || '');
    return { mode: m ? m[1] : 'ALL', tags: q.TagDictionary.map(t => t.TagName) };
  };
  const pairs = a => (a || []).map(e => ({ k: e.Key, n: e.Value }));
  const recipe = r => {
    const q = tagQuery(r.InputCargoGameplayTagQuery), oq = tagQuery(r.OutputCargoRowGameplayTagQuery);
    return {
      in: pairs(r.InputCargos).map(e => ({ cargo: cargoKey(e.k), n: e.n })),
      inTypes: pairs(r.InputCargoTypes).map(e => ({ type: en(e.k), n: e.n, q })),
      out: pairs(r.OutputCargos).map(e => ({ cargo: cargoKey(e.k), n: e.n })),
      outTypes: pairs(r.OutputCargoTypes).map(e => ({ type: en(e.k), n: e.n, q: oq })),
      time: r.ProductionTimeSeconds, speed: r.ProductionSpeedMultiplier,
      food: r.LocalFoodSupply || 0, hidden: !!r.bHidden,
    };
  };
  const cargoOrType = d => (d.CargoKey && d.CargoKey !== 'None') ? { cargo: cargoKey(d.CargoKey) } : { type: en(d.CargoType) };
  const pointName = p => {
    if (!p || !p.Texts || !p.Texts.length) return '';
    const parts = p.Texts.map(txt), pattern = txt(p.Pattern);
    if (pattern && p.ArgumentNames && p.ArgumentNames.length) return p.ArgumentNames.reduce((s, a, i) => s.replace('{' + a + '}', parts[i] || ''), pattern).trim();
    return parts.join(' ');
  };
  const point = P => ({
    name: pointName(P.PointName) || txt(P.DeliveryPointName && P.DeliveryPointName.Name) || txt(P.MissionPointName),
    pointType: en(P.MissionPointType) || 'None',
    recipes: (P.ProductionConfigs || []).map(recipe),
    demandConfigs: (P.DemandConfigs || []).map(d => ({ ...cargoOrType(d), payMult: d.PaymentMultiplier, maxStorage: d.MaxStorage })),
    demands: pairs(P.Demands).map(e => ({ type: en(e.k), n: e.n })),
    passive: (P.PassiveSupplies || []).map(d => ({ ...cargoOrType(d), min: d.MinNumCargoPerDelivery, max: d.MaxNumCargoPerDelivery })),
    storage: (P.StorageConfigs || []).map(d => ({ ...cargoOrType(d), maxStorage: d.MaxStorage })),
    maxStorage: P.MaxStorage, payMult: P.PaymentMultiplier,
    contracts: pairs(P.SupplyContractOverrides).map(e => ({ cargo: cargoKey(e.k), options: e.n.Options.map(o => ({ amount: o.Amount, pay: o.CompletionPayment, secs: o.DurationSeconds })) })),
  });

  // ---------- blueprint classes: merge each class default object with its parents ----------
  const raw = {};   // class name -> { props, parent }
  for (const f of fs.readdirSync(dpDir).filter(f => f.endsWith('.json'))) {
    const d = readJson(path.join(dpDir, f));
    const cls = d.find(e => e.Type === 'BlueprintGeneratedClass');
    const cdo = d.find(e => e.Name.startsWith('Default__'));
    if (!cls || !cdo) continue;
    const m = /'(.+)'/.exec(cls.SuperStruct.ObjectName);
    raw[cls.Name] = { props: cdo.Properties || {}, parent: m ? m[1] : null };
  }
  const effective = cls => { const r = raw[cls]; return r ? { ...effective(r.parent), ...r.props } : {}; };

  // ---------- placed sites: class defaults plus per-actor overrides ----------
  const placed = JSON.parse(fs.readFileSync(path.join(rawDir, 'map_delivery_points.json'), 'utf8'));
  const pretty = c => c.replace(/_C$/, '').replace(/_+$/, '').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');
  const sites = placed.filter(i => i.Location).map(i => {
    const n = point({ ...effective(i.Actor.Type), ...i.Actor.Properties });
    return {
      id: i.Actor.Name, cls: i.Actor.Type.replace(/_C$/, ''), ...n, name: n.name || pretty(i.Actor.Type),
      x: Math.round(i.Location.X), y: Math.round(i.Location.Y),
      // drop-off points that feed another site's input stock name that site here
      share: (i.Actor.Properties.InputInventoryShare || []).map(o => /\.([^.']+)'$/.exec(o.ObjectName)[1]),
    };
  });

  return { cargos: Object.values(cargos), sites, unknownCargoKeys: [...unknown], skippedActors: placed.length - sites.length };
}

module.exports = { normalize };
