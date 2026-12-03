import { escape, format } from './chart.js';
import { examples, families, modules, structures } from './data.js';
import { entries, markovDiagram, rbdNetwork, treeDiagram } from './graph.js';
import { courseInputs } from './course-ui.js';
import { alertBox, body, button, check, empty, field, formulaPanel, grid, icon, input,
  pageTitle, pane, records, renderResult, selector, specForm } from './ui.js';

export const units = ['小时', '分钟', '秒', '天', '年', '次'];
export const labels = {
  exact: "完整", right: "右删失", interval: "区间删失",
  course: modules.course.label, metrics: modules.metrics.label, fit: modules.fit.label, rbd: modules.rbd.label, fta: modules.fta.label,
  markov: modules.markov.label, simulation: modules.simulation.label, fmea: modules.fmea.label,
  allocation: "可靠性分配", prediction: "可靠性预计",
};

function heroArt() {
  return '<svg viewBox="0 0 510 257" role="img" aria-label="串联组件和并联冗余结构示意图">'
    + '<defs><pattern id="hero-grid" width="22" height="22" patternUnits="userSpaceOnUse"><path d="M22 0H0v22" fill="none" stroke="#7fb39d" stroke-opacity=".15"/></pattern>'
    + '<linearGradient id="hero-fill" x2="0" y2="1"><stop stop-color="#80ecc3" stop-opacity=".22"/><stop offset="1" stop-color="#80ecc3" stop-opacity="0"/></linearGradient></defs>'
    + '<rect x="0" y="0" width="510" height="257" fill="url(#hero-grid)"/>'
    + '<path d="M43 205H475M43 205V78" stroke="#a3cdbc" stroke-opacity=".38"/>'
    + '<path d="M49 110C110 110 124 116 170 128S237 149 297 169 353 184 470 198V205H49Z" fill="url(#hero-fill)"/>'
    + '<path d="M49 110C110 110 124 116 170 128S237 149 297 169 353 184 470 198" stroke="#88d9bb" stroke-width="2" stroke-opacity=".72" fill="none"/>'
    + '<path d="M46 71H101M171 71H207V42H252M207 71V104H252M322 42H359V104H322M359 71H408M470 71H488" stroke="#8ddfbe" stroke-width="1.7" fill="none"/>'
    + '<g fill="#23574b" stroke="#86cdb1"><rect x="101" y="52" width="70" height="38" rx="7"/><rect x="252" y="24" width="70" height="38" rx="7"/><rect x="252" y="85" width="70" height="38" rx="7"/><rect x="400" y="52" width="70" height="38" rx="7"/></g>'
    + '<g fill="#daf5e9" font-family="Segoe UI, sans-serif" font-size="14" text-anchor="middle"><text x="136" y="76">A</text><text x="287" y="48">B₁</text><text x="287" y="109">B₂</text><text x="435" y="76">C</text></g>'
    + '<g fill="#a9cdbd" font-family="Segoe UI, sans-serif" font-size="11"><text x="48" y="228">0</text><text x="464" y="228">t</text><text x="49" y="101">R(t)</text></g>'
    + '<g fill="#baf1d8"><circle cx="46" cy="71" r="3"/><circle cx="207" cy="71" r="3"/><circle cx="359" cy="71" r="3"/><circle cx="488" cy="71" r="3"/><circle cx="297" cy="169" r="3.5"/></g>'
    + '<path d="M297 172v34" stroke="#91d2b6" stroke-dasharray="4 5"/></svg>';
}

