// HTML 업무흐름도(프로세스 플로우) → Figma 변환 플러그인 (메인 스레드)
// UI(ui.html)가 HTML을 파싱해 보내는 정규화 모델을 받아 Figma 노드로 만든다.
// 지정된 컴포넌트가 있는 종류는 인스턴스로, 없으면 원본 스타일의 기본 도형으로 그린다.

figma.showUI(__html__, { width: 440, height: 720, themeColors: true });

var STORE_KEY = 'flowImporterMapping.v1';
var KINDS = ['start', 'end', 'main', 'sub', 'ref', 'sheet', 'auth', 'decision', 'data', 'rule', 'flag', 'lane', 'description'];
var CENTER_KINDS = { start: 1, end: 1, main: 1, sub: 1, ref: 1, sheet: 1, auth: 1, decision: 1, flag: 1 };
var LEFT_KINDS = { data: 1, rule: 1 };

var mapping = {};
var compCache = {};

// ───────── 유틸 ─────────
function hexToRgb(h) {
  if (!h || h === 'none') return null;
  h = String(h).trim().replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return { r: parseInt(h.substr(0, 2), 16) / 255, g: parseInt(h.substr(2, 2), 16) / 255, b: parseInt(h.substr(4, 2), 16) / 255 };
}
function solid(h) { var c = hexToRgb(h); return c ? [{ type: 'SOLID', color: c }] : []; }
function dashOf(s) {
  if (!s) return [];
  var a = String(s).split(/[ ,]+/).map(Number).filter(function (n) { return !isNaN(n); });
  return a.length ? a : [];
}
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
function post(m) { figma.ui.postMessage(m); }
function log(msg, level) { post({ type: 'log', msg: msg, level: level || 'info' }); }
var ID_RE = /^[A-Z]{1,4}\d?_[A-Z0-9_]+$/;

// ───────── 컴포넌트 매핑 ─────────
async function loadMapping() {
  var saved = await figma.clientStorage.getAsync(STORE_KEY);
  mapping = saved || {};
}
async function saveMapping() { await figma.clientStorage.setAsync(STORE_KEY, mapping); }
function sendInit() { post({ type: 'init', mapping: mapping }); sendSelection(); }

function sendSelection() {
  var s = figma.currentPage.selection;
  post({ type: 'selection', name: s.length ? s[0].name + ' (' + s[0].type + ')' : '' });
}

async function resolveComponent(node) {
  if (node.type === 'COMPONENT') return node;
  if (node.type === 'COMPONENT_SET') return node.defaultVariant;
  if (node.type === 'INSTANCE') return await node.getMainComponentAsync();
  return null;
}

async function assignKind(kind) {
  var sel = figma.currentPage.selection;
  if (!sel.length) { log('Figma에서 컴포넌트(또는 그 인스턴스)를 먼저 선택하세요.', 'warn'); return; }
  var comp = await resolveComponent(sel[0]);
  if (!comp) { log('선택한 항목이 컴포넌트가 아닙니다: ' + sel[0].name, 'warn'); return; }
  mapping[kind] = { id: comp.id, key: comp.key, remote: !!comp.remote, name: (comp.parent && comp.parent.type === 'COMPONENT_SET' ? comp.parent.name + ' / ' : '') + comp.name };
  delete compCache[kind];
  await saveMapping();
  post({ type: 'mapping', mapping: mapping });
  log('[' + kind + '] → ' + mapping[kind].name + ' 지정', 'ok');
}

async function getComponentFor(kind) {
  if (compCache[kind] !== undefined) return compCache[kind];
  var m = mapping[kind];
  var comp = null;
  if (m) {
    try {
      if (m.remote && m.key) comp = await figma.importComponentByKeyAsync(m.key);
      else {
        var n = await figma.getNodeByIdAsync(m.id);
        if (n && n.type === 'COMPONENT') comp = n;
        else if (m.key) comp = await figma.importComponentByKeyAsync(m.key);
      }
    } catch (e) {
      log('[' + kind + '] 컴포넌트를 불러오지 못했습니다(' + m.name + '). 기본 도형으로 대체합니다.', 'warn');
    }
  }
  compCache[kind] = comp;
  return comp;
}

