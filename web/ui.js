import { escape, format } from './chart.js';
import { families, formulas, formulaMarkup, modules } from './data.js';

const paths = {
  home: '<rect x="3" y="3" width="7" height="7" rx="1.2"/><rect x="14" y="3" width="7" height="7" rx="1.2"/><rect x="3" y="14" width="7" height="7" rx="1.2"/><rect x="14" y="14" width="7" height="7" rx="1.2"/>',
  data: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  activity: '<path d="M2 12h5l3-8 4 16 3-8h5"/>',
  fit: '<path d="M3 3v18h18M6 16c6-1 5-7 14-10"/><circle cx="8" cy="14" r="1"/><circle cx="14" cy="8" r="1"/><circle cx="19" cy="10" r="1"/>',
  blocks: '<rect x="8" y="3" width="8" height="6" rx="1"/><rect x="2" y="15" width="8" height="6" rx="1"/><rect x="14" y="15" width="8" height="6" rx="1"/><path d="M12 9v3M6 15v-3h12v3"/>',
  tree: '<rect x="8" y="2" width="8" height="6" rx="1"/><path d="M12 8v6m-7 2v-3h14v3"/><circle cx="5" cy="19" r="3"/><circle cx="19" cy="19" r="3"/>',
  network: '<circle cx="6" cy="7" r="3"/><circle cx="18" cy="7" r="3"/><circle cx="12" cy="18" r="3"/><path d="M9 7h6M7.6 9.6l2.8 5.8m6-5.8-2.8 5.8"/>',
  dice: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M7.5 7.5h0m9 0h0m-4.5 4.5h0m-4.5 4.5h0m9 0h0" stroke-width="3"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h0m0 6h0m0 6h0" /><path d="M3 6h0m0 6h0m0 6h0" stroke-width="3"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>',
  report: '<path d="M6 2h8l5 5v15H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm8 0v5h5M8 16h7M8 12h7"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  down: '<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 17v4h16v-4"/>',
  moon: '<path d="M20.5 15A8.6 8.6 0 0 1 9 3.5 8.8 8.8 0 1 0 20.5 15Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2m10-10h-2M4 12H2m17-7-1.5 1.5m-11 11L5 19M19 19l-1.5-1.5m-11-11L5 5"/>',
  book: '<path d="M12 6a6 6 0 0 0-5-3H3v16h4a6 6 0 0 1 5 3m0-16a6 6 0 0 1 5-3h4v16h-4a6 6 0 0 0-5 3V6"/>',
  check: '<path d="M4 12l5 5L20 6"/>',
  edit: '<path d="m15 4 5 5M4 20l4.5-.9L21 6.6 17.4 3 4.9 15.5Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M3 6h18m-16 0 1 15h12l1-15M9 6V3h6v3m-5 4v7m4-7v7"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  play: '<path d="M7 4l13 8-13 8z"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  reset: '<path d="M3 12a9 9 0 1 1 2.6 6.4M3 6v6h6"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
};

export function icon(name) {
  return '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">' + (paths[name] || paths.activity) + '</svg>';
}

export function button(label, action, type = '', symbol = '', attrs = '') {
  return '<button type="button" class="button ' + type + '" data-act="' + action + '" ' + attrs + '>'
    + (symbol ? icon(symbol) : '') + label + '</button>';
}

export function input(path, value, label, opts = {}) {
  const id = 'field-' + path.replaceAll('.', '-');
  const type = opts.type || 'number';
  return '<input id="' + escape(id) + '" data-bind="' + escape(path) + '" type="' + type + '" value="' + escape(value)
    + '" aria-label="' + escape(label) + '" ' + (type === 'number' ? 'step="' + (opts.step || 'any') + '"' : '')
    + (opts.min != null ? ' min="' + opts.min + '"' : '') + (opts.max != null ? ' max="' + opts.max + '"' : '')
    + (opts.classes ? ' class="' + opts.classes + '"' : '') + (opts.disabled ? ' disabled' : '')
    + (opts.placeholder ? ' placeholder="' + escape(opts.placeholder) + '"' : '') + '>';
}

