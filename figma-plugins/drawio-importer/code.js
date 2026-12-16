// draw.io(.drawio) → Figma 변환 플러그인 (메인 스레드)
// UI가 파싱한 모델(셀·엣지)을 받아, 도형 서명(sig)별로 지정한 컴포넌트 인스턴스로 만든다.

figma.showUI(__html__, { width: 460, height: 740, themeColors: true });

var STORE_KEY = 'drawioImporterMapping.v1';
var mapping = {};
var compCache = {};
var FONT = { regular: { family: 'Inter', style: 'Regular' }, bold: { family: 'Inter', style: 'Bold' } };
var useConnector = true;

function hexToRgb(h) {
  if (!h || h === 'none' || h === 'default') return null;
  h = String(h).trim().replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return { r: parseInt(h.substr(0, 2), 16) / 255, g: parseInt(h.substr(2, 2), 16) / 255, b: parseInt(h.substr(4, 2), 16) / 255 };
}
function solid(h) { var c = hexToRgb(h); return c ? [{ type: 'SOLID', color: c }] : []; }
function post(m) { figma.ui.postMessage(m); }
function log(msg, level) { post({ type: 'log', msg: msg, level: level || 'info' }); }

// ───── 매핑 ─────
async function loadMapping() { mapping = (await figma.clientStorage.getAsync(STORE_KEY)) || {}; }
async function saveMapping() { await figma.clientStorage.setAsync(STORE_KEY, mapping); }
function sendSelection() {
  var s = figma.currentPage.selection;
  post({ type: 'selection', name: s.length ? s[0].name + ' (' + s[0].type + ')' : '' });
}
async function resolveComponent(n) {
  if (n.type === 'COMPONENT') return n;
  if (n.type === 'COMPONENT_SET') return n.defaultVariant;
  if (n.type === 'INSTANCE') return await n.getMainComponentAsync();
  return null;
}
async function assignSig(sig) {
  var sel = figma.currentPage.selection;
  if (!sel.length) { log('Figma에서 컴포넌트(또는 인스턴스)를 먼저 선택하세요.', 'warn'); return; }
  var comp = await resolveComponent(sel[0]);
  if (!comp) { log('선택한 항목이 컴포넌트가 아닙니다: ' + sel[0].name, 'warn'); return; }
  mapping[sig] = { id: comp.id, key: comp.key, remote: !!comp.remote, name: (comp.parent && comp.parent.type === 'COMPONENT_SET' ? comp.parent.name + ' / ' : '') + comp.name };
  delete compCache[sig];
  await saveMapping();
  post({ type: 'mapping', mapping: mapping });
  log('지정: ' + mapping[sig].name, 'ok');
}
async function getComp(sig) {
  if (compCache[sig] !== undefined) return compCache[sig];
  var m = mapping[sig], comp = null;
  if (m) {
    try {
      if (m.remote && m.key) comp = await figma.importComponentByKeyAsync(m.key);
      else {
        var n = await figma.getNodeByIdAsync(m.id);
        if (n && n.type === 'COMPONENT') comp = n;
        else if (m.key) comp = await figma.importComponentByKeyAsync(m.key);
      }
    } catch (e) { log('컴포넌트를 불러오지 못해 기본 도형으로 대체: ' + m.name, 'warn'); }
  }
  compCache[sig] = comp;
  return comp;
}

