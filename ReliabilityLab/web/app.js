import { download, escape, format, mountChart } from './chart.js';
import { completeRows, exampleRows, families, formulas, fresh, intervalRows, modules, navGroups, pointComponent,
  spec, structures } from './data.js';
import { entries, installGraph, markovDiagram, rbdNetwork, treeDiagram } from './graph.js';
import { basicScreen, dataScreen, exampleDialog, home, labels, liveFmea, markovScreen, reportScreen, resultArea,
  tableScreen, treeScreen } from './screens.js';
import { button, icon, records } from './ui.js';
import { courseScreen } from './screens.js';
import { exerciseDefaults, exercises } from './course-ui.js';
import { projectExamples } from './project-examples.js';
import { browserApi } from './browser-api.js';
import { printReport } from './browser-report.js';

const app = document.querySelector('#app');
const INITIAL = fresh();
const dbName = 'reliability-lab';
let state = fresh(), database = null;
let route;
let toastTimer, saveTimer;
let importFile, importPreview, focusAfterRender;
const ui = {
  selected: {}, zoom: { rbd: 1, fta: 1, markov: 1 }, newKind: {}, moveTarget: '',
  dataPage: 0, designTab: 'allocation', edgeDraft: { from: 0, to: 1, rate: .01 },
  openMenu: false, export: false, job: null, exampleChoice: 'nist', error: '', demo: false,
};

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('reliability-theme', theme); } catch { /* Storage is optional for themes. */ }
}
try { setTheme(localStorage.getItem('reliability-theme') || 'light'); } catch { setTheme('light'); }

function getRoute() {
  const current = location.hash.slice(1);
  return Object.hasOwn(modules, current) ? current : 'home';
}
const activeKey = () => route === 'design' ? ui.designTab : route;
const currentTree = () => {
  const all = entries(state[route].root, route + '.root');
  return { all, selected: all.find(({ node }) => node.id === ui.selected[route]) || all[0] };
};

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('project');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function dbRead(db) {
  return new Promise((resolve, reject) => {
    const event = db.transaction('project').objectStore('project').get('active');
    event.onsuccess = () => resolve(event.result);
    event.onerror = () => reject(event.error);
  });
}

function persist() {
  clearTimeout(saveTimer);
  if (!database) return;
  const badge = document.querySelector('.save-state');
  if (badge) badge.innerHTML = icon('activity') + '保存中';
  saveTimer = setTimeout(() => {
    const tx = database.transaction('project', 'readwrite');
    tx.objectStore('project').put(state, 'active');
    tx.oncomplete = () => {
      const current = document.querySelector('.save-state');
      if (current) current.innerHTML = icon('check') + '已保存';
    };
    tx.onerror = () => notify('浏览器存储失败，可通过顶部按钮备份项目。', true);
  }, 110);
}

function notify(message, failure = false) {
  const el = document.querySelector('#toast');
  el.textContent = message;
  el.classList.toggle('failure', failure);
  el.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('visible'), 3700);
}

function showError(message) {
  ui.error = String(message);
  const box = document.querySelector('#page-error');
  if (box) {
    box.hidden = false;
    box.textContent = ui.error;
  } else {
    notify(ui.error, true);
  }
}

function clearError() {
  ui.error = '';
  const box = document.querySelector('#page-error');
  if (box) { box.hidden = true; box.textContent = ''; }
}

function sidebar() {
  return '<aside class="sidebar' + (ui.openMenu ? ' open' : '') + '"><div class="brand"><div class="brandlogo">'
    + icon('activity') + '</div><div><strong>可靠性分析工具</strong><small>RELIABILITY LAB</small></div></div>'
    + '<nav class="nav" aria-label="分析导航">' + navGroups.map(([group, keys]) =>
      '<div class="navgroup"><div class="navlabel">' + group + '</div>' + keys.map((key) => {
        const { label, icon: symbol } = modules[key], current = key === route;
        return '<a class="navitem' + (current ? ' active' : '') + '" href="#' + key + '"'
          + (current ? ' aria-current="page"' : '') + '>' + icon(symbol) + label
          + (current ? '<span class="navdot"></span>' : '') + '</a>';
      }).join('') + '</div>').join('') + '</nav>'
    + '<div class="sidebottom"><span class="livedot"></span>本地分析工作台</div></aside>';
}

function shell(content) {
  const isDark = document.documentElement.dataset.theme === 'dark';
  return sidebar() + '<div class="main"><header class="toolbar"><div class="crumbs">'
    + button('', 'menu', 'icon-only ghost menu-button', 'menu', 'aria-label="切换导航"')
    + '<span class="project-crumb">' + escape(state.project) + '</span><span class="crumbsep">/</span><strong>'
    + modules[route].label + '</strong></div><div class="toolbar-actions"><span class="save-state">'
    + (database ? icon('check') + '本地自动保存' : '仅当前会话') + '</span>'
    + button('<span class="backup-label">项目</span>', 'project', 'slim', 'copy', 'aria-label="项目备份与恢复"')
    + button('', 'theme', 'icon-only', isDark ? 'sun' : 'moon', 'aria-label="切换明暗主题"')
    + '</div></header><main class="workspace" id="workspace">' + content + '</main></div><dialog class="dialog" id="dialog"></dialog>';
}

function enableCharts() {
  const saved = state.saved[activeKey()];
  if (!saved || saved.stale) return;
  document.querySelectorAll('[data-chart]').forEach((host) => {
    const chart = saved.result.charts?.[Number(host.dataset.chart)];
    if (chart) mountChart(host, chart, activeKey() === 'prediction' ? '小时' : state.unit);
  });
}