export function home(state) {
  const statuses = Object.values(state.saved).filter((entry) => !entry.stale).length;
  const items = Object.keys(modules).filter((key) => key !== 'home').map((key) => {
    const m = modules[key];
    return '<a class="module-card" href="#' + key + '"><div class="flow between"><div class="module-icon">' + icon(m.icon)
      + '</div><span class="action-arrow">' + icon('arrow') + '</span></div><div><strong>' + m.label
      + '</strong><p>' + m.description + '</p></div></a>';
  }).join('');
  const summary = (symbol, value, label) => '<div class="summary"><div class="stamp">' + icon(symbol)
    + '</div><div><strong>' + escape(value) + '</strong><small>' + label + '</small></div></div>';
  return '<section class="hero"><div class="hero-copy"><div class="eyebrow">RELIABILITY LAB</div><h1>可靠性分析工作台</h1>'
    + '<p>从试验数据、寿命分布到系统失效分析。<br>在一个项目中建模、验证并导出结果。</p><div class="flow">'
    + '<a class="button primary" href="#data">' + icon('data') + '导入试验数据</a>'
    + button('运行完整示例', 'demo', 'hero-link', 'play') + '</div></div><figure class="hero-art">' + heroArt()
    + '</figure></section><div class="summary-grid">' + summary('data', state.rows.length + ' 条', '试验记录')
    + summary('check', statuses, '已保存分析结果') + summary('activity', state.unit, '项目默认时间单位')
    + '</div><div class="sectiontitle"><h2>分析模块</h2><p>从数据准备开始，或直达任一模块</p></div>'
    + '<div class="module-grid">' + items + '</div>';
}

export function editorTable(headers, rows) {
  return '<div class="table-wrap"><table class="editor-table"><thead><tr>'
    + headers.map((h) => '<th scope="col">' + escape(h) + '</th>').join('')
    + '</tr></thead><tbody>' + rows.map((row) => '<tr>' + row.map((cell) => '<td>' + cell + '</td>').join('') + '</tr>').join('')
    + '</tbody></table></div>';
}

export function dataScreen(state, ui) {
  const pageSize = 12;
  const max = Math.max(1, Math.ceil(state.rows.length / pageSize));
  const page = Math.min(max - 1, ui.dataPage);
  const kind = [["exact", "完整失效"], ["right", "右删失"], ["interval", "区间删失"], ["left", "左删失"]];
  const cells = state.rows.slice(page * pageSize, (page + 1) * pageSize).map((row, k) => {
    const index = k + page * pageSize, path = 'rows.' + index;
    return [
      input(path + '.id', row.id, '第 ' + (index + 1) + ' 条记录编号', { type: 'text', classes: 'id-input' }),
      selector(path + '.kind', row.kind, '观测类型', kind, true),
      input(path + '.lo', row.kind === 'left' ? 0 : row.lo, '时间或下界', { min: 0, disabled: row.kind === 'left' }),
      input(path + '.hi', row.hi, '区间上界', { min: 0, disabled: !['left','interval'].includes(row.kind) }),
      button('', 'data-delete', 'icon-only slim ghost danger', 'trash', 'data-index="' + index + '" aria-label="删除第 ' + (index + 1) + ' 条记录"'),
    ];
  });
  const table = cells.length ? editorTable(['试验编号', '观测类型', '时间或下界', '区间上界', '操作'], cells) : empty('导入文件或新增一条试验记录。');
  return pageTitle('data', button('导入文件', 'import-choose', 'primary', 'upload'))
    + '<div class="stack">' + alertBox() + pane('当前数据集', body(grid(
      field('datasetName', state.datasetName, '数据集名称', { type: 'text' })
      + selector('unit', state.unit, '数据及模型时间单位', units.map((u) => [u, u]))
      + '<span class="hint span">更改时间单位将按比例换算项目数据和模型参数。循环次数可由导入文件设置。</span>'
      + (state.datasetSource?.startsWith?.('https://www.xu-ancha.com/files/datasets/') ? '<span class="hint span"><a href="'+escape(state.datasetSource)+'" rel="noopener" target="_blank">查看作业 PPT 所列的原始数据来源</a></span>' : ''))),
    '<a class="button skin" href="#fit">' + icon('arrow') + '进入拟合</a>')
    + pane('试验记录 · ' + state.rows.length + ' 条', table + '<div class="table-tools flow between"><div class="flow">'
      + button('新增记录', 'data-add', '', 'plus') + button('CSV', 'data-export', 'slim', 'down', 'data-format="csv"')
      + button('Excel', 'data-export', 'slim', 'down', 'data-format="xlsx"') + '</div><div class="flow">'
      + button('上一页', 'data-page', 'slim', '', 'data-index="-1"' + (!page ? ' disabled' : ''))
      + '<span class="hint">' + (page + 1) + ' / ' + max + '</span>'
      + button('下一页', 'data-page', 'slim', '', 'data-index="1"' + (page >= max - 1 ? ' disabled' : ''))
      + '</div></div>', '<span class="badge neutral">' + state.unit + '</span>')
    + pane('删失记录格式', body('<p class="note">完整失效填写精确时间 t。右删失填写最后确认正常的时间 c。区间删失填写下界 L 和上界 U。左删失只填写发现已失效的上界 U，寿命起点约定为零。</p>'))
    + '</div>';
}