// ───── 글꼴/텍스트 ─────
async function prepareFonts(f) {
  async function tryLoad(font, fb) {
    try { await figma.loadFontAsync(font); return font; }
    catch (e) { log('글꼴 "' + font.family + ' ' + font.style + '" 없음 → Inter 대체', 'warn'); await figma.loadFontAsync(fb); return fb; }
  }
  FONT.regular = await tryLoad({ family: f.family, style: f.regular }, { family: 'Inter', style: 'Regular' });
  FONT.bold = await tryLoad({ family: f.family, style: f.bold }, { family: 'Inter', style: 'Bold' });
}
async function setChars(t, str) {
  var autoResize = t.textAutoResize, width = t.width, height = t.height;
  var fonts = t.fontName === figma.mixed ? t.getRangeAllFontNames(0, Math.max(t.characters.length, 1)) : [t.fontName];
  for (var i = 0; i < fonts.length; i++) await figma.loadFontAsync(fonts[i]);
  t.characters = str;
  if (autoResize === 'NONE' || autoResize === 'HEIGHT') {
    if (t.textAutoResize !== 'NONE') t.textAutoResize = 'NONE';
    t.resize(width, height);
  }
  if (t.textAutoResize !== autoResize) t.textAutoResize = autoResize;
}
function makeText(str, c, box) {
  var t = figma.createText();
  t.fontName = c.bold ? FONT.bold : FONT.regular;
  t.characters = str;
  t.fontSize = c.fontSize || 12;
  var f = solid(c.fontColor || '#000000');
  if (f.length) t.fills = f;
  var al = { left: 'LEFT', center: 'CENTER', right: 'RIGHT' }[c.align] || 'CENTER';
  t.textAlignHorizontal = al;
  if (box) {
    t.textAutoResize = 'NONE';
    t.resize(Math.max(box.w, 1), Math.max(box.h, 1));
    t.x = box.x; t.y = box.y;
    t.textAlignVertical = { top: 'TOP', middle: 'CENTER', bottom: 'BOTTOM' }[c.valign] || 'CENTER';
  } else t.textAutoResize = 'WIDTH_AND_HEIGHT';
  return t;
}
// 단계 화면(main): '1단계' + '정보제공동의' 두 줄 → '1단계 정보제공동의' 한 줄. 첫 줄이 짧은 머리말(8자 이하)일 때만 합침
function shownText(c, opt) {
  var t = c.text || '';
  if (!opt.oneLine || c.kind !== 'main') return t;
  var L = t.split('\n');
  if (L.length >= 2 && L[0].length <= 8) return [L[0] + ' ' + L[1]].concat(L.slice(2)).join('\n');
  return t;
}
async function fillInstance(inst, text) {
  var all = inst.findAll(function (n) { return n.type === 'TEXT'; });
  var norm = function (n) { return String(n.name).toLowerCase().replace(/[^a-z0-9가-힣]/g, ''); };
  // Node-Link 레이어는 절대 채우지 않는다(줄바꿈 텍스트가 넘어가는 문제 방지)
  var cand = all.filter(function (n) { return norm(n) !== 'nodelink'; });
  // 'Label' 레이어가 있으면 줄바꿈 포함 전체 문구를 그 레이어 하나에 넣는다
  var lab = cand.filter(function (n) { return norm(n) === 'label'; });
  var tn = lab.length ? [lab[0]] : cand.filter(function (n) { return n.visible; });
  tn.sort(function (a, b) {
    var A = a.absoluteBoundingBox, B = b.absoluteBoundingBox;
    return A && B ? (A.y - B.y) || (A.x - B.x) : 0;
  });
  if (!tn.length) return false;
  var lines = text.split('\n'), slots = [];
  if (tn.length === 1) slots = [text];
  else for (var i = 0; i < tn.length; i++) slots.push(i < tn.length - 1 ? (lines[i] || '') : lines.slice(i).join('\n'));
  for (var j = 0; j < tn.length; j++) {
    try { await setChars(tn[j], slots[j]); } catch (e) { log('텍스트 입력 실패: ' + e.message, 'warn'); }
  }
  return true;
}

