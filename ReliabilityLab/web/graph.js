import { escape, format } from './chart.js';
import { structures } from './data.js';

export const entries = (root, path, parent = null, level = 0) => [
  { node: root, path, parent, level },
  ...(root.children || []).flatMap((child, i) => entries(child, path + '.children.' + i, root, level + 1)),
];

const truncate = (name, n) => {
  const chars = Array.from(name || '未命名');
  return chars.length > n ? chars.slice(0, n - 1).join('') + '…' : chars.join('');
};

function nodeMarkup(id, x, y, title, caption, active, goal = false) {
  return '<g class="drawing-node' + (active ? ' active' : '') + '" transform="translate(' + x + ' ' + y
    + ')" data-graph-node="' + escape(id) + '" role="button" tabindex="0" aria-label="' + escape(title) + '">'
    + '<title>' + escape(title + ' · ' + caption) + '</title><rect class="outline" x="-62" y="-23" width="124" height="46" rx="8"/>'
    + (goal ? '<path d="M-59-11v22" stroke="var(--accent-2)" stroke-width="3" stroke-linecap="round"/>' : '')
    + '<text class="node-title" text-anchor="middle" y="-2">' + escape(truncate(title, 9)) + '</text>'
    + '<text class="node-sub" text-anchor="middle" y="13">' + escape(truncate(caption, 16)) + '</text></g>';
}

function buildSvg(width, height, contents) {
  return '<svg role="group" aria-label="可拖动建模画布" class="drawing-svg" width="' + width + '" height="' + height
    + '" viewBox="0 0 ' + width + ' ' + height + '" xmlns="http://www.w3.org/2000/svg">'
    + '<defs><marker id="diagram-tip" markerWidth="8" markerHeight="8" refX="6.5" refY="3.5" orient="auto-start-reverse">'
    + '<path d="M0 0L7 3.5 0 7Z" fill="var(--faint)"/></marker></defs>' + contents + '</svg>';
}

export function treeDiagram(root, route, offsets, chosen, zoom) {
  const locations = new Map();
  let leaves = 0, depth = 0;
  function layout(node, level) {
    depth = Math.max(depth, level);
    const children = (node.children || []).map((child) => layout(child, level + 1));
    const x0 = children.length ? (children[0] + children.at(-1)) / 2 : 84 + 149 * leaves++;
    const delta = offsets[node.id] || [0, 0];
    locations.set(node.id, [Math.max(68, x0 + delta[0]), Math.max(29, 48 + level * 90 + delta[1])]);
    return x0;
  }
  layout(root, 0);
  const all = entries(root, route + '.root');
  const xs = [...locations.values()].map((p) => p[0]);
  const dx = Math.max(0, (512 - (leaves * 149 + 19)) / 2);
  for (const loc of locations.values()) loc[0] += dx;
  const width = Math.max(512, ...xs.map((x) => x + dx + 84));
  const height = Math.max(352, depth * 90 + 87, ...[...locations.values()].map((p) => p[1] + 37));
  let edges = '', nodes = '';
  for (const { node, parent } of all) {
    const [x, y] = locations.get(node.id);
    if (parent) {
      const [a, b] = locations.get(parent.id);
      const middle = (b + y) / 2;
      edges += '<path class="edge" d="M' + a + ' ' + (b + 23) + 'V' + middle + 'H' + x + 'V' + (y - 25) + '" marker-end="url(#diagram-tip)"/>';
    }
    let caption = node.kind === 'vote' ? node.k + '/' + node.children.length + (route === 'rbd' ? ':G' : ':F')
      : node.kind === 'event' ? (node.event || '事件') + ' · q=' + format(node.probability)
      : node.kind === 'component' ? (node.source === 'point' ? 'R=' + format(node.reliability) : '寿命组件') : structures[node.kind];
    nodes += nodeMarkup(node.id, x, y, node.name, caption, chosen === node.id, !parent);
  }
  return buildSvg(width * zoom, height * zoom, '<g transform="scale(' + zoom + ')">' + edges + nodes + '</g>');
}