function render() {
  const prior = document.activeElement;
  const path = prior?.dataset?.bind;
  route = getRoute();
  let content;
  if (route === 'home') content = home(state);
  else if (route === 'course') content = courseScreen(state, ui);
  else if (route === 'data') content = dataScreen(state, ui);
  else if (route === 'rbd' || route === 'fta') content = treeScreen(route, state, ui);
  else if (route === 'markov') content = markovScreen(state, ui);
  else if (route === 'fmea' || route === 'design') content = tableScreen(route, state, ui);
  else if (route === 'report') content = reportScreen(state, ui);
  else content = basicScreen(route, state, ui);
  app.innerHTML = shell(content);
  document.title = modules[route].label + ' · Reliability Lab';
  if (ui.error) showError(ui.error);
  enableCharts();
  wireGraph();
  if (focusAfterRender || path) {
    const focus = focusAfterRender || path;
    focusAfterRender = null;
    document.querySelector('[data-bind="' + CSS.escape(focus) + '"]')?.focus({ preventScroll: true });
  }
}

function wireGraph() {
  const drawing = document.querySelector('#drawing');
  if (drawing && !(route === 'rbd' && ui.rbdPreview)) installGraph(drawing, state.positions[route], ui.zoom[route],
    (id) => { ui.selected[route] = id; ui.moveTarget = ''; render(); },
    (id) => { ui.selected[route] = id; persist(); render(); },
    route === 'markov' ? (pair) => selectEdge(...pair) : null);
}

function redraw() {
  const drawing = document.querySelector('#drawing');
  if (!drawing) return;
  const left = drawing.scrollLeft, top = drawing.scrollTop;
  drawing.innerHTML = route === 'markov'
    ? markovDiagram(state.markov, state.positions.markov, ui.selected.markov ?? 0, ui.zoom.markov)
    : route === 'rbd' && ui.rbdPreview ? rbdNetwork(state.rbd.root, ui.zoom.rbd)
      : treeDiagram(state[route].root, route, state.positions[route], currentTree().selected.node.id, ui.zoom[route]);
  drawing.scrollTo(left, top);
  wireGraph();
}

function refreshResult(key) {
  if (activeKey() !== key) return;
  const host = document.querySelector('#results');
  if (host && state.saved[key]?.stale) host.outerHTML = resultArea(key, state);
}

function payload(key) {
  if (key === 'course') return { ...state.course, rows: state.rows, tree: state.fta.root };
  if (key === 'fit') {
    return { ...state.fit, rows: state.rows, inspection: state.fit.inspectionText.split(/[,\s，]+/).filter(Boolean).map(Number) };
  }
  if (key === 'simulation') return { ...state.rbd, ...state.simulation };
  return state[key];
}