// ───── 도형 ─────
function polyPoints(shape, w, h) {
  if (shape === 'rhombus') return [[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]];
  if (shape === 'triangle') return [[w / 2, 0], [w, h], [0, h]];
  if (shape === 'parallelogram') { var o = w * 0.2; return [[o, 0], [w, 0], [w - o, h], [0, h]]; }
  if (shape === 'hexagon') { var q = w * 0.25; return [[q, 0], [w - q, 0], [w, h / 2], [w - q, h], [q, h], [0, h / 2]]; }
  if (shape === 'step') { var s = w * 0.2; return [[0, 0], [w - s, 0], [w, h / 2], [w - s, h], [0, h], [s, h / 2]]; }
  return null;
}
function styleNode(n, c) {
  var noFill = c.fill === 'none' || !c.fill;
  n.fills = noFill ? [] : solid(c.fill);
  var st = c.stroke && c.stroke !== 'none' ? solid(c.stroke) : [];
  if (st.length) {
    n.strokes = st; n.strokeWeight = c.sw || 1; n.strokeAlign = 'CENTER';
    if (c.dash) n.dashPattern = [6, 4];
  } else n.strokes = [];
}
function nativeShape(c, parent) {
  var node, pts = polyPoints(c.shape, c.w, c.h);
  if (pts) {
    var d = 'M' + pts.map(function (p) { return p[0] + ' ' + p[1]; }).join('L') + 'Z';
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + c.w + '" height="' + c.h + '" viewBox="0 0 ' + c.w + ' ' + c.h + '"><path d="' + d + '" fill="' + (c.fill && c.fill !== 'none' ? c.fill : 'none') + '" stroke="' + (c.stroke && c.stroke !== 'none' ? c.stroke : 'none') + '" stroke-width="' + (c.sw || 1) + '"' + (c.dash ? ' stroke-dasharray="6 4"' : '') + '/></svg>';
    node = figma.createNodeFromSvg(svg);
    node.clipsContent = false; node.fills = [];
  } else if (c.shape === 'ellipse') {
    node = figma.createEllipse(); node.resize(c.w, c.h); styleNode(node, c);
  } else if (c.shape === 'text') {
    return null;
  } else {
    node = figma.createRectangle(); node.resize(c.w, c.h); styleNode(node, c);
    if (c.rounded) node.cornerRadius = Math.min(c.w, c.h) * 0.16;
  }
  parent.appendChild(node);
  node.x = c.x; node.y = c.y;
  return node;
}

