const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict')
const dir=__dirname+'/rename-by-label-widget/'
const manifest=require(dir+'manifest.json')
const html=fs.readFileSync(dir+manifest.ui,'utf8')
new vm.Script(html.split('<script>')[1].split('</script>')[0])
const events={},page={children:[],selection:[],on:(k,f)=>events[k]=f}
let widget,serial=0
function create(type,x=0){
  const data={}
  const node={async setVectorNetworkAsync(net){this.net=net},id:String(++serial),name:type,type,visible:true,parent:page,
    absoluteBoundingBox:{x,y:0,width:100,height:100},
    getPluginData:k=>data[k]||'',setPluginData:(k,v)=>data[k]=v,
    remove(){this.removed=true;page.children=page.children.filter(n=>n!==this)}}
  page.children.push(node)
  return node
}
const a=create('FRAME'),b=create('INSTANCE',500),block=create('FRAME',240)
b.componentProperties={Label:{type:'TEXT',value:'Save'}}
const messages=[]
const storage=new Map()
const figma={widget:{h:(type,props,...children)=>({props,children}),register:f=>widget=f()},
  clientStorage:{getAsync:async k=>storage.get(k),setAsync:async(k,v)=>storage.set(k,v)},
  currentPage:page,createVector:()=>create('VECTOR'),createText:()=>Object.assign(create('TEXT'),{width:40,height:16}),
  ui:{postMessage:m=>messages.push(m)},on:page.on,once:page.on,commitUndo(){},showUI(){},loadFontAsync:async()=>{},
  getNodeByIdAsync:async id=>page.children.find(n=>n.id===id)}
