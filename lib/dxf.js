function fmt(n) {
  const v = Number.isFinite(Number(n)) ? Number(n) : 0;
  return String(Math.round(v * 10000) / 10000);
}

function clamp01(n) {
  n = Number(n);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

export function normalizeFacade(data, requestedWidth = 12, requestedHeight = 6) {
  const widthMeters = Number(requestedWidth) > 0 ? Number(requestedWidth) : Number(data?.canvas?.widthMeters) || 12;
  const heightMeters = Number(requestedHeight) > 0 ? Number(requestedHeight) : Number(data?.canvas?.heightMeters) || Math.max(3, widthMeters * 0.5);

  const layers = [
    'A-FACADE-OUTLINE',
    'A-OPENING-WINDOW',
    'A-OPENING-DOOR',
    'A-FLOOR-LINE',
    'A-AXIS',
    'A-COLUMN',
    'A-BALCONY-RAILING',
    'A-ORNAMENT-SIMPLIFIED',
    'A-NOTE',
    'A-REFERENCE'
  ];

  const lines = Array.isArray(data?.lines) ? data.lines.map((l) => ({
    layer: layers.includes(l.layer) ? l.layer : 'A-ORNAMENT-SIMPLIFIED',
    x1: clamp01(l.x1),
    y1: clamp01(l.y1),
    x2: clamp01(l.x2),
    y2: clamp01(l.y2),
    weight: Math.max(1, Math.min(5, Number(l.weight) || 1))
  })) : [];

  const openings = Array.isArray(data?.openings) ? data.openings.map((o) => ({
    type: o.type === 'door' ? 'door' : 'window',
    x: clamp01(o.x),
    y: clamp01(o.y),
    w: Math.max(0.005, Math.min(1, Number(o.w) || 0.05)),
    h: Math.max(0.005, Math.min(1, Number(o.h) || 0.08)),
    arch: Boolean(o.arch),
    label: String(o.label || '')
  })).filter(o => o.x + o.w > 0 && o.x < 1 && o.y + o.h > 0 && o.y < 1) : [];

  const columns = Array.isArray(data?.columns) ? data.columns.map((c) => ({
    x: clamp01(c.x),
    y: clamp01(c.y),
    w: Math.max(0.003, Math.min(1, Number(c.w) || 0.03)),
    h: Math.max(0.003, Math.min(1, Number(c.h) || 0.3))
  })).filter(c => c.x + c.w > 0 && c.x < 1 && c.y + c.h > 0 && c.y < 1) : [];

  const outline = Array.isArray(data?.facade_outline) && data.facade_outline.length >= 3
    ? data.facade_outline.map(p => ({ x: clamp01(p.x), y: clamp01(p.y) }))
    : [
      { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }
    ];

  const notes = Array.isArray(data?.notes) ? data.notes.slice(0, 12).map(String) : [];

  return { widthMeters, heightMeters, outline, lines, openings, columns, notes, layers };
}

export function toCadPoint(p, widthMeters, heightMeters) {
  return {
    x: clamp01(p.x) * widthMeters,
    y: (1 - clamp01(p.y)) * heightMeters
  };
}

function dxfLine(layer, x1, y1, x2, y2) {
  return `0\nLINE\n8\n${layer}\n10\n${fmt(x1)}\n20\n${fmt(y1)}\n30\n0\n11\n${fmt(x2)}\n21\n${fmt(y2)}\n31\n0\n`;
}

function dxfText(layer, text, x, y, height = 0.18) {
  const safe = String(text).replace(/[\r\n]+/g, ' ').slice(0, 240);
  return `0\nTEXT\n8\n${layer}\n10\n${fmt(x)}\n20\n${fmt(y)}\n30\n0\n40\n${fmt(height)}\n1\n${safe}\n`;
}

function dxfLwPolyline(layer, points, closed = true) {
  let s = `0\nLWPOLYLINE\n8\n${layer}\n90\n${points.length}\n70\n${closed ? 1 : 0}\n`;
  for (const p of points) s += `10\n${fmt(p.x)}\n20\n${fmt(p.y)}\n`;
  return s;
}

function rectEntity(layer, x, y, w, h) {
  return dxfLwPolyline(layer, [
    { x, y }, { x: x + w, y }, { x: x + w, y: y - h }, { x, y: y - h }
  ], true);
}

function archEntity(layer, x, y, w, h) {
  const r = w / 2;
  const springY = y - h + r;
  let s = '';
  s += dxfLine(layer, x, y, x, springY);
  s += dxfLine(layer, x + w, y, x + w, springY);
  s += dxfLine(layer, x, y, x + w, y);
  s += `0\nARC\n8\n${layer}\n10\n${fmt(x + r)}\n20\n${fmt(springY)}\n30\n0\n40\n${fmt(r)}\n50\n0\n51\n180\n`;
  return s;
}

export function buildDxf(rawData, widthMeters, heightMeters) {
  const data = normalizeFacade(rawData, widthMeters, heightMeters);
  let dxf = '0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1027\n0\nENDSEC\n';
  dxf += '0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLAYER\n70\n20\n';
  const colors = {
    'A-FACADE-OUTLINE': 7,
    'A-OPENING-WINDOW': 4,
    'A-OPENING-DOOR': 2,
    'A-FLOOR-LINE': 8,
    'A-AXIS': 1,
    'A-COLUMN': 3,
    'A-BALCONY-RAILING': 5,
    'A-ORNAMENT-SIMPLIFIED': 9,
    'A-NOTE': 6,
    'A-REFERENCE': 30
  };
  for (const layer of data.layers) {
    dxf += `0\nLAYER\n2\n${layer}\n70\n0\n62\n${colors[layer] || 7}\n6\nCONTINUOUS\n`;
  }
  dxf += '0\nENDTAB\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n';

  const outlinePts = data.outline.map(p => toCadPoint(p, data.widthMeters, data.heightMeters));
  dxf += dxfLwPolyline('A-FACADE-OUTLINE', outlinePts, true);

  for (const l of data.lines) {
    const p1 = toCadPoint({ x: l.x1, y: l.y1 }, data.widthMeters, data.heightMeters);
    const p2 = toCadPoint({ x: l.x2, y: l.y2 }, data.widthMeters, data.heightMeters);
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len > 0.05) dxf += dxfLine(l.layer, p1.x, p1.y, p2.x, p2.y);
  }

  for (const o of data.openings) {
    const x = o.x * data.widthMeters;
    const yTop = (1 - o.y) * data.heightMeters;
    const w = o.w * data.widthMeters;
    const h = o.h * data.heightMeters;
    const layer = o.type === 'door' ? 'A-OPENING-DOOR' : 'A-OPENING-WINDOW';
    dxf += o.arch ? archEntity(layer, x, yTop, w, h) : rectEntity(layer, x, yTop, w, h);
    if (w > 0.25 && h > 0.25 && !o.arch) {
      dxf += dxfLine(layer, x + w / 2, yTop, x + w / 2, yTop - h);
      dxf += dxfLine(layer, x, yTop - h / 2, x + w, yTop - h / 2);
    }
  }

  for (const c of data.columns) {
    const x = c.x * data.widthMeters;
    const yTop = (1 - c.y) * data.heightMeters;
    const w = c.w * data.widthMeters;
    const h = c.h * data.heightMeters;
    dxf += rectEntity('A-COLUMN', x, yTop, w, h);
  }

  dxf += dxfLine('A-REFERENCE', 0, -0.4, data.widthMeters, -0.4);
  dxf += dxfText('A-REFERENCE', `Facade width: ${fmt(data.widthMeters)} m`, 0, -0.75, 0.2);
  dxf += dxfText('A-NOTE', 'AI-generated facade base drawing. Verify all dimensions before production use.', 0, data.heightMeters + 0.45, 0.22);
  data.notes.forEach((note, i) => dxf += dxfText('A-NOTE', note, 0, data.heightMeters + 0.85 + i * 0.28, 0.16));

  dxf += '0\nENDSEC\n0\nEOF\n';
  return dxf;
}