async function api(action, data, binary = false) {
  if (document.documentElement.dataset.runtime === 'browser') return browserApi(action,data,binary);
  let response;
  try {
    response = await fetch('/api/' + action, data === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
  } catch {
    throw new Error('无法连接本地计算引擎。请确认启动窗口仍在运行。');
  }
  if (!response.ok) {
    const message = await response.json().catch(() => ({}));
    throw new Error(message.error || ('本地接口返回 ' + response.status));
  }
  return binary ? response.blob() : response.json();
}

const asyncKeys = new Set(['fit', 'simulation']);

function snapshotContext(key, inputData, unit) {
  const v = inputData;
  const context = ['项目时间单位：' + unit];
  if (key === 'course') context.push(exercises[v.exercise].name);
  if (['course', 'fit'].includes(key) && state.datasetSource) context.push('示例数据来源：' + state.datasetSource);
  if (key === 'fit') {
    context.push('样本：' + state.datasetName + '，记录 ' + v.rows.length + ' 条。',
      '估计方法：' + (v.method === 'mle' ? '最大似然' : '累积分布最小二乘') + '，显著性水平 ' + v.alpha + '，Bootstrap ' + v.bootstrap + ' 轮，随机种子 ' + v.seed + '。');
  }
  if (Object.hasOwn(v, 'time')) context.push('任务时间：' + v.time + ' ' + (key === 'prediction' ? '小时' : unit));
  if (key === 'metrics') context.push('分布：' + families[v.spec.family][0] + '。参数 ' + Object.entries(v.spec.params)
    .map(([key, value]) => key + '=' + format(value)).join('，') + '。');
  if (key === 'fta' || key === 'rbd' || key === 'simulation') {
    context.push(...entries(v.root, '').map(({ node, level }) => '　'.repeat(level) + '[' + structures[node.kind] + '] '
      + node.name + (node.kind === 'event' ? '，' + node.event + '，q=' + node.probability
        : node.kind === 'component' ? '，' + (node.source === 'point' ? 'R=' + node.reliability : families[node.spec.family][0] + '，'
          + Object.entries(node.spec.params).map(([k, x]) => k + '=' + format(x)).join('，'))
          : node.kind === 'vote' ? '，k=' + node.k : '')));
  }
  if (key === 'markov') context.push(...v.states.map((s, i) => s.name + '，初始概率 ' + s.initial + '，'
    + (s.up ? '工作' : '失效') + '，非对角转移率 ' + v.matrix[i].map((r, j) => i === j ? '—' : String(r)).join(' / ')));
  return context;
}

async function calculate(key, options = {}) {
  const data = structuredClone(payload(key));
  const signature = JSON.stringify(data);
  const localContext = snapshotContext(key, data, state.unit);
  if (ui.job) throw new Error('已有计算正在进行。');
  ui.job = { key, progress: 0, message: '正在计算…' };
  if (!options.silent) { clearError(); render(); }
  try {
    let result;
    if (asyncKeys.has(key)) {
      let status = await api(key, data);
      ui.job.id = status.id;
      while (['queued', 'running'].includes(status.state)) {
        ui.job.progress = status.progress;
        ui.job.message = status.message;
        const progress = document.querySelector('.job-panel progress');
        if (progress) { progress.value = status.progress; progress.nextElementSibling.textContent = status.message; }
        await new Promise((resolve) => setTimeout(resolve, 275));
        status = await api('jobs/' + status.id);
      }
      if (status.state === 'cancelled') {
        notify('计算已取消。');
        return;
      }
      if (status.state !== 'done') throw new Error(status.message || '计算未完成');
      result = status.result;
    } else result = await api(key, data);
    if (signature !== JSON.stringify(payload(key))) {
      notify('计算期间输入已变更，请重新运行。', true);
      return;
    }
    state.saved[key] = { result, context: localContext, stale: false };
    persist();
    if (!options.silent) notify('计算完成。');
    return result;
  } finally {
    ui.job = null;
    if (!options.silent) render();
  }
}

function logEdit(key) {
  const affected = key === 'rows' ? ['fit', 'course'] : key === 'rbd' ? ['rbd', 'simulation']
    : key === 'fta' ? ['fta','course'] : [key];
  for (const name of affected) {
    if (state.saved[name]) {
      state.saved[name].stale = true;
      refreshResult(name);
    }
  }
  persist();
}

function assign(path, value) {
  const places = path.split('.');
  let obj = state;
  for (const name of places.slice(0, -1)) obj = obj[name];
  obj[places.at(-1)] = value;
}

const factorHours = { 秒: 1 / 3600, 分钟: 1 / 60, 小时: 1, 天: 24, 年: 8760 };
function changeUnit(next) {
  if (next === state.unit) return;
  const factor = factorHours[state.unit] / factorHours[next];
  if (!Number.isFinite(factor)) throw new Error('时间单位与循环次数不能直接换算，请导入采用目标单位的数据。');
  function scale(obj, key, multiplier = factor) {
    if (obj[key] !== '' && Number.isFinite(Number(obj[key]))) obj[key] = Number(obj[key]) * multiplier;
  }
  function scaleSpec(model) {
    scale(model.params, 'scale');
    if (Object.hasOwn(model.params, 'loc')) scale(model.params, 'loc');
  }
  for (const r of state.rows) { scale(r, 'lo'); scale(r, 'hi'); }
  for (const key of ['metrics', 'rbd', 'markov', 'allocation']) {
    scale(state[key], 'time');
    if (state[key].horizon != null) scale(state[key], 'horizon');
  }
  scale(state.metrics, 'repairRate', 1 / factor);
  scaleSpec(state.metrics.spec);
  scale(state.fit, 'testEnd');
  scale(state.fit, 'locationMin');
  state.fit.inspectionText = state.fit.inspectionText.split(/[,\s，]+/).filter(Boolean).map((v) => Number(v) * factor).join(',');
  for (const { node } of entries(state.rbd.root, '')) if (node.spec) scaleSpec(node.spec);
  for (const row of state.markov.matrix) for (const i of row.keys()) scale(row, i, 1 / factor);
  state.unit = next;
  for (const key of ['metrics', 'fit', 'rbd', 'markov', 'simulation', 'allocation']) logEdit(key);
}

function selectEdge(from, to) {
  ui.edgeDraft = { from, to, rate: state.markov.matrix[from]?.[to] || 0 };
  ui.selected.markov = from;
  focusAfterRender = 'ui.edgeRate';
  render();
}

function processInput(input, commit) {
  const path = input.dataset.bind;
  if (!path) return;
  const v = input.type === 'checkbox' ? input.checked : input.type === 'number'
    ? input.value === '' ? '' : input.valueAsNumber : input.value;
  if (path.startsWith('ui.')) {
    if (path === 'ui.newKind') ui.newKind[route] = v;
    if (path === 'ui.moveTarget') ui.moveTarget = v;
    if (path === 'ui.edgeRate') ui.edgeDraft.rate = v;
    if (['ui.edgeFrom', 'ui.edgeTo'].includes(path)) {
      const axis = path.endsWith('From') ? 'from' : 'to';
      ui.edgeDraft[axis] = Number(v);
      if (commit) selectEdge(ui.edgeDraft.from, ui.edgeDraft.to);
    }
    return;
  }
  if (path.startsWith('candidate.')) {
    const family = path.slice('candidate.'.length);
    const selected = new Set(state.fit.families);
    if (v) selected.add(family); else selected.delete(family);
    state.fit.families = [...selected];
    logEdit('fit');
    return;
  }
  if (path.startsWith('reportInclude.')) {
    const name = path.slice('reportInclude.'.length);
    const valid = state.report.included || Object.keys(state.saved).filter((k) => !state.saved[k].stale);
    state.report.included = v ? [...new Set([...valid, name])] : valid.filter((k) => k !== name);
    persist();
    if (commit) render();
    return;
  }
  if (path === 'unit') {
    if (commit) {
      try { changeUnit(v); notify('已换算项目时间单位。'); }
      catch (error) { showError(error.message); }
      render();
    }
    return;
  }
  if (input.tagName === 'SELECT' && !commit) return;
  if (path === 'course.exercise') {
    state.course = exerciseDefaults(v);
    logEdit('course');
    render();
    return;
  }
  assign(path, v);
  const key = path.split('.')[0];
  if (path.endsWith('.spec.family') && commit) assign(path.slice(0, -7), spec(v));
  if (route === 'rbd' || route === 'fta') {
    if (path.endsWith('.kind') && commit) {
      const { node } = currentTree().selected;
      if (node.kind === 'vote') node.k ??= 1;
      if (node.kind === 'cold') node.coverage ??= 1;
    }
  }
  if (path === 'markov.explicitDiagonal' && commit && v) {
    state.markov.matrix.forEach((row, i) => { row[i] = -row.reduce((sum, x, j) => i === j ? sum : sum + Number(x), 0); });
  }
  if (path === 'datasetName') logEdit('fit');
  else if (key !== 'report') logEdit(key);
  else persist();
  if (path === 'report.title' && document.querySelector('#preview-title')) document.querySelector('#preview-title').textContent = v;
  if (path.startsWith('fmea.rows.')) {
    const i = Number(path.split('.')[2]);
    const row = state.fmea.rows[i], cell = document.querySelector('[data-rpn="' + i + '"]');
    if (cell) cell.textContent = format(Number(row.s) * Number(row.o) * Number(row.d));
  }
  if (key === 'fmea' && document.querySelector('#fmea-live')) {
    document.querySelector('#fmea-live').innerHTML = liveFmea(state.fmea);
  }
  if (commit && (input.tagName === 'SELECT' || path === 'markov.explicitDiagonal'
    || (key === 'markov' && input.type === 'checkbox'))) render();
  else if (commit && (['markov', 'rbd', 'fta'].includes(key))) {
    redraw();
    if (path.startsWith('markov.matrix.') && !state.markov.explicitDiagonal) {
      const i = Number(path.split('.')[2]);
      const row = state.markov.matrix[i];
      const diagonal = document.querySelector('[data-bind="markov.matrix.' + i + '.' + i + '"]');
      diagonal.value = -row.reduce((sum, x, j) => i === j ? sum : sum + Number(x), 0);
    }
  }
}

function popup(title, contents) {
  const dialog = document.querySelector('#dialog');
  dialog.innerHTML = '<header class="card-header"><h2>' + escape(title) + '</h2>'
    + button('', 'close-dialog', 'icon-only ghost', 'close', 'aria-label="关闭对话框"')
    + '</header><div class="card-body">' + contents + '</div>';
  if (!dialog.open) dialog.showModal();
  return dialog;
}

function ensureInput() {
  for (const input of document.querySelectorAll('#workspace input[type="number"]:not(:disabled)')) {
    if (!input.checkValidity()) {
      const label = input.getAttribute('aria-label') || input.closest('label')?.querySelector('span')?.textContent || '参数';
      showError('请检查「'+label+'」。'+input.validationMessage);
      input.reportValidity();
      return false;
    }
  }
  return true;
}

async function chooseFile(accept) {
  return new Promise((resolve) => {
    const control = Object.assign(document.createElement('input'), { type: 'file', accept });
    control.addEventListener('change', () => { resolve(control.files[0]); control.remove(); });
    control.addEventListener('cancel', () => { resolve(null); control.remove(); });
    control.className = 'sr-only';
    app.append(control);
    control.click();
  });
}

async function getEncoded(file) {
  if (file.size > 12_000_000) throw new Error('数据文件须小于 12 MB。');
  const bytes = new Uint8Array(await file.arrayBuffer());
  let output = '';
  for (let i = 0; i < bytes.length; i += 32768) output += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(output);
}

function importDialog() {
  const data = importPreview;
  function infer(pattern) { return data.columns.findIndex((value) => pattern.test(value)); }
  const mappings = [
    ['id', '试验编号', /编号|^id$|sample/i, false], ['kind', '观测类型', /删失|类型|^kind$|censor|status/i, false],
    ['lo', '时间或下界', /^时间|下界|^time$|^lo$|^lower$|tstart/i, true],
    ['hi', '区间上界', /上界|^hi$|^upper$|tend/i, false], ['unit', '时间单位', /单位|^unit/i, false],
  ];
  const selectors = mappings.map(([key, label, pattern, required]) => {
    const at = infer(pattern), primary = at >= 0 ? at : (required ? 0 : -1);
    return '<label class="field"><span>' + label + '</span><select data-map="' + key + '">'
      + (!required ? '<option value="-1">未映射</option>' : '') + data.columns.map((col, i) => '<option value="' + i
        + '"' + (i === primary ? ' selected' : '') + '>' + escape(col) + '</option>').join('') + '</select></label>';
  }).join('');
  const sheet = data.sheets.length ? '<label class="field"><span>工作表</span><select id="sheet">'
    + data.sheets.map((s) => '<option' + (s === data.sheet ? ' selected' : '') + '>' + escape(s) + '</option>').join('')
    + '</select></label>' : '';
  popup('预览并映射列', '<p class="note">' + escape(importFile.name) + ' · ' + data.rows.length + ' 条记录</p>'
    + '<div class="field-grid">' + sheet + '<label class="checkbox"><input type="checkbox" id="header-row"'
    + (importFile.headers ? ' checked' : '') + '>首行为列名</label>' + selectors + '</div>'
    + '<div style="margin-top:12px">' + records(data.columns, data.rows.slice(0, 6)) + '</div>'
    + '<div class="flow" style="margin-top:15px">' + button('导入并替换当前数据', 'import-apply', 'primary', 'check')
    + '</div><p class="alert" id="import-error" hidden></p>');
}

function fillExample(routeKey, choice = 'nist') {
  const baseline = fresh();
  const data = choice === 'complete' ? completeRows : choice === 'interval' ? intervalRows : exampleRows;
  if (['data', 'fit'].includes(routeKey)) {
    const real = projectExamples[choice];
    if (real) {
      if (state.unit!==real.unit && factorHours[state.unit] && factorHours[real.unit]) changeUnit(real.unit);
      if (state.unit!==real.unit) {
        state.unit = real.unit;
        for (const item of Object.values(state.saved)) item.stale = true;
      }
      state.rows=structuredClone(real.rows);
      state.datasetName=real.name;
      state.datasetSource=real.source;
      state.fit={...baseline.fit, testDesign:'inspection', testEnd:real.end, bootstrap:0,
        inspectionText:Array.from({length:real.end/real.period},(_,i)=>(i+1)*real.period).join(',')};
      ui.dataPage=0;
      logEdit('rows');
      return;
    }
    state.datasetSource=null;
    if (!factorHours[state.unit]) {
      state.unit='小时';
      for (const item of Object.values(state.saved)) item.stale = true;
    }
    state.rows = structuredClone(data);
    state.datasetName = choice === 'complete' ? '完整寿命样本' : choice === 'interval' ? '定期巡检区间样本' : baseline.datasetName;
    if (state.unit !== '小时' && factorHours[state.unit]) {
      state.rows.forEach((r) => { r.lo /= factorHours[state.unit]; if (r.hi !== '') r.hi /= factorHours[state.unit]; });
    }
    if (routeKey === 'fit' || choice === 'interval') {
      const factor = factorHours[state.unit] || 1;
      const standalone=document.documentElement.dataset.runtime==='browser';
      state.fit = { ...baseline.fit, bootstrap: choice === 'nist' || standalone ? 0 : 25,
        testDesign: choice === 'interval' ? 'inspection' : 'auto', testEnd: 500 / factor,
        inspectionText: baseline.fit.inspectionText.split(',').map((x) => Number(x) / factor).join(',') };
    }
    ui.dataPage = 0;
    logEdit('rows');
    return;
  }
  if (routeKey === 'simulation') {
    state.rbd = baseline.rbd;
    state.simulation = baseline.simulation;
    logEdit('rbd');
  } else {
    const key = routeKey === 'design' ? ui.designTab : routeKey;
    state[key] = baseline[key];
    if (key in state.positions) state.positions[key] = {};
    delete ui.selected[routeKey];
    logEdit(key);
  }
  const factor = factorHours[state.unit] || 1;
  if (factor !== 1) {
    const key = routeKey === 'simulation' ? 'rbd' : routeKey === 'design' ? ui.designTab : routeKey;
    if (['rbd', 'metrics', 'markov', 'allocation'].includes(key)) {
      state[key].time /= factor;
      if ('horizon' in state[key]) state[key].horizon /= factor;
    }
    if (key === 'rbd') for (const { node } of entries(state.rbd.root, '')) if (node.spec) node.spec.params.scale /= factor;
    if (key === 'metrics') { state.metrics.spec.params.scale /= factor; state.metrics.repairRate *= factor; }
    if (key === 'markov') state.markov.matrix = state.markov.matrix.map((row) => row.map((rate) => rate * factor));
  }
}

function rbdDraftFromFta() {
  const labels=new Set();
  function flip(node) {
    if (node.kind==='event') {
      if (labels.has(node.event) || !node.event) throw new Error('存在共享事件，框图草稿只接收独立基本事件。可运行本页精确求解。');
      labels.add(node.event);
      const q=Number(node.probability);
      if (!Number.isFinite(q)||q<0||q>1) throw new Error('故障概率须在 0 到 1 之间。');
      const component=pointComponent(crypto.randomUUID(),node.event);
      component.reliability=1-q;
      component.source='point';
      return component;
    }
    if (node.kind==='xor') throw new Error('异或的成功逻辑不能转换成当前串并联框图。可运行本页精确求解。');
    const original=node.children||[];
    if (original.length<2) throw new Error('每个门至少需要两个子项。');
    const k=original.length-Number(node.k)+1;
    if (node.kind==='vote' && (!Number.isInteger(k)||k<1||k>original.length)) throw new Error('投票门阈值无效。');
    return {id:crypto.randomUUID(),name:node.name||'转换节点',
      kind:{and:'parallel',or:'series',vote:'vote'}[node.kind],k,children:original.map(flip)};
  }
  return flip(state.fta.root);
}

function examplePicker() {
  const candidates = ['data', 'fit'].includes(route);
  popup('加载教学示例', exampleDialog(route)
    + (candidates ? '<label class="field"><span>示例数据</span><select id="example-choice"><option value="nist">NIST 右删失数据</option>'
      + '<option value="complete">完整寿命数据</option><option value="interval">定期巡检区间删失</option>'
      + Object.entries(projectExamples).map(([id,d])=>'<option value="'+id+'">'+escape(d.name+' · '+d.label)+'</option>').join('')
      + '</select></label>' : '')
    + '<p class="hint">示例会替换当前模块输入。' + (route === 'simulation' ? '同时载入 2/3 表决模型。' : '') + '</p><div class="flow">'
    + (route === 'report' ? button('运行完整示例', 'demo', 'primary', 'play') : button('加载', 'example-apply', 'primary', 'book')) + '</div>');
}

function resultConclusion() {
  return Object.entries(state.saved).filter(([, v]) => !v.stale).map(([key, save]) => {
    if (key === 'fit') {
      const selected = save.result.fits.find((row) => row.family === save.result.recommended);
      return labels[key] + '：' + (selected ? '当前推荐 ' + selected.name + '。' : '当前检验结果下暂无推荐。');
    }
    const keyMetrics = { metrics: 'R(t)', rbd: '系统可靠度', fta: '顶事件精确概率', markov: '稳态可用度',
      simulation: '任务可靠度', fmea: '最高 RPN', allocation: '分配校核可靠度', prediction: '预计任务可靠度' };
    const name = keyMetrics[key];
    const first = name ? [name, save.result.metrics?.[name]] : Object.entries(save.result.metrics || {})[0];
    return first ? labels[key] + '：' + first[0] + '为 ' + format(first[1]) + '。' : '';
  }).filter(Boolean).join('\n');
}

async function runDemo() {
  // The case is loaded only after the user confirms replacing the project data.
  state = fresh();
  state.course = exerciseDefaults();
  ui.demo = true;
  ui.openMenu = false;
  route = 'fit';
  location.hash = '#fit';
  render();
  for (const key of ['metrics', 'fit', 'rbd', 'fta', 'markov', 'simulation', 'fmea', 'allocation', 'prediction']) {
    const done = await calculate(key, { silent: key !== 'fit' });
    if (!done) throw new Error('教学示例计算中断。已完成的结果仍可查看。');
    if (key === 'fit') {
      const fitted = done.fits.find((row) => row.family === 'weibull');
      state.rbd.root.children[0].spec = { family: 'weibull', params: fitted.params, conditionPositive: false };
    }
  }
  state.report.summary = '2/3 表决系统在 100 小时的解析可靠度为 '
    + format(state.saved.rbd.result.metrics['系统可靠度']) + '。仿真估计为 '
    + format(state.saved.simulation.result.metrics['任务可靠度']) + '。组件 A 使用 NIST 右删失样本的二参数威布尔拟合，组件 B 和 C 使用指数寿命模型。';
  persist();
  location.hash = '#report';
  notify('完整示例已运行，可预览并导出报告。');
}

function createNode(kind) {
  const id = 'node-' + crypto.randomUUID().slice(0, 8);
  if (kind === 'component') return pointComponent(id, '新组件');
  if (kind === 'event') return { id, kind, name: '新基本事件', event: 'E' + id.slice(-4), probability: .05 };
  return { id, kind, name: structures[kind], k: 1, coverage: 1, children: [] };
}

function parentOf(route, parent) {
  return entries(state[route].root, '').find((entry) => entry.node.id === parent.id).node;
}

function removeSelected(confirmed = false) {
  const { selected } = currentTree();
  if (!selected.parent) throw new Error('根节点始终保留。');
  if (selected.node.children?.length && !confirmed) {
    popup('删除节点及其子树', '<p>将删除 ' + escape(selected.node.name) + ' 及其子节点。</p>'
      + button('删除子树', 'node-delete-confirm', 'danger', 'trash'));
    return;
  }
  selected.parent.children = selected.parent.children.filter((c) => c.id !== selected.node.id);
  ui.selected[route] = selected.parent.id;
  logEdit(route); render();
}

async function doAction(action, el) {
  const index = Number(el.dataset.index), key = el.dataset.key, delta = Number(el.dataset.delta);
  switch (action) {
    case 'noop': return;
    case 'menu': ui.openMenu = !ui.openMenu; render(); return;
    case 'theme': setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); render(); return;
    case 'close-dialog': document.querySelector('#dialog').close(); return;
    case 'project':
      popup('项目设置与备份', '<label class="field"><span>项目名称</span><input id="project-name" value="' + escape(state.project)
        + '"></label><div class="flow" style="margin-top:12px">' + button('保存名称', 'project-name', 'primary', 'check')
        + button('下载备份', 'project-backup', '', 'down') + button('从备份恢复', 'project-restore', '', 'upload') + '</div>');
      return;
    case 'project-name':
      state.project = document.querySelector('#project-name').value.trim().slice(0, 100) || INITIAL.project;
      persist(); render(); return;
    case 'project-backup':
      download(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }), 'reliability-project.json'); return;
    case 'project-restore': {
      const file = await chooseFile('.json');
      if (!file) return;
      const backup = JSON.parse(await file.text());
      validateBackup(backup);
      pendingBackup = backup;
      popup('恢复项目', '<p>恢复“' + escape(backup.project) + '”会替换当前工作台数据。</p>'
        + button('恢复此项目', 'project-restore-confirm', 'primary', 'check'));
      return;
    }
    case 'project-restore-confirm':
      state = structuredClone(pendingBackup); pendingBackup = null; ui.dataPage = 0;
      if (!exercises[state.course?.exercise]) state.course = exerciseDefaults();
      ui.selected = {}; clearError(); persist(); render(); notify('项目已恢复。'); return;
    case 'course-reset':
      state.course=exerciseDefaults(state.course.exercise); logEdit('course'); clearError(); render(); return;
    case 'course-rbd': {
      const draft=rbdDraftFromFta();
      popup('载入转换后的可靠性框图', '<p>将替换当前框图结构。每个基本事件的单时点可靠度为 1−q。</p>'
        + button('替换并打开框图','course-rbd-confirm','primary','check'));
      ui.courseDraft=draft;
      return;
    }
    case 'course-rbd-confirm':
      state.rbd.root=ui.courseDraft; ui.courseDraft=null;
      state.positions.rbd={}; delete ui.selected.rbd;
      logEdit('rbd'); location.hash='#rbd'; return;
    case 'example': examplePicker(); return;
    case 'example-apply':
      fillExample(route, document.querySelector('#example-choice')?.value);
      clearError(); render(); notify('已加载示例。'); return;
    case 'demo':
      popup('运行完整教学示例', '<p>将载入 NIST 试验数据、2/3 表决模型与配套分析，替换当前工作台数据。</p>'
        + button('载入并运行', 'demo-confirm', 'primary', 'play'));
      return;
    case 'demo-confirm':
      if (ui.job || ui.demo) throw new Error('已有计算正在进行。');
      try { await runDemo(); } finally { ui.demo = false; }
      return;
    case 'data-page':
      ui.dataPage = Math.max(0, ui.dataPage + index); render(); return;
    case 'data-add':
      state.rows.push({ id: 'S' + (state.rows.length + 1), kind: 'exact', lo: '', hi: '' });
      ui.dataPage = Math.floor((state.rows.length - 1) / 12);
      focusAfterRender = 'rows.' + (state.rows.length - 1) + '.lo';
      logEdit('rows'); render(); return;
    case 'data-delete':
      state.rows.splice(index, 1); ui.dataPage = Math.min(ui.dataPage, Math.max(0, Math.ceil(state.rows.length / 12) - 1));
      logEdit('rows'); render(); return;
    case 'data-export': {
      const result = await api('dataset', { rows: state.rows, unit: state.unit, format: el.dataset.format }, true);
      download(result, 'trial-data.' + el.dataset.format); notify('试验数据已导出。'); return;
    }
    case 'import-choose': {
      const file = await chooseFile('.csv,.xlsx');
      if (!file) return;
      importFile = { name: file.name, bytes: await getEncoded(file), headers: true };
      importPreview = await api('preview', importFile); importDialog(); return;
    }
    case 'import-apply': {
      const map = Object.fromEntries([...document.querySelectorAll('[data-map]')]
        .map((item) => [item.dataset.map, Number(item.value)]));
      let result;
      try { result = await api('import', { ...importFile, sheet: importPreview.sheet, map }); }
      catch (error) {
        const line = document.querySelector('#import-error');
        line.textContent = error.message; line.hidden = false; return;
      }
      if (result.unit && result.unit !== state.unit) {
        if (factorHours[result.unit] && factorHours[state.unit]) changeUnit(result.unit);
        else {
          state.unit = result.unit;
          for (const k of Object.keys(state.saved)) state.saved[k].stale = true;
          notify('导入采用独立时间尺度，请核对组件参数单位。');
        }
      }
      state.rows = result.rows; state.datasetName = importFile.name.replace(/\.[^.]+$/, '');
      state.datasetSource = null;
      ui.dataPage = 0; logEdit('rows'); clearError(); render(); notify('已导入 ' + result.rows.length + ' 条记录。'); return;
    }
    case 'run':
      if (ui.demo) throw new Error('正在运行完整示例。');
      if (ensureInput()) await calculate(key);
      return;
    case 'cancel-job':
      if (ui.job?.id) await api('jobs/' + ui.job.id + '/cancel', {}); return;
    case 'use-fit':
      fitPicker(el.dataset.fit); return;
    case 'fit-apply':
      applyFit(el.dataset.fit); return;
    case 'graph-zoom':
      ui.zoom[route] = Math.max(.55, Math.min(1.9, ui.zoom[route] + delta)); render(); return;
    case 'rbd-preview':
      ui.rbdPreview = !ui.rbdPreview; render(); return;
    case 'graph-reset':
      ui.zoom[route] = 1; state.positions[route] = {}; persist(); render(); return;
    case 'node-add': {
      const { node } = currentTree().selected;
      const next = node.kind === 'cold' ? 'component' : ui.newKind[route] || (route === 'rbd' ? 'component' : 'event');
      const child = createNode(next);
      node.children.push(child);
      ui.selected[route] = child.id; ui.moveTarget = '';
      logEdit(route); render(); return;
    }
    case 'node-delete': removeSelected(); return;
    case 'node-delete-confirm': removeSelected(true); return;
    case 'node-connect': {
      const { all, selected } = currentTree();
      if (!ui.moveTarget || ui.moveTarget === selected.parent.id) return;
      const target = all.find(({ node }) => node.id === ui.moveTarget)?.node;
      if (!target || target.kind === 'cold' && selected.node.kind !== 'component'
        || !target.children || entries(selected.node, '').some(({ node }) => node.id === target.id)) {
        throw new Error('请选择有效的上级结构。');
      }
      selected.parent.children = selected.parent.children.filter((c) => c.id !== selected.node.id);
      target.children.push(selected.node); ui.moveTarget = '';
      logEdit(route); render(); return;
    }
    case 'node-order': {
      const { node, parent } = currentTree().selected;
      const children = parentOf(route, parent).children;
      const i = children.findIndex((c) => c.id === node.id), j = i + delta;
      if (0 <= j && j < children.length) {
        [children[i], children[j]] = [children[j], children[i]];
        logEdit(route); render();
      }
      return;
    }
    case 'state-add': {
      const m = state.markov;
      if (m.states.length >= 24) throw new Error('状态数上限为 24。');
      let n = m.states.length + 1;
      while (m.states.some((r) => r.name === '状态 ' + n)) n++;
      m.states.push({ name: '状态 ' + n, initial: 0, up: true });
      for (const row of m.matrix) row.push(0);
      m.matrix.push(Array(m.states.length).fill(0));
      logEdit('markov'); render(); return;
    }
    case 'state-delete': {
      const m = state.markov;
      m.states.splice(index, 1); m.matrix.splice(index, 1);
      for (const row of m.matrix) row.splice(index, 1);
      state.positions.markov = {}; ui.selected.markov = 0;
      ui.edgeDraft = { from: 0, to: Math.min(1, m.states.length - 1), rate: 0 };
      logEdit('markov'); render(); return;
    }
    case 'edge-save': {
      const { from, to, rate } = ui.edgeDraft;
      if (from === to) throw new Error('请选择两个不同状态。');
      if (rate === '' || !Number.isFinite(Number(rate)) || Number(rate) < 0) throw new Error('转移率须为非负数字。');
      state.markov.matrix[from][to] = Number(rate);
      if (state.markov.explicitDiagonal) {
        const r = state.markov.matrix[from];
        r[from] = -r.reduce((sum, x, i) => i === from ? sum : sum + Number(x), 0);
      }
      logEdit('markov'); render(); return;
    }
    case 'design-tab': ui.designTab = key; clearError(); render(); return;
    case 'row-add': {
      const blank = structuredClone(INITIAL[key].rows[0]);
      for (const k of Object.keys(blank)) if (typeof blank[k] === 'string') blank[k] = '';
      state[key].rows.push(blank); logEdit(key); render(); return;
    }
    case 'row-delete': state[key].rows.splice(index, 1); logEdit(key); render(); return;
    case 'report-export': await exportReport(el.dataset.format); return;
    default: return;
  }
}

