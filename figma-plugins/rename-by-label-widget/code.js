const key = 'labelSuffix'
function propertyName(name) {
  return name.split('#')[0].replace(/[\u200B-\u200F\uFEFF]/g,'').trim()
}
function readLabel(instance, selected) {
  const props = instance.componentProperties || {}
  const values = []
  for (const wanted of selected) {
    const name = Object.keys(props).find(k=>propertyName(k).toLowerCase()===wanted.toLowerCase())
    if (!name) continue
    const prop = props[name]
    if (!['TEXT','VARIANT','BOOLEAN'].includes(prop.type) || prop.value == null) continue
    const value = String(prop.value).replace(/\s+/g,' ').trim()
    if (value) values.push(value)
  }
  return values.length ? {value:values.join(' / ')} : {reason:'선택한 속성 값 없음'}
}
async function rename(node, remove, selected) {
  const old = node.getPluginData(key)
  const tracked = old && node.name.endsWith(old)
  let base = tracked ? node.name.slice(0, -old.length) : node.name
  let suffix = ''
  if (remove) {
    if (!tracked) return '제거할 기록 없음'
  } else {
    const label = readLabel(node, selected)
    if (label.reason) return label.reason
    const component = await node.getMainComponentAsync()
    if (!component) return '원본 컴포넌트 없음'
    base = component.parent && component.parent.type === 'COMPONENT_SET' ? component.parent.name : component.name
    suffix = ' (' + label.value + ')'

  }
  if (base + suffix === node.name) return '이미 적용됨'
  node.setPluginData(key, suffix)
  try {
    node.name = base + suffix
  } catch (error) {
    node.setPluginData(key, old)
    throw error
  }
  return true
}


function selection() {
  const targets = new Map()
  for (const root of figma.currentPage.selection) {
    if (root.type === 'WIDGET') continue
    if (root.type === 'INSTANCE') targets.set(root.id, root)
    if ('findAllWithCriteria' in root) {
      for (const child of root.findAllWithCriteria({types:['INSTANCE']})) targets.set(child.id, child)
    }
  }
  return Array.from(targets.values())
}


const flowKey = 'flowAssistor'
const bounds = n => {
  const b = n.absoluteBoundingBox
  return {l:b.x,r:b.x+b.width,t:b.y,b:b.y+b.height,x:b.x+b.width/2,y:b.y+b.height/2}
}
function route(a,b,blocks,s) {
  const dx = Math.sign(b.x-a.x)||1, dy = Math.sign(b.y-a.y)||1
  const gap = s.gap
  const u = [dx>0?a.r+gap:a.l-gap,a.y], v = [dx>0?b.l-gap:b.r+gap,b.y]
  const p = [a.x,dy>0?a.b+gap:a.t-gap], q = [b.x,dy>0?b.t-gap:b.b+gap]
  const horizontal = dx*(v[0]-u[0]) >= 0
  const vertical = dy*(q[1]-p[1]) >= 0
  const direct = horizontal && (!vertical || Math.abs(b.x-a.x)>=Math.abs(b.y-a.y)) ? [u,v] : [p,q]
  if(s.mode==='line') return direct
  const candidates=[]
  if(horizontal) {
    const x=(u[0]+v[0])/2+s.shift
    candidates.push([u,[x,u[1]],[x,v[1]],v])
  }
  if(vertical) {
    const y=(p[1]+q[1])/2+s.shift
    candidates.push([p,[p[0],y],[q[0],y],q])
  }
  if(s.mode==='bend' && candidates.length) return candidates[0]
  const boxes=[a,b].concat(blocks.slice(0,64))
  const xs=boxes.flatMap(o=>[o.l-gap-20,o.r+gap+20])
  const ys=boxes.flatMap(o=>[o.t-gap-20,o.b+gap+20])
  for(const x of xs) {
    const right=x>Math.max(a.r,b.r)+gap
    if(!right && x>=Math.min(a.l,b.l)-gap) continue
    candidates.push([[right?a.r+gap:a.l-gap,a.y],[x,a.y],[x,b.y],[right?b.r+gap:b.l-gap,b.y]])
  }
  for(const y of ys) {
    const down=y>Math.max(a.b,b.b)+gap
    if(!down && y>=Math.min(a.t,b.t)-gap) continue
    candidates.push([[a.x,down?a.b+gap:a.t-gap],[a.x,y],[b.x,y],[b.x,down?b.b+gap:b.t-gap]])
  }
  let best,score=Infinity
  for(const path of candidates) {
    let cost=0
    for(let i=1;i<path.length;i++){
      const [x,y]=path[i-1], [X,Y]=path[i]
      cost+=Math.abs(X-x)+Math.abs(Y-y)
      if(cost>=score) break
      for(const o of blocks) {
        if(Math.max(x,X)>o.l-8 && Math.min(x,X)<o.r+8 &&
           Math.max(y,Y)>o.t-8 && Math.min(y,Y)<o.b+8) cost+=100000
      }
    }
    if(cost<score){score=cost;best=path}
  }
  return best||direct
}