function runButton(key, ui, label = '运行计算') {
  const job = ui.job?.key === key;
  return '<div class="flow" style="margin-top:14px">' + button(label, 'run', 'primary', 'play',
    'data-key="' + key + '"' + (job ? ' disabled' : '')) + (job ? '<div class="job-panel"><progress max="1" value="'
      + ui.job.progress + '"></progress><span>' + escape(ui.job.message || '正在计算') + '</span>'
      + button('取消', 'cancel-job', 'slim') + '</div>' : '') + '</div>';
}

export function resultArea(key, state) {
  return '<div class="stack" id="results">' + renderResult(key, state.saved[key]) + '</div>';
}

export function courseScreen(state, ui) {
  return '<div class="page-head"><div><h1>课程实验</h1><p>S2–S9 课件计算与例题</p></div></div>'
    + '<div class="analysis-grid"><div class="stack">' + alertBox()
    + pane('实验设置',body(courseInputs(state)+runButton('course',ui))) + '</div>'
    + resultArea('course',state) + '</div>';
}

export function basicScreen(route, state, ui) {
  const m = state.metrics, f = state.fit, sim = state.simulation;
  let form, label;
  if (route === 'metrics') {
    form = grid(specForm(m.spec, 'metrics.spec', state.unit)
      + field('metrics.time', m.time, '任务时间 / ' + state.unit, { min: 0 })
      + field('metrics.horizon', m.horizon, '曲线终点 / ' + state.unit, { min: 0 })
      + (m.spec.family === 'exp' ? field('metrics.repairRate', m.repairRate, '修复率 μ / ' + state.unit + '⁻¹', { min: 0 }) : ''));
  } else if (route === 'fit') {
    const inspection = f.testDesign === 'inspection';
    form = '<p class="note">' + escape(state.datasetName) + ' · ' + state.rows.length + ' 条 · ' + state.unit
      + '　<a href="#data">编辑数据</a></p>' + grid(
      selector('fit.method', f.method, '估计方法', [['mle', '极大似然 MLE'], ['ls', '累积分布最小二乘']])
      + field('fit.alpha', f.alpha, '显著性水平 α', { min: .001, max: .25 })
      + field('fit.bootstrap', f.bootstrap, 'Bootstrap 次数', { min: 0, max: 1000, step: '1',
        hint: document.documentElement.dataset.runtime==='browser'
          ? '0 跳过检验，25–1000 启用。最多 1000 条样本可离线完成拟合与 Bootstrap。' : '0 跳过检验，25–1000 启用。' })
      + field('fit.seed', f.seed, '随机种子', { min: 0, step: '1' })
      + field('fit.locationMin', f.locationMin, '三参数位置下限 / ' + state.unit)
      + selector('fit.testDesign', f.testDesign, '删失观察规则', [['auto', '自动识别统一截止'], ['fixed', '统一截止时间'],
        ['inspection', '定期巡检'], ['unknown', '其他删失规则']])
      + (f.testDesign === 'fixed' ? field('fit.testEnd', f.testEnd, '截止时间 / ' + state.unit, { min: 0 })
        : inspection ? field('fit.inspectionText', f.inspectionText, '巡检时点（逗号分隔）', { span: true, type: 'text' }) : ''))
      + '<div class="checkgrid" style="margin-top:11px">' + Object.entries(families).map(([key, [name]]) =>
        check('candidate.' + key, f.families.includes(key), name)).join('') + '</div>';
    label = '开始拟合';
  } else {
    form = '<p class="note">使用当前可靠性框图。任务时间为 ' + escape(state.rbd.time) + ' ' + state.unit
      + '。<br><a href="#rbd">编辑系统模型与任务时间</a></p>' + grid(
      field('simulation.count', sim.count, '仿真次数', { min: 100, max: 1000000, step: '1' })
      + field('simulation.seed', sim.seed, '随机种子', { min: 0, step: '1' })
      + field('simulation.confidence', sim.confidence, '置信水平', { min: .5, max: .999 }));
    label = '运行仿真';
  }
  return pageTitle(route) + '<div class="analysis-grid"><div class="stack">' + alertBox()
    + pane('分析设置', body(form + runButton(route, ui, label))) + formulaPanel(route) + '</div>'
    + resultArea(route, state) + '</div>';
}

