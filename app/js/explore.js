// Explore view: cargo index, production chain diagram, pickup and delivery lists, island map, facility card.
(function () {
  'use strict';
  if (!window.MT) return;
  const { useState, useMemo, useRef, useEffect, Fragment } = React;
  const { G, C, F, html, cname, words, fmtT, prod, cons, classes, rank, perFac, ROLES, role, MAP_W, MAP_H, mx, my, mapImageStyle, onKey } = MT;

  // ---------- cargo index ----------
  const usedCargos = G.cargos.filter(c => c.used).map(c => ({ ...c, role: role(c) })).sort((a, b) => a.name.localeCompare(b.name));

  function CargoIndex({ cur, onCargo, onFac }) {
    const [query, setQuery] = useState('');
    const q = query.trim().toLowerCase();
    const sections = ROLES.map((label, ri) => ({ label, items: usedCargos.filter(c => c.role === ri && (!q || c.name.toLowerCase().includes(q) || c.id.toLowerCase().includes(q))) })).filter(s => s.items.length);
    const places = q ? G.facilities.filter(f => f.name.toLowerCase().includes(q) || f.clsName.toLowerCase().includes(q)).slice(0, 30) : [];
    return html`
      <nav className="index" aria-label="Cargo index">
        <input type="search" value=${query} onChange=${e => setQuery(e.target.value)} placeholder="Search cargo or place" aria-label="Search cargo or place" />
        <div className="list">
          ${sections.map(s => html`<${Fragment} key=${s.label}>
            <h3>${s.label}</h3>
            ${s.items.map(c => html`<button key=${c.id} className="item" aria-current=${c.id === cur} onClick=${() => onCargo(c.id)}><span>${c.name}</span><small>${c.type === 'None' ? '' : words(c.type)}</small></button>`)}
          <//>`)}
          ${places.length > 0 && html`<h3>Places</h3>`}
          ${places.map(f => html`<button key=${f.id} className="item" onClick=${() => onFac(f.id)}><span>${f.name}</span><small>${f.kind === 'None' ? '' : words(f.kind)}</small></button>`)}
          ${!sections.length && !places.length && html`<p className="empty">Nothing matches.</p>`}
        </div>
      </nav>`;
  }

  // ---------- chain diagram ----------
  // Columns alternate cargo and facility. Column 0 is the selected cargo, negative columns are what it is
  // made from, positive columns what it is made into.
  function buildChain(root) {
    const nodes = new Map(), edges = [];
    const node = (id, col, o) => { if (!nodes.has(id)) nodes.set(id, { id, col, ...o }); return nodes.get(id); };
    node('c:' + root, 0, { t: 'cargo', label: cname(root), go: null, sel: true });
    const makersOf = c => Object.values(classes).filter(K => K.make.some(m => m.r.o.some(o => o[0] === c) || m.r.og.some(g => g.c.includes(c))));
    const usersOf = c => Object.values(classes).filter(K => K.make.some(m => m.r.i.some(i => i[0] === c)));
    // upstream
    let frontier = [root], col = 0; const seenUp = new Set([root]);
    while (frontier.length && col > -8) {
      const next = [];
      for (const c of frontier) for (const K of makersOf(c)) {
        const fid = 'u:' + K.id, isNew = !nodes.has(fid);
        const fn = node(fid, col - 1, { t: 'fac', label: K.name, go: K.fs[0].id });
        const ms = K.make.filter(m => m.r.o.some(o => o[0] === c) || m.r.og.some(g => g.c.includes(c)));
        const n = ms.map(m => (m.r.o.find(o => o[0] === c) || [0, (m.r.og.find(g => g.c.includes(c)) || {}).n])[1]);
        edges.push({ a: fid, b: (c === root ? 'c:' : 'cu:') + c, q: [...new Set(n)].join('/') });
        if (!isNew) continue;
        for (const m of ms) for (const [ic, inn] of m.r.i) {
          if (ic === root) continue;
          const cid = 'cu:' + ic, fresh = !seenUp.has(ic);
          node(cid, fn.col - 1, { t: 'cargo', label: cname(ic), go: ic });
          if (!edges.some(e => e.a === cid && e.b === fid)) edges.push({ a: cid, b: fid, q: String(inn) });
          if (fresh) { seenUp.add(ic); next.push(ic); }
        }
        for (const m of ms) for (const g of m.r.ig) {
          const gid = 'gu:' + K.id + g.l;
          node(gid, fn.col - 1, { t: 'cargo', label: g.l, go: null, leaf: true });
          if (!edges.some(e => e.a === gid && e.b === fid)) edges.push({ a: gid, b: fid, q: String(g.n) });
        }
      }
      frontier = next; col -= 2;
    }
    // downstream
    frontier = [root]; col = 0; const seenDn = new Set([root]);
    while (frontier.length && col < 8) {
      const next = [];
      for (const c of frontier) for (const K of usersOf(c)) {
        const fid = 'd:' + K.id, isNew = !nodes.has(fid);
        const fn = node(fid, col + 1, { t: 'fac', label: K.name, go: K.fs[0].id });
        const ms = K.make.filter(m => m.r.i.some(i => i[0] === c));
        edges.push({ a: (c === root ? 'c:' : 'cd:') + c, b: fid, q: [...new Set(ms.map(m => m.r.i.find(i => i[0] === c)[1]))].join('/') });
        if (!isNew) continue;
        for (const m of ms) for (const [oc, on] of m.r.o) {
          if (oc === root) continue;
          const cid = 'cd:' + oc, fresh = !seenDn.has(oc);
          node(cid, fn.col + 1, { t: 'cargo', label: cname(oc), go: oc });
          if (!edges.some(e => e.a === fid && e.b === cid)) edges.push({ a: fid, b: cid, q: String(on) });
          if (fresh) { seenDn.add(oc); next.push(oc); }
        }
      }
      frontier = next; col += 2;
    }
    // end uses of the selected cargo only
    for (const K of Object.values(classes).filter(K => K.ends[root] && !nodes.has('d:' + K.id))) {
      const id = 'e:' + K.id;
      node(id, 1, { t: 'fac', leaf: true, label: K.name + (K.ends[root] === 'boost' ? ' (boost)' : ''), go: K.fs[0].id });
      edges.push({ a: 'c:' + root, b: id, q: '' });
    }
    return { nodes: [...nodes.values()], edges };
  }

  const BOX_W = 164, BOX_H = 30;
  function chainLayout(root) {
    const { nodes, edges } = buildChain(root);
    const cols = [...new Set(nodes.map(n => n.col))].sort((a, b) => a - b);
    const GAP = 54, VG = 10, PAD = 10;
    const outDeg = {}, inDeg = {}; for (const e of edges) { outDeg[e.a] = (outDeg[e.a] || 0) + 1; inDeg[e.b] = (inDeg[e.b] || 0) + 1; }
    const by = {}; nodes.forEach(n => (by[n.col] = by[n.col] || []).push(n));
    const height = PAD * 2 + Math.max(...cols.map(c => by[c].length)) * (BOX_H + VG) - VG;
    const pos = {};
    // place columns outward from the centre, ordering each by the mean position of neighbours already placed
    for (const c of cols.slice().sort((a, b) => Math.abs(a) - Math.abs(b))) {
      const list = by[c];
      const neighbours = n => { const ys = edges.filter(e => (e.a === n.id && pos[e.b]) || (e.b === n.id && pos[e.a])).map(e => pos[e.a === n.id ? e.b : e.a].y); return ys.length ? ys.reduce((s, y) => s + y, 0) / ys.length : height / 2; };
      list.forEach(n => { n.k = neighbours(n); }); list.sort((a, b) => a.k - b.k || a.label.localeCompare(b.label));
      const y0 = (height - (list.length * (BOX_H + VG) - VG)) / 2;
      list.forEach((n, i) => { pos[n.id] = { x: PAD + cols.indexOf(c) * (BOX_W + GAP), y: y0 + i * (BOX_H + VG) }; });
    }
    const paths = [];
    for (const e of edges) {
      const a = pos[e.a], b = pos[e.b]; if (!a || !b) continue;
      const fwd = b.x > a.x;
      const x1 = fwd ? a.x + BOX_W : a.x, x2 = fwd ? b.x - 2 : b.x + BOX_W + 2, y1 = a.y + BOX_H / 2, y2 = b.y + BOX_H / 2, xm = (x1 + x2) / 2;
      const p = { d: `M${x1} ${y1}C${xm} ${y1} ${xm} ${y2} ${x2} ${y2}` };
      if (e.q) {
        // put the quantity at whichever end has fewer edges, so labels do not pile up
        const atSrc = outDeg[e.a] <= inDeg[e.b];
        p.q = { x: atSrc ? (fwd ? x1 + 7 : x1 - 7) : (fwd ? x2 - 9 : x2 + 9), y: (atSrc ? y1 : y2) - 5, anchor: atSrc === fwd ? 'start' : 'end', text: '×' + e.q };
      }
      paths.push(p);
    }
    return {
      width: PAD * 2 + cols.length * BOX_W + (cols.length - 1) * GAP, height, paths,
      nodes: nodes.map(n => ({ ...n, ...pos[n.id] })), centreX: pos['c:' + root].x + BOX_W / 2,
    };
  }
  const clip = (s, n = 23) => s.length > n ? s.slice(0, n - 1) + '…' : s;

  function ChainDiagram({ root, onGo }) {
    const L = useMemo(() => chainLayout(root), [root]);
    const box = useRef(null);
    useEffect(() => { const el = box.current; if (el) el.scrollLeft = Math.max(0, L.centreX - el.clientWidth / 2); }, [L]);
    return html`
      <div className="scroll" ref=${box}>
        <svg className="chain" width=${L.width} height=${L.height} viewBox=${`0 0 ${L.width} ${L.height}`} role="img"
          aria-label=${`Production chain for ${cname(root)}: what it is made from on the left, what it is made into on the right`}>
          <defs><marker id="ah" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" fill="currentColor" opacity=".6" /></marker></defs>
          ${L.paths.map((p, i) => html`<${Fragment} key=${i}>
            <path className="edge" d=${p.d} markerEnd="url(#ah)" style=${{ color: 'var(--muted)' }} />
            ${p.q && html`<text className="q" x=${p.q.x} y=${p.q.y} textAnchor=${p.q.anchor}>${p.q.text}</text>`}
          <//>`)}
          ${L.nodes.map(n => {
            const act = n.go ? { 'data-go': n.go, role: 'button', tabIndex: 0, onClick: () => onGo(n.go), onKeyDown: onKey(() => onGo(n.go)) } : {};
            return html`<g key=${n.id} className=${(n.t === 'cargo' ? 'cargo' : 'fac') + (n.sel ? ' sel' : '') + (n.leaf ? ' leaf' : '')} ...${act}>
              <title>${n.label}</title>
              <rect x=${n.x} y=${n.y} width=${BOX_W} height=${BOX_H} rx=${n.t === 'cargo' ? 15 : 3} />
              <text x=${n.x + BOX_W / 2} y=${n.y + BOX_H / 2 + 4.5} textAnchor="middle">${clip(n.label)}</text>
            </g>`;
          })}
        </svg>
      </div>`;
  }

  // ---------- pick up / deliver lists ----------
  const howText = e => {
    if (e.how === 'make') return `Produced: ${e.n} every ${fmtT(e.t)}` + (e.r.i.length || e.r.ig.length ? ` from ${[...e.r.i.map(([c, n]) => n + ' ' + cname(c)), ...e.r.ig.map(g => g.n + ' ' + g.l.toLowerCase())].join(' + ')}` : '');
    if (e.how === 'job') return 'Delivery jobs spawn here' + (e.max ? ` (${e.min === e.max ? e.max : e.min + '–' + e.max} per job)` : '');
    if (e.how === 'relay') return 'Storage: holds stock delivered by players';
    if (e.how === 'input') return `Uses ${e.n} per cycle (${fmtT(e.t)}) to make ${[...e.r.o.map(([c, n]) => n + ' ' + cname(c)), ...e.r.og.map(g => g.n + ' ' + g.l.toLowerCase())].join(' + ')}`;
    if (e.how === 'use') return `Consumes ${e.n} every ${fmtT(e.t)}`;
    if (e.how === 'boost') return `Consumes ${e.n} every ${fmtT(e.t)} for a ×${e.r.s} production boost`;
    if (e.how === 'store') return 'Storage: accepts stock';
    return 'Accepts deliveries' + (e.via ? ` (${e.via.toLowerCase()})` : '');
  };

  function SiteRows({ list, kind, curFac, onFac }) {
    const entries = perFac(list).sort((a, b) => rank[a.how] - rank[b.how] || a.f.name.localeCompare(b.f.name));
    if (!entries.length) return html`<p className="empty">${kind === 's' ? 'No fixed source in the game data.' : 'No delivery point lists this cargo.'}</p>`;
    return entries.map(e => {
      const acc = e.all.find(x => x.how === 'accept' && (x.max || (x.mult && x.mult !== 1)));
      const detail = [acc && acc.max ? 'holds ' + acc.max : '', acc && acc.mult && acc.mult !== 1 ? 'pay ×' + acc.mult : '', e.f.payMult && e.f.payMult !== 1 ? 'pay ×' + e.f.payMult : ''].filter(Boolean).join(' · ');
      return html`<button key=${e.f.id} className=${'row ' + kind} aria-current=${e.f.id === curFac} onClick=${() => onFac(e.f.id)}>
        <span className="n">${e.f.name}</span><span className="v">${detail}</span><span className="m">${howText(e)}</span>
      </button>`;
    });
  }

  // ---------- map ----------
  function CargoMap({ cur, curFac, onFac }) {
    const S = new Set(perFac(prod[cur]).map(e => e.f.id)), D = new Set(perFac(cons[cur]).map(e => e.f.id));
    const below = [], above = [];   // unrelated sites are drawn first so the highlighted ones sit on top
    for (const f of G.facilities) {
      const k = S.has(f.id) && D.has(f.id) ? 'b' : S.has(f.id) ? 's' : D.has(f.id) ? 'd' : 'o';
      if (f.houses) {
        const hk = k === 'o' ? 'h' : k;
        f.houses.forEach(([x, y], i) => below.push(html`<circle key=${'house' + i} className=${'mk ' + hk} cx=${mx(x).toFixed(1)} cy=${my(y).toFixed(1)} r=${hk === 'h' ? 2.5 : 3.5} onClick=${() => onFac(f.id)} />`));
        continue;
      }
      const mark = html`<circle key=${f.id} className=${'mk ' + k + (f.id === curFac ? ' on' : '')} tabIndex=${k === 'o' ? -1 : 0} role="button" aria-label=${f.name}
        cx=${mx(f.x).toFixed(1)} cy=${my(f.y).toFixed(1)} r=${k === 'o' ? 5 : 9} onClick=${() => onFac(f.id)} onKeyDown=${onKey(() => onFac(f.id))}><title>${f.name}</title></circle>`;
      (k === 'o' ? below : above).push(mark);
    }
    return html`
      <div>
        <div className="map">
          <img src="data/worldmap.jpg" alt="" draggable=${false} style=${mapImageStyle} />
          <svg viewBox=${`0 0 ${MAP_W} ${MAP_H}`} role="img" aria-label="Island map with pickup and delivery points for the selected cargo">${below}${above}</svg>
        </div>
        <div className="maplegend"><span><span className="dot s"></span> pick up</span><span><span className="dot d"></span> deliver</span><span>grey: other delivery points</span><span>small dots: houses</span></div>
      </div>`;
  }

  // ---------- facility card ----------
  const plus = items => items.flatMap((el, i) => i ? [' + ', el] : [el]);
  const Pill = ({ c, n, onCargo }) => html`<button className="pill" onClick=${() => onCargo(c)}>${n != null ? n + ' ' : ''}${cname(c)}</button>`;
  const GroupPill = ({ g, n }) => html`<span className="pill g" title=${g.c.map(cname).join(', ')}>${n != null ? n + ' ' : ''}${g.l.toLowerCase()}</span>`;

  function FacilityCard({ id, onCargo }) {
    const f = F[id];
    if (!f) return html`<${Fragment}><h3>Place</h3><p className="empty">Select a place from the lists or the map to see what it makes, takes and stores.</p><//>`;
    const one = e => e.c ? html`<${Pill} c=${e.c} onCargo=${onCargo} />` : html`<${GroupPill} g=${e.g} />`;
    const ins = r => plus([...r.i.map(([c, n]) => html`<${Pill} key=${c} c=${c} n=${n} onCargo=${onCargo} />`), ...r.ig.map(g => html`<${GroupPill} key=${g.l} g=${g} n=${g.n} />`)]);
    const outs = r => plus([...r.o.map(([c, n]) => html`<${Pill} key=${c} c=${c} n=${n} onCargo=${onCargo} />`), ...r.og.map(g => html`<${GroupPill} key=${g.l} g=${g} n=${g.n} />`)]);
    const of = k => f.r.filter(r => r.k === k);
    const section = (title, rows) => rows.length > 0 && html`<${Fragment} key=${title}><h3>${title}</h3>${rows.map((row, i) => html`<div key=${i} className="recipe">${row}</div>`)}<//>`;
    const time = text => html`<span className="time">${text}</span>`;
    const arrow = html`<span className="arrow">→</span>`;
    return html`
      <${Fragment}>
        <h3>Place</h3>
        <h2>${f.name}</h2>
        <div className="kind">${f.clsName === f.name ? words(f.kind === 'None' ? 'Delivery point' : f.kind) : f.clsName}</div>
        ${section('Makes', of('make').map(r => { const a = ins(r); return html`${a.length ? a : html`<span className="tag">no input</span>`} ${arrow} ${outs(r)}${time('every ' + fmtT(r.t))}`; }))}
        ${section('Boosted by', of('boost').map(r => html`${ins(r)} ${arrow} <span className="tag">×${r.s} speed</span>${time('lasts ' + fmtT(r.t))}`))}
        ${section('Consumes', of('use').map(r => html`${ins(r)}${time('every ' + fmtT(r.t))}`))}
        ${section('Stores', of('relay').map(r => html`<${Pill} c=${r.i[0][0]} onCargo=${onCargo} />${time('stored and handed back out')}`))}
        ${section('Delivery jobs from here', f.ps.map(p => html`${one(p)}${time(p.max ? (p.min === p.max ? p.max : p.min + '–' + p.max) + ' per job' : '')}`))}
        ${section('Accepts', f.a.map(a => html`${one(a)}${time([a.max ? 'holds ' + a.max : '', a.mult && a.mult !== 1 ? 'pay ×' + a.mult : '', f.pts.length > 1 && f.pts[a.p] ? 'at ' + f.pts[a.p].n : ''].filter(Boolean).join(' · '))}`))}
        ${section('Supply contracts (amount for payment)', (f.contracts || []).map(c => html`<${Pill} c=${c.cargo} onCargo=${onCargo} />${time(c.options.map(o => o.amount + ' for ' + o.pay.toLocaleString('en-US')).join(' · '))}`))}
        ${f.pts.length > 1 && html`<h3>Drop-off points</h3><ul className="plain">${f.pts.map((p, i) => html`<li key=${i}>${p.n}</li>`)}</ul>`}
      <//>`;
  }

  // ---------- the view ----------
  function Explore({ cur, fac, onCargo, onFac, onPlan }) {
    const c = C[cur];
    const card = useRef(null);
    // picking a place from a list scrolls its card into view; picking it on the map (right next to the card) does not
    const pickAndShow = id => {
      onFac(id);
      requestAnimationFrame(() => card.current && card.current.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
    };
    const weight = c.w[0] || c.w[1] ? (c.w[0] === c.w[1] ? c.w[0] : c.w[0] + '–' + c.w[1]) + ' kg' : '';
    const canPlan = (prod[cur] || []).some(e => e.how === 'make');
    return html`
      <${Fragment}>
        <${CargoIndex} cur=${cur} onCargo=${id => onCargo(id)} onFac=${pickAndShow} />
        <div className="main">
          <section className="card">
            <div className="head">
              <div><h3>Cargo</h3><h2>${c.name}</h2></div>
              <div className="facts">
                ${c.type !== 'None' && html`<span>Type <b>${words(c.type)}</b></span>`}
                ${weight && html`<span>Weight <b>${weight}</b></span>`}
                ${c.sp.length > 0 && html`<span>Loads on <b>${c.sp.map(words).join(', ')}</b></span>`}
                ${c.pay > 0 && html`<span>Base rate <b>${c.pay}</b> / km</span>`}
              </div>
              ${canPlan && html`<button className="btn" onClick=${onPlan}>Plan a chain for this</button>`}
            </div>
            <figure style=${{ margin: 0 }}>
              <${ChainDiagram} root=${cur} onGo=${v => C[v] ? onCargo(v) : pickAndShow(v)} />
              <figcaption className="legend">
                <span><i className="c"></i>cargo</span><span><i></i>building that makes or processes it</span><span><i className="l"></i>end use (consumed, exported or used as a boost)</span>
                <span>Numbers are units per production cycle. Click any box to follow it.</span>
              </figcaption>
            </figure>
          </section>
          <section className="card cols">
            <div className="col"><h3><span className="dot s"></span>Pick up at</h3><div className="rows"><${SiteRows} list=${prod[cur]} kind="s" curFac=${fac} onFac=${pickAndShow} /></div></div>
            <div className="col"><h3><span className="dot d"></span>Deliver to</h3><div className="rows"><${SiteRows} list=${cons[cur]} kind="d" curFac=${fac} onFac=${pickAndShow} /></div></div>
          </section>
          <section className="card mapgrid">
            <${CargoMap} cur=${cur} curFac=${fac} onFac=${onFac} />
            <div className="fac" ref=${card}><${FacilityCard} id=${fac} onCargo=${id => onCargo(id, true)} /></div>
          </section>
          <details className="note card">
            <summary>Where this data comes from</summary>
            <p>Everything here is read from the game's own files (Steam build ${G.build}): the cargo table, the production settings of each delivery-point blueprint, and every delivery point placed on the Jeju map, including per-site overrides.</p>
            <p>The game stores production as recipes: inputs, outputs and a cycle time in seconds. A recipe that takes cargo and produces nothing is shown as an end use. If such a recipe has a speed multiplier, it is shown as a boost (for example fuel at a farm). This is based on the field names in the files and has not been tested in game.</p>
            <p>Drop-off points that feed a factory's input stock are grouped with that factory. Payment formulas, demand curves and town growth effects are not included. Base rate is the cargo table's per-km payment value before any multipliers.</p>
          </details>
        </div>
      <//>`;
  }

  MT.Explore = Explore;
})();