export function field(path, value, label, opts = {}) {
  return '<label class="field ' + (opts.span ? 'span' : '') + '"><span>' + escape(label) + '</span>'
    + input(path, value, label, opts) + (opts.hint ? '<small>' + escape(opts.hint) + '</small>' : '') + '</label>';
}

export function selector(path, value, label, options, bare = false) {
  const base = '<select data-bind="' + escape(path) + '" aria-label="' + escape(label) + '">' + options.map(([key, title]) =>
    '<option value="' + escape(key) + '"' + (String(key) === String(value) ? ' selected' : '') + '>' + escape(title) + '</option>',
  ).join('') + '</select>';
  return bare ? base : '<label class="field"><span>' + escape(label) + '</span>' + base + '</label>';
}

export function check(path, value, label) {
  return '<label class="checkbox"><input type="checkbox" data-bind="' + escape(path) + '"' + (value ? ' checked' : '') + '>'
    + escape(label) + '</label>';
}

export function pane(title, body, actions = '', id = '') {
  return '<section class="card"' + (id ? ' id="' + id + '"' : '') + '><header class="card-header"><h2>' + title + '</h2>'
    + actions + '</header>' + body + '</section>';
}

export function body(content) { return '<div class="card-body">' + content + '</div>'; }
export function grid(content) { return '<div class="field-grid">' + content + '</div>'; }
export function alertBox() { return '<div id="page-error" class="alert" role="alert" hidden></div>'; }
export function empty(text) { return '<div class="empty">' + icon('activity') + escape(text) + '</div>'; }

export function specForm(value, path, unit) {
  const options = Object.entries(families).map(([id, [name]]) => [id, name]);
  return selector(path + '.family', value.family, '寿命分布', options)
    + families[value.family][1].map(([k, label]) => field(path + '.params.' + k, value.params[k],
      label + (k !== 'shape' ? ' / ' + unit : ''), k === 'scale' || k === 'shape' ? { min: .000000001 } : {})).join('')
    + ((value.family === 'normal' || value.family === 'weibull3' && Number(value.params.loc) < 0)
      ? '<div class="span">' + check(path + '.conditionPositive', value.conditionPositive, '使用 T > 0 条件寿命模型') + '</div>' : '');
}

export function formulaPanel(key) {
  const list = formulas[key] || [];
  if (!list.length) return '';
  return pane('计算公式', body('<div class="formula">' + list.map(([tex, plain], i) => {
    let markup = '<math display="inline" aria-label="' + escape(plain) + '">'
      + (formulaMarkup[key]?.[i] || '<mtext>' + escape(plain) + '</mtext>') + '</math>';
    if (window.katex) markup = window.katex.renderToString(tex, { throwOnError: false });
    return '<div class="formula-line">' + markup + '</div>';
  }).join('') + '<details><summary>查看 LaTeX 源码</summary><pre>' + escape(list.map(([tex]) => tex).join('\n\n')) + '</pre></details></div>'));
}

export function pageTitle(route, extra = '') {
  const m = modules[route];
  return '<header class="pagehead"><div><div class="eyebrow">' + (route === 'rbd' ? 'RBD'
    : route === 'fta' ? 'FTA' : route === 'markov' ? 'CTMC' : route === 'fmea' ? 'FMEA' : 'RELIABILITY LAB')
    + '</div><h1>' + m.label + '</h1><p>' + m.description + '</p></div><div class="flow">'
    + button('加载教学示例', 'example', '', 'book') + extra + '</div></header>';
}

export function chartBlock(chart, index) {
  return pane(escape(chart.title), '<div class="chart-inner" data-chart="' + index + '"></div>',
    '<div class="flow">' + button('', 'noop', 'icon-only slim ghost', 'reset', 'data-chart-reset title="重置缩放（Ctrl + 滚轮缩放）" aria-label="重置缩放"')
    + '<button class="button slim" type="button" data-chart-export="png">PNG</button>'
    + '<button class="button slim" type="button" data-chart-export="svg">SVG</button></div>');
}