export function rbdNetwork(root, zoom) {
  function dimensions(node) {
    if (node.kind === 'component' || !node.children?.length) return [132, 54];
    const children = node.children.map(dimensions);
    if (node.kind === 'series') {
      return [46 + children.reduce((sum, [w]) => sum + w + 28, -28), Math.max(...children.map(([, h]) => h)) + 38];
    }
    return [62 + Math.max(...children.map(([w]) => w)), 40 + children.reduce((sum, [, h]) => sum + h + 18, -18)];
  }

  function circuit(node, x, y, width, height) {
    const line = (path, extra = '') => '<path class="edge" d="' + path + '" ' + extra + '/>';
    const label = (text, left, top, size = 12, color = 'var(--ink)') => '<text x="' + left + '" y="' + top
      + '" text-anchor="middle" fill="' + color + '" font-size="' + size + '">' + escape(text) + '</text>';
    if (node.kind === 'component' || !node.children?.length) {
      const cy = y + height / 2;
      return line('M' + x + ' ' + cy + 'h12 M' + (x + width - 12) + ' ' + cy + 'h12')
        + '<rect x="' + (x + 12) + '" y="' + (cy - 19) + '" width="' + (width - 24)
        + '" height="38" rx="7" fill="var(--surface)" stroke="var(--accent-2)"/>'
        + label(truncate(node.name, 9), x + width / 2, cy + 4);
    }
    const children = node.children, boxes = children.map(dimensions);
    const cy = y + height / 2, left = x + 18, right = x + width - 18;
    const named = { vote: node.k + '/' + children.length + ':G', cold: '冷储备 · 按激活顺序',
      hot: '热储备 · 同时运行', parallel: '并联', series: '串联' };
    const title = NodeLabel(node.name, named[node.kind]);
    let result = '<rect x="' + (x + 9) + '" y="' + (y + 1) + '" width="' + (width - 18)
      + '" height="' + (height - 2) + '" rx="9" fill="var(--soft)" fill-opacity=".65" stroke="var(--line-strong)" stroke-dasharray="4 4"/>'
      + label(title, x + width / 2, y + 15, 11, 'var(--muted)');
    if (node.kind === 'series') {
      let at = x + 23, from = x;
      for (const [i, [w, h]] of boxes.entries()) {
        result += line('M' + from + ' ' + cy + 'H' + at) + circuit(children[i], at, cy - h / 2, w, h);
        from = at + w; at = from + 28;
      }
      return result + line('M' + from + ' ' + cy + 'H' + (x + width));
    }
    let at = y + 24;
    const rails = [];
    for (const [i, [w, h]] of boxes.entries()) {
      const mid = at + h / 2;
      const offset = (width - w) / 2;
      rails.push(mid);
      const dashed = node.kind === 'cold' ? 'stroke-dasharray="4 3"' : '';
      result += line('M' + left + ' ' + mid + 'H' + (x + offset), dashed)
        + circuit(children[i], x + offset, at, w, h)
        + line('M' + (x + offset + w) + ' ' + mid + 'H' + right, dashed);
      if (node.kind === 'cold') result += label(String(i + 1), left + 8, mid - 5, 10, 'var(--accent)');
      at += h + 18;
    }
    return result + line('M' + left + ' ' + rails[0] + 'V' + rails.at(-1)
      + ' M' + right + ' ' + rails[0] + 'V' + rails.at(-1)
      + ' M' + x + ' ' + cy + 'H' + left + ' M' + right + ' ' + cy + 'H' + (x + width));
  }
  function NodeLabel(name, tag) { return name === tag ? tag : truncate(name, 14) + ' · ' + tag; }
  const [boxW, boxH] = dimensions(root);
  const w = Math.max(510, boxW + 100), h = Math.max(315, boxH + 60);
  const x = (w - boxW) / 2, y = (h - boxH) / 2;
  const main = circuit(root, x, y, boxW, boxH);
  const terminals = '<path class="edge" d="M' + (x - 26) + ' ' + (h / 2) + 'H' + x + ' M' + (x + boxW) + ' ' + (h / 2)
    + 'h25" marker-end="url(#diagram-tip)"/><circle cx="' + (x - 26) + '" cy="' + (h / 2)
    + '" r="4" fill="var(--accent-2)"/>';
  return buildSvg(w * zoom, h * zoom, '<g transform="scale(' + zoom + ')">' + main + terminals + '</g>');
}