// ───────── 글꼴 ─────────
var FONT = { regular: { family: 'Inter', style: 'Regular' }, bold: { family: 'Inter', style: 'Bold' } };
async function prepareFonts(f) {
  async function tryLoad(font, fallback) {
    try { await figma.loadFontAsync(font); return font; }
    catch (e) { log('글꼴 "' + font.family + ' ' + font.style + '"을(를) 쓸 수 없어 Inter로 대체합니다.', 'warn'); await figma.loadFontAsync(fallback); return fallback; }
  }
  FONT.regular = await tryLoad({ family: f.family, style: f.regular }, { family: 'Inter', style: 'Regular' });
  FONT.bold = await tryLoad({ family: f.family, style: f.bold }, { family: 'Inter', style: 'Bold' });
}

async function setChars(t, str) {
  var fonts = t.fontName === figma.mixed ? t.getRangeAllFontNames(0, Math.max(t.characters.length, 1)) : [t.fontName];
  for (var i = 0; i < fonts.length; i++) await figma.loadFontAsync(fonts[i]);
  t.characters = str;
}

// ───────── 텍스트 생성(기본 도형용) ─────────
// lines: [{str,s,b,fill,x,y}]
function makeText(lines, opt) {
  var t = figma.createText();
  t.fontName = FONT.regular;
  t.characters = lines.map(function (l) { return l.str; }).join('\n');
  t.fontSize = lines[0].s || 10;
  var pos = 0;
  for (var i = 0; i < lines.length; i++) {
    var l = lines[i], len = l.str.length;
    if (len) {
      t.setRangeFontName(pos, pos + len, l.b ? FONT.bold : FONT.regular);
      t.setRangeFontSize(pos, pos + len, l.s || 10);
      var f = solid(l.fill);
      if (f.length) t.setRangeFills(pos, pos + len, f);
    }
    pos += len + 1;
  }
  if (lines.length >= 2 && lines[1].y != null && lines[0].y != null) {
    var pitch = (lines[lines.length - 1].y - lines[0].y) / (lines.length - 1);
    if (pitch > 4) t.lineHeight = { unit: 'PIXELS', value: pitch };
  }
  if (opt && opt.box) {
    t.textAutoResize = 'NONE';
    t.resize(opt.box.w, opt.box.h);
    t.x = opt.box.x; t.y = opt.box.y;
    t.textAlignHorizontal = opt.align || 'CENTER';
    t.textAlignVertical = 'CENTER';
  } else {
    t.textAutoResize = 'WIDTH_AND_HEIGHT';
    t.textAlignHorizontal = 'LEFT';
  }
  return t;
}

function applyStyle(node, p) {
  node.fills = solid(p.fill);
  var st = solid(p.stroke);
  if (st.length) {
    node.strokes = st;
    node.strokeWeight = p.sw != null ? p.sw : 1;
    node.strokeAlign = 'CENTER';
    var d = dashOf(p.dash);
    if (d.length) node.dashPattern = d;
  } else node.strokes = [];
}

function textLines(prims) {
  return prims.filter(function (p) { return p.t === 'text' && p.str; }).map(function (p) { return { str: p.str, s: p.s, b: p.b, fill: p.fill, x: p.x, y: p.y }; });
}

// path 프리미티브들을 SVG로 가져와 정확한 좌표로 배치(대시·화살촉 포함)
function pathSvg(groups, W, H) {
  var body = groups.map(function (g) {
    return '<g id="' + esc(g.id) + '">' + g.paths.map(function (p) {
      var fill = p.fill && p.fill !== 'none' ? p.fill : 'none';
      var a = ' d="' + esc(p.d) + '" fill="' + fill + '"';
      if (p.stroke && p.stroke !== 'none') {
        a += ' stroke="' + p.stroke + '" stroke-width="' + (p.sw != null ? p.sw : 1) + '"';
        if (p.dash) a += ' stroke-dasharray="' + esc(p.dash) + '"';
      }
      return '<path' + a + '/>';
    }).join('') + '</g>';
  }).join('');
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">' + body + '</svg>';
}