function svgLine(layer, x1, y1, x2, y2) {
  const cls = layer.replace(/[^a-zA-Z0-9]/g, '_');
  return `<line class="${cls}" data-layer="${layer}" x1="${fmt(x1 * 100)}%" y1="${fmt(y1 * 100)}%" x2="${fmt(x2 * 100)}%" y2="${fmt(y2 * 100)}%" />`;
}

export function buildSvg(rawData) {
  const data = normalizeFacade(rawData);
  const outline = data.outline.map(p => `${fmt(p.x * 1000)},${fmt(p.y * 1000)}`).join(' ');
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid meet">`;
  svg += `<style>
    svg{background:#05070a}.A_FACADE_OUTLINE{stroke:#f8fafc;stroke-width:3;fill:none}.A_OPENING_WINDOW{stroke:#68d8ff;stroke-width:2;fill:rgba(104,216,255,.08)}.A_OPENING_DOOR{stroke:#ffcf70;stroke-width:2;fill:rgba(255,207,112,.08)}.A_FLOOR_LINE{stroke:#7c8594;stroke-width:2}.A_AXIS{stroke:#ff6b6b;stroke-width:1;stroke-dasharray:8 8}.A_COLUMN{stroke:#8aff9b;stroke-width:2;fill:rgba(138,255,155,.06)}.A_BALCONY_RAILING{stroke:#d6bcfa;stroke-width:1.5}.A_ORNAMENT_SIMPLIFIED{stroke:#cbd5e1;stroke-width:1;opacity:.75}.A_NOTE,.A_REFERENCE{stroke:#94a3b8;stroke-width:1}
  </style>`;
  svg += `<polyline class="A_FACADE_OUTLINE" points="${outline}" />`;
  for (const l of data.lines) svg += `<line class="${l.layer.replace(/[^a-zA-Z0-9]/g, '_')}" x1="${fmt(l.x1 * 1000)}" y1="${fmt(l.y1 * 1000)}" x2="${fmt(l.x2 * 1000)}" y2="${fmt(l.y2 * 1000)}" />`;
  for (const c of data.columns) svg += `<rect class="A_COLUMN" x="${fmt(c.x * 1000)}" y="${fmt(c.y * 1000)}" width="${fmt(c.w * 1000)}" height="${fmt(c.h * 1000)}" />`;
  for (const o of data.openings) {
    const cls = o.type === 'door' ? 'A_OPENING_DOOR' : 'A_OPENING_WINDOW';
    if (o.arch) {
      const x = o.x * 1000, y = o.y * 1000, w = o.w * 1000, h = o.h * 1000;
      const r = w / 2;
      const spring = y + h - r;
      svg += `<path class="${cls}" d="M ${fmt(x)} ${fmt(y)} L ${fmt(x)} ${fmt(spring)} A ${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(x + w)} ${fmt(spring)} L ${fmt(x + w)} ${fmt(y)} Z" />`;
    } else {
      svg += `<rect class="${cls}" x="${fmt(o.x * 1000)}" y="${fmt(o.y * 1000)}" width="${fmt(o.w * 1000)}" height="${fmt(o.h * 1000)}" />`;
    }
  }
  svg += `</svg>`;
  return svg;
}