export function markovDiagram(state, offsets, chosen, zoom) {
  const n = state.states.length;
  const width = Math.max(535, n > 6 ? 740 : 535), height = n > 6 ? 490 : 352;
  const mid = [width / 2, height / 2];
  const positions = state.states.map((_, i) => {
    const angle = -Math.PI / 2 + Math.PI * 2 * i / n;
    const dx = n === 1 ? 0 : n === 2 ? (i - .5) * 245 : (width / 2 - 90) * Math.cos(angle);
    const dy = n < 3 ? 0 : (height / 2 - 52) * Math.sin(angle);
    const off = offsets[i] || [0, 0];
    return [Math.max(66, mid[0] + dx + off[0]), Math.max(28, mid[1] + dy + off[1])];
  });
  let edges = '', nodes = '';
  for (let i = 0; i < n; i++) {
    const [ax, ay] = positions[i];
    for (let j = 0; j < n; j++) {
      const rate = Number(state.matrix[i][j]);
      if (i === j || rate <= 0) continue;
      const [bx, by] = positions[j];
      const dx = bx - ax, dy = by - ay;
      const magnitude = Math.hypot(dx, dy);
      if (magnitude <= 5) continue;
      const ux = dx / magnitude, uy = dy / magnitude;
      const d = Math.min(65 / Math.max(.001, Math.abs(ux)), 28 / Math.max(.001, Math.abs(uy)), magnitude * .4);
      const a = [ax + ux * d, ay + uy * d], b = [bx - ux * (d + 3), by - uy * (d + 3)];
      const bend = Number(state.matrix[j][i]) > 0 ? 47 : 0;
      const ctrl = [(a[0] + b[0]) / 2 + uy * bend, (a[1] + b[1]) / 2 - ux * bend];
      const label = [(a[0] + b[0] + 2 * ctrl[0]) / 4 + uy * 10, (a[1] + b[1] + 2 * ctrl[1]) / 4 - ux * 10];
      const path = 'M' + a.join(' ') + 'Q' + ctrl.join(' ') + ' ' + b.join(' ');
      edges += '<g class="mst-edge" data-edge="' + i + ',' + j + '" role="button" tabindex="0" aria-label="编辑转移 '
        + escape(state.states[i].name + ' → ' + state.states[j].name) + '"><path d="' + path + '" stroke="transparent" stroke-width="12" fill="none"/>'
        + '<path d="' + path + '" class="edge" marker-end="url(#diagram-tip)"/>'
        + '<text x="' + label[0] + '" y="' + label[1] + '" fill="var(--muted)" text-anchor="middle" font-size="12">'
        + escape(format(rate)) + '</text></g>';
    }
    nodes += nodeMarkup(String(i), ax, ay, state.states[i].name, state.states[i].up ? '工作状态' : '失效状态',
      String(chosen) === String(i));
  }
  const w = Math.max(width, ...positions.map(([x]) => x + 66));
  const h = Math.max(height, ...positions.map(([, y]) => y + 28));
  return buildSvg(w * zoom, h * zoom, '<g transform="scale(' + zoom + ')">' + edges + nodes + '</g>');
}

export function installGraph(container, offsets, zoom, onChoose, onSave, onEdge) {
  const svg = container?.querySelector('svg');
  if (!svg) return;
  let drag;
  svg.addEventListener('pointerdown', (e) => {
    const node = e.target.closest('[data-graph-node]');
    if (!node || e.button !== 0) return;
    e.preventDefault();
    const id = node.dataset.graphNode;
    const matrix = node.transform.baseVal.getItem(0).matrix;
    const ct = svg.getScreenCTM();
    drag = { node, id, x: e.clientX, y: e.clientY, a: matrix.e, b: matrix.f,
      scale: zoom * ct.a, moved: false, pointer: e.pointerId };
    svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', (e) => {
    if (!drag || drag.pointer !== e.pointerId) return;
    const dx = (e.clientX - drag.x) / drag.scale, dy = (e.clientY - drag.y) / drag.scale;
    drag.moved ||= Math.hypot(dx, dy) > 4;
    if (drag.moved) drag.node.setAttribute('transform', 'translate(' + (drag.a + dx) + ' ' + (drag.b + dy) + ')');
  });
  svg.addEventListener('pointerup', (e) => {
    if (!drag || drag.pointer !== e.pointerId) return;
    let { id, x, y, scale, moved } = drag;
    drag = null;
    if (moved) {
      const before = offsets[id] || [0, 0];
      offsets[id] = [before[0] + (e.clientX - x) / scale, before[1] + (e.clientY - y) / scale];
      onSave(id);
    } else onChoose(id);
  });
  svg.addEventListener('pointercancel', () => { if (drag) { drag.node.setAttribute('transform', 'translate(' + drag.a + ' ' + drag.b + ')'); drag = null; } });
  function activate(trigger) {
    const node = trigger.closest('[data-graph-node]');
    const edge = trigger.closest('[data-edge]');
    if (node) onChoose(node.dataset.graphNode);
    else if (edge && onEdge) onEdge(edge.dataset.edge.split(',').map(Number));
  }
  svg.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(e.target); }
  });
  if (onEdge) svg.addEventListener('click', (e) => {
    if (e.target.closest('[data-edge]')) activate(e.target);
  });
}