function validateBackup(backup) {
  if (!backup || backup.schema !== 1 || typeof backup.project !== 'string'
    || !(Object.hasOwn(factorHours, backup.unit) || backup.unit === '次')
    || !Array.isArray(backup.rows) || !backup.positions || !backup.saved
    || !backup.markov?.states || !backup.rbd?.root || !backup.fta?.root
    || !['metrics', 'fit', 'simulation', 'fmea', 'allocation', 'prediction', 'report'].every((key) => backup[key])) {
    throw new Error('备份格式与当前版本不兼容。');
  }
}
let pendingBackup;

function fitPicker(family) {
  const fit = state.saved.fit?.result.fits.find((row) => row.family === family);
  if (!fit || state.saved.fit.stale) throw new Error('请先重新拟合。');
  const comps = entries(state.rbd.root, '').filter(({ node }) => node.kind === 'component');
  popup('将拟合参数应用到组件', '<p class="note">' + escape(fit.name) + ' · ' + escape(state.datasetName)
    + '</p><label class="field"><span>目标组件</span><select id="fit-target">' + comps.map(({ node }) =>
      '<option value="' + escape(node.id) + '">' + escape(node.name) + '</option>').join('') + '</select></label>'
    + (fit.family === 'normal' || fit.family === 'weibull3' && fit.params.loc < 0
      ? '<label class="checkbox" style="margin-top:8px"><input id="fit-positive" type="checkbox">显式使用 T &gt; 0 条件寿命模型</label>' : '')
    + '<div class="flow" style="margin-top:14px">' + button('应用并打开框图', 'fit-apply', 'primary', 'check',
      'data-fit="' + family + '"' + (!comps.length ? ' disabled' : '')) + '</div>');
}