// ───────── 인스턴스 텍스트 채우기 ─────────
async function fillInstanceTexts(inst, lines) {
  var all = inst.findAll(function (n) { return n.type === 'TEXT'; });
  var norm = function (n) { return String(n.name).toLowerCase().replace(/[^a-z0-9가-힣]/g, ''); };
  // Node-Link 레이어는 채우지 않고, 'Label' 레이어가 있으면 줄바꿈 포함 전체를 그 레이어에 넣는다
  var cand = all.filter(function (n) { return norm(n) !== 'nodelink'; });
  var lab = cand.filter(function (n) { return norm(n) === 'label'; });
  var tn = lab.length ? [lab[0]] : cand.filter(function (n) { return n.visible; });
  tn.sort(function (a, b) {
    var A = a.absoluteBoundingBox, B = b.absoluteBoundingBox;
    if (!A || !B) return 0;
    return (A.y - B.y) || (A.x - B.x);
  });
  if (!tn.length) return false;
  var strs = lines.map(function (l) { return l.str; });
  var slots = [];
  if (tn.length === 1) slots = [strs.join('\n')];
  else {
    for (var i = 0; i < tn.length; i++) {
      if (i < tn.length - 1) slots.push(strs[i] != null ? strs[i] : '');
      else slots.push(strs.slice(i).join('\n'));
    }
  }
  for (var j = 0; j < tn.length; j++) {
    try { await setChars(tn[j], slots[j]); } catch (e) { log('텍스트 입력 실패(' + inst.name + '): ' + e.message, 'warn'); }
  }
  return true;
}

// ───────── 항목 렌더링 ─────────
async function renderItem(it, frame, opt, stats) {
  var box = it.box;
  var comp = opt.useMapping ? await getComponentFor(it.kind) : null;
  var lines = textLines(it.prims);

  if (comp) {
    var inst = comp.createInstance();
    frame.appendChild(inst);
    inst.name = it.id;
    inst.x = box.x; inst.y = box.y;
    if (opt.resize) { try { inst.resize(box.w, box.h); } catch (e) {} }
    var ok = await fillInstanceTexts(inst, lines);
    if (!ok && lines.length) log(it.id + ': 컴포넌트 안에 텍스트 레이어가 없어 문구를 넣지 못했습니다.', 'warn');
    stats.instances++;
    return inst;
  }

  var made = [];
  var paths = [];
  for (var i = 0; i < it.prims.length; i++) {
    var p = it.prims[i];
    if (p.t === 'rect') {
      var r = figma.createRectangle();
      r.resize(Math.max(p.w, 0.01), Math.max(p.h, 0.01));
      r.x = p.x; r.y = p.y;
      if (p.rx) r.cornerRadius = p.rx;
      applyStyle(r, p);
      frame.appendChild(r); made.push(r);
    } else if (p.t === 'ellipse') {
      var e = figma.createEllipse();
      e.resize(p.rx * 2, p.ry * 2);
      e.x = p.cx - p.rx; e.y = p.cy - p.ry;
      applyStyle(e, p);
      frame.appendChild(e); made.push(e);
    } else if (p.t === 'path') {
      paths.push(p);
    }
  }
  if (paths.length) {
    try {
      var sv = figma.createNodeFromSvg(pathSvg([{ id: it.id + '_shape', paths: paths }], frame.width, frame.height));
      sv.fills = []; sv.clipsContent = false; sv.x = 0; sv.y = 0;
      frame.appendChild(sv); made.push(sv);
    } catch (e2) { log(it.id + ': 도형 변환 실패 - ' + e2.message, 'warn'); }
  }

  if (lines.length) {
    var t;
    if (CENTER_KINDS[it.kind]) {
      t = makeText(lines, { box: box, align: 'CENTER' });
    } else if (it.kind === 'lane') {
      t = makeText(lines, {});
      t.x = lines[0].x; t.y = lines[0].y - lines[0].s * 0.95;
    } else if (LEFT_KINDS[it.kind]) {
      t = makeText(lines, {});
      t.x = Math.min.apply(null, lines.map(function (l) { return l.x; }));
      t.y = lines[0].y - lines[0].s * 0.95;
    } else {
      // 범례·기타: 줄별 개별 텍스트
      for (var k = 0; k < lines.length; k++) {
        var tk = makeText([lines[k]], {});
        tk.x = lines[k].x; tk.y = lines[k].y - lines[k].s * 0.95;
        frame.appendChild(tk); made.push(tk);
      }
      t = null;
    }
    if (t) { frame.appendChild(t); made.push(t); }
  }

  stats.shapes++;
  if (made.length > 1) {
    var g = figma.group(made, frame);
    g.name = it.id;
    return g;
  }
  if (made.length === 1) made[0].name = it.id;
  return made[0];
}

