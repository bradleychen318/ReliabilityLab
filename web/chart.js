const palette = ['#188675', '#6676d0', '#bd762e', '#4184a7', '#ab628a', '#5c7988', '#a2a83d', '#b3624d'];
const xml = 'http://www.w3.org/2000/svg';
const dark = () => document.documentElement.dataset.theme === 'dark';

export function escape(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export function format(value, precision = 6) {
  if (value == null || typeof value === 'number' && !Number.isFinite(value)) return '—';
  if (typeof value !== 'number') return String(value);
  if (value === 0) return '0';
  if (Math.abs(value) >= 1e7 || Math.abs(value) < 1e-4) return value.toExponential(3);
  return String(Number(value.toPrecision(precision)));
}

export function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function svgElement(name) {
  return document.createElementNS(xml, name);
}

function axisTicks(a, b, count = 5) {
  const raw = (b - a) / count;
  const scale = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((n) => n >= raw / scale) || 10) * scale;
  const values = [];
  for (let i = Math.ceil(a / step - 1e-9); i <= Math.floor(b / step + 1e-9) && values.length < 15; i++) values.push(i * step);
  return values;
}

function shapeChart(container, data, unit, darkTheme=dark()) {
  const canvas = svgElement('svg');
  const legend = document.createElement('div');
  const tooltip = document.createElement('div');
  const box = document.createElement('div');
  canvas.setAttribute('class', 'data-chart');
  canvas.setAttribute('viewBox', '0 0 720 303');
  canvas.setAttribute('aria-label', data.title);
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('xmlns', xml);
  legend.className = 'chart-legend';
  tooltip.className = 'chart-tooltip';
  tooltip.hidden = true;
  box.className = 'chart-wrap';
  box.append(canvas, tooltip);
  container.append(box, legend);
  const source = [
    ...Object.entries(data.series || {}).map(([key, items]) => ({
      key, items: items.map((y, i) => [data.x[i], y]), style: data.bars ? 'bar' : 'line',
    })),
    ...Object.entries(data.points || {}).map(([key, items]) => ({ key, items, style: 'point' })),
  ].map((row, i) => ({ ...row, color: palette[i % palette.length] }));
  const visible = new Set(source.map((row) => row.key));
  const wholeX = [...data.x, ...Object.values(data.points || {}).flatMap((p) => p.map(([x]) => x))];
  let xmin = Math.min(...wholeX), xmax = Math.max(...wholeX);
  if (!(xmax > xmin)) xmax = xmin + 1;
  if (data.bars && data.x.length > 1) {
    const dx = (data.x[1] - data.x[0]) / 2;
    xmin -= dx;
    xmax += dx;
  }
  let span = [xmin, xmax];
  const pad = { l: 66, r: 695, t: 28, b: 250 };
  const fg = darkTheme ? '#a5c3b8' : '#506961';
  const line = darkTheme ? '#355149' : '#dce8e2';
  const bg = darkTheme ? '#182b29' : '#ffffff';
  const xlabel = data.xlabel === '时间' && unit ? '时间 / ' + unit : data.xlabel;
  let dimensions, plotId = Math.random().toString(36).slice(2);

  function render(withTitle = false) {
    const allY = source.filter((r) => visible.has(r.key)).flatMap(
      (r) => r.items.filter(([x, y]) => x >= span[0] && x <= span[1] && Number.isFinite(y)).map(([, y]) => y),
    );
    let low = Math.min(...allY, ...(data.probability || data.bars ? [0] : []));
    let high = Math.max(...allY, ...(data.probability ? [1] : []));
    if (!Number.isFinite(low)) low = 0;
    if (!Number.isFinite(high) || high <= low) high = low + (Math.abs(low) || 1) * .15;
    const yPad = data.probability ? .005 : (high - low) * .07;
    high += yPad;
    low -= data.bars || data.probability ? 0 : yPad;
    const sx = (x) => pad.l + (x - span[0]) / (span[1] - span[0]) * (pad.r - pad.l);
    const sy = (y) => pad.b - (y - low) / (high - low) * (pad.b - pad.t);
    dimensions = { sx, sy };
    const label = (x, y, text, extra = '') => '<text x="' + x + '" y="' + y + '" fill="' + fg + '" ' + extra + '>' + escape(text) + '</text>';
    const xTicks = axisTicks(...span);
    const yTicks = data.weibullPaper ? [.005, .01, .02, .05, .1, .2, .4, .632, .8, .95, .99, .999]
      .map((p) => [Math.log(-Math.log1p(-p)), format(p * 100, 3) + '%'])
      .filter(([v]) => v >= low && v <= high)
      : axisTicks(low, high).map((v) => [v, format(v, 3)]);
    let markup = '<rect width="720" height="303" fill="' + bg + '"/><defs><clipPath id="clip-' + plotId
      + '"><rect x="' + pad.l + '" y="' + pad.t + '" width="' + (pad.r - pad.l) + '" height="' + (pad.b - pad.t)
      + '"/></clipPath></defs><g font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="12">';
    if (withTitle) markup += label(16, 18, data.title, 'font-size="14" font-weight="bold"');
    markup += '<g clip-path="url(#clip-' + plotId + ')">';
    for (const [i, [a, b, name]] of (data.bands || []).entries()) {
      markup += '<rect x="' + sx(a) + '" y="' + pad.t + '" width="' + (sx(b) - sx(a))
        + '" height="' + (pad.b - pad.t) + '" fill="' + palette[i] + '" opacity=".09"/>'
        + label((sx(a) + sx(b)) / 2, pad.t + 18, name, 'text-anchor="middle"');
    }
    markup += '</g>';
    for (const [tick, title] of yTicks) {
      const y = sy(tick);
      markup += '<path d="M' + pad.l + ' ' + y + 'H' + pad.r + '" stroke="' + line + '"/>';
      markup += label(pad.l - 10, y + 4, title, 'text-anchor="end"');
    }
    for (const tick of xTicks) {
      const x = sx(tick);
      markup += '<path d="M' + x + ' ' + pad.b + 'v4" stroke="' + line + '"/>';
      markup += label(x, pad.b + 19, format(tick, 4), 'text-anchor="middle"');
    }
    markup += '<path d="M' + pad.l + ' ' + pad.t + 'V' + pad.b + 'H' + pad.r + '" stroke="' + line + '" fill="none"/>';
    markup += '<g clip-path="url(#clip-' + plotId + ')">';
    for (const row of source) {
      if (!visible.has(row.key)) continue;
      const pts = row.items.filter(([, y]) => Number.isFinite(y));
      if (row.style === 'point') {
        markup += pts.map(([x, y]) => '<circle cx="' + sx(x) + '" cy="' + sy(y)
          + '" r="3" fill="' + row.color + '" opacity=".88"/>').join('');
      } else if (row.style === 'bar') {
        const width = data.x.length > 1 ? Math.max(2, (sx(data.x[1]) - sx(data.x[0])) * .8) : 16;
        markup += pts.map(([x, y]) => '<rect x="' + (sx(x) - width / 2) + '" y="' + sy(y) + '" width="' + width
          + '" height="' + Math.max(0, sy(0) - sy(y)) + '" rx="2" fill="' + row.color + '" opacity=".84"/>').join('');
      } else {
        let path = '', starts = true;
        for (const [x, y] of row.items) {
          if (!Number.isFinite(y)) { starts = true; continue; }
          path += (starts ? 'M' : 'L') + sx(x).toFixed(2) + ' ' + sy(y).toFixed(2);
          starts = false;
        }
        markup += '<path d="' + path + '" fill="none" stroke="' + row.color + '" stroke-width="2.2" stroke-linejoin="round"/>';
      }
    }
    markup += '</g>' + label((pad.l + pad.r) / 2, 296, xlabel ?? '', 'text-anchor="middle"');
    if (data.weibullPaper) markup += label(13, 130, 'F(t)', 'text-anchor="middle" transform="rotate(-90 13 130)"');
    if (withTitle) {
      let x = 260;
      for (const row of source.filter((r) => visible.has(r.key)).slice(0, 4)) {
        markup += '<path d="M' + x + ' 15h10" stroke="' + row.color + '" stroke-width="3"/>';
        markup += label(x + 15, 19, row.key, 'font-size="10"');
        x += Array.from(row.key).length * 9 + 25;
      }
    }
    const content = markup + '</g><line id="crosshair" hidden stroke="' + fg + '" stroke-width="1" stroke-dasharray="3 4"/>';
    if (withTitle) return content;
    canvas.innerHTML = content;
  }

  function screen(e) {
    const bounds = canvas.getBoundingClientRect();
    return [(e.clientX - bounds.left) * 720 / bounds.width, e.clientX - bounds.left, e.clientY - bounds.top];
  }

  canvas.addEventListener('pointermove', (e) => {
    const [px, x, y] = screen(e);
    const hair = canvas.querySelector('#crosshair');
    if (px < pad.l || px > pad.r || e.pointerType === 'touch') {
      tooltip.hidden = true;
      hair.setAttribute('hidden', '');
      return;
    }
    const xData = span[0] + (px - pad.l) / (pad.r - pad.l) * (span[1] - span[0]);
    const ref = data.x.reduce((best, v) => Math.abs(v - xData) < Math.abs(best - xData) ? v : best, data.x[0]);
    const details = [];
    for (const line of source.filter((r) => visible.has(r.key) && r.style !== 'point')) {
      const pt = line.items.find(([v]) => v === ref);
      if (pt) details.push(escape(line.key) + '　' + escape(format(pt[1])));
    }
    tooltip.innerHTML = '<b>' + escape(format(ref)) + '</b>' + (details.length ? '<br>' + details.join('<br>') : '');
    tooltip.style.left = Math.max(0, Math.min(x + 9, box.clientWidth - 185)) + 'px';
    tooltip.style.top = Math.max(4, y - 22) + 'px';
    tooltip.hidden = false;
    hair.removeAttribute('hidden');
    for (const [key, v] of Object.entries({ x1: dimensions.sx(ref), x2: dimensions.sx(ref), y1: pad.t, y2: pad.b })) hair.setAttribute(key, v);
  });
  canvas.addEventListener('pointerleave', () => {
    tooltip.hidden = true;
    canvas.querySelector('#crosshair')?.setAttribute('hidden', '');
  });
  canvas.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const [px] = screen(e);
    const focus = Math.min(1, Math.max(0, (px - pad.l) / (pad.r - pad.l)));
    const full = xmax - xmin;
    const old = span[1] - span[0];
    const next = Math.max(full / 30, Math.min(full, old * (e.deltaY > 0 ? 1.23 : .81)));
    const start = Math.max(xmin, Math.min(xmax - next, span[0] + (old - next) * focus));
    span = [start, start + next];
    render();
  }, { passive: false });
  for (const row of source) {
    const button = document.createElement('button');
    button.className = 'legend-button';
    button.setAttribute('aria-pressed', 'true');
    button.innerHTML = '<i style="background:' + row.color + '"></i>' + escape(row.key);
    button.onclick = () => {
      if (visible.has(row.key)) visible.delete(row.key); else visible.add(row.key);
      button.setAttribute('aria-pressed', String(visible.has(row.key)));
      render();
    };
    legend.append(button);
  }
  render();
  return {
    reset: () => { span = [xmin, xmax]; render(); },
    svg: () => {
      const clone = canvas.cloneNode(false);
      clone.setAttribute('width', '720');
      clone.setAttribute('height', '303');
      clone.innerHTML = render(true);
      return new XMLSerializer().serializeToString(clone);
    },
  };
}