function applyFit(family) {
  const selected = state.saved.fit?.result.fits.find((row) => row.family === family);
  const target = document.querySelector('#fit-target')?.value;
  const node = entries(state.rbd.root, '').find(({ node }) => node.id === target)?.node;
  if (!node || !selected) throw new Error('找不到目标组件或拟合结果。');
  const conditionPositive = Boolean(document.querySelector('#fit-positive')?.checked);
  if (document.querySelector('#fit-positive') && !conditionPositive) {
    throw new Error('应用到可靠性框图前，请勾选 T > 0 条件寿命模型。');
  }
  node.spec = { family, params: structuredClone(selected.params), conditionPositive };
  node.source = 'distribution';
  ui.selected.rbd = node.id;
  logEdit('rbd');
  location.hash = '#rbd';
  notify('已更新组件寿命分布。');
}

async function exportReport(type) {
  const valid = Object.keys(labels).filter((key) => state.saved[key] && !state.saved[key].stale);
  const chosen = state.report.included == null ? valid : valid.filter((key) => state.report.included.includes(key));
  if (!chosen.length) throw new Error('请选择至少一个已有计算结果。');
  const sections = chosen.map((key) => ({
    title: labels[key], result: state.saved[key].result, context: state.saved[key].context,
    formulas: (formulas[key] || []).map((pair) => pair[1]),
  }));
  ui.exporting = true; render();
  try {
    const snapshot = {
      sections, title: state.report.title, summary: state.report.summary.trim() || resultConclusion(),
      format: type, subtitle: state.project + ' ｜ ' + new Date().toLocaleString('zh-CN', { hour12: false }),
    };
    if (type==='pdf' && document.documentElement.dataset.runtime==='browser') {
      await printReport(snapshot);
      notify('请在打印窗口选择“另存为 PDF”。');
      return;
    }
    const blob = await api('report', snapshot, true);
    download(blob, 'reliability-report.' + type);
    notify('报告已导出。');
  } finally { ui.exporting = false; render(); }
}