function graphButtons() {
  return '<div class="flow">' + button('−', 'graph-zoom', 'slim', '', 'data-delta="-0.15" aria-label="缩小画布"')
    + button('+', 'graph-zoom', 'slim', '', 'data-delta="0.15" aria-label="放大画布"')
    + button('', 'graph-reset', 'slim icon-only', 'reset', 'aria-label="重置画布"') + '</div>';
}

export function treeScreen(route, state, ui) {
  const x = state[route], all = entries(x.root, route + '.root');
  const selected = all.find((value) => value.node.id === ui.selected[route]) || all[0];
  const { node, path, parent } = selected;
  const leaf = ['component', 'event'].includes(node.kind);
  const kinds = route === 'rbd' ? ['series', 'parallel', 'vote', 'cold', 'hot', 'component'] : ['or', 'and', 'vote', 'xor', 'event'];
  const opts = kinds.map((k) => [k, route === 'fta' && k === 'vote' ? '表决门' : structures[k]]);
  const kids = node.children || [];
  const descendants = new Set(entries(node, '').map((entry) => entry.node.id));
  const parentOptions = all.filter((entry) => !descendants.has(entry.node.id)
    && !['component', 'event'].includes(entry.node.kind)
    && (entry.node.kind !== 'cold' || node.kind === 'component')).map((entry) => [entry.node.id, entry.node.name]);
  let fields = field(path + '.name', node.name, parent ? '节点名称' : route === 'fta' ? '顶事件名称' : '系统名称', { type: 'text', span: true });
  fields += selector(path + '.kind', node.kind, '节点类型', leaf ? opts.filter(([k]) => k === node.kind) : opts.filter(([k]) => !['component', 'event'].includes(k)));
  if (node.kind === 'vote') fields += field(path + '.k', node.k, '表决阈值 k', { min: 1, max: Math.max(1, kids.length), step: '1' });
  if (node.kind === 'cold') fields += field(path + '.coverage', node.coverage ?? 1, '单次切换成功率', { min: 0, max: 1 });
  if (node.kind === 'event') fields += field(path + '.event', node.event, '基本事件 ID', { type: 'text' })
    + field(path + '.probability', node.probability, '失效概率 q', { min: 0, max: 1 });
  if (node.kind === 'component') fields += selector(path + '.source', node.source, '参数来源',
    [['distribution', '寿命分布'], ['point', '单时点可靠度']])
    + (node.source === 'point' ? field(path + '.reliability', node.reliability, '任务可靠度 R', { min: 0, max: 1 })
      : specForm(node.spec, path + '.spec', state.unit));
  let controls = '';
  if (!leaf) {
    controls += '<div class="node-controls">' + grid(selector('ui.newKind', ui.newKind[route] || kinds.at(-1), '添加子节点', node.kind === 'cold' ? [['component', '组件']] : opts)
      + '<div class="field"><span>&nbsp;</span>' + button('添加节点', 'node-add', 'skin', 'plus') + '</div>') + '</div>';
  }
  if (parent) {
    controls += '<div class="node-controls">' + (parentOptions.length ? grid(
      selector('ui.moveTarget', parentOptions.some(([id]) => id === ui.moveTarget) ? ui.moveTarget : parent.id, '连接到上级', parentOptions)
      + '<div class="field"><span>&nbsp;</span>' + button('更新连接', 'node-connect', '') + '</div>') : '')
      + '<div class="flow" style="margin-top:9px">' + button('前移', 'node-order', 'slim', '', 'data-delta="-1"')
      + button('后移', 'node-order', 'slim', '', 'data-delta="1"')
      + button('删除节点', 'node-delete', 'danger slim', 'trash') + '</div></div>';
  }
  const intro = route === 'rbd' ? '点击节点编辑参数。拖动调整排版，用属性面板更新连接和储备顺序。' : '点击门或事件编辑。异或门在奇数个输入发生时触发；重复基本事件使用相同 ID。';
  const preview = route === 'rbd' && ui.rbdPreview;
  const context = route === 'rbd' ? grid(field('rbd.time', x.time, '任务时间 / ' + state.unit, { min: 0 })
    + field('rbd.horizon', x.horizon, '曲线终点 / ' + state.unit, { min: 0 })) : '';
  return pageTitle(route) + '<div class="stack">' + alertBox() + '<div class="builder-grid"><div class="stack">'
    + pane(preview ? '可靠性框图预览' : '建模画布', '<div class="drawing" id="drawing">'
      + (preview ? rbdNetwork(x.root, ui.zoom[route]) : treeDiagram(x.root, route, state.positions[route], node.id, ui.zoom[route]))
      + '</div>' + body('<p class="hint">' + (preview ? '按串联、并联、表决和储备规则绘制当前模型。' : intro) + '</p>'),
    '<div class="flow">' + (route === 'rbd' ? button(preview ? '编辑结构' : '框图预览', 'rbd-preview', 'slim') : '') + graphButtons() + '</div>')
    + formulaPanel(route) + '</div><div class="stack">' + pane('节点属性', body(grid(fields) + controls))
    + pane('求解设置', body(context + runButton(route, ui))) + '</div></div>' + resultArea(route, state) + '</div>';
}