const sides={left:[-1,0],right:[1,0],top:[0,-1],bottom:[0,1]}
function anchored(a,b,blocks,s){
  const choices=side=>sides[side]?[sides[side]]:Object.values(sides)
  const anchor=(o,[x,y])=>[o.x+x*((o.r-o.l)/2+s.gap),o.y+y*((o.b-o.t)/2+s.gap)]
  const extend=([x,y],[dx,dy])=>[x+dx*reach,y+dy*reach]
  const reach=Math.max(16,s.width*4+6,(s.radius||0)+4)
  const pad=s.gap+reach
  const boxes=[a,b].concat(s.mode==='auto'?blocks:[])
  let best,score=Infinity
  for(const d of choices(s.startSide)) for(const e of choices(s.endSide)){
    const u=anchor(a,d),v=anchor(b,e)
    const p=extend(u,d),q=extend(v,e)
    const paths=[]
    if(s.mode==='line') paths.push([u,v])
    else {
      const x=(p[0]+q[0])/2+s.shift,y=(p[1]+q[1])/2+s.shift
      const viaX=t=>paths.push([u,p,[t,p[1]],[t,q[1]],q,v])
      const viaY=t=>paths.push([u,p,[p[0],t],[q[0],t],q,v])
      viaX(x);viaY(y)
      if(!s.shift) paths.push([u,p,[p[0],q[1]],q,v],[u,p,[q[0],p[1]],q,v])
      for(const o of boxes.slice(0,18)){
        viaX(o.l-pad);viaX(o.r+pad);viaY(o.t-pad);viaY(o.b+pad)
      }
      for(const X of [Math.min(a.l,b.l)-pad,Math.max(a.r,b.r)+pad])
        for(const Y of [Math.min(a.t,b.t)-pad,Math.max(a.b,b.b)+pad]){
          paths.push([u,p,[X,p[1]],[X,Y],[q[0],Y],q,v],[u,p,[p[0],Y],[X,Y],[X,q[1]],q,v])
        }
    }
    for(const raw of paths){
      const path=simplify(raw)
      if(path.length<2)continue
      let cost=path.length*10
      for(let i=1;i<path.length;i++){
        const [x,y]=path[i-1],[X,Y]=path[i]
        cost+=Math.hypot(X-x,Y-y)
        if(i===1&&(X-x)*d[0]+(Y-y)*d[1]<=0)cost+=1e7
        if(i===path.length-1&&(x-X)*e[0]+(y-Y)*e[1]<=0)cost+=1e7
        if(i>1 && (x-path[i-2][0])*(X-x)+(y-path[i-2][1])*(Y-y)<0)cost+=1e7
        if(cost>=score)break
        if(s.mode!=='line')for(const o of boxes){
          if(Math.max(x,X)>o.l && Math.min(x,X)<o.r && Math.max(y,Y)>o.t && Math.min(y,Y)<o.b)cost+=1e6
        }
      }
      if(cost<score){best=path;score=cost}
    }
  }
  return best||[]
}
function simplify(path){
  const result=[]
  for(const point of path){
    const b=result[result.length-1],a=result[result.length-2]
    if(b&&point[0]===b[0]&&point[1]===b[1])continue
    if(a&&[0,1].some(i=>a[i]===b[i]&&b[i]===point[i]&&(b[1-i]-a[1-i])*(point[1-i]-b[1-i])>0))result.pop()
    result.push(point)
  }
  return result
}
function ends(s){
  return {startTip:s.startTip||(s.tip==='both'?'arrow':'none'),endTip:s.endTip||(s.tip==='none'?'none':'arrow')}
}
async function colorVariable(ref){
  let variable=ref.id?await figma.variables.getVariableByIdAsync(ref.id):null
  if(variable && ref.key && variable.key!==ref.key)variable=null
  if(!variable && ref.key && !ref.local)variable=await figma.variables.importVariableByKeyAsync(ref.key)
  if(!variable||variable.resolvedType!=='COLOR')throw Error('색상 변수를 확인할 수 없습니다. 다시 선택하세요.')
  return variable
}
async function paint(node,path,s){
  const variable=s.variable?await colorVariable(s.variable):null
  const pts=simplify(path)
  if(pts.length<2) throw Error('개체 사이의 간격을 늘려 주세요.')
  const vertices=pts.map(([x,y])=>({x,y,strokeCap:'NONE',cornerRadius:0}))
  const segments=pts.slice(1).map((_,i)=>({start:i,end:i+1}))
  const caps={none:'NONE',arrow:'ARROW_LINES',dot:'CIRCLE_FILLED',solid:'ARROW_EQUILATERAL'}
  function terminal(i,j,tip){
    const v=vertices[i]
    if(tip!=='outline'){v.strokeCap=caps[tip]||'NONE';return}
    const [x,y]=pts[i],dx=pts[j][0]-x,dy=pts[j][1]-y
    const len=Math.hypot(dx,dy),size=Math.min(8+s.width*3,len*.42)
    const u=dx/len*size,w=dy/len*size
    v.x+=u;v.y+=w
    const k=vertices.length
    vertices.push({x:x+u-w*.58,y:y+w+u*.58},{x,y},{x:x+u+w*.58,y:y+w-u*.58})
    segments.push({start:k,end:k+1},{start:k+1,end:k+2},{start:k+2,end:k})
  }
  const tips=ends(s)
  terminal(0,1,tips.startTip)
  terminal(pts.length-1,pts.length-2,tips.endTip)
  for(let i=1;i<pts.length-1;i++){
    const v=vertices[i],dist=t=>Math.hypot(t.x-v.x,t.y-v.y)
    v.cornerRadius=Math.min(s.radius||0,dist(vertices[i-1])/2,dist(vertices[i+1])/2)
  }
  const left=Math.min(...vertices.map(v=>v.x)),top=Math.min(...vertices.map(v=>v.y))
  for(const v of vertices){v.x-=left;v.y-=top}
  await node.setVectorNetworkAsync({vertices,segments,regions:[]})
  node.x=left;node.y=top
  node.fills=[]
  const [r,g,b]=s.color.slice(1).match(/../g).map(n=>parseInt(n,16)/255)
  const solid={type:'SOLID',color:{r,g,b}}
  node.strokes=[variable?figma.variables.setBoundVariableForPaint(solid,'color',variable):solid]
  node.strokeWeight=s.width
  node.dashPattern=s.dash?[8,5]:[]
}
const readFlow=n=>n.type==='VECTOR' && n.getPluginData(flowKey)
const valid=n=>n && !n.removed && n.absoluteBoundingBox && n.type!=='WIDGET' && !readFlow(n) && !n.getPluginData('flowNote')
async function redraw(link,a,b,s,note,force,geometry){
  const parent=a.parent===b.parent?a.parent:figma.currentPage
  const start=bounds(a),end=bounds(b)
  let boxes=geometry&&geometry.get(parent.id)
  if(!boxes){
    boxes=parent.children.filter(n=>n.visible &&
      ['FRAME','INSTANCE','COMPONENT','RECTANGLE','GROUP','SECTION'].includes(n.type) && n.absoluteBoundingBox)
      .map(n=>({id:n.id,box:bounds(n)}))
    if(geometry)geometry.set(parent.id,boxes)
  }
  const obstacles=boxes.filter(n=>n.id!==a.id&&n.id!==b.id).map(n=>n.box)
    .filter(o=>o.r>=Math.min(start.l,end.l)-300 && o.l<=Math.max(start.r,end.r)+300 &&
      o.b>=Math.min(start.t,end.t)-300 && o.t<=Math.max(start.b,end.b)+300 &&
      ![start,end].some(c=>c.x>o.l && c.x<o.r && c.y>o.t && c.y<o.b))
  let path=(sides[s.startSide]||sides[s.endSide]?anchored:route)(start,end,obstacles,s)
  if(link.parent && link.parent.absoluteTransform){
    const [[xx,xy,tx],[yx,yy,ty]]=link.parent.absoluteTransform
    const det=xx*yy-xy*yx
    path=path.map(([x,y])=>[((x-tx)*yy-(y-ty)*xy)/det,((y-ty)*xx-(x-tx)*yx)/det])
  }
  const signature=JSON.stringify([path,s,note?note.id:null]) + (s.startTip==='solid'||s.endTip==='solid' ? ':outward' : '')
  if(!force && link.getPluginData('route')===signature) return
  await paint(link,path,s)
  if(note){
    if(s.matchLine===false && /^#[0-9a-f]{6}$/i.test(s.noteColor)){
      const [r,g,b]=s.noteColor.slice(1).match(/../g).map(n=>parseInt(n,16)/255)
      note.fills=[{type:'SOLID',color:{r,g,b}}]
    }else{
      note.fills=link.strokes
    }
    const i=Math.floor(path.length/2)
    note.x=(path[i-1][0]+path[i][0]-note.width)/2
    note.y=(path[i-1][1]+path[i][1])/2-note.height-5
    if(path[i-1][0]===path[i][0]) note.x+=note.width/2+7
  }
  link.setPluginData('route',signature)
}