export function records(headers, rows, classes = []) {
  return '<div class="table-wrap"><table class="read-table"><thead><tr>' + headers.map((h) => '<th scope="col">' + escape(h) + '</th>').join('')
    + '</tr></thead><tbody>' + rows.map((cells, i) => '<tr class="' + (classes[i] || '') + '">'
      + cells.map((cell) => '<td' + (typeof cell === 'number' ? ' class="num"' : '') + '>'
        + (cell?.html ?? escape(format(cell))) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
}

export function renderResult(key, stored) {
  if (!stored) return pane('计算结果', empty('设置参数并运行计算以查看结果。'));
  if (stored.stale) return pane('计算结果', empty('输入已更新，请重新计算。'));
  const data = stored.result;
  const entries = Object.entries(data.metrics || {});
  const metrics = entries.length ? pane('计算结果', body('<div class="kpis">' + entries.map(([label, value]) =>
    '<div class="kpi"><span>' + escape(label) + '</span><b>' + escape(format(value)) + '</b></div>').join('') + '</div>')) : '';
  let detail = '';
  if (data.courseTable?.rows?.length) {
    detail = pane('计算明细', records(data.courseTable.headers, data.courseTable.rows));
  }
  if (key === 'fit') {
    const rows = data.fits.map((r) => [r.name + (r.family === data.recommended ? ' · 推荐' : ''),
      Object.entries(r.params).map(([k, v]) => k + '=' + format(v)).join(' · '),
      r.aicc ?? r.aic ?? r.rmse, r.ks, r.ksP, r.chi, r.chiP,
      { html: button('应用到组件', 'use-fit', 'slim', 'arrow', 'data-fit="' + r.family + '"')
        + '<div class="hint">' + escape([r.notes, r.testNote].filter(Boolean).join(' ')) + '</div>' }]);
    detail = pane('候选模型 · ' + escape(data.criterion),
      records(['分布', '参数', data.criterion, 'K–S', 'K–S p', '卡方', '卡方 p', '应用和诊断'], rows,
        data.fits.map((r) => r.family === data.recommended ? 'selected-result' : '')));
  }
  if (data.cuts?.length) {
    detail += pane(data.noncoherent ? '带正反条件的最小逻辑项' : '最小割集', records(['条件', '概率'],
      data.cuts.map((r) => [r.terms.map((term) => term.fails ? term.event : '¬' + term.event).join(' ∧ ') || '恒成立', r.probability])));
  }
  if (data.importance?.length) {
    detail += pane('事件重要度', records(['事件', '失效概率', '结构', 'Birnbaum', '临界', 'Fussell–Vesely'],
      data.importance.map((r) => [r.event, r.probability, r.structural, r.birnbaum, r.critical, r.fv])));
  }
  if (data.stateResults) {
    detail += pane('状态概率', records(['状态', '任务时点', '稳态'],
      data.stateResults.map((r) => [r.name, r.transient, r.steady])));
  }
  if (data.fmea) {
    detail += pane('风险排序', records(['项目', '失效模式', '影响', '原因', '现有控制', 'S', 'O', 'D', 'RPN', '风险'],
      data.fmea.map((r) => [r.item, r.mode, r.effect, r.cause, r.control, r.s, r.o, r.d, r.rpn,
        { html: '<span class="badge ' + (r.risk === '高' ? 'danger' : r.risk === '中' ? 'warn' : '') + '">' + r.risk + '</span>' }]),
      data.fmea.map((r) => r.risk === '高' ? 'risk-high' : r.risk === '中' ? 'risk-medium' : '')));
  }
  if (data.allocation) {
    detail += pane('子系统分配', records(['子系统', '权重原值', '归一化权重', '分配失效率', '可靠度目标'],
      data.allocation.map((r) => [r.name, r.score, r.weight, r.rate, r.reliability])));
  }
  if (data.prediction) {
    detail += pane('元件预计', records(['类别', '数量', '基准率', '综合因子', '失效率 / 百万小时', '来源'],
      data.prediction.map((r) => [r.name, r.count, r.base, r.factor, r.rate, r.source])));
  }
  return metrics + detail + (data.charts || []).map(chartBlock).join('')
    + (data.notes?.length ? pane('适用条件与诊断', body(data.notes.map((line) => '<p class="note">' + escape(line) + '</p>').join(''))) : '');
}
