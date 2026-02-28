importScripts("https://cdn.jsdelivr.net/pyodide/v0.26.2/full/pyodide.js");

function sendPatch(patch, buffers, msg_id) {
  self.postMessage({
    type: 'patch',
    patch: patch,
    buffers: buffers
  })
}

async function startApplication() {
  console.log("Loading pyodide!");
  self.postMessage({type: 'status', msg: 'Loading pyodide'})
  self.pyodide = await loadPyodide();
  self.pyodide.globals.set("sendPatch", sendPatch);
  console.log("Loaded!");
  await self.pyodide.loadPackage("micropip");
  const env_spec = ['https://cdn.holoviz.org/panel/wheels/bokeh-3.6.0-py3-none-any.whl', 'https://cdn.holoviz.org/panel/1.5.2/dist/wheels/panel-1.5.2-py3-none-any.whl', 'pyodide-http==0.2.1', 'matplotlib', 'numpy']
  for (const pkg of env_spec) {
    let pkg_name;
    if (pkg.endsWith('.whl')) {
      pkg_name = pkg.split('/').slice(-1)[0].split('-')[0]
    } else {
      pkg_name = pkg
    }
    self.postMessage({type: 'status', msg: `Installing ${pkg_name}`})
    try {
      await self.pyodide.runPythonAsync(`
        import micropip
        await micropip.install('${pkg}');
      `);
    } catch(e) {
      console.log(e)
      self.postMessage({
	type: 'status',
	msg: `Error while installing ${pkg_name}`
      });
    }
  }
  console.log("Packages loaded!");
  self.postMessage({type: 'status', msg: 'Executing code'})
  const code = `
  \nimport asyncio\n\nfrom panel.io.pyodide import init_doc, write_doc\n\ninit_doc()\n\nimport panel as pn\nimport numpy as np\nimport matplotlib.pyplot as plt\n\npn.extension()\npn.config.sizing_mode = "stretch_both"\n\n# Huge full-screen layout - almost zero scrolling\npn.config.raw_css.append("""\n    .bk-root, html, body { height: 100% !important; margin: 0 !important; padding: 0 !important; }\n    .pnx-template .bk-main { height: calc(100vh - 50px) !important; overflow: hidden; }\n    .bk-plot { width: 100% !important; height: 100% !important; }\n""")\n\nassets = ['Tech Stocks', 'Bonds', 'Real Estate', 'Commodities', 'Crypto']\n\nmu = np.array([0.125, 0.040, 0.095, 0.055, 0.180])\nvols = np.array([0.26, 0.06, 0.19, 0.14, 0.48])\ncorr = np.array([\n    [1.00, -0.10, 0.35, 0.15, 0.65],\n    [-0.10, 1.00, -0.20, 0.25, 0.00],\n    [0.35, -0.20, 1.00, 0.30, 0.40],\n    [0.15, 0.25, 0.30, 1.00, 0.10],\n    [0.65, 0.00, 0.40, 0.10, 1.00]\n])\ncov_matrix = np.diag(vols) @ corr @ np.diag(vols)\nrf_rate = 0.03\n\ndef portfolio_calculation(weight_percents):\n    w = np.array(weight_percents) / 100.0\n    if abs(w.sum()) < 1e-6:\n        w = np.ones(5) / 5\n    else:\n        w = w / w.sum()\n    expected_return = float(w @ mu)\n    risk = float(np.sqrt(w.T @ cov_matrix @ w))\n    sharpe = (expected_return - rf_rate) / risk if risk > 0 else 0.0\n    return expected_return, risk, sharpe, w\n\n# ====================== UI ======================\nsliders = [pn.widgets.FloatSlider(name=f"{asset} (%)", start=0, end=100, value=20, step=0.5) for asset in assets]\n\ntotal_weight = pn.pane.Markdown("**Total weight:** 100.0 %")\n\n@pn.depends(*[s.param.value for s in sliders])\ndef update_total(*_):\n    total = sum(s.value for s in sliders)\n    total_weight.object = f"**Total weight:** {total:.1f} %"\n\nnormalize_btn = pn.widgets.Button(name="Normalize to 100%", button_type="primary", width=220)\n\ndef normalize(event):\n    total = sum(s.value for s in sliders)\n    if total > 0:\n        factor = 100.0 / total\n        for s in sliders:\n            s.value = round(s.value * factor, 1)\n\nnormalize_btn.on_click(normalize)\n\n@pn.depends(*[s.param.value for s in sliders])\ndef show_results(*values):\n    ret, vol, sharpe, norm_w = portfolio_calculation(values)\n    \n    metrics = pn.Row(\n        pn.Card(f"**{ret*100:,.1f}%**", title="Expected Return", styles={'color': '#22c55e', 'font-size': '1.8em'}),\n        pn.Card(f"**{vol*100:,.1f}%**", title="Risk (Volatility)", styles={'color': '#ef4444', 'font-size': '1.8em'}),\n        pn.Card(f"**{sharpe:.2f}**", title="Sharpe Ratio", styles={'font-size': '1.8em'}),\n        sizing_mode="stretch_width"\n    )\n    \n    fig, ax = plt.subplots(figsize=(9.5, 8.0))\n    ax.pie(norm_w * 100, labels=assets, autopct='%1.1f%%', startangle=90, textprops={'fontsize': 13})\n    ax.set_title("Portfolio Allocation", fontsize=18)\n    pie_pane = pn.pane.Matplotlib(fig, tight=True, sizing_mode="stretch_both")\n    plt.close(fig)\n    \n    weight_md = pn.pane.Markdown(\n        "### Normalized Weights\\n" +\n        "\\n".join([f"- **{a}**: {w*100:.1f}%" for a, w in zip(assets, norm_w)])\n    )\n    \n    return pn.Column(metrics, weight_md, pie_pane, sizing_mode="stretch_both")\n\n# ====================== LAYOUT ======================\nsidebar = pn.Column(\n    pn.pane.Markdown("### Asset Weights (%)"),\n    *sliders,\n    total_weight,\n    normalize_btn,\n    sizing_mode="stretch_height"\n)\n\nmain_content = pn.Column(\n    pn.pane.Markdown("""\n# Portfolio What-If Simulator\n\nMove sliders -> instant updates. Huge full-screen layout.\n    """),\n    show_results,\n    sizing_mode="stretch_both"\n)\n\napp = pn.template.FastListTemplate(\n    title="Portfolio Simulator",\n    sidebar=sidebar,\n    main=[main_content],\n    accent_base_color="#1e40af",\n    main_max_width="",        # full huge width\n    sidebar_width=300,\n    header_background="#1e40af"\n)\n\napp.servable()\n\nawait write_doc()
  `

  try {
    const [docs_json, render_items, root_ids] = await self.pyodide.runPythonAsync(code)
    self.postMessage({
      type: 'render',
      docs_json: docs_json,
      render_items: render_items,
      root_ids: root_ids
    })
  } catch(e) {
    const traceback = `${e}`
    const tblines = traceback.split('\n')
    self.postMessage({
      type: 'status',
      msg: tblines[tblines.length-2]
    });
    throw e
  }
}

self.onmessage = async (event) => {
  const msg = event.data
  if (msg.type === 'rendered') {
    self.pyodide.runPythonAsync(`
    from panel.io.state import state
    from panel.io.pyodide import _link_docs_worker

    _link_docs_worker(state.curdoc, sendPatch, setter='js')
    `)
  } else if (msg.type === 'patch') {
    self.pyodide.globals.set('patch', msg.patch)
    self.pyodide.runPythonAsync(`
    from panel.io.pyodide import _convert_json_patch
    state.curdoc.apply_json_patch(_convert_json_patch(patch), setter='js')
    `)
    self.postMessage({type: 'idle'})
  } else if (msg.type === 'location') {
    self.pyodide.globals.set('location', msg.location)
    self.pyodide.runPythonAsync(`
    import json
    from panel.io.state import state
    from panel.util import edit_readonly
    if state.location:
        loc_data = json.loads(location)
        with edit_readonly(state.location):
            state.location.param.update({
                k: v for k, v in loc_data.items() if k in state.location.param
            })
    `)
  }
}

startApplication()