// Node Link Preview
// 선택한 컴포넌트/인스턴스의 'node-link' 값(노드 ID 또는 Figma URL)을 읽어
// 같은 파일 안의 해당 노드(다른 페이지 포함)를 패널에 미리보기로 보여준다.

var PROP = 'node-link';

figma.showUI(__html__, { width: 360, height: 560, themeColors: true });

function normKey(k) {
  return String(k).split('#')[0].trim().toLowerCase();
}

// 노드 하나에서 node-link 값을 찾는다.
function readLinkFrom(node) {
  // 1) 인스턴스의 컴포넌트 프로퍼티 (TEXT / VARIANT 모두)
  if (node.type === 'INSTANCE') {
    var cp = node.componentProperties || {};
    for (var k in cp) {
      if (normKey(k) === PROP) {
        var v = cp[k].value;
        if (typeof v === 'string' && v.trim()) return { raw: v.trim(), via: '프로퍼티 ' + PROP };
      }
    }
  }
  // 2) 메인 컴포넌트(베리언트)에서 직접 선택한 경우
  if (node.type === 'COMPONENT' && node.parent && node.parent.type === 'COMPONENT_SET') {
    try {
      var vp = node.variantProperties || {};
      for (var k2 in vp) {
        if (normKey(k2) === PROP && vp[k2] && String(vp[k2]).trim()) {
          return { raw: String(vp[k2]).trim(), via: '베리언트 ' + PROP };
        }
      }
    } catch (e) {}
  }
  // 3) 플러그인 데이터
  try {
    var pd = node.getPluginData(PROP);
    if (pd && pd.trim()) return { raw: pd.trim(), via: '플러그인 데이터' };
  } catch (e) {}
  return null;
}

// 선택 노드 → 부모 방향으로 올라가며 찾는다.
function findLink(node) {
  var n = node;
  while (n && n.type !== 'PAGE' && n.type !== 'DOCUMENT') {
    var r = readLinkFrom(n);
    if (r) return r;
    n = n.parent;
  }
  return null;
}

// 문자열에서 노드 ID 추출: "123:456", "123-456", Figma URL(node-id=...)
function parseNodeId(raw) {
  var s = raw;
  try { s = decodeURIComponent(raw); } catch (e) {}
  var m = s.match(/node-id=([0-9]+[-:][0-9]+(?:[;:][0-9]+[-:][0-9]+)*)/);
  var id = m ? m[1] : s.trim();
  if (/^[0-9]+[-:][0-9]+$/.test(id)) return id.replace('-', ':');
  if (/^I?[0-9:;-]+$/.test(id)) return id.replace(/-/g, ':');
  return null;
}

function pageOf(node) {
  var n = node;
  while (n && n.type !== 'PAGE') n = n.parent;
  return n;
}

function send(msg) {
  figma.ui.postMessage(msg);
}

var seq = 0;

// 어떤 예외가 나도 조용히 죽지 않고 패널에 오류를 표시한다.
function update() {
  return doUpdate().catch(function (e) {
    send({ type: 'error', message: '오류: ' + (e && e.message ? e.message : String(e)) });
  });
}

async function doUpdate() {
  var mySeq = ++seq;
  var sel = figma.currentPage.selection;
  if (sel.length === 0) {
    send({ type: 'empty' });
    return;
  }
  var node = sel[0];
  send({ type: 'selection', id: node.id, name: node.name, fileLink: null });

  var link = findLink(node);
  if (!link) {
    send({ type: 'nolink', name: node.name });
    return;
  }
  var id = parseNodeId(link.raw);
  if (!id) {
    send({ type: 'error', message: '값을 노드 ID로 해석할 수 없어요.', raw: link.raw });
    return;
  }
  var target = null;
  try {
    target = await figma.getNodeByIdAsync(id);
  } catch (e) {}
  if (mySeq !== seq) return; // 그 사이 선택이 바뀜
  if (!target) {
    send({ type: 'error', message: '같은 파일에서 해당 노드를 찾지 못했어요. (삭제됐거나 다른 파일의 노드일 수 있어요)', raw: link.raw });
    return;
  }
  if (target.type === 'PAGE' || target.type === 'DOCUMENT' || !('exportAsync' in target)) {
    var pg = pageOf(target) || target;
    send({ type: 'error', message: '페이지/문서는 미리보기를 만들 수 없어요. 프레임이나 컴포넌트를 연결해 주세요.', raw: link.raw, targetId: target.id, pageName: pg.name });
    return;
  }
  try {
    // 다른 페이지의 노드는 먼저 페이지를 로드해야 내보내기가 안정적이다.
    var tp = pageOf(target);
    if (tp && typeof tp.loadAsync === 'function') await tp.loadAsync();
    if (mySeq !== seq) return;
    var w = 'width' in target ? target.width : 0;
    var constraint = w > 0 && w < 360
      ? { type: 'SCALE', value: 2 }
      : { type: 'WIDTH', value: 720 };
    var bytes = await target.exportAsync({ format: 'PNG', constraint: constraint });
    if (mySeq !== seq) return;
    var pg2 = pageOf(target);
    send({
      type: 'preview',
      bytes: bytes,
      targetId: target.id,
      name: target.name,
      pageName: pg2 ? pg2.name : '',
      via: link.via,
      raw: link.raw
    });
  } catch (e) {
    send({ type: 'error', message: '미리보기 생성 실패: ' + (e && e.message ? e.message : e), raw: link.raw });
  }
}

figma.on('selectionchange', update);
figma.on('currentpagechange', update);

figma.ui.onmessage = async function (msg) {
  if (msg.type === 'ready' || msg.type === 'refresh') {
    update();
  } else if (msg.type === 'goto') {
    var t = await figma.getNodeByIdAsync(msg.id);
    if (!t) { figma.notify('노드를 찾지 못했어요.'); return; }
    var pg = pageOf(t);
    if (pg && pg !== figma.currentPage) await figma.setCurrentPageAsync(pg);
    if (t.type !== 'PAGE' && t.type !== 'DOCUMENT') {
      figma.currentPage.selection = [t];
      figma.viewport.scrollAndZoomIntoView([t]);
    }
  } else if (msg.type === 'set-link') {
    // 선택한 노드에 플러그인 데이터로 연결 값을 저장 (프로퍼티를 못 쓰는 노드용)
    var sel = figma.currentPage.selection;
    if (sel.length === 0) { figma.notify('노드를 먼저 선택해 주세요.'); return; }
    for (var i = 0; i < sel.length; i++) sel[i].setPluginData(PROP, msg.value || '');
    figma.notify(msg.value ? '연결을 저장했어요.' : '연결을 해제했어요.');
    update();
  } else if (msg.type === 'notify') {
    figma.notify(msg.message);
  }
};

update();