// ───── 연결선 ─────
function clip(rect, from, to) { // rect 중심(from)에서 to 방향으로 나가는 경계 교점
  var cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
  var dx = to[0] - cx, dy = to[1] - cy;
  if (!dx && !dy) return [cx, cy];
  var sx = dx ? (rect.w / 2) / Math.abs(dx) : Infinity, sy = dy ? (rect.h / 2) / Math.abs(dy) : Infinity;
  var k = Math.min(sx, sy);
  return [cx + dx * k, cy + dy * k];
}
function edgePath(e, rects) {
  var s = e.source && rects[e.source], t = e.target && rects[e.target];
  var sp = e.sourcePoint, tp = e.targetPoint;
  var sc = s ? [s.x + s.w / 2, s.y + s.h / 2] : sp, tc = t ? [t.x + t.w / 2, t.y + t.h / 2] : tp;
  if (!sc || !tc) return null;
  var mid = (e.points || []).slice();
  if (!mid.length && e.elbow) {
    if (Math.abs(tc[0] - sc[0]) >= Math.abs(tc[1] - sc[1])) { var mx = (sc[0] + tc[0]) / 2; mid = [[mx, sc[1]], [mx, tc[1]]]; }
    else { var my = (sc[1] + tc[1]) / 2; mid = [[sc[0], my], [tc[0], my]]; }
  }
  var pts = [sc].concat(mid, [tc]);
  if (s) pts[0] = clip(s, sc, pts[1]);
  if (t) pts[pts.length - 1] = clip(t, tc, pts[pts.length - 2]);
  return pts;
}
function edgeSvg(edges, rects, W, H, ox, oy) {
  var body = '';
  edges.forEach(function (e) {
    var pts = edgePath(e, rects);
    if (!pts) return;
    pts = pts.map(function (p) { return [p[0] - ox, p[1] - oy]; });
    var col = e.color && e.color !== 'none' ? e.color : '#000000';
    var d = 'M' + pts.map(function (p) { return p[0] + ' ' + p[1]; }).join('L');
    body += '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="' + (e.sw || 1) + '"' + (e.dash ? ' stroke-dasharray="6 4"' : '') + '/>';
    if (e.endArrow !== 'none') body += arrowHead(pts[pts.length - 2], pts[pts.length - 1], col);
    if (e.startArrow && e.startArrow !== 'none') body += arrowHead(pts[1], pts[0], col);
  });
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">' + body + '</svg>';
}
function arrowHead(a, b, col) {
  var ang = Math.atan2(b[1] - a[1], b[0] - a[0]), L = 9, W = 4.5;
  var bx = b[0] - L * Math.cos(ang), by = b[1] - L * Math.sin(ang);
  var p1 = [bx + W * Math.sin(ang), by - W * Math.cos(ang)], p2 = [bx - W * Math.sin(ang), by + W * Math.cos(ang)];
  return '<path d="M' + b[0] + ' ' + b[1] + 'L' + p1[0] + ' ' + p1[1] + 'L' + p2[0] + ' ' + p2[1] + 'Z" fill="' + col + '"/>';
}
async function makeConnector(e, ends, frame) {
  var s = ends[e.source], t = ends[e.target];
  var c = figma.createConnector();
  frame.appendChild(c);
  c.connectorStart = { endpointNodeId: s.id, magnet: 'AUTO' };
  c.connectorEnd = { endpointNodeId: t.id, magnet: 'AUTO' };
  c.connectorLineType = e.elbow ? 'ELBOWED' : 'STRAIGHT';
  c.connectorStartStrokeCap = e.startArrow && e.startArrow !== 'none' ? 'ARROW_LINES' : 'NONE';
  c.connectorEndStrokeCap = e.endArrow === 'none' ? 'NONE' : (e.endArrow === 'open' ? 'ARROW_LINES' : 'ARROW_EQUILATERAL');
  var col = solid(e.color || '#000000');
  if (col.length) c.strokes = col;
  c.strokeWeight = e.sw || 1;
  if (e.dash) c.dashPattern = [6, 4];
  if (e.text) {
    c.text.fontName = FONT.regular;
    await figma.loadFontAsync(FONT.regular);
    c.text.characters = e.text;
  }
  c.name = 'edge ' + e.id;
  return c;
}