app.addEventListener('input', (event) => {
  const el = event.target;
  if (el.tagName !== 'SELECT' && el.type !== 'checkbox') processInput(el, false);
});
app.addEventListener('change', async (event) => {
  const el = event.target;
  if (el.id === 'sheet' || el.id === 'header-row') {
    const current = document.querySelector('#dialog');
    try {
      importFile.headers = document.querySelector('#header-row').checked;
      importFile.sheet = document.querySelector('#sheet')?.value;
      importPreview = await api('preview', importFile);
      if (current.open) importDialog();
    } catch (error) { notify(error.message, true); }
  } else { processInput(el, true); }
});
app.addEventListener('click', (event) => {
  const el = event.target.closest('[data-act]');
  if (!el || el.disabled) return;
  Promise.resolve(doAction(el.dataset.act, el)).catch((error) => {
    if (document.querySelector('#dialog')?.open) notify(error.message, true);
    else showError(error.message);
  });
});
window.addEventListener('hashchange', () => {
  const next = getRoute();
  if (route !== next) { clearError(); ui.openMenu = false; window.scrollTo(0, 0); }
  render();
});

try {
  database = await openDB();
  const recovered = await dbRead(database);
  if (recovered?.schema === 1) state = recovered;
} catch {
  database = null;
}
if (!exercises[state.course?.exercise]) state.course = exerciseDefaults();
render();