export function markovScreen(state, ui) {
  const m = state.markov, selected = Number(ui.selected.markov ?? 0);
  const opts = m.states.map((s, i) => [i, s.name || '状态 ' + (i + 1)]);
  const draft = ui.edgeDraft;
  const fields = editorTable(['状态', '初始概率', '工作', '操作'], m.states.map((r, i) => [
    input('markov.states.' + i + '.name', r.name, '状态名称', { type: 'text' }),
    input('markov.states.' + i + '.initial', r.initial, '初始状态概率', { min: 0, max: 1 }),
    check('markov.states.' + i + '.up', r.up, '工作'),
    button('', 'state-delete', 'icon-only slim danger ghost', 'trash', 'data-index="' + i + '" aria-label="删除状态"' + (m.states.length === 1 ? ' disabled' : '')),
  ]));
  const matrix = editorTable(['起点', ...m.states.map((s) => s.name)], m.matrix.map((r, i) => [
    escape(m.states[i].name), ...r.map((v, j) => input('markov.matrix.' + i + '.' + j,
      i === j && !m.explicitDiagonal ? -r.reduce((sum, val, k) => k === i ? sum : sum + Number(val), 0) : v,
      m.states[i].name + ' → ' + m.states[j].name, { disabled: i === j && !m.explicitDiagonal, min: i === j ? undefined : 0 })),
  ]));
  return pageTitle('markov') + '<div class="stack">' + alertBox() + '<div class="builder-grid"><div class="stack">'
    + pane('状态转移图', '<div class="drawing" id="drawing">' + markovDiagram(m, state.positions.markov,
      selected, ui.zoom.markov) + '</div>' + body('<p class="hint">拖动状态调整布局。点击箭头可编辑转移率。</p>'), graphButtons())
    + pane('生成矩阵 Q', matrix + '<div class="table-tools">' + check('markov.explicitDiagonal', m.explicitDiagonal, '手动输入对角线') + '</div>')
    + formulaPanel('markov') + '</div><div class="stack">'
    + pane('状态与初始条件', fields, button('添加状态', 'state-add', 'slim', 'plus'))
    + pane('添加或编辑转移', body(grid(selector('ui.edgeFrom', draft.from, '起点', opts)
      + selector('ui.edgeTo', draft.to, '终点', opts)
      + field('ui.edgeRate', draft.rate, '转移率 / ' + state.unit + '⁻¹', { min: 0 })
      + '<div class="field"><span>&nbsp;</span>' + button('保存转移', 'edge-save', 'skin') + '</div>')))
    + pane('求解设置', body(grid(field('markov.time', m.time, '任务时间 / ' + state.unit, { min: 0 })
      + field('markov.horizon', m.horizon, '曲线终点 / ' + state.unit, { min: 0 })) + runButton('markov', ui)))
    + '</div></div>' + resultArea('markov', state) + '</div>';
}