// ───── 변환 ─────
async function convertPage(pg, opt, ox, stats) {
  var xs = [], ys = [], xe = [], ye = [];
  // 범례(legend) 샘플 도형은 기본 제외 — 컴포넌트로 바뀌면 상단에 겹쳐 쌓임
  var allCells = pg.cells.filter(function (c) { return opt.legend || c.kind !== 'legend'; });
  allCells.forEach(function (c) { xs.push(c.x); ys.push(c.y); xe.push(c.x + c.w); ye.push(c.y + c.h); });
  pg.edges.forEach(function (e) { (e.points || []).forEach(function (p) { xs.push(p[0]); ys.push(p[1]); xe.push(p[0]); ye.push(p[1]); }); });
  var pad = 40;
  var minX = (xs.length ? Math.min.apply(null, xs) : 0) - pad, minY = (ys.length ? Math.min.apply(null, ys) : 0) - pad;
  var W = Math.max((xe.length ? Math.max.apply(null, xe) : 100) - minX + pad, 100), H = Math.max((ye.length ? Math.max.apply(null, ye) : 100) - minY + pad, 100);

  var frame = figma.createFrame();
  frame.name = pg.name; frame.resize(W, H); frame.clipsContent = false;
  var made = [], ratios = [];
  frame.fills = opt.bg ? solid('#FFFFFF') : [];
  frame.x = ox; frame.y = 0;

  var rects = {}, ends = {};
  for (var i = 0; i < allCells.length; i++) {
    var c = allCells[i];
    c = Object.assign({}, c, { x: c.x - minX, y: c.y - minY });
    rects[c.id] = { x: c.x, y: c.y, w: c.w, h: c.h };
    var partial = [];
    try {
      // 캔버스 전체 배경(vswim-bg)은 컴포넌트로 바꾸지 않고 배경 사각형으로만 그림(문구는 열 머리글이 한데 섞여 있어 제외)
      var isBg = c.src === 'vswim-bg';
      if (isBg) c.text = '';
      var comp = (opt.useMapping && !isBg) ? await getComp(c.sig) : null;
      c.text = shownText(c, opt);
      if (comp) {
        var inst = comp.createInstance();
        frame.appendChild(inst);
        partial.push(inst);
        inst.name = c.text ? c.text.split('\n')[0].slice(0, 40) : String(c.id);
        // 글꼴·크기는 컴포넌트 기본값 유지. 텍스트만 교체한 뒤 원본 도형의 중심에 맞춰 배치
        var ok = await fillInstance(inst, c.text);
        if (opt.resize) { try { inst.resize(c.w, c.h); } catch (e1) {} }
        inst.x = c.x + (c.w - inst.width) / 2;
        inst.y = c.y + (c.h - inst.height) / 2;
        rects[c.id] = { x: inst.x, y: inst.y, w: inst.width, h: inst.height };
        if (!ok && c.text) log('"' + c.text.split('\n')[0] + '": 컴포넌트에 텍스트 레이어가 없습니다.', 'warn');
        ends[c.id] = inst; stats.instances++;
        made.push({ c: c, nodes: [inst] });
        ratios.push(Math.max(inst.width / Math.max(c.w, 1), inst.height / Math.max(c.h, 1)));
      } else {
        var shape = nativeShape(c, frame);
        var tx = null;
        if (c.text) {
          tx = makeText(c.text, c, { x: c.x + 4, y: c.y, w: c.w - 8, h: c.h });
          frame.appendChild(tx);
        }
        if (shape) shape.name = c.text ? c.text.split('\n')[0].slice(0, 40) : String(c.id);
        ends[c.id] = shape || tx; stats.shapes++;
        made.push({ c: c, nodes: [shape, tx].filter(Boolean) });
      }
    } catch (err) {
      // 오류 시 (0,0)에 위치 없이 남는 인스턴스를 치우고, 기본 도형으로 제자리에 다시 그림
      log('셀 "' + String(c.text || c.id).split('\n')[0] + '" (' + c.id + ') 컴포넌트 변환 실패 → 기본 도형으로 대체: ' + (err && err.message ? err.message : err), 'warn');
      partial.forEach(function (nd) { try { nd.remove(); } catch (e3) {} });
      try {
        var fb = nativeShape(c, frame), ft = null;
        if (c.text) { ft = makeText(c.text, c, { x: c.x + 4, y: c.y, w: c.w - 8, h: c.h }); frame.appendChild(ft); }
        ends[c.id] = fb || ft; stats.shapes++;
        made.push({ c: c, nodes: [fb, ft].filter(Boolean) });
      } catch (e4) { log('셀 ' + c.id + ' 기본 도형도 실패: ' + e4.message, 'warn'); stats.failed++; }
    }
  }

  // 간격 배율: 컴포넌트가 도형보다 크면 겹치므로, 도형 중심 위치를 같은 비율로 벌림(크기는 유지)
  var k = 1;
  if (opt.auto !== false && ratios.length) {
    ratios.sort(function (a, b) { return a - b; });
    k = Math.min(Math.max(1, ratios[Math.floor((ratios.length - 1) * 0.9)]), 2.5);
  }
  k *= (opt.scale || 1);
  if (k !== 1) {
    made.forEach(function (m) {
      var dx = (m.c.x + m.c.w / 2) * (k - 1), dy = (m.c.y + m.c.h / 2) * (k - 1);
      m.nodes.forEach(function (nd) { nd.x += dx; nd.y += dy; });
      rects[m.c.id].x += dx; rects[m.c.id].y += dy;
    });
    W *= k; H *= k;
    frame.resize(W, H);
    stats.scale = Math.round(k * 100) / 100;
  }
  function sp(p) { return p ? [(p[0] - minX) * k, (p[1] - minY) * k] : null; }

  // 엣지
  var shift = pg.edges.map(function (e) {
    return Object.assign({}, e, {
      points: (e.points || []).map(sp),
      sourcePoint: sp(e.sourcePoint),
      targetPoint: sp(e.targetPoint)
    });
  });
  var svgEdges = [];
  for (var k = 0; k < shift.length; k++) {
    var e = shift[k], done = false;
    if (opt.connector && useConnector && e.source && e.target && ends[e.source] && ends[e.target] && !(e.points && e.points.length)) {
      try { await makeConnector(e, ends, frame); done = true; stats.connectors++; }
      catch (er) { useConnector = false; log('이 Figma 파일에서는 커넥터를 만들 수 없어 선(벡터)으로 그립니다.', 'warn'); }
    }
    if (!done) svgEdges.push(e);
  }
  if (svgEdges.length) {
    try {
      var sv = figma.createNodeFromSvg(edgeSvg(svgEdges, rects, W, H, 0, 0));
      sv.name = '연결선'; sv.fills = []; sv.clipsContent = false; sv.x = 0; sv.y = 0;
      frame.appendChild(sv);
      stats.lines += svgEdges.length;
    } catch (e2) { log('연결선 변환 실패: ' + e2.message, 'warn'); }
    // 라벨
    svgEdges.forEach(function (e) {
      if (!e.text) return;
      var pts = edgePath(e, rects); if (!pts) return;
      var m = pts[Math.floor((pts.length - 1) / 2)], n2 = pts[Math.floor((pts.length - 1) / 2) + 1];
      var t = makeText(e.text, { fontSize: 11, fontColor: e.color || '#000000' }, null);
      t.x = (m[0] + n2[0]) / 2 + 3; t.y = (m[1] + n2[1]) / 2 - 14;
      t.name = 'edge ' + e.id + ' label';
      frame.appendChild(t);
    });
  }
  return frame;
}