// 화살표: 선·화살촉은 SVG 한 장으로, 라벨 텍스트는 실제 텍스트로
async function renderArrows(items, frame, stats) {
  var groups = [];
  for (var i = 0; i < items.length; i++) {
    var paths = items[i].prims.filter(function (p) { return p.t === 'path'; });
    if (paths.length) groups.push({ id: items[i].id, paths: paths });
  }
  if (groups.length) {
    try {
      var sv = figma.createNodeFromSvg(pathSvg(groups, frame.width, frame.height));
      sv.name = '화살표'; sv.fills = []; sv.clipsContent = false; sv.x = 0; sv.y = 0;
      frame.appendChild(sv);
    } catch (e) { log('화살표 변환 실패: ' + e.message, 'warn'); }
  }
  for (var a = 0; a < items.length; a++) {
    var lines = textLines(items[a].prims);
    for (var b = 0; b < lines.length; b++) {
      var t = makeText([lines[b]], {});
      t.x = lines[b].x; t.y = lines[b].y - lines[b].s * 0.95;
      t.name = items[a].id + '_label';
      frame.appendChild(t);
    }
  }
  stats.arrows += groups.length;
}

// ───────── 디스크립션 ─────────
async function renderDescription(flow, x, opt, stats) {
  var wrap = figma.createFrame();
  wrap.name = flow.title + ' · Description';
  wrap.layoutMode = 'VERTICAL';
  wrap.primaryAxisSizingMode = 'AUTO';
  wrap.counterAxisSizingMode = 'FIXED';
  wrap.resize(360, 100);
  wrap.itemSpacing = 0;
  wrap.fills = solid('#FFFFFF');
  wrap.strokes = solid('#9AA0A6'); wrap.strokeWeight = 1;
  wrap.x = x; wrap.y = 0;

  var head = figma.createFrame();
  head.name = 'Description 헤더';
  head.layoutMode = 'HORIZONTAL';
  head.primaryAxisAlignItems = 'CENTER'; head.counterAxisAlignItems = 'CENTER';
  head.paddingTop = head.paddingBottom = 9;
  head.fills = solid('#4A4A4A');
  var ht = makeText([{ str: 'Description', s: 15, b: false, fill: '#FFFFFF' }], {});
  head.appendChild(ht);
  wrap.appendChild(head);
  head.layoutSizingHorizontal = 'FILL';

  var comp = opt.useMapping ? await getComponentFor('description') : null;
  for (var i = 0; i < flow.descriptions.length; i++) {
    var d = flow.descriptions[i];
    var lines = [{ str: d.title }, { str: d.body }];
    if (comp) {
      var inst = comp.createInstance();
      wrap.appendChild(inst);
      inst.name = 'Description ' + (i + 1);
      inst.layoutSizingHorizontal = 'FILL';
      await fillInstanceTexts(inst, lines);
      stats.instances++;
    } else {
      var card = figma.createFrame();
      card.name = 'Description ' + (i + 1);
      card.layoutMode = 'VERTICAL';
      card.paddingLeft = card.paddingRight = 16;
      card.paddingTop = 12; card.paddingBottom = 14;
      card.itemSpacing = 8;
      card.fills = [];
      card.strokes = solid('#E3E5E8'); card.strokeWeight = 1; card.strokeAlign = 'INSIDE';
      wrap.appendChild(card);
      card.layoutSizingHorizontal = 'FILL';
      var tt = makeText([{ str: d.title, s: 14, b: true, fill: '#222222' }], {});
      card.appendChild(tt);
      var bt = makeText([{ str: d.body, s: 13, b: false, fill: '#333333' }], {});
      bt.lineHeight = { unit: 'PERCENT', value: 150 };
      bt.textAutoResize = 'HEIGHT';
      card.appendChild(bt);
      bt.layoutSizingHorizontal = 'FILL';
      stats.shapes++;
    }
  }
  return wrap;
}