function rowDelete(key, i) {
  return button('', 'row-delete', 'icon-only slim ghost danger', 'trash', 'data-key="' + key + '" data-index="' + i + '" aria-label="删除第 ' + (i + 1) + ' 行"');
}

export function liveFmea(fmea) {
  const valid = (value, lo, hi) => typeof value === 'number' && Number.isInteger(value) && value >= lo && value <= hi;
  if (!valid(fmea.high, 1, 1000) || !valid(fmea.medium, 1, fmea.high)) return empty('请核对风险阈值。');
  const rows = fmea.rows.filter((row) => row.mode.trim() && [row.s, row.o, row.d].every((v) => valid(v, 1, 10)))
    .map((row) => ({ ...row, rpn: row.s * row.o * row.d }))
    .sort((a, b) => b.rpn - a.rpn || b.s - a.s);
  const level = (row) => row.rpn >= fmea.high ? '高' : row.rpn >= fmea.medium ? '中' : '低';
  if (!rows.length) return empty('填写失效模式及 1–10 分的 S、O、D 后，风险排序会自动更新。');
  return records(['失效模式', 'S', 'O', 'D', 'RPN', '风险等级'],
    rows.map((r) => [r.mode, r.s, r.o, r.d, r.rpn, level(r)]),
    rows.map((r) => level(r) === '高' ? 'risk-high' : level(r) === '中' ? 'risk-medium' : ''));
}

export function tableScreen(route, state, ui) {
  const key = route === 'fmea' ? 'fmea' : ui.designTab;
  const p = state[key];
  let headers, fields, settings;
  if (key === 'fmea') {
    fields = ['item', 'mode', 'effect', 'cause', 'control', 's', 'o', 'd'];
    headers = ['项目', '失效模式', '影响', '原因', '现有控制', 'S', 'O', 'D'];
    settings = grid(field('fmea.high', p.high, '高风险阈值', { min: 1, max: 1000, step: '1' })
      + field('fmea.medium', p.medium, '中风险阈值', { min: 1, max: 1000, step: '1' }));
  } else if (key === 'allocation') {
    fields = ['name', ...(p.method === 'agree' ? ['parts', 'importance'] : p.method === 'score'
      ? ['complexity', 'technology', 'environment', 'duty'] : [])];
    headers = ['子系统', ...(p.method === 'agree' ? ['元件数', '重要度']
      : p.method === 'score' ? ['复杂度', '技术风险', '环境', '工作负荷'] : [])];
    settings = grid(selector('allocation.method', p.method, '分配方法', [['equal', '等分配'], ['agree', 'AGREE（课程）'], ['score', '评分分配']])
      + field('allocation.time', p.time, '任务时间 / ' + state.unit, { min: 0 })
      + field('allocation.target', p.target, '系统可靠度目标', { min: 0, max: 1 }));
  } else {
    const acceleration = p.stressModel === 'acceleration';
    const stressFields = acceleration ? ['environment', 'tempRef', 'tempOp', 'activation', 'stressRatio', 'stressExponent']
      : ['environment', 'temperature', 'stress'];
    const stressHeaders = acceleration ? ['环境', '基准温度 °C', '工作温度 °C', '活化能 eV', '工作 / 基准应力', '应力指数']
      : ['环境', '温度因子', '应力因子'];
    fields = ['name', 'count', 'base', 'quality', ...(p.method === 'stress' ? stressFields : []), 'source'];
    headers = ['类别', '数量', '基准率 / 百万小时', '质量', ...(p.method === 'stress' ? stressHeaders : []), '系数来源'];
    settings = grid(selector('prediction.method', p.method, '预计方法', [['count', '元器件计数法'], ['stress', '应力分析法']])
      + field('prediction.time', p.time, '任务时间 / 小时', { min: 0 })
      + (p.method === 'stress' ? selector('prediction.stressModel', p.stressModel || 'manual', '温度与应力系数',
        [['manual', '输入参考因子'], ['acceleration', 'Arrhenius 与幂函数']]) : ''));
  }
  const table = editorTable([...headers, ...(key === 'fmea' ? ['RPN'] : []), '操作'], p.rows.map((row, i) => {
    return [...fields.map((k, j) => input(key + '.rows.' + i + '.' + k, row[k], headers[j],
      ['name', 'item', 'mode', 'effect', 'cause', 'control', 'source'].includes(k) ? { type: 'text', classes: 'id-input' }
        : { min: ['tempRef', 'tempOp'].includes(k) ? -273.14 : 0 })),
    ...(key === 'fmea' ? ['<span class="badge neutral" data-rpn="' + i + '">' + format(Number(row.s) * Number(row.o) * Number(row.d)) + '</span>'] : []),
    rowDelete(key, i)];
  }));
  const tabs = route === 'design' ? '<div class="tabs" role="group" aria-label="分配与预计">'
    + ['allocation', 'prediction'].map((k) => '<button class="tab' + (k === key ? ' active' : '')
      + '" data-act="design-tab" data-key="' + k + '">' + labels[k] + '</button>').join('') + '</div>' : '';
  return pageTitle(route) + tabs + '<div class="stack">' + alertBox()
    + pane('分析设置', body(settings + runButton(key, ui))) + pane(key === 'fmea' ? '失效模式表' : '器件与子系统',
      table, button('新增一行', 'row-add', 'slim', 'plus', 'data-key="' + key + '"'))
    + (key === 'fmea' ? pane('实时风险排序', '<div id="fmea-live">' + liveFmea(p) + '</div>') : '')
    + resultArea(key, state) + formulaPanel(key) + '</div>';
}

