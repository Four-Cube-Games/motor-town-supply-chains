// App shell: header, tabs, and the state shared between the three views.
(function () {
  'use strict';
  const rootEl = document.getElementById('root');
  if (!window.MT) {
    rootEl.innerHTML = '<p style="padding:24px;font-family:sans-serif">No data found. Run <code>node generator/generate.js</code> to create <code>app/data/guide.js</code>.</p>';
    return;
  }
  const { useState, useEffect } = React;
  const { G, C, html, houseCount, Explore, Planner, Flow, loadPlan, savePlan } = MT;

  const VIEWS = [['explore', 'Explore'], ['plan', 'Planner'], ['flow', 'Flow']];
  const defaultCargo = C.SteelCoil_10t ? 'SteelCoil_10t' : G.cargos[0].id;
  // The address is "#<cargo id>" in Explore, "#plan" or "#flow" otherwise, so a view can be linked to.
  function readHash() {
    let h = '';
    try { h = decodeURIComponent(location.hash.slice(1)); } catch (e) {}
    if (h === 'plan' || h === 'flow') return { view: h };
    return C[h] ? { view: 'explore', cargo: h } : {};
  }

  function App() {
    const [view, setView] = useState(() => readHash().view || 'explore');
    const [cargo, setCargo] = useState(() => readHash().cargo || defaultCargo);
    const [fac, setFac] = useState(null);
    const [plan, setPlan] = useState(loadPlan);
    const [flow, setFlow] = useState({ sel: null, aux: false, prop: false, hide: [], sort: 'auto' });

    useEffect(() => { savePlan(plan); }, [plan]);
    useEffect(() => { try { history.replaceState(null, '', '#' + (view === 'explore' ? encodeURIComponent(cargo) : view)); } catch (e) {} }, [view, cargo]);
    useEffect(() => {
      const onHash = () => { const h = readHash(); if (h.view) setView(h.view); if (h.cargo) { setCargo(h.cargo); setFac(null); } };
      addEventListener('hashchange', onHash);
      return () => removeEventListener('hashchange', onHash);
    }, []);

    const pickCargo = (id, keepFac) => { if (!C[id]) return; setCargo(id); if (!keepFac) setFac(null); };
    const sites = G.facilities.filter(f => !f.houses).length;

    return html`
      <div className="wrap">
        <header className="top">
          <h1>Motor Town Supply Chains</h1>
          <span className="sub">${G.cargos.filter(c => c.used).length} cargo types · ${sites} delivery sites · ${houseCount} houses · read from Steam build ${G.build}</span>
          <div className="tabs" role="tablist" aria-label="View">
            ${VIEWS.map(([id, name]) => html`<button key=${id} className="tab" role="tab" aria-selected=${view === id} onClick=${() => setView(id)}>${name}</button>`)}
          </div>
        </header>
        <div className=${'board' + (view === 'explore' ? '' : ' solo')}>
          ${view === 'explore' && html`<${Explore} cur=${cargo} fac=${fac} onCargo=${pickCargo} onFac=${setFac} onPlan=${() => setView('plan')} />`}
          ${view === 'plan' && html`<${Planner} plan=${plan} setPlan=${setPlan} cur=${cargo} />`}
          ${view === 'flow' && html`<${Flow} state=${flow} setState=${setFlow} />`}
        </div>
      </div>`;
  }

  ReactDOM.createRoot(rootEl).render(html`<${App} />`);
})();
