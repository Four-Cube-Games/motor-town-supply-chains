// Flow view: a Sankey diagram of every supply chain, facility types as bars and cargo flows as lines.
(function () {
  'use strict';
  if (!window.MT) return;
  const { useState, useMemo, useRef, useLayoutEffect, useEffect } = React;
  const { G, html, onKey } = MT;

  const FLOW = buildFlow(G);
  // line colour by cargo family, matched on the cargo id; the last entry catches everything else
  const FAMILIES = [
    ['Fuel, oil and coal', '#e08a1e', /Fuel|Oil|Coal/],
    ['Ore, stone and metal', '#6b8fc9', /Ore|Lime|Sand|Cement|Concrete|Steel|Beam|Copper|Tank|Transformer/],
    ['Wood', '#9a6b3f', /Log|Wood|Sofa|Bed/],
    ['Plastic, containers and goods', '#a56cc1', /Plastic|Toy|Circuit|Container|BoxPallete|SmallBox|Military|Terra|Raven|Formula|PowerBox|GiftBox/],
    ['Farm produce and food', '#4fa35a', /./],
  ];
  const familyOf = cargo => FAMILIES.find(f => f[2].test(cargo));
  const rate = v => v ? (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10) + '/h' : 'no fixed rate';
  const label = n => n.name + (n.count > 1 && !n.aux ? ' ×' + n.count : '');
  const r1 = v => Math.round(v * 10) / 10;

  // The links to draw: optionally without boosts and raw-site inputs, optionally only one node's chain.
  function visibleGraph(sel, showAux) {
    let links = FLOW.links.map(L => { const items = L.items.filter(i => showAux || !i.boost); return { ...L, items, v: items.reduce((a, i) => a + i.v, 0) }; })
      .filter(L => L.items.length && (showAux || !L.aux));
    if (sel) {
      const walk = (from, to) => { const seen = new Set([sel]), q = [sel]; while (q.length) { const id = q.pop(); for (const L of links) if (!L.back && L[from] === id && !seen.has(L[to])) { seen.add(L[to]); q.push(L[to]); } } return seen; };
      const down = walk('s', 't'), up = walk('t', 's');
      links = links.filter(L => (down.has(L.s) && down.has(L.t)) || (up.has(L.s) && up.has(L.t)));
    }
    const ids = new Set(); links.forEach(L => { ids.add(L.s); ids.add(L.t); });
    return { nodes: FLOW.nodes.filter(n => ids.has(n.id)), links };
  }

  // Positions every bar and line. boxWidth is the space available, used to pick the column spacing.
  function layout(sel, showAux, proportional, boxWidth) {
    let g = visibleGraph(sel, showAux);
    if (sel && !g.nodes.some(n => n.id === sel)) { sel = null; g = visibleGraph(null, showAux); }
    const N = new Map(g.nodes.map((n, i) => [n.id, { ...n, i, in: [], out: [], layer: -1 }]));
    // column = longest path from a source; "soft" and "back" links do not push a node to the right
    for (const L of g.links) if (!L.back && !L.soft) { N.get(L.s).out.push(L); N.get(L.t).in.push(L); }
    const depth = n => n.layer >= 0 ? n.layer : (n.layer = n.in.length ? 1 + Math.max(...n.in.map(L => depth(N.get(L.s)))) : 0);
    const all = [...N.values()]; all.forEach(depth);
    for (const L of g.links) if (L.soft) { if (N.get(L.t).layer > N.get(L.s).layer) { N.get(L.s).out.push(L); N.get(L.t).in.push(L); } else L.back = true; }
    const forward = g.links.filter(L => !L.back), back = g.links.filter(L => L.back);
    const layers = [...new Set(all.map(n => n.layer))].sort((a, b) => a - b);
    all.forEach(n => { n.layer = layers.indexOf(n.layer); });

    const vmax = Math.max(1, ...g.links.map(L => L.v)), MAXW = proportional ? 120 : 46;
    g.links.forEach(L => { L.w = L.v ? Math.max(1.5, (proportional ? L.v / vmax : Math.sqrt(L.v / vmax)) * MAXW) : 1.5; L.col = familyOf(L.items[0].cargo)[1]; });
    const sum = a => a.reduce((x, L) => x + L.w, 0);
    all.forEach(n => { n.h = Math.max(8, sum(n.in), sum(n.out)); });
    const cols = layers.map(() => []); all.forEach(n => cols[n.layer].push(n));
    const GAP = 18, NW = 10, PAD = 14, COLW = Math.floor(Math.min(260, Math.max(176, ((boxWidth || 1200) - NW - 196) / Math.max(1, cols.length - 1))));
    const place = col => { let y = 0; for (const n of col) { n.y = y; y += n.h + GAP; } const H = y - GAP; for (const n of col) n.y -= H / 2; };
    const mid = n => n.y + n.h / 2;
    // start grouped by cargo family, then sweep left-right and right-left moving each bar toward its neighbours
    const family = n => { const L = n.out[0] || n.in[0]; return L ? FAMILIES.indexOf(familyOf(L.items[0].cargo)) : 9; };
    cols.forEach(col => { col.sort((a, b) => family(a) - family(b) || a.name.localeCompare(b.name)); place(col); });
    const centre = (n, list, end) => { const w = sum(list); return w ? list.reduce((a, L) => a + mid(N.get(L[end])) * L.w, 0) / w : mid(n); };
    for (let it = 0; it < 8; it++) {
      for (let i = 1; i < cols.length; i++) { cols[i].forEach(n => { n.k = centre(n, n.in, 's'); }); cols[i].sort((a, b) => a.k - b.k); place(cols[i]); }
      for (let i = cols.length - 2; i >= 0; i--) { cols[i].forEach(n => { n.k = centre(n, n.out, 't'); }); cols[i].sort((a, b) => a.k - b.k); place(cols[i]); }
    }
    const top = Math.min(...all.map(n => n.y)) - PAD;
    all.forEach(n => { n.y -= top; n.x = 8 + n.layer * COLW; });
    all.forEach(n => {
      let y = n.y; n.out.sort((a, b) => mid(N.get(a.t)) - mid(N.get(b.t))).forEach(L => { L.y0 = y + L.w / 2; y += L.w; });
      y = n.y; n.in.sort((a, b) => mid(N.get(a.s)) - mid(N.get(b.s))).forEach(L => { L.y1 = y + L.w / 2; y += L.w; });
    });

    const tip = L => `${N.get(L.s).name} → ${N.get(L.t).name}\n` + L.items.map(i => `${i.label}: ${rate(i.v)}${i.boost ? ' (boost)' : ''}`).join('\n');
    const lines = [...forward].sort((a, b) => b.w - a.w).map(L => {
      const a = N.get(L.s), b = N.get(L.t), x0 = a.x + NW, x1 = b.x, xm = (x0 + x1) / 2;
      return { key: L.s + '>' + L.t, s: a.i, t: b.i, col: L.col, w: r1(L.w), open: !L.v, tip: tip(L), d: `M${x0} ${r1(L.y0)}C${xm} ${r1(L.y0)} ${xm} ${r1(L.y1)} ${x1} ${r1(L.y1)}` };
    });
    // a link that would run right to left is drawn as a thin dashed loop under the bars
    const loops = back.map(L => {
      const a = N.get(L.s), b = N.get(L.t), low = r1(Math.max(a.y + a.h, b.y + b.h) + 46);
      return { key: L.s + '>' + L.t, s: a.i, t: b.i, col: L.col, w: 2, back: true, tip: tip(L) + ' (loops back)', d: `M${a.x + NW} ${r1(mid(a))}C${a.x + NW + 80} ${low} ${b.x - 80} ${low} ${b.x} ${r1(mid(b))}` };
    });
    const selected = sel ? N.get(sel) : null;
    const rows = end => g.links.filter(L => L[end === 's' ? 't' : 's'] === sel).sort((a, b) => b.v - a.v)
      .flatMap(L => L.items.map(i => ({ key: L[end] + '|' + i.label + (i.boost ? '|b' : ''), id: L[end], label: i.label, boost: i.boost, rate: rate(i.v), other: label(N.get(L[end])) })));
    return {
      width: 8 + (cols.length - 1) * COLW + NW + 182,
      height: Math.round(Math.max(...all.map(n => n.y + n.h)) + PAD + (back.length ? 60 : 0)),
      links: [...lines, ...loops],
      bars: all.map(n => ({ id: n.id, i: n.i, x: n.x, y: r1(n.y), h: r1(n.h), mid: r1(mid(n)), w: NW, label: label(n), kind: n.raw ? 'raw' : !n.out.length ? 'end' : 'mid' })),
      linkCount: g.links.length, selected, takes: selected ? rows('s') : [], sends: selected ? rows('t') : [],
    };
  }

  function Flow({ state, setState }) {
    const { sel, aux, prop } = state;
    const box = useRef(null);
    const [boxWidth, setBoxWidth] = useState(0);
    const [hover, setHover] = useState(null);   // index of the bar under the pointer
    useLayoutEffect(() => { setBoxWidth(box.current.clientWidth); }, []);
    useEffect(() => {
      const onResize = () => setBoxWidth(box.current ? box.current.clientWidth : 0);
      addEventListener('resize', onResize);
      return () => removeEventListener('resize', onResize);
    }, []);
    const L = useMemo(() => boxWidth ? layout(sel, aux, prop, boxWidth) : null, [sel, aux, prop, boxWidth]);
    const pick = id => { setHover(null); setState({ ...state, sel: id }); };

    // hovering a bar keeps it, its lines and the bars at their other ends, and fades the rest
    const lit = new Set();
    if (L && hover != null) { lit.add(hover); for (const k of L.links) if (k.s === hover || k.t === hover) { lit.add(k.s); lit.add(k.t); } }
    const row = (r, cls, word) => html`<button key=${r.key} className=${'row ' + cls} onClick=${() => pick(r.id)}>
      <span className="n">${r.label}${r.boost && html` <span className="tag">boost</span>`}</span><span className="v">${r.rate}</span><span className="m">${word} ${r.other}</span>
    </button>`;

    return html`
      <div className="main">
        <section className="card">
          <div className="head">
            <div><h3>Whole island</h3><h2>${L && L.selected ? `Everything connected to ${L.selected.name}` : 'All supply chains, from raw sites to end users'}</h2></div>
            <div className="facts">${L && html`<span><b>${L.bars.length}</b> facility types</span><span><b>${L.linkCount}</b> flows</span>`}</div>
          </div>
          <div className="btns">
            <div className="seg plain" role="group" aria-label="Line width">
              <button aria-pressed=${!prop} onClick=${() => setState({ ...state, prop: false })}>Compressed widths</button>
              <button aria-pressed=${prop} onClick=${() => setState({ ...state, prop: true })}>True proportions</button>
            </div>
            <label className="chk"><input type="checkbox" checked=${aux} onChange=${e => setState({ ...state, aux: e.target.checked })} /> Boosts and raw-site inputs</label>
            ${L && L.selected && html`<button className="btn go" onClick=${() => pick(null)}>Show everything</button>`}
          </div>
          <figure style=${{ margin: 0 }}>
            <div className="scroll" ref=${box}>
              ${L && html`<svg className=${'flow' + (hover != null ? ' dim' : '')} width=${L.width} height=${L.height} viewBox=${`0 0 ${L.width} ${L.height}`} role="img"
                aria-label="Sankey diagram of cargo flows between facility types, raw sites on the left and end users on the right">
                ${L.links.map(k => html`<path key=${k.key} className=${'fl' + (k.open ? ' open' : '') + (k.back ? ' back' : '') + (hover != null && (k.s === hover || k.t === hover) ? ' hot' : '')}
                  stroke=${k.col} strokeWidth=${k.w} d=${k.d}><title>${k.tip}</title></path>`)}
                ${L.bars.map(n => html`<g key=${n.id} className=${'fn ' + n.kind + (n.id === sel ? ' sel' : '') + (lit.has(n.i) ? ' hot' : '')} tabIndex=${0} role="button" aria-label=${n.label + ': show only its chain'}
                  onClick=${() => pick(n.id === sel ? null : n.id)} onKeyDown=${onKey(() => pick(n.id === sel ? null : n.id))}
                  onMouseEnter=${() => setHover(n.i)} onMouseLeave=${() => setHover(null)}>
                  <rect x=${n.x} y=${n.y} width=${n.w} height=${n.h} rx="2" /><text x=${n.x + n.w + 6} y=${n.mid} dy=".35em">${n.label}</text>
                </g>`)}
              </svg>`}
            </div>
            <figcaption className="legend">
              ${FAMILIES.map(f => html`<span key=${f[0]}><span className="sw" style=${{ background: f[1] }}></span>${f[0]}</span>`)}
              <span><span className="sw n" style=${{ background: 'var(--supply)' }}></span>raw site</span><span><span className="sw n" style=${{ background: 'var(--ink)' }}></span>processor</span><span><span className="sw n" style=${{ background: 'var(--demand)' }}></span>end of the chain</span>
              <span>dashed: no fixed rate</span>
            </figcaption>
          </figure>
          <p className="note" style=${{ margin: '12px 0 0' }}>Each bar is a type of facility. The wider a line, the more cargo the receiving facilities use per hour at full speed. If several facility types can supply the same cargo, it is shared between them by how many of each there are. Compressed widths shrinks the largest flows so the small ones stay visible. True proportions draws every width to scale. Hover a line to see the cargo and rate. Click a bar to see only what feeds it and what it feeds. Storage relays and factory drop-offs that accept any large package are left out.</p>
        </section>
        ${L && L.selected && html`<section className="card cols">
          <div style=${{ gridColumn: '1/-1' }}><h3>Selected</h3><h2>${label(L.selected)}</h2></div>
          <div className="col"><h3><span className="dot d"></span>Takes in</h3><div className="rows">
            ${L.takes.length ? L.takes.map(r => row(r, 'd', 'from')) : html`<div className="empty">${L.selected.raw ? 'Needs nothing. This site produces on its own.' + (aux ? '' : ' Tick "Boosts and raw-site inputs" to see what speeds it up.') : 'Nothing in this view.'}</div>`}
          </div></div>
          <div className="col"><h3><span className="dot s"></span>Sends out</h3><div className="rows">
            ${L.sends.length ? L.sends.map(r => row(r, 's', 'to')) : html`<div className="empty">Nothing. This is the end of a chain.</div>`}
          </div></div>
        </section>`}
      </div>`;
  }

  MT.Flow = Flow;
})();
