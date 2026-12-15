const key = 'labelSuffix'
const isLabel = name => /^(label|레이블|라벨)$/i.test(name.trim())

function readLabel(instance) {
  const props = instance.componentProperties
  for (const name of Object.keys(props)) {
    if (props[name].type === 'TEXT' && isLabel(name.split('#')[0])) {
      return props[name].value
    }
  }
  // Avoid borrowing a nested instance's label.
  const texts = []
  function collect(parent) {
    for (const child of parent.children) {
      if (!child.visible || child.type === 'INSTANCE') continue
      if (child.type === 'TEXT') texts.push(child)
      else if ('children' in child) collect(child)
    }
  }
  collect(instance)
  const named = texts.filter(t => isLabel(t.name))
  const candidates = named.length ? named : texts
  return candidates.length === 1 ? candidates[0].characters : ''
}

function rename(node, remove) {
  const old = node.getPluginData(key)
  const tracked = old && node.name.endsWith(old)
  const base = tracked ? node.name.slice(0, -old.length) : node.name
  let suffix = ''
  if (remove) {
    if (!tracked) return false
  } else {
    const label = readLabel(node).replace(/\s+/g, ' ').trim()
    if (!label) return false
    suffix = ' (' + label + ')'
    if (!tracked && base.endsWith(suffix)) return false
  }
  if (base + suffix === node.name) return false
  node.setPluginData(key, suffix)
  try {
    node.name = base + suffix
  } catch (error) {
    node.setPluginData(key, old)
    throw error
  }
  return true
}

const targets = new Set()
for (const root of figma.currentPage.selection) {
  if (root.type === 'INSTANCE') targets.add(root)
  if ('findAllWithCriteria' in root) {
    for (const child of root.findAllWithCriteria({ types: ['INSTANCE'] })) targets.add(child)
  }
}
let changed = 0
let failed = 0
const remove = figma.command === 'remove'
for (const target of targets) {
  try {
    if (rename(target, remove)) changed++
  } catch (error) {
    console.warn(target.id, error)
    failed++
  }
}
figma.closePlugin(targets.size
  ? '레이블 ' + (remove ? '제거 ' : '적용 ') + changed + '개 · 건너뜀 ' +
    (targets.size - changed - failed) + '개 · 실패 ' + failed + '개'
  : '인스턴스 또는 인스턴스가 포함된 프레임을 선택하세요.')