function openPanel(tab) {
  return new Promise(resolve=>{
    const paletteKey='flowPalette'
    const hex=c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c)
    const validPalette=p=>Array.isArray(p)&&p.length===3&&p.every(c=>hex(c)||
      (c&&hex(c.color)&&typeof c.id==='string'&&typeof c.name==='string'&&(c.key===undefined||typeof c.key==='string')))
    function describeColor(v){
      const {value}=v.resolveForConsumer(editing?editing.link:page.children[0])
      const color='#'+[value.r,value.g,value.b].map(n=>('0'+Math.round(n*255).toString(16)).slice(-2)).join('')
      return {id:v.id,key:v.key,local:!v.remote,name:v.name,color}
    }
    let palette=['#aaaaaa','#5365df','#e05252']
    let page=figma.currentPage, options, previous=[], timer, queue=Promise.resolve()
    const send=data=>figma.ui.postMessage(data)
    const status=message=>send({message})
    let index=null,autoRefresh=true
    function links(){
      if(index)return index.all
      const result=[]
      const attached=new Map()
      function add(id,link){
        if(!attached.has(id))attached.set(id,new Set())
        attached.get(id).add(link)
      }
      function visit(parent){
        for(const node of parent.children){
          if(readFlow(node)){
            result.push(node)
            try{
              const d=JSON.parse(readFlow(node))
              add(d.a,node);add(d.b,node)
              if(d.note)add(d.note,node)
            }catch(e){console.warn(node.id,e)}
          }
          else if(['FRAME','SECTION','GROUP'].includes(node.type)&&node.children)visit(node)
        }
      }
      visit(page)
      index={all:result,attached}
      return result
    }
    function scope(selected){
      const found=new Set()
      function visit(n){
        if(n.removed||n.type==='WIDGET')return
        if(readFlow(n)){found.add(n);return}
        if(!index)links()
        for(const link of index.attached.get(n.id)||[])found.add(link)
        if(n.children&&['FRAME','SECTION','GROUP','COMPONENT','COMPONENT_SET','INSTANCE'].includes(n.type)){
          for(const child of n.children)visit(child)
        }
      }
      for(const n of selected)visit(n)
      return Array.from(found)
    }
    const get=id=>id?figma.getNodeByIdAsync(id):Promise.resolve(null)
    function enqueue(fn){
      queue=queue.then(fn).catch(e=>status(e.message||String(e)))
    }
    async function update(all,force=false){
      let missing=0
      const geometry=new Map()
      for(const link of all){
        try{
          const data=JSON.parse(readFlow(link))
          const [a,b,note]=await Promise.all([get(data.a),get(data.b),get(data.note)])
          if(!valid(a)||!valid(b)||link.removed){missing++;continue}
          await redraw(link,a,b,data.s,note && note.getPluginData('flowNote')===link.id?note:null,force,geometry)
        }catch(e){missing++;console.warn('FlowAssistor',link.id,e)}
      }
      if(force)status(all.length?'연결선 갱신 '+(all.length-missing)+'개 · 확인 필요 '+missing+'개':'갱신할 연결선이 없습니다.')
    }
    function schedule(event){
      if(event&&event.nodeChanges&&event.nodeChanges.some(c=>c.type!=='PROPERTY_CHANGE'||(c.properties||[]).includes('parent')))index=null
      clearTimeout(timer)
      if(!autoRefresh||!page.selection.length)return
      timer=setTimeout(()=>{
        const targets=scope(page.selection)
        if(targets.length)enqueue(()=>{if(autoRefresh)return update(targets)})
      },180)
    }
    function endpoints(){
      const nodes=page.selection.filter(valid)
      if(nodes.length===2 && previous.length===1 && nodes[1].id===previous[0]) nodes.reverse()
      return nodes
    }
    async function connect(nodes,s,automatic,target,importFrame){
      if(nodes.length!==2) return status('연결할 개체 두 개를 선택하세요.')
      const [a,b]=nodes
      if(!valid(a)||!valid(b)||target&&target.removed) return status('연결선 또는 연결된 개체를 찾을 수 없습니다.')
      let link=target||!importFrame&&links().find(n=>{
        const d=JSON.parse(readFlow(n))
        return [a.id,b.id].includes(d.a)&&[a.id,b.id].includes(d.b)
      })
      if(link && automatic) return status('기존 연결선이 있습니다. 설정 적용으로 변경하세요.')
      const old=link?JSON.parse(readFlow(link)):{}
      let note=await get(old.note)
      if(note && note.getPluginData('flowNote')!==link.id) note=null
      const font={family:'Inter',style:'Medium'}
      if(s.note) await figma.loadFontAsync(font)
      if(a.removed||b.removed||page!==figma.currentPage) return
      const fresh=!link, newNote=s.note&&!note
      try{
        if(!link){
          link=figma.createVector()
          if(importFrame)importFrame.appendChild(link)
        }
        if(s.note){
          if(!note){
            note=figma.createText()
            if(link.parent && link.parent.type==='FRAME')link.parent.appendChild(note)
          }
          note.fontName=font
          note.characters=s.note
          note.fontSize=14
          note.setPluginData('flowNote',link.id)
        }
        link.setPluginData('route','')
        await redraw(link,a,b,s,s.note?note:null)
        if(!s.note&&note){note.remove();note=null}
        const flowName='Flow · '+a.name+' → '+b.name
        link.name=flowName+(s.note?' · '+s.note:'')
        if(note)note.name=link.name+' · 주석'
        link.setPluginData(flowKey,JSON.stringify({a:a.id,b:b.id,s,note:note?note.id:null}))
        index=null
        if(importFrame)return link
        figma.commitUndo()
        status(fresh?'연결선을 만들었습니다.':'연결선 변경사항을 저장했습니다.')
      }catch(e){
        if(fresh&&link) link.remove()
        if(newNote&&note) note.remove()
        throw e
      }
    }
    let editing=null, revision=0
    function refresh(auto){
      const current=++revision
      editing=null
      const selected=page.selection
      schedule()
      if(tab==='flow'&&selected.length>1&&selected.every(readFlow)){
        previous=[]
        const data=JSON.parse(readFlow(selected[0]))
        options=Object.assign({},data.s,ends(data.s),{auto:options.auto})
        send({names:[],editing:null,batch:current,size:selected.length,settings:options,
          message:'첫 선의 설정을 표시합니다. 변경한 항목만 일괄 적용합니다.'})
        return
      }
      if(tab==='flow' && selected.length===1 && readFlow(selected[0])){
        const link=selected[0]
        const data=JSON.parse(readFlow(link))
        previous=[]
        send({names:[],editing:link.id,message:'연결선 불러오는 중…'})
        Promise.all([get(data.a),get(data.b)]).then(nodes=>{
          if(current!==revision)return
          if(!nodes.every(valid))return status('출발 또는 도착 개체를 찾을 수 없습니다.')
          editing={link,nodes}
          options=Object.assign({},data.s,ends(data.s),{auto:options.auto})
          send({names:nodes.map(n=>n.name),editing:link.id,settings:options,message:'선택한 연결선을 편집합니다.'})
        }).catch(e=>{if(current===revision)status(e.message)})
        return
      }
      const nodes=endpoints()
      if(tab==='flow' && nodes.length===2){
        const existing=links().map(n=>JSON.parse(readFlow(n))).find(d=>nodes.every(n=>n.id===d.a||n.id===d.b))
        if(existing){
          if(nodes[0].id!==existing.a) nodes.reverse()
          options=Object.assign({},existing.s,ends(existing.s),{auto:options.auto})
          send({settings:options})
        }
      }
      const ids=nodes.map(n=>n.id)
      send({names:nodes.map(n=>n.name),editing:null,message:'',count:tab==='label'?selection().length:0,properties:tab==='label'?[...new Set(selection().flatMap(n=>Object.entries(n.componentProperties||{}).filter(([,p])=>['TEXT','VARIANT','BOOLEAN'].includes(p.type)).map(([k])=>propertyName(k))))]:[]})
      if(auto && tab==='flow' && options && options.auto && ids.length===2 &&
        ids.some(id=>!previous.includes(id))){
        const s=options
        enqueue(()=>connect(nodes,s,true))
      }
      previous=ids
    }
    function ordered(){
      return endpoints().sort((a,b)=>previous.indexOf(a.id)-previous.indexOf(b.id))
    }
    page.on('nodechange',schedule)
    figma.on('currentpagechange',()=>figma.closePlugin())
    figma.once('close',()=>{clearTimeout(timer);resolve()})
    if(tab==='xml'){
      startXmlImport(connect)
      return
    }
    figma.showUI(__html__,{title:'FlowAssistor',width:366,height:630,themeColors:true})
    figma.on('selectionchange',()=>refresh(true))
    async function picker(msg){
      const reply=data=>send(Object.assign({pickerId:msg.pickerId},data))
      try{
        if(msg.action==='collections'){
          const local=await figma.variables.getLocalVariableCollectionsAsync()
          const collections=local.map(c=>({id:c.id,name:'파일 · '+c.name}))
          let warning=''
          try{
            const team=await figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync()
            for(const c of team)collections.push({key:c.key,name:c.libraryName+' · '+c.name})
          }catch(e){warning='팀 라이브러리를 읽지 못했습니다. 접근 권한을 확인하세요.'}
          reply({collections,warning})
        }else if(msg.action==='variables'){
          const c=msg.collection
          const list=c.id?(await figma.variables.getLocalVariablesAsync('COLOR')).filter(v=>v.variableCollectionId===c.id):
            await figma.teamLibrary.getVariablesInLibraryCollectionAsync(c.key)
          reply({variables:list.filter(v=>v.resolvedType==='COLOR').map(v=>c.id?{name:v.name,id:v.id}:{name:v.name,key:v.key})})
        }else{
          const variable=await colorVariable(msg.ref)
          const chosen=describeColor(variable)
          reply({chosen,color:chosen.color})
        }
      }catch(e){reply({pickerError:'색상 변수를 불러오지 못했습니다. '+e.message})}
    }
    figma.ui.onmessage=async msg=>{
      const action=msg.action
      if(['collections','variables','chooseVariable'].includes(action)){picker(msg);return}
      if(action==='palette'){
        if(!validPalette(msg.colors))return send({palette,message:'색상 값을 확인하세요.'})
        enqueue(async()=>{
          try{
            const next=await Promise.all(msg.colors.map(async c=>hex(c)||c.key?c:describeColor(await colorVariable(c))))
            await figma.clientStorage.setAsync(paletteKey,next)
            palette=next
            send({palette,message:'색상을 등록했습니다.'})
          }catch(e){send({palette,message:'색상을 저장하지 못했습니다.'})}
        })
        return
      }
      options=msg.s
      if(typeof msg.autoRefresh==='boolean'&&msg.autoRefresh!==autoRefresh){
        autoRefresh=msg.autoRefresh
        schedule()
      }
      if(action==='ready'){
        send({tab});refresh(false)
        enqueue(async()=>{
          try{
            const saved=await figma.clientStorage.getAsync(paletteKey)
            if(validPalette(saved))palette=await Promise.all(saved.map(async entry=>{
              if(hex(entry))return entry
              try{
                const v=await figma.variables.getVariableByIdAsync(entry.id)
                if(v&&v.key===entry.key)return describeColor(v)
              }catch(e){/* Resolve unavailable library entries only on click. */}
              return entry
            }))
          }finally{send({palette})}
        })
        return
      }
      if(action==='settings') return
      if(action==='tab'){tab=msg.tab;refresh(false);return}
      if(action==='connect'&&msg.batch){
        const targets=page.selection.slice()
        if(msg.batch!==revision||targets.length<2||!targets.every(readFlow))return refresh(false)
        const allowed=['color','variable','width','radius','mode','gap','shift','dash','startTip','endTip','startSide','endSide','matchLine','noteColor']
        const fields=allowed.filter(k=>msg.fields.includes(k))
        if(!fields.length)return status('변경할 설정을 선택하세요.')
        enqueue(async()=>{
          let saved=0
          const geometry=new Map()
          for(const link of targets){
            try{
              const d=JSON.parse(readFlow(link))
              const [a,b,note]=await Promise.all([get(d.a),get(d.b),get(d.note)])
              if(!valid(a)||!valid(b))continue
              const s=Object.assign({},d.s,ends(d.s))
              for(const key of fields)s[key]=msg.s[key]
              if(s.mode!=='bend')s.shift=0
              await redraw(link,a,b,s,note&&note.getPluginData('flowNote')===link.id?note:null,true,geometry)
              d.s=s
              link.setPluginData(flowKey,JSON.stringify(d))
              saved++
            }catch(e){console.warn(link.id,e)}
          }
          if(saved)figma.commitUndo()
          if(revision===msg.batch)send({savedBatch:msg.batch,message:'저장 '+saved+'개 · 확인 필요 '+(targets.length-saved)+'개'})
        })
        return
      }
      if(action==='reverse'||action==='connect'){
        if((msg.editing||null)!==(editing?editing.link.id:null))return refresh(false)
        if(editing){
          const {link,nodes}=editing
          if(page.selection.length!==1||page.selection[0].id!==link.id)return refresh(false)
          if(action==='reverse'){
            nodes.reverse()
            send({names:nodes.map(n=>n.name),message:'저장하면 방향이 변경됩니다.'})
          }else{
            const pair=nodes.slice()
            enqueue(()=>connect(pair,msg.s,false,link))
          }
          return
        }
      }
      if(action==='reverse'){
        previous.reverse()
        send({names:ordered().map(n=>n.name)})
        return
      }
      if(action==='connect'){
        const nodes=ordered()
        enqueue(()=>connect(nodes,msg.s))
        return
      }
      if(action==='update'||action==='selectedUpdate'){
        const selection=page.selection.slice()
        enqueue(()=>{
          if(action==='update')index=null
          return update(action==='update'?links():scope(selection),true)
        })
        return
      }
      if(action==='delete'){
        const nodes=ordered()
        const chosen=page.selection.filter(readFlow)
        const targets=chosen.length?chosen:links().filter(n=>{
          const d=JSON.parse(readFlow(n))
          return nodes.length===2 && nodes.every(t=>t.id===d.a||t.id===d.b)
        })
        enqueue(async()=>{
          for(const link of targets){
            const note=await get(JSON.parse(readFlow(link)).note)
            if(note&&note.getPluginData('flowNote')===link.id) note.remove()
            link.remove()
          }
          if(targets.length){index=null;figma.commitUndo()}
          status('연결선 '+targets.length+'개 삭제')
        })
        return
      }
      if(action==='setLabelValue'){
        let changed=0,skipped=0,failed=0
        for(const node of selection()){
          try{
            const props=node.componentProperties||{}
            const label=Object.keys(props).find(k=>/^(label|레이블|라벨)$/i.test(propertyName(k))&&props[k].type==='TEXT')
            if(!label){skipped++;continue}
            node.setProperties({[label]:String(msg.labelValue??'')})
            changed++
          }catch(e){failed++}
        }
        if(changed)figma.commitUndo()
        status('Label 값 변경 '+changed+'개 · 속성 없음 '+skipped+'개 · 실패 '+failed+'개')
        return
      }
      if(action!=='apply'&&action!=='remove') return
      let changed=0,failed=0
      const reasons={},details=[]
      const nodes=selection()
      for(const node of nodes){
        try{
          const result=await rename(node,action==='remove',Array.isArray(msg.properties)?msg.properties:['Label'])
          if(result===true) changed++
          else {
            reasons[result]=(reasons[result]||0)+1
            if(result==='Label 속성 없음' && details.length<5){
              const keys=Object.keys(node.componentProperties||{}).map(k=>k.split('#')[0])
              details.push(node.name+' — '+(keys.join(', ')||'속성 없음'))
            }
          }
        }catch(e){failed++;if(details.length<5)details.push(node.name+' — '+e.message)}
      }
      if(changed)figma.commitUndo()
      status(['변경 '+changed+'개',...Object.keys(reasons).map(k=>k+' '+reasons[k]+'개'),'실패 '+failed+'개'].join(' · ')+
        (details.length?'\n\n확인한 속성 또는 오류\n'+details.join('\n'):''))
    }
  })
}