export function reportScreen(state, ui) {
  const valid = Object.keys(labels).filter((key) => state.saved[key] && !state.saved[key].stale);
  const selected = state.report.included === null ? valid : valid.filter((key) => state.report.included.includes(key));
  const options = valid.map((key) => check('reportInclude.' + key, selected.includes(key), labels[key])).join('');
  const summary = selected.map((key) => {
    const result = state.saved[key].result;
    const data = Object.entries(result.metrics || {}).map(([name, val]) => [name, val]);
    return '<details class="report-section" open><summary>' + labels[key] + '</summary>' + records(['指标', '数值'], data) + '</details>';
  }).join('');
  return pageTitle('report') + '<div class="analysis-grid"><div class="stack">' + alertBox() + pane('报告设置',
    body(grid(field('report.title', state.report.title, '报告标题', { type: 'text', span: true }))
      + '<label class="field" style="margin:12px 0"><span>分析结论或备注</span><textarea data-bind="report.summary">'
      + escape(state.report.summary) + '</textarea></label><div class="checkgrid">' + options + '</div>'
      + (!valid.length ? '<p class="hint">分析完成后可在这里选择结果。</p>' : '')
      + '<div class="flow" style="margin-top:15px">' + button('导出 PDF', 'report-export', 'primary', 'down',
        'data-format="pdf"' + (!selected.length || ui.exporting ? ' disabled' : ''))
      + button('导出 Word', 'report-export', '', 'down', 'data-format="docx"' + (!selected.length || ui.exporting ? ' disabled' : ''))
      + (ui.exporting ? '<span class="hint">正在生成报告…</span>' : '') + '</div>')) + '</div>'
    + '<div class="stack">' + pane('报告预览', body('<h3 id="preview-title">' + escape(state.report.title) + '</h3>'
      + '<p class="hint">' + escape(state.project) + ' · ' + escape(state.datasetName) + ' · ' + selected.length + ' 个分析章节</p>'
      + (summary || empty('还没有可汇总的分析结果。')))) + '</div></div>';
}

export function exampleDialog(route) {
  return '<p class="note">' + escape(examples[route] || examples.report) + '</p>';
}