const context={figma,__html__:html,console,setTimeout,clearTimeout}
vm.runInNewContext(fs.readFileSync(dir+manifest.main,'utf8'),context)
const s={auto:true,color:'#1122ff',tip:'end',width:2,mode:'auto',gap:8,shift:0,note:'Next'}
const send=(action,tab)=>figma.ui.onmessage({action,s,tab})
const tick=(ms=5)=>new Promise(r=>setTimeout(r,ms))
async function run(){
  widget.children[1].children[0].props.onClick()
  send('ready')
  await tick()
  assert.equal(messages.at(-1).palette.length,3)
  const colors=['#123456','#abcdef','#ffffff']
  figma.ui.onmessage({action:'palette',colors})
  await tick()
  assert.deepEqual(Array.from(storage.get('flowPalette')),colors)
  figma.ui.onmessage({action:'palette',colors:['invalid']})
  send('ready');await tick()
  assert.deepEqual(Array.from(messages.at(-1).palette),colors)
  page.selection=[a];events.selectionchange()
  page.selection=[b,a];events.selectionchange()
  await tick()
  const link=page.children[3],note=page.children[4]
  assert.equal(link.type,'VECTOR')
  assert.equal(note.characters,'Next')
  assert.equal(link.name,'Flow · FRAME → INSTANCE · Next')
  assert.equal(note.name,link.name+' · 주석')
  assert.deepEqual(note.fills,link.strokes)
  assert.equal(JSON.parse(link.getPluginData('flowAssistor')).a,a.id)
  assert.ok(link.y<0 || link.y>100)
  const before=link.getPluginData('route')
  b.absoluteBoundingBox.y=320
  events.nodechange()
  await tick(240)
  assert.notEqual(link.getPluginData('route'),before)
  send('reverse');s.tip='both';s.mode='line';s.dash=true
  send('connect');await tick()
  assert.equal(JSON.parse(link.getPluginData('flowAssistor')).a,b.id)
  assert.ok(link.net.vertices.every(v=>v.strokeCap==='ARROW_LINES'))
  assert.equal(link.dashPattern.length,2)
  assert.equal(page.children.length,5)
  page.selection=[link];events.selectionchange();await tick()
  assert.equal(messages.at(-1).editing,link.id)
  assert.equal(messages.at(-1).settings.note,'Next')
  const edit={editing:link.id,s:{...s,width:5,note:'Edited',matchLine:false,noteColor:'#ff0000',radius:12,startTip:'dot',endTip:'solid'}}
  figma.ui.onmessage({...edit,action:'reverse'})
  figma.ui.onmessage({...edit,action:'connect'});await tick()
  assert.equal(JSON.parse(link.getPluginData('flowAssistor')).a,a.id)
  assert.equal(link.strokeWeight,5)
  assert.equal(note.characters,'Edited')
  assert.equal(link.name,'Flow · FRAME → INSTANCE · Edited')
  assert.equal(note.fills[0].color.r,1)
  assert.equal(note.fills[0].color.g,0)
  assert.equal(page.children.length,5)
  page.selection=[];events.selectionchange()
  page.selection=[link];events.selectionchange();await tick()
  assert.equal(messages.at(-1).settings.radius,12)
  assert.equal(messages.at(-1).settings.startTip,'dot')
  figma.ui.onmessage({...edit,action:'connect',s:{...edit.s,note:''}});await tick()
  assert.equal(link.name,'Flow · FRAME → INSTANCE')
  assert.equal(note.removed,true)
  send('delete');await tick()
  assert.equal(page.children.length,3)
  send('tab','label');page.selection=[b];events.selectionchange()
  send('apply');send('apply');assert.equal(b.name,'INSTANCE (Save)')
  send('remove');assert.equal(b.name,'INSTANCE')
  b.componentProperties={' LABEL#88:2':{type:'VARIANT',value:'Next'}}
  send('apply');assert.equal(b.name,'INSTANCE (Next)')
  b.componentProperties={'label':{type:'BOOLEAN',value:false}}
  send('apply');assert.equal(b.name,'INSTANCE (false)')
  b.componentProperties={'title':{type:'TEXT',value:'abc'}}
  send('apply');assert.match(messages.at(-1).message,/Label 속성 없음 1개/)
  assert.match(messages.at(-1).message,/title/)
  b.componentProperties={'label':{type:'TEXT',value:' '}}
  send('apply');assert.match(messages.at(-1).message,/빈 값 1개/)
  const batch=Array.from({length:7},(_,i)=>{
    const item=create('INSTANCE',1000)
    item.componentProperties=i<4?{'label#1:2':{type:'TEXT',value:'저장'}}:i<6?{}:b.componentProperties
    return item
  })
  page.selection=[{findAllWithCriteria:()=>batch}]
  send('apply')
  assert.match(messages.at(-1).message,/변경 4개 · Label 속성 없음 2개 · 빈 값 1개 · 실패 0개/)
  send('apply')
  assert.match(messages.at(-1).message,/이미 적용됨 4개/)
  send('remove')
  assert.ok(batch.every(n=>n.name==='INSTANCE'))
  const box=vm.runInContext('bounds',context)
  const A=box(a),B=box(b)
  const dirs={top:[0,-1],bottom:[0,1],left:[-1,0],right:[1,0]}
  Object.assign(s,{mode:'auto',radius:16,shift:0,startTip:'dot',endTip:'solid'})
  for(const startSide in dirs)for(const endSide in dirs){
    const path=context.anchored(A,B,[],{...s,startSide,endSide})
    for(const [point,next,rect,side] of [[path[0],path[1],A,startSide],[path.at(-1),path.at(-2),B,endSide]]){
      const [x,y]=dirs[side]
      assert.equal(point[0],rect.x+x*58)
      assert.equal(point[1],rect.y+y*58)
      assert.ok((next[0]-point[0])*x+(next[1]-point[1])*y>0)
    }
  }
  const path=[[0,0],[100,0],[100,18]]
  await context.paint(link,path,s)
  assert.equal(link.net.vertices[0].strokeCap,'CIRCLE_FILLED')
  assert.equal(link.net.vertices[2].strokeCap,'ARROW_EQUILATERAL')
  assert.equal(link.net.vertices[1].cornerRadius,9)
  await context.paint(link,path,{...s,startTip:'outline',endTip:'none'})
  assert.equal(link.net.segments.length,5)
  assert.equal(link.net.vertices[2].strokeCap,'NONE')
  console.log('Flow and Label checks passed')
  const variable={id:'v1',key:'shared',remote:true,name:'Border',resolvedType:'COLOR',variableCollectionId:'c1',
    resolveForConsumer:()=>({value:{r:1,g:0,b:0}})}
  figma.variables={getLocalVariableCollectionsAsync:async()=>[{id:'c1',name:'Local'}],
    getLocalVariablesAsync:async()=>[variable],getVariableByIdAsync:async id=>id==='v1'?variable:null,
    importVariableByKeyAsync:async key=>key==='shared'?variable:null,
    setBoundVariableForPaint:(paint,field,v)=>({...paint,boundVariables:{[field]:v.id}})}
  figma.teamLibrary={getAvailableLibraryVariableCollectionsAsync:async()=>[{libraryName:'Team',name:'Colors',key:'c2'}],
    getVariablesInLibraryCollectionAsync:async()=>[{...variable,key:'shared'},{resolvedType:'FLOAT'}]}
  async function pick(action,args={}){
    figma.ui.onmessage({action,pickerId:1,...args})
    await tick()
    return messages.at(-1)
  }
  const {collections}=await pick('collections')
  assert.equal(collections.length,2)
  assert.equal((await pick('variables',{collection:collections[0]})).variables[0].id,'v1')
  const {variables}=await pick('variables',{collection:collections[1]})
  assert.equal(variables.length,1)
  const choice=await pick('chooseVariable',{ref:variables[0]})
  assert.equal(choice.color,'#ff0000')
  figma.ui.onmessage({action:'palette',colors:['#aaaaaa',choice.chosen,'#123456']})
  await tick()
  assert.equal(storage.get('flowPalette')[1].key,'shared')
  variable.resolveForConsumer=()=>({value:{r:0,g:1,b:0}})
  send('ready');await tick()
  const saved=messages.findLast(m=>m.palette).palette
  assert.equal(saved[0],'#aaaaaa')
  assert.equal(saved[1].color,'#00ff00')
  assert.equal(saved[2],'#123456')
  assert.equal((await pick('chooseVariable',{ref:saved[1]})).chosen.id,'v1')
  await context.paint(link,path,{...s,variable:choice.chosen})
  assert.equal(link.strokes[0].boundVariables.color,'v1')
  const caption=create('TEXT')
  await context.redraw(create('VECTOR'),a,b,{...s,variable:choice.chosen,matchLine:true},caption)
  assert.equal(caption.fills[0].boundVariables.color,'v1')
  await context.paint(link,path,s)
  assert.equal(link.strokes[0].boundVariables,undefined)
  console.log('Color variables passed')
  page.children=[];page.selection=[]
  figma.showUI=markup=>{if(markup!==html)new vm.Script(markup.split('<script>')[1].split('</script>')[0])}
  figma.viewport={scrollAndZoomIntoView(){}}
  figma.notify=()=>{}
  const resize=function(width,height){Object.assign(this,{width,height})}
  figma.createFrame=()=>Object.assign(create('FRAME'),{resize,children:[],appendChild(node){
    node.parent=this
    this.children.push(node)
    page.children=page.children.filter(n=>n!==node)
    this.absoluteTransform=[[1,0,this.x],[0,1,this.y]]
  }})
  figma.createRectangle=()=>{
    const n=Object.assign(create('RECTANGLE'),{resize})
    Object.defineProperty(n,'absoluteBoundingBox',{get:()=>({x:n.x+n.parent.x,y:n.y+n.parent.y,width:n.width,height:n.height})})
    return n
  }
  figma.getNodeByIdAsync=async id=>page.children.flatMap(f=>f.children).find(n=>n.id===id)
  delete events.nodechange
  widget.children[1].children[2].props.onClick()
  const cells=['src','dst'].map((id,i)=>({id,x:i*300,y:0,w:100,h:100,shape:'rect'}))
  const edges=['Y','N'].map(text=>({text,source:'src',target:'dst',points:[],color:'#f00',sw:3,elbow:true,endArrow:'classic'}))
  await figma.ui.onmessage({type:'convert',pages:[{name:'one',cells,edges},{name:'two',cells,edges}],
    options:{connector:true,font:{family:'Inter',regular:'Regular',bold:'Bold'}}})
  const imported=page.children[1]
  const pair=imported.children.filter(n=>n.type==='VECTOR')
  assert.equal(pair.length,2)
  assert.equal(pair[0].x,140)
  assert.equal(pair[0].strokeWeight,3)
  const data=JSON.parse(pair[1].getPluginData('flowAssistor'))
  assert.equal(data.s.note,'N')
  assert.equal(data.s.color,'#ff0000')
  assert.equal(typeof events.nodechange,'function','XML panel must watch imported shapes')
  imported.children[0].x+=10
  events.nodechange();await tick(250)
  assert.equal(pair[0].x,150)
  imported.children[0].x-=10
  page.selection=[pair[1]]
  widget.children[1].children[0].props.onClick()
  send('ready');await tick()
  figma.ui.onmessage({action:'connect',editing:pair[1].id,s:{...data.s,width:7}})
  await tick()
  assert.equal(pair[1].strokeWeight,7)
  assert.equal(pair[0].strokeWeight,3)
  imported.children[0].x+=25
  send('update');await tick()
  assert.equal(pair[0].x,165)
  const frames=page.children.slice()
  page.children=[{type:'SECTION',children:frames}]
  figma.getNodeByIdAsync=async id=>frames.flatMap(f=>f.children).find(n=>n.id===id)
  imported.children[0].x+=10
  send('update');await tick()
  assert.equal(pair[0].x,175,'nested import')
  pair[0].x=0
  send('update');await tick()
  assert.equal(pair[0].x,175,'manual refresh must repair displaced lines')
  imported.children[0].x+=10
  page.selection=[]
  events.selectionchange();events.nodechange();await tick(240)
  assert.equal(pair[0].x,175)
  page.selection=[pair[0]]
  events.selectionchange();await tick(240)
  assert.equal(pair[0].x,185)
  assert.equal(pair[1].x,175,'unselected line stays unchanged')
  figma.ui.onmessage({action:'settings',s,autoRefresh:false})
  page.selection=[imported.children[0]]
  events.selectionchange();events.nodechange();await tick(240)
  assert.equal(pair[1].x,175)
  send('selectedUpdate');await tick()
  assert.equal(pair[1].x,185)
  imported.children[0].x+=5
  page.selection=[imported]
  events.selectionchange();send('selectedUpdate');await tick()
  assert.equal(pair[0].x,190)
  assert.equal(pair[1].x,190)
  page.selection=pair
  events.selectionchange()
  const batchId=messages.at(-1).batch
  assert.ok(batchId)
  figma.ui.onmessage({action:'connect',batch:batchId,s:{...s,radius:13,width:19,note:'override',endTip:'dot'},fields:['radius','endTip','note']})
  await tick()
  assert.deepEqual(pair.map(l=>l.strokeWeight),[3,7])
  assert.deepEqual(pair.map(l=>JSON.parse(l.getPluginData('flowAssistor')).s.note),['Y','N'])
  for(const line of pair){
    const settings=JSON.parse(line.getPluginData('flowAssistor')).s
    assert.equal(settings.radius,13)
    assert.equal(settings.endTip,'dot')
  }
  console.log('Selection scope, manual refresh and batch edits passed')
  console.log('XML import and editing passed')
}
run()
