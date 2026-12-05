// Planner view: build a supply chain as a list of hauls and player tasks, mark who runs each step,
// and share the plan as text. The plan lives in the browser's localStorage.
(function () {
  'use strict';
  if (!window.MT) return;
  const { useState, useEffect, useRef } = React;
  const { G, F, html, cname, prod, rank, perFac, byName, makers, sources, sinks, MAP_W, MAP_H, mx, my, mapImageStyle, dist, km } = MT;

  // ---------- plan data ----------
  // step: { id, t: 'leg', cargo, from, to, qty, who: 'ai' | 'player', asg, note }
  //    or { id, t: 'task', who: 'player', text, asg, note }
  const STORAGE_KEY = 'mt-supply-plan-v1';
  const EMPTY = { name: '', notes: '', steps: [] };
  let seq = 0; const newId = () => 's' + Date.now().toString(36) + (seq++);
  const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
  // Accepts anything (saved or pasted text) and returns a well-formed plan, or throws.
  function cleanPlan(p) {
    if (!p || !Array.isArray(p.steps)) throw new Error('That text is not a plan exported from this page.');
    return {
      name: str(p.name, 120), notes: str(p.notes, 4000), steps: p.steps.slice(0, 400).map(s => s && s.t === 'task'
        ? { id: newId(), t: 'task', who: 'player', text: str(s.text, 300), asg: str(s.asg, 80), note: str(s.note, 300) }
        : { id: newId(), t: 'leg', cargo: str(s && s.cargo, 80), from: str(s && s.from, 120) || null, to: str(s && s.to, 120) || null, qty: Number.isFinite(s && s.qty) ? s.qty : null, who: s && s.who === 'player' ? 'player' : 'ai', asg: str(s && s.asg, 80), note: str(s && s.note, 300) }),
    };
  }
  function loadPlan() { try { const saved = localStorage.getItem(STORAGE_KEY); if (saved) return cleanPlan(JSON.parse(saved)); } catch (e) {} return EMPTY; }
  function savePlan(plan) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(plan)); } catch (e) {} }

  const leg = (cargo, from, to, qty, note) => ({ id: newId(), t: 'leg', cargo, from, to, qty: qty == null ? null : qty, who: 'ai', asg: '', note: note || '' });
  // Every haul needed to make `cargo` at one facility, walking back through its inputs to raw sources.
  // For each input it picks a producer over a job spawner over storage, and the nearest of those.
  function generate(cargo, facId, destId) {
    const out = [], seen = new Set();
    const need = (fid, c) => {
      if (seen.has(fid + '|' + c)) return; seen.add(fid + '|' + c);
      const f = F[fid], r = f.r.find(r => r.k === 'make' && (r.o.some(o => o[0] === c) || r.og.some(g => g.c.includes(c))));
      if (!r) return;
      const inputs = [...r.i.map(([ic, n]) => ({ cs: [ic], n })), ...r.ig.map(g => ({ cs: g.c, n: g.n, via: g.l }))];
      for (const inp of inputs) {
        let best = null;
        for (const ic of inp.cs) for (const e of perFac(prod[ic])) {
          if (e.f.id === fid || e.f.houses) continue;
          const d = dist(e.f, f), pr = rank[e.how];
          if (!best || pr < best.pr || (pr === best.pr && d < best.d)) best = { f: e.f, c: ic, d, pr, how: e.how };
        }
        if (!best) { out.push(leg(inp.cs[0], null, fid, inp.n, 'No fixed source in the game data')); continue; }
        if (best.how === 'make') need(best.f.id, best.c);
        out.push(leg(best.c, best.f.id, fid, inp.n, inp.via ? inp.via + ' accepted here' : ''));
      }
    };
    need(facId, cargo);
    if (destId) out.push(leg(cargo, facId, destId, null));
    return out;
  }
  const dropPoint = (f, c) => { const a = f && f.a.find(a => a.c === c || (a.g && a.g.c.includes(c))); const p = a && f.pts[a.p]; return p && p.n !== f.name ? p.n : ''; };
  const stepTitle = s => s.t === 'task' ? (s.text || 'Player task') : `Haul ${cname(s.cargo)}: ${F[s.from] ? F[s.from].name : 'unknown source'} → ${F[s.to] ? F[s.to].name : 'unknown place'}`;

  const makeable = G.cargos.filter(c => c.used && makers(c.id).length).sort(byName);
  const haulable = G.cargos.filter(c => c.used && (sources(c.id).length || sinks(c.id).length)).sort(byName);
  const options = list => list.map(f => html`<option key=${f.id} value=${f.id}>${f.name}</option>`);

  // ---------- "Add to the plan" forms ----------
  function AddForms({ cur, onAdd }) {
    const [gCargo, setGCargo] = useState(makeable.some(c => c.id === cur) ? cur : makeable[0].id);
    const [gFac, setGFac] = useState(() => (makers(gCargo)[0] || {}).id || '');
    const [gDest, setGDest] = useState('');
    const [lCargo, setLCargo] = useState(haulable.some(c => c.id === cur) ? cur : haulable[0].id);
    const [lFrom, setLFrom] = useState(() => (sources(lCargo)[0] || {}).id || '');
    const [lTo, setLTo] = useState(() => (sinks(lCargo)[0] || {}).id || '');
    const [task, setTask] = useState('');
    const taskInput = useRef(null);
    const pickChainCargo = c => { setGCargo(c); setGFac((makers(c)[0] || {}).id || ''); setGDest(''); };
    const pickHaulCargo = c => { setLCargo(c); setLFrom((sources(c)[0] || {}).id || ''); setLTo((sinks(c)[0] || {}).id || ''); };
    const addTask = () => { const t = task.trim(); if (!t) { taskInput.current.focus(); return; } onAdd([{ id: newId(), t: 'task', who: 'player', text: t.slice(0, 300), asg: '', note: '' }]); setTask(''); };
    const from = sources(lCargo), to = sinks(lCargo);
    return html`
      <section className="card">
        <h3>Add to the plan</h3>
        <div className="forms">
          <fieldset><legend>Whole chain</legend>
            <label>Product<select value=${gCargo} onChange=${e => pickChainCargo(e.target.value)}>${options(makeable)}</select></label>
            <label>Made at<select value=${gFac} onChange=${e => { setGFac(e.target.value); setGDest(''); }}>${options(makers(gCargo))}</select></label>
            <label>Then deliver it to<select value=${gDest} onChange=${e => setGDest(e.target.value)}><option value="">Nowhere yet (stop at the factory)</option>${options(sinks(gCargo).filter(f => f.id !== gFac))}</select></label>
            <button className="btn go" onClick=${() => gFac && onAdd(generate(gCargo, gFac, gDest), cname(gCargo) + ' chain')}>Add every haul back to raw sources</button>
          </fieldset>
          <fieldset><legend>Single haul</legend>
            <label>Cargo<select value=${lCargo} onChange=${e => pickHaulCargo(e.target.value)}>${options(haulable)}</select></label>
            <label>From<select value=${lFrom} onChange=${e => setLFrom(e.target.value)}>${from.length ? options(from) : html`<option value="">No fixed source</option>`}</select></label>
            <label>To<select value=${lTo} onChange=${e => setLTo(e.target.value)}>${to.length ? options(to) : html`<option value="">No delivery point</option>`}</select></label>
            <button className="btn go" onClick=${() => lTo && onAdd([leg(lCargo, lFrom || null, lTo, null)])}>Add haul</button>
          </fieldset>
          <fieldset><legend>Player task</legend>
            <label>What a player has to do<input ref=${taskInput} value=${task} onChange=${e => setTask(e.target.value)} placeholder="e.g. Refuel the mine trucks every 2 hours" /></label>
            <button className="btn go" onClick=${addTask}>Add task</button>
          </fieldset>
        </div>
      </section>`;
  }

  // ---------- one step ----------
  function Step({ s, i, count, update, move, remove }) {
    const ops = html`<div className="ops">
      <button aria-label=${`Move step ${i + 1} up`} disabled=${i === 0} onClick=${() => move(-1)}>↑</button>
      <button aria-label=${`Move step ${i + 1} down`} disabled=${i === count - 1} onClick=${() => move(1)}>↓</button>
      <button onClick=${remove}>Remove</button>
    </div>`;
    const field = (name, placeholder, aria) => html`<input value=${s[name]} onChange=${e => update({ [name]: e.target.value.slice(0, 300) })} placeholder=${placeholder} aria-label=${aria} />`;
    const fields = html`${field('asg', s.who === 'player' ? 'Which player' : 'Driver or vehicle', 'Assigned to')}${field('note', 'Note', 'Note')}`;
    if (s.t === 'task') return html`
      <div className="step pl"><span className="num">${i + 1}</span>
        <div className="seg"><button data-who="player" aria-pressed="true" disabled>Player task</button></div>
        <div className="what"><input value=${s.text} onChange=${e => update({ text: e.target.value.slice(0, 300) })} aria-label="Task" style=${{ width: '100%' }} /></div>
        ${fields}${ops}
      </div>`;
    const from = F[s.from], to = F[s.to], alts = sources(s.cargo), drop = dropPoint(to, s.cargo);
    return html`
      <div className=${'step' + (s.who === 'player' ? ' pl' : '')}><span className="num">${i + 1}</span>
        <div className="seg" role="group" aria-label=${`Who runs step ${i + 1}`}>
          <button data-who="ai" aria-pressed=${s.who === 'ai'} onClick=${() => update({ who: 'ai' })}>AI driver</button>
          <button data-who="player" aria-pressed=${s.who === 'player'} onClick=${() => update({ who: 'player' })}>Player</button>
        </div>
        <div className="what"><b>${cname(s.cargo)}</b>${s.qty ? html` <span className="sub">${s.qty} per production cycle</span>` : null}
          <div className="route">
            ${alts.length ? html`<select value=${from ? s.from : ''} aria-label="Pick up at" onChange=${e => update({ from: e.target.value || null })}>
              ${!from && html`<option value="">Choose a source</option>`}
              ${alts.map(f => html`<option key=${f.id} value=${f.id}>${f.name + (to ? ' · ' + km(dist(f, to)) : '')}</option>`)}
            </select>` : html`<span>no fixed source</span>`}
            <span>→</span><span className="to">${to ? to.name : 'unknown place'}</span>${drop && html`<span>(drop at ${drop})</span>`}
          </div>
        </div>
        ${fields}${ops}
      </div>`;
  }

  // ---------- export / import as text (kept as text so a plan can be pasted into any chat) ----------
  function Transfer({ mode, plan, onLoad, onClose }) {
    const [text, setText] = useState(() => mode === 'out' ? JSON.stringify({ v: 1, build: G.build, name: plan.name, notes: plan.notes, steps: plan.steps.map(({ id, ...s }) => s) }) : '');
    const [msg, setMsg] = useState('');
    const area = useRef(null);
    useEffect(() => { area.current.focus(); if (mode === 'out') area.current.select(); }, []);
    const copy = () => {
      const done = ok => setMsg(ok ? 'Copied.' : 'Select the text and copy it by hand.');
      try { navigator.clipboard.writeText(text).then(() => done(true), () => { area.current.select(); done(false); }); } catch (e) { area.current.select(); done(false); }
    };
    const load = () => {
      try {
        const p = cleanPlan(JSON.parse(text));
        onLoad(p);
        const lost = p.steps.filter(s => s.t === 'leg' && (!F[s.to] || (s.from && !F[s.from]))).length;
        setMsg(`Loaded ${p.steps.length} steps.` + (lost ? ` ${lost} refer to places this game build does not have.` : ''));
      } catch (e) { setMsg(e instanceof SyntaxError ? 'That text is incomplete or not a plan. Paste the whole export.' : e.message); }
    };
    return html`
      <div>
        <p className="sub" id="xferLabel" style=${{ margin: '12px 0 6px' }}>${mode === 'out' ? 'Copy this text and send it. The other person pastes it under Import plan.' : 'Paste exported plan text here. Loading it replaces the plan currently on this page.'}</p>
        <textarea ref=${area} aria-labelledby="xferLabel" spellCheck=${false} readOnly=${mode === 'out'} value=${text} onChange=${e => setText(e.target.value)}></textarea>
        <div className="btns">
          ${mode === 'out' ? html`<button className="btn go" onClick=${copy}>Copy</button>` : html`<button className="btn go" onClick=${load}>Load this plan</button>`}
          <button className="btn" onClick=${onClose}>Close</button><span className="sub" role="status">${msg}</span>
        </div>
      </div>`;
  }

  // ---------- map of the plan ----------
  function PlanMap({ plan }) {
    const lines = [], ends = [], nums = [];
    plan.steps.forEach((s, i) => {
      const a = F[s.from], b = F[s.to]; if (s.t !== 'leg' || !a || !b) return;
      const k = s.who === 'player' ? 'pl' : 'ai', x1 = mx(a.x), y1 = my(a.y), x2 = mx(b.x), y2 = my(b.y);
      lines.push(html`<line key=${s.id} className=${'leg-' + k} x1=${x1.toFixed(1)} y1=${y1.toFixed(1)} x2=${x2.toFixed(1)} y2=${y2.toFixed(1)}><title>${`Step ${i + 1}. ${stepTitle(s)}`}</title></line>`);
      ends.push(html`<circle key=${s.id + 'a'} className=${'end-' + k} cx=${x1.toFixed(1)} cy=${y1.toFixed(1)} r="5"><title>${a.name}</title></circle>`,
        html`<circle key=${s.id + 'b'} className=${'end-' + k} cx=${x2.toFixed(1)} cy=${y2.toFixed(1)} r="8"><title>${b.name}</title></circle>`);
      nums.push(html`<text key=${s.id} className="leg-n" x=${((x1 + x2) / 2).toFixed(1)} y=${((y1 + y2) / 2 + 5).toFixed(1)}>${i + 1}</text>`);
    });
    return html`
      <div>
        <div className="map">
          <img src="data/worldmap.jpg" alt="" draggable=${false} style=${mapImageStyle} />
          <svg viewBox=${`0 0 ${MAP_W} ${MAP_H}`} role="img" aria-label="Island map with the planned hauls drawn as numbered lines">
            ${G.facilities.filter(f => !f.houses).map(f => html`<circle key=${f.id} className="mk o" cx=${mx(f.x).toFixed(1)} cy=${my(f.y).toFixed(1)} r="4"><title>${f.name}</title></circle>`)}
            ${lines}${ends}${nums}
          </svg>
        </div>
        <div className="maplegend"><span><span className="key"></span>AI driver haul</span><span><span className="key p"></span>player haul</span><span>numbers match the steps · distances are straight-line</span></div>
      </div>`;
  }

  // ---------- the view ----------
  function Planner({ plan, setPlan, cur }) {
    const [transfer, setTransfer] = useState(null);   // 'out' | 'in' | null
    const [armed, setArmed] = useState(false);        // Clear plan asks for a second click
    useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 4000); return () => clearTimeout(t); }, [armed]);

    const steps = plan.steps;
    const setSteps = next => setPlan({ ...plan, steps: next });
    const add = (more, name) => setPlan({ ...plan, name: plan.name || name || '', steps: [...steps, ...more] });
    const update = (i, patch) => setSteps(steps.map((s, j) => j === i ? { ...s, ...patch } : s));
    const move = (i, by) => { const j = i + by; if (j < 0 || j >= steps.length) return; const next = steps.slice(); next.splice(j, 0, next.splice(i, 1)[0]); setSteps(next); };
    const legs = steps.filter(s => s.t === 'leg'), playerSteps = steps.filter(s => s.who === 'player');

    return html`
      <div className="main" id="viewPlan">
        <section className="card">
          <div className="head">
            <div style=${{ flex: 1, minWidth: 0 }}><h3>Supply chain plan</h3><input className="pname" value=${plan.name} onChange=${e => setPlan({ ...plan, name: e.target.value.slice(0, 120) })} placeholder="Name this supply chain" aria-label="Plan name" /></div>
            <div className="facts"><span><b>${legs.length}</b> hauls</span><span><b>${legs.filter(s => s.who === 'ai').length}</b> AI</span><span><b>${legs.filter(s => s.who === 'player').length}</b> player</span><span><b>${steps.length - legs.length}</b> tasks</span></div>
          </div>
          <div className="btns">
            <button className="btn" onClick=${() => setTransfer('out')}>Export plan</button>
            <button className="btn" onClick=${() => setTransfer('in')}>Import plan</button>
            <button className="btn" onClick=${() => { if (armed) { setPlan(EMPTY); setArmed(false); } else setArmed(true); }}>${armed ? 'Click again to clear everything' : 'Clear plan'}</button>
            <span className="sub">Saved in this browser only. Export gives you text to send to someone else.</span>
          </div>
          ${transfer && html`<${Transfer} key=${transfer} mode=${transfer} plan=${plan} onLoad=${setPlan} onClose=${() => setTransfer(null)} />`}
        </section>
        <${AddForms} cur=${cur} onAdd=${add} />
        <section className="card">
          <h3>Steps</h3>
          <div>
            ${steps.length ? steps.map((s, i) => html`<${Step} key=${s.id} s=${s} i=${i} count=${steps.length} update=${p => update(i, p)} move=${by => move(i, by)} remove=${() => setSteps(steps.filter((_, j) => j !== i))} />`)
              : html`<p className="empty">No steps yet. Add a whole chain above, or build it one haul at a time.</p>`}
          </div>
        </section>
        <section className="card mapgrid">
          <${PlanMap} plan=${plan} />
          <div>
            <h3 style=${{ marginBottom: 10 }}>Player steps</h3>
            <div>
              ${playerSteps.length ? playerSteps.map(s => html`<div key=${s.id} className="pl-item"><b>Step ${steps.indexOf(s) + 1}. ${stepTitle(s)}</b>${s.asg && html`<div>Assigned to ${s.asg}</div>`}${s.note && html`<div>${s.note}</div>`}</div>`)
                : html`<p className="empty">No player steps yet. Set a step to Player or add a player task.</p>`}
            </div>
            <h3 style=${{ margin: '18px 0 8px' }}>Plan notes</h3>
            <textarea value=${plan.notes} onChange=${e => setPlan({ ...plan, notes: e.target.value.slice(0, 4000) })} aria-label="Plan notes" placeholder="Anything the whole team should know"></textarea>
          </div>
        </section>
      </div>`;
  }

  MT.Planner = Planner;
  MT.loadPlan = loadPlan;
  MT.savePlan = savePlan;
})();