const {h,AutoLayout,Text,register}=figma.widget
function FlowAssistor(){
  const button=(title,tab,fill,color)=>h(AutoLayout,{padding:12,cornerRadius:9,fill,
    width:112,horizontalAlignItems:'center',onClick:()=>openPanel(tab)},
    h(Text,{fontSize:14,fontWeight:600,fill:color},title))
  return h(AutoLayout,{direction:'vertical',padding:18,spacing:16,fill:'#181D2B',cornerRadius:16},
    h(Text,{fontSize:20,fontWeight:700,fill:'#FFFFFF'},'FlowAssistor'),
    h(AutoLayout,{spacing:8},button('↳  Flow','flow','#A5F1CE','#123D31'),button('Aa  Label','label','#30394F','#FFFFFF'),button('↥  XML','xml','#30394F','#FFFFFF')))
}
register(FlowAssistor)



function xmlSettings(edge){
  function side(x,y){
    if(x==='0')return 'left'
    if(x==='1')return 'right'
    if(y==='0')return 'top'
    if(y==='1')return 'bottom'
    return 'auto'
  }
  function tip(kind,open){
    if(!kind||kind==='none')return 'none'
    if(kind==='oval')return 'dot'
    if(/^open/.test(kind))return 'arrow'
    return open?'outline':'solid'
  }
  let color=edge.color||'#000000'
  if(/^#[a-f0-9]{3}$/i.test(color))color=color.replace(/[a-f0-9]/gi,c=>c+c)
  if(!/^#[a-f0-9]{6}$/i.test(color))color='#000000'
  return {color:color.toLowerCase(),width:edge.sw||1,dash:!!edge.dash,gap:0,shift:0,
    mode:edge.elbow||edge.points.length?'auto':'line',radius:edge.rounded?8:0,
    startSide:side(edge.exitX,edge.exitY),endSide:side(edge.entryX,edge.entryY),
    startTip:tip(edge.startArrow,edge.startOpen),endTip:tip(edge.endArrow,edge.endOpen),
    note:edge.text||'',matchLine:true}
}

// Generated XML adapter — run node build-flow-assistor.cjs
function startXmlImport(connect){
// draw.io(.drawio) → Figma 변환 플러그인 (메인 스레드)
// UI가 파싱한 모델(셀·엣지)을 받아, 도형 서명(sig)별로 지정한 컴포넌트 인스턴스로 만든다.

figma.showUI("<!doctype html>\n<html lang=\"ko\"><head><meta charset=\"utf-8\">\n<style>\n  *{box-sizing:border-box}\n  body{margin:0;padding:12px;font:12px/1.5 Inter,'Malgun Gothic',sans-serif;color:var(--figma-color-text,#222);background:var(--figma-color-bg,#fff)}\n  h2{font-size:12px;margin:14px 0 6px;padding-top:10px;border-top:1px solid var(--figma-color-border,#ddd)}\n  h2:first-of-type{border:0;margin-top:0;padding-top:0}\n  .hint{color:var(--figma-color-text-secondary,#777);font-size:11px;margin:2px 0 6px}\n  button{font:inherit;padding:4px 9px;border:1px solid var(--figma-color-border,#bbb);background:var(--figma-color-bg-secondary,#f5f5f5);color:inherit;border-radius:4px;cursor:pointer}\n  button.primary{background:#0d99ff;border-color:#0d99ff;color:#fff;font-weight:700;width:100%;padding:8px;margin-top:8px}\n  button:disabled{opacity:.45;cursor:default}\n  button.sm{padding:2px 7px;font-size:11px}\n  table{width:100%;border-collapse:collapse}\n  td{padding:4px 2px;border-bottom:1px solid var(--figma-color-border,#eee);vertical-align:middle}\n  td.k{width:150px}\n  td.n{color:var(--figma-color-text-secondary,#777);word-break:break-all}\n  td.n.set{color:#14ae5c;font-weight:700}\n  td.b{white-space:nowrap;text-align:right;width:92px}\n  .sw{display:inline-block;width:16px;height:12px;vertical-align:-2px;margin-right:5px;border:1px solid #555}\n  label{display:block;margin:3px 0}\n  input[type=text]{width:100%;padding:3px 5px;border:1px solid var(--figma-color-border,#bbb);border-radius:3px;background:transparent;color:inherit;font:inherit}\n  .row{display:flex;gap:6px}.row>*{flex:1}\n  #sel{margin:4px 0 8px;padding:5px 7px;border-radius:4px;background:var(--figma-color-bg-secondary,#f1f1f1);font-size:11px}\n  #log{margin-top:10px;max-height:130px;overflow:auto;font-size:11px;white-space:pre-wrap;border:1px solid var(--figma-color-border,#ddd);border-radius:4px;padding:5px;display:none}\n  #log .warn{color:#c77700}#log .error{color:#d42b2b}#log .ok{color:#14ae5c}\n</style></head>\n<body>\n<h2>1. draw.io 파일 불러오기</h2>\n<details><summary>XML 직접 붙여넣기</summary>\n<textarea id=\"xmlInput\" style=\"width:98%;height:86px\" placeholder=\"mxGraphModel 또는 mxfile XML\"></textarea>\n<button id=\"readXml\">붙여넣은 XML 읽기</button></details>\n<input type=\"file\" id=\"file\" accept=\".drawio,.xml\">\n<div class=\"hint\">.drawio / .xml (압축 저장본도 지원). 여러 페이지는 각각 하나의 프레임이 됩니다.</div>\n<div id=\"pages\"></div>\n\n<h2>2. 도형 종류별 Figma 컴포넌트 지정</h2>\n<div class=\"hint\">파일에서 발견한 도형을 \"모양 + 채우기색 + 점선 여부\"로 묶었습니다. Figma에서 컴포넌트(또는 인스턴스)를 선택하고 행의 [지정]을 누르세요. 미지정은 원본 스타일의 기본 도형으로 그립니다. 지정은 저장됩니다.</div>\n<div id=\"sel\">현재 선택: 없음</div>\n<table id=\"map\"><tr><td class=\"hint\">파일을 먼저 불러오세요.</td></tr></table>\n\n<h2>3. 옵션</h2>\n<label><input type=\"checkbox\" id=\"oUse\" checked> 지정한 컴포넌트 사용</label>\n<label><input type=\"checkbox\" id=\"oResize\"> 컴포넌트 크기를 draw.io 도형 크기에 강제로 맞춤 (끄면 컴포넌트 기본 크기·글꼴 유지, 도형 중심에 배치)</label>\n<div class=\"row\" style=\"margin:4px 0\"><div>위치 간격 배율<input type=\"text\" id=\"oScale\" value=\"1\"></div><div class=\"hint\" style=\"align-self:end\">자동 조정 위에 추가로 곱함(기본 1)</div></div>\n<label><input type=\"checkbox\" id=\"oAuto\" checked> 간격 자동 조정 (컴포넌트가 도형보다 크면 위치 간격을 벌려 겹침 방지)</label>\n<label><input type=\"checkbox\" id=\"oLegend\"> 범례 도형도 변환</label>\n<label><input type=\"checkbox\" id=\"oOne\" checked> 단계 화면은 '1단계 정보제공동의'처럼 한 줄로 합침 (끄면 줄바꿈 그대로)</label>\n<label><input type=\"checkbox\" id=\"oConn\" checked> FlowAssistor 연결선으로 변환 · 경유점 자동 재계산</label>\n<label><input type=\"checkbox\" id=\"oBg\" checked> 흰색 배경 프레임</label>\n<div class=\"hint\" style=\"margin-top:6px\">아래 글꼴은 컴포넌트를 지정하지 않은 기본 도형에만 적용됩니다. 컴포넌트는 항상 자기 글꼴을 씁니다.</div>\n<div class=\"row\">\n  <div>글꼴<input type=\"text\" id=\"fFam\" value=\"Pretendard\"></div>\n  <div>일반<input type=\"text\" id=\"fReg\" value=\"Regular\"></div>\n  <div>굵게<input type=\"text\" id=\"fBold\" value=\"Bold\"></div>\n</div>\n<button class=\"primary\" id=\"go\" disabled>Figma로 변환</button>\n<div id=\"log\"></div>\n\n<script>\nvar mapping = {}, pagesData = [], sigInfo = {};\nvar $ = function (id) { return document.getElementById(id); };\n\n// ───── draw.io 파싱 ─────\nasync function inflateRaw(b64) {\n  var bin = atob(b64), bytes = new Uint8Array(bin.length);\n  for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);\n  var ds = new DecompressionStream('deflate-raw');\n  var stream = new Blob([bytes]).stream().pipeThrough(ds);\n  var txt = await new Response(stream).text();\n  return decodeURIComponent(txt);\n}\nfunction parseStyle(s) {\n  var o = { _tokens: [] };\n  (s || '').split(';').forEach(function (kv) {\n    if (!kv) return;\n    var i = kv.indexOf('=');\n    if (i < 0) o._tokens.push(kv); else o[kv.slice(0, i)] = kv.slice(i + 1);\n  });\n  return o;\n}\nfunction plain(v) {\n  if (!v) return '';\n  if (/<[a-z][\\s\\S]*>/i.test(v)) {\n    var h = v.replace(/<br\\s*\\/?>/gi, '\\n').replace(/<\\/(div|p|li|h\\d)>/gi, '\\n');\n    var d = new DOMParser().parseFromString(h, 'text/html');\n    return d.body.textContent.replace(/\\n+$/, '').replace(/ /g, ' ');\n  }\n  return v;\n}\nvar SHAPES = ['ellipse', 'rhombus', 'triangle', 'hexagon', 'parallelogram', 'step', 'text', 'swimlane', 'cylinder', 'document', 'process'];\nfunction shapeOf(st) {\n  if (st.shape) return st.shape.replace(/^mxgraph\\./, '');\n  for (var i = 0; i < st._tokens.length; i++) if (SHAPES.indexOf(st._tokens[i]) >= 0) return st._tokens[i];\n  return 'rect';\n}\nfunction col(v) { return v && /^#[0-9a-f]{3,6}$/i.test(v) ? v.toUpperCase() : (v === 'none' ? 'none' : null); }\n\nfunction parseModel(model, name) {\n  var cells = {}, order = [];\n  [].slice.call(model.querySelectorAll('mxCell, object, UserObject')).forEach(function (el) {\n    var tag = el.tagName.toLowerCase();\n    // UserObject/object 안쪽의 mxCell은 바깥 래퍼와 한 셀이므로 따로 읽지 않음(읽으면 id 없는 빈 복제 셀이 생김)\n    if (tag === 'mxcell' && el.parentElement && /^(userobject|object)$/i.test(el.parentElement.tagName)) return;\n    var cell = tag === 'mxcell' ? el : el.querySelector('mxCell');\n    if (!cell) return;\n    var id = el.getAttribute('id') || cell.getAttribute('id');\n    var g = cell.querySelector('mxGeometry');\n    var rec = { id: id, parent: cell.getAttribute('parent'), vertex: cell.getAttribute('vertex') === '1', edge: cell.getAttribute('edge') === '1',\n      source: cell.getAttribute('source'), target: cell.getAttribute('target'),\n      value: tag === 'mxcell' ? cell.getAttribute('value') : (el.getAttribute('label') || cell.getAttribute('value')),\n      kind: tag === 'mxcell' ? '' : (el.getAttribute('flowKind') || ''),\n      src: tag === 'mxcell' ? '' : (el.getAttribute('srcId') || ''),\n      style: parseStyle(cell.getAttribute('style')), g: g };\n    cells[id] = rec; order.push(rec);\n  });\n  function abs(rec) {\n    var x = parseFloat(rec.g && rec.g.getAttribute('x')) || 0, y = parseFloat(rec.g && rec.g.getAttribute('y')) || 0;\n    var p = cells[rec.parent];\n    if (p && p.vertex) { var a = abs(p); x += a[0]; y += a[1]; }\n    return [x, y];\n  }\n  var out = { name: name, cells: [], edges: [] };\n  order.forEach(function (r) {\n    var st = r.style;\n    if (r.vertex && r.g) {\n      var a = abs(r), w = parseFloat(r.g.getAttribute('width')) || 0, h = parseFloat(r.g.getAttribute('height')) || 0;\n      if (!w || !h) return;\n      var shape = shapeOf(st);\n      var isText = shape === 'text';\n      var fill = isText ? 'none' : (col(st.fillColor) || '#FFFFFF');\n      var stroke = isText ? 'none' : (col(st.strokeColor) || '#000000');\n      var dash = st.dashed === '1';\n      var fs = (parseInt(st.fontStyle) || 0);\n      out.cells.push({ id: r.id, sig: shape + '|' + fill + '|' + (dash ? 'dash' : 'solid'), shape: shape, x: a[0], y: a[1], w: w, h: h,\n        kind: r.kind, src: r.src, text: plain(r.value), fill: fill, stroke: stroke, sw: parseFloat(st.strokeWidth) || 1, dash: dash,\n        rounded: st.rounded === '1' || shape === 'roundRect', fontSize: parseFloat(st.fontSize) || 12, fontColor: col(st.fontColor) || '#000000',\n        bold: !!(fs & 1), align: st.align || 'center', valign: st.verticalAlign || 'middle' });\n    } else if (r.edge) {\n      var pts = [].slice.call(r.g ? r.g.querySelectorAll('Array[as=\"points\"] mxPoint') : []).map(function (p) { return [parseFloat(p.getAttribute('x')) || 0, parseFloat(p.getAttribute('y')) || 0]; });\n      function pt(as) { var p = r.g && r.g.querySelector('mxPoint[as=\"' + as + '\"]'); return p ? [parseFloat(p.getAttribute('x')) || 0, parseFloat(p.getAttribute('y')) || 0] : null; }\n      var es = st.edgeStyle || '';\n      out.edges.push({ id: r.id, source: r.source, target: r.target, points: pts, sourcePoint: pt('sourcePoint'), targetPoint: pt('targetPoint'),\n        text: plain(r.value), color: col(st.strokeColor) || '#000000', sw: parseFloat(st.strokeWidth) || 1, dash: st.dashed === '1',\n        exitX:st.exitX,exitY:st.exitY,entryX:st.entryX,entryY:st.entryY,\n        rounded:st.rounded==='1',startOpen:st.startFill==='0',endOpen:st.endFill==='0',\n        elbow: /orthogonal|elbow/i.test(es), endArrow: st.endArrow || 'classic', startArrow: st.startArrow || 'none' });\n    }\n  });\n  // 연결선 라벨이 별도 자식 셀(edgeLabel)인 경우: 부모 엣지 텍스트로 합치기\n  out.cells = out.cells.filter(function (c) {\n    var rec = cells[c.id];\n    if (rec.style.edgeLabel !== undefined || (rec.style._tokens.indexOf('edgeLabel') >= 0)) {\n      var pe = out.edges.filter(function (e) { return e.id === rec.parent; })[0];\n      if (pe && !pe.text) pe.text = c.text;\n      return false;\n    }\n    return true;\n  });\n  return out;\n}\nasync function parseDrawio(text) {\n  var doc = new DOMParser().parseFromString(text, 'text/xml');\n  if (doc.querySelector('parsererror')) throw new Error('XML 형식이 아닙니다.');\n  var pages = [];\n  var ds = [].slice.call(doc.querySelectorAll('diagram'));\n  if (!ds.length && doc.documentElement.tagName === 'mxGraphModel') pages.push(parseModel(doc.documentElement, 'Page-1'));\n  for (var i = 0; i < ds.length; i++) {\n    var d = ds[i], name = d.getAttribute('name') || ('Page-' + (i + 1));\n    var model = d.querySelector('mxGraphModel');\n    if (!model) {\n      var raw = (d.textContent || '').trim();\n      if (!raw) continue;\n      var xml = await inflateRaw(raw);\n      model = new DOMParser().parseFromString(xml, 'text/xml').documentElement;\n    }\n    pages.push(parseModel(model, name));\n  }\n  return pages;\n}\n\n// ───── UI ─────\nfunction logLine(msg, level) {\n  var l = $('log'); l.style.display = 'block';\n  var d = document.createElement('div'); d.className = level || ''; d.textContent = msg; l.appendChild(d); l.scrollTop = l.scrollHeight;\n}\nvar SHAPE_LABEL = { rect: '사각형', roundRect: '둥근 사각형', ellipse: '원/타원', rhombus: '마름모(분기)', triangle: '삼각형', hexagon: '육각형', parallelogram: '평행사변형', step: '프로세스(step)', text: '텍스트', swimlane: '스윔레인', cylinder: '원통(DB)', document: '문서', process: '프로세스' };\nfunction collectSigs() {\n  sigInfo = {};\n  pagesData.forEach(function (p) {\n    p.cells.forEach(function (c) {\n      var s = sigInfo[c.sig] || (sigInfo[c.sig] = { sig: c.sig, shape: c.shape, fill: c.fill, dash: c.dash, rounded: c.rounded, n: 0, sample: '' });\n      s.n++; if (!s.sample && c.text) s.sample = c.text.split('\\n')[0].slice(0, 16);\n    });\n  });\n}\nfunction renderMap() {\n  var t = $('map'); t.innerHTML = '';\n  var list = Object.keys(sigInfo).map(function (k) { return sigInfo[k]; }).sort(function (a, b) { return b.n - a.n; });\n  if (!list.length) { t.innerHTML = '<tr><td class=\"hint\">파일을 먼저 불러오세요.</td></tr>'; return; }\n  list.forEach(function (s) {\n    var m = mapping[s.sig];\n    var tr = document.createElement('tr');\n    var label = (SHAPE_LABEL[s.shape] || s.shape) + (s.dash ? ' · 점선' : '') + ' ×' + s.n;\n    var swatch = s.fill === 'none' ? 'transparent' : s.fill;\n    tr.innerHTML = '<td class=\"k\"><span class=\"sw\" style=\"background:' + swatch + '\"></span>' + label + '<div class=\"hint\">' + (s.sample ? '예: ' + s.sample.replace(/</g, '&lt;') : '') + '</div></td><td class=\"n' + (m ? ' set' : '') + '\">' + (m ? m.name : '미지정 (기본 도형)') + '</td><td class=\"b\"><button class=\"sm\" data-a=\"assign\">지정</button> <button class=\"sm\" data-a=\"clear\"' + (m ? '' : ' disabled') + '>해제</button></td>';\n    tr.querySelectorAll('button').forEach(function (b) { b.onclick = function () { parent.postMessage({ pluginMessage: { type: b.dataset.a, sig: s.sig } }, '*'); }; });\n    t.appendChild(tr);\n  });\n}\nfunction renderPages() {\n  var box = $('pages'); box.innerHTML = '';\n  pagesData.forEach(function (p, i) {\n    var l = document.createElement('label');\n    l.innerHTML = '<input type=\"checkbox\" checked data-i=\"' + i + '\"> ' + p.name.replace(/</g, '&lt;') + ' <span class=\"hint\">(도형 ' + p.cells.length + ' · 연결선 ' + p.edges.length + ')</span>';\n    box.appendChild(l);\n  });\n  $('go').disabled = !pagesData.length;\n}\n$('readXml').onclick = function(){\n  readFile(new Blob([$('xmlInput').value.trim()],{type:'text/xml'}))\n}\n$('file').onchange = function(e){readFile(e.target.files[0])}\nfunction readFile(f){\n  if (!f) return;\n  var r = new FileReader();\n  r.onload = async function () {\n    try {\n      pagesData = await parseDrawio(r.result);\n      if (!pagesData.length) logLine('다이어그램을 찾지 못했습니다.', 'warn');\n      else logLine(pagesData.length + '개 페이지를 읽었습니다.', 'ok');\n      collectSigs(); renderMap(); renderPages();\n    } catch (err) { logLine('분석 실패: ' + err.message, 'error'); }\n  };\n  r.readAsText(f, 'utf-8');\n};\n$('go').onclick = function () {\n  var picked = [].slice.call(document.querySelectorAll('#pages input:checked')).map(function (c) { return pagesData[+c.dataset.i]; });\n  if (!picked.length) { logLine('변환할 페이지를 선택하세요.', 'warn'); return; }\n  $('go').disabled = true;\n  parent.postMessage({ pluginMessage: { type: 'convert', pages: picked, options: {\n    useMapping: $('oUse').checked, resize: $('oResize').checked, connector: $('oConn').checked, bg: $('oBg').checked, oneLine: $('oOne').checked, auto: $('oAuto').checked, legend: $('oLegend').checked, scale: parseFloat($('oScale').value) || 1,\n    font: { family: $('fFam').value.trim() || 'Inter', regular: $('fReg').value.trim() || 'Regular', bold: $('fBold').value.trim() || 'Bold' } } } }, '*');\n};\nwindow.onmessage = function (e) {\n  var m = e.data && e.data.pluginMessage; if (!m) return;\n  if (m.type === 'mapping') { mapping = m.mapping || {}; renderMap(); }\n  else if (m.type === 'selection') $('sel').textContent = '현재 선택: ' + (m.name || '없음');\n  else if (m.type === 'log') logLine(m.msg, m.level);\n  else if (m.type === 'progress') logLine(m.text);\n  else if (m.type === 'done') {\n    $('go').disabled = !pagesData.length;\n    if (m.stats) logLine('완료 — 인스턴스 ' + m.stats.instances + ', 기본 도형 ' + m.stats.shapes + ', 연결선 ' + (m.stats.connectors + m.stats.lines) + (m.stats.scale ? ', 간격 배율 ×' + m.stats.scale : '') + (m.stats.failed ? ', 실패 ' + m.stats.failed : ''), 'ok');\n  }\n};\nparent.postMessage({ pluginMessage: { type: 'ready' } }, '*');\n</script>\n</body></html>\n", { title:'FlowAssistor · XML', width: 460, height: 740, themeColors: true });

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
    const a=ends[e.source],b=ends[e.target]
    if(opt.connector && a && b && a!==b){
      try{
        const link=await connect([a,b],xmlSettings(e),false,null,frame)
        if(link){
          frame.setPluginData('flowImport','1')
          done=true
          stats.connectors++
        }
      }catch(error){log('연결선 '+e.id+'을 원본 선으로 대체합니다. '+error.message,'warn')}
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
  log('FlowAssistor 편집 가능 '+stats.connectors+'개 · 고정 선 '+stats.lines+'개','info');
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

}