// ───────── 플로우 1건 변환 ─────────
async function convertFlow(flow, opt, offsetX, stats) {
  var frame = figma.createFrame();
  frame.name = flow.title;
  frame.resize(flow.width, flow.height);
  frame.clipsContent = false;
  frame.fills = solid('#FFFFFF');
  frame.x = offsetX; frame.y = 0;

  var lanes = [], arrows = [], others = [], legend = [];
  flow.items.forEach(function (it) {
    if (it.kind === 'lane') lanes.push(it);
    else if (it.kind === 'arrow') arrows.push(it);
    else if (it.kind === 'legend') legend.push(it);
    else others.push(it);
  });

  var order = lanes.concat(others);
  for (var i = 0; i < order.length; i++) {
    try { await renderItem(order[i], frame, opt, stats); }
    catch (e) { log(order[i].id + ' 변환 실패: ' + e.message, 'warn'); stats.failed++; }
  }
  await renderArrows(arrows, frame, stats);
  if (opt.legend) {
    for (var l = 0; l < legend.length; l++) {
      try {
        var lopt = { useMapping: false, resize: false };
        await renderItem(legend[l], frame, lopt, stats);
      } catch (e2) { log('범례 변환 실패: ' + e2.message, 'warn'); }
    }
  }
  var out = [frame];
  var right = offsetX + flow.width;
  if (opt.desc && flow.descriptions.length) {
    var dw = await renderDescription(flow, right + 60, opt, stats);
    out.push(dw);
    right = dw.x + dw.width;
  }
  return { nodes: out, right: right };
}

async function runConvert(msg) {
  var opt = msg.options;
  compCache = {};
  await prepareFonts(opt.font);
  var stats = { instances: 0, shapes: 0, arrows: 0, failed: 0 };
  var x = 0;
  var kids = figma.currentPage.children;
  for (var i = 0; i < kids.length; i++) x = Math.max(x, kids[i].x + kids[i].width + 200);
  var created = [];
  for (var f = 0; f < msg.flows.length; f++) {
    var flow = msg.flows[f];
    post({ type: 'progress', text: '(' + (f + 1) + '/' + msg.flows.length + ') ' + flow.title + ' 변환 중…' });
    var r = await convertFlow(flow, opt, x, stats);
    created = created.concat(r.nodes);
    x = r.right + 200;
  }
  figma.currentPage.selection = created;
  figma.viewport.scrollAndZoomIntoView(created);
  post({ type: 'done', stats: stats });
  figma.notify('변환 완료: 인스턴스 ' + stats.instances + ' · 기본 도형 ' + stats.shapes + ' · 화살표 ' + stats.arrows);
}

// ───────── 메시지 ─────────
figma.on('selectionchange', sendSelection);
figma.ui.onmessage = async function (msg) {
  try {
    if (msg.type === 'ready') { await loadMapping(); sendInit(); }
    else if (msg.type === 'assign') await assignKind(msg.kind);
    else if (msg.type === 'clear') { delete mapping[msg.kind]; delete compCache[msg.kind]; await saveMapping(); post({ type: 'mapping', mapping: mapping }); }
    else if (msg.type === 'convert') await runConvert(msg);
    else if (msg.type === 'close') figma.closePlugin();
  } catch (e) {
    log('오류: ' + (e && e.message ? e.message : e), 'error');
    post({ type: 'done', stats: null });
  }
};