export function reportChartSvg(data, unit) {
  return shapeChart(document.createElement('div'), data, unit, false).svg();
}

function echartsChart(container, data, unit) {
  const panel = document.createElement('div');
  panel.className = 'echarts-panel';
  container.append(panel);
  const chart = window.echarts.init(panel, dark() ? 'dark' : null, { renderer: 'svg' });
  const cross = Object.entries(data.series || {}).map(([name, y], i) => ({
    name, type: data.bars ? 'bar' : 'line',
    data: y.map((v, j) => [data.x[j], v]), showSymbol: false,
    markArea: i === 0 && data.bands?.length ? {
      silent: true, data: data.bands.map(([start, end, label]) => [{ xAxis: start, name: label }, { xAxis: end }]),
    } : undefined,
  }));
  chart.setOption({
    backgroundColor: dark() ? '#182b29' : '#ffffff',
    animation: false, color: palette, grid: { left: '5%', right: '5%', top: 38, bottom: 53, containLabel: true },
    xAxis: { type: 'value', name: data.xlabel === '时间' ? '时间 / ' + unit : data.xlabel, nameLocation: 'middle', nameGap: 29 },
    yAxis: { type: 'value', scale: !data.probability, min: data.probability ? 0 : undefined,
      max: data.probability ? 1 : undefined, name: data.weibullPaper ? 'F(t)' : data.ylabel,
      axisLabel: data.weibullPaper ? { formatter: (value) => format(-Math.expm1(-Math.exp(value)) * 100, 3) + '%' } : undefined },
    tooltip: { trigger: 'axis', renderMode: 'richText' },
    legend: { bottom: 6, type: 'scroll' },
    dataZoom: [{ type: 'inside', zoomOnMouseWheel: 'ctrl', moveOnMouseMove: false }],
    series: [...cross, ...Object.entries(data.points || {}).map(([name, points]) => ({
      name, data: points, type: 'scatter', symbolSize: 6,
    }))],
  });
  const observer = new ResizeObserver(() => { if (panel.isConnected) chart.resize(); else observer.disconnect(); });
  observer.observe(panel);
  return {
    reset: () => chart.dispatchAction({ type: 'dataZoom', start: 0, end: 100 }),
    svg: () => decodeURIComponent(chart.getDataURL({ type: 'svg' }).split(',').slice(1).join(',')),
  };
}

export function mountChart(container, data, unit) {
  const chart = window.echarts ? echartsChart(container, data, unit) : shapeChart(container, data, unit);
  const card = container.closest('.card');
  card.querySelector('[data-chart-reset]').onclick = chart.reset;
  for (const button of card.querySelectorAll('[data-chart-export]')) {
    button.onclick = async () => {
      const name = data.title.replace(/[^\p{L}\p{N}]+/gu, '-');
      const svg = new Blob([chart.svg()], { type: 'image/svg+xml;charset=utf-8' });
      if (button.dataset.chartExport === 'svg') {
        download(svg, name + '.svg');
        return;
      }
      const url = URL.createObjectURL(svg);
      const img = new Image();
      try {
        await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = url; });
        const bitmap = document.createElement('canvas');
        bitmap.width = 2 * (img.naturalWidth || 720);
        bitmap.height = 2 * (img.naturalHeight || 303);
        bitmap.getContext('2d').drawImage(img, 0, 0, bitmap.width, bitmap.height);
        bitmap.toBlob((blob) => { if (blob) download(blob, name + '.png'); }, 'image/png');
      } finally {
        URL.revokeObjectURL(url);
      }
    };
  }
}
