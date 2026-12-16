const fs=require('node:fs')
const path=require('node:path')
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8').replace(/\r\n/g,'\n')
const marker='// Generated XML adapter — run node build-flow-assistor.cjs'
const widget='rename-by-label-widget/code.js'
const base=read(widget).split(marker)[0].trimEnd()
function replace(source,from,to){
  if(!source.includes(from))throw Error('Importer changed: '+from)
  return source.replace(from,()=>to)
}
let ui=read('drawio-importer/ui.html')
ui=replace(ui,'<input type="file" id="file"',`<details><summary>XML 직접 붙여넣기</summary>
<textarea id="xmlInput" style="width:98%;height:86px" placeholder="mxGraphModel 또는 mxfile XML"></textarea>
<button id="readXml">붙여넣은 XML 읽기</button></details>
<input type="file" id="file"`)
ui=replace(ui,'연결선을 Figma 커넥터로 연결 (불가하면 선으로 대체)','FlowAssistor 연결선으로 변환 · 경유점 자동 재계산')
ui=replace(ui,"$('file').onchange = function (e) {",`$('readXml').onclick = function(){
  readFile(new Blob([$('xmlInput').value.trim()],{type:'text/xml'}))
}
$('file').onchange = function(e){readFile(e.target.files[0])}
function readFile(f){`)
ui=replace(ui,'var f = e.target.files[0]; if (!f) return;','if (!f) return;')
ui=replace(ui,'elbow: /orthogonal',`exitX:st.exitX,exitY:st.exitY,entryX:st.entryX,entryY:st.entryY,
        rounded:st.rounded==='1',startOpen:st.startFill==='0',endOpen:st.endFill==='0',
        elbow: /orthogonal`)
let importer=read('drawio-importer/code.js')
importer=replace(importer,'figma.showUI(__html__, {', 'figma.showUI('+JSON.stringify(ui)+", { title:'FlowAssistor · XML',")
const start=importer.indexOf('    if (opt.connector && useConnector')
const end=importer.indexOf('    if (!done) svgEdges.push(e);',start)
if(start<0||end<start)throw Error('Missing edge loop')
importer=importer.slice(0,start)+`    const a=ends[e.source],b=ends[e.target]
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
`+importer.slice(end)

importer=replace(importer,"  figma.currentPage.selection = created;",`  figma.currentPage.selection = created;
  log('FlowAssistor 편집 가능 '+stats.connectors+'개 · 고정 선 '+stats.lines+'개','info');`)
fs.writeFileSync(path.join(__dirname,widget),base+'\n\n'+marker+'\nfunction startXmlImport(connect){\n'+importer+'\n}\n')