async function runConvert(msg) {
  var opt = msg.options;
  compCache = {}; useConnector = true;
  await prepareFonts(opt.font);
  var stats = { instances: 0, shapes: 0, connectors: 0, lines: 0, failed: 0 };
  var x = 0, kids = figma.currentPage.children;
  for (var i = 0; i < kids.length; i++) x = Math.max(x, kids[i].x + kids[i].width + 200);
  var created = [];
  for (var p = 0; p < msg.pages.length; p++) {
    post({ type: 'progress', text: '(' + (p + 1) + '/' + msg.pages.length + ') ' + msg.pages[p].name + ' 변환 중…' });
    var f = await convertPage(msg.pages[p], opt, x, stats);
    created.push(f); x = f.x + f.width + 200;
  }
  figma.currentPage.selection = created;
  figma.viewport.scrollAndZoomIntoView(created);
  post({ type: 'done', stats: stats });
  figma.notify('변환 완료: 인스턴스 ' + stats.instances + ' · 기본 도형 ' + stats.shapes + ' · 연결선 ' + (stats.connectors + stats.lines));
}

figma.on('selectionchange', sendSelection);
figma.ui.onmessage = async function (msg) {
  try {
    if (msg.type === 'ready') { await loadMapping(); post({ type: 'mapping', mapping: mapping }); sendSelection(); }
    else if (msg.type === 'assign') await assignSig(msg.sig);
    else if (msg.type === 'clear') { delete mapping[msg.sig]; delete compCache[msg.sig]; await saveMapping(); post({ type: 'mapping', mapping: mapping }); }
    else if (msg.type === 'convert') await runConvert(msg);
  } catch (e) {
    log('오류: ' + (e && e.message ? e.message : e), 'error');
    post({ type: 'done', stats: null });
  }
};
