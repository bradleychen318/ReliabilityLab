import { escape } from './chart.js';
import { openZip,zipBlob } from './browser-zip.js';

export const xml = (text) => escape(String(text??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,''));
const headers=['试验编号','观测类型','时间或下界','区间上界','时间单位'];
const labels={exact:'完整',right:'右删失',interval:'区间删失',left:'左删失'};
const indicators=[['exact','完整','失效','0','0.0'],['right','右删失','1','1.0'],
  ['interval','区间删失','2','2.0'],['left','左删失','3','3.0']];
const units=[['小时','h','hr','hours','hour'],['天','d','days'],['分钟','min'],['秒','s'],['年','year'],['次','cycles']];
const kinds=new Map(indicators.flatMap(group=>group.map(v=>[v,group[0]])));
const unitMap=new Map(units.flatMap(group=>group.map(v=>[v,group[0]])));
const packageNS='http://schemas.openxmlformats.org/package/2006/';
const office='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const spreadsheet='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rawXML=(s)=>'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+s;
const mimeSheet='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function relationships(entries) {
  return rawXML('<Relationships xmlns="'+packageNS+'relationships">'+entries.map(([id,type,target])=>
    '<Relationship Id="'+xml(id)+'" Type="'+office+'/'+xml(type)+'" Target="'+xml(target)+'"/>').join('')+'</Relationships>');
}
export function contentTypes(parts,defaults=[]) {
  return rawXML('<Types xmlns="'+packageNS+'content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    +'<Default Extension="xml" ContentType="application/xml"/>'+defaults.map(([ext,mime])=>'<Default Extension="'+xml(ext)
    +'" ContentType="'+xml(mime)+'"/>').join('')+parts.map(([part,mime])=>'<Override PartName="/'+xml(part)
    +'" ContentType="'+xml(mime)+'"/>').join('')+'</Types>');
}
export { rawXML };

function csvRows(input,delimiter,limit=20002) {
  const result=[];
  let row=[],field='',quoted=false;
  for(let i=0;i<input.length;i++) {
    const c=input[i];
    if(quoted) {
      if(c==='"'&&input[i+1]==='"') {field+='"';i++;}
      else if(c==='"') quoted=false;
      else field+=c;
    } else if(c==='"'&&!field) quoted=true;
    else if(c===delimiter) {row.push(field);field='';}
    else if(c==='\r'||c==='\n') {
      if(c==='\r'&&input[i+1]==='\n') i++;
      result.push([...row,field]);field='';row=[];
      if(result.length>=limit) return result;
    } else field+=c;
  }
  if(quoted) throw new Error('CSV 存在未闭合的引号。');
  if(row.length||field) result.push([...row,field]);
  return result;
}
function readCSV(bytes) {
  let source;
  try {source=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
  catch {try {source=new TextDecoder('gb18030',{fatal:true}).decode(bytes);}
    catch {throw new Error('CSV 请使用 UTF-8 或 GB18030 编码。');}}
  const rank=d=>{
    try {
      const sample=csvRows(source,d,12).filter(row=>row.some(Boolean));
      const n=sample[0]?.length??0;
      return n>1?sample.filter(r=>r.length===n).length/sample.length:0;
    } catch {return 0;}
  };
  const delimiter=[',',';','\t'].map(d=>[d,rank(d)]).sort((a,b)=>b[1]-a[1])[0][0];
  return csvRows(source,delimiter);
}

const children=(el,name)=>Array.from(el.getElementsByTagNameNS('*',name));
function readXML(source) {
  if(source.includes('<!DOCTYPE')) throw new Error('工作簿 XML 格式无效。');
  const doc=new DOMParser().parseFromString(source,'application/xml');
  if(doc.querySelector('parsererror')) throw new Error('工作簿 XML 格式无效。');
  return doc;
}
function richText(el) {
  return children(el,'t').filter(t=>t.parentElement?.localName!=='rPh').map(t=>t.textContent).join('');
}
async function readXLSX(bytes,selected) {
  const archive=openZip(bytes);
  const book=readXML(await archive.text('xl/workbook.xml'));
  const relations=readXML(await archive.text('xl/_rels/workbook.xml.rels'));
  const worksheets=children(book,'sheet'), sheets=worksheets.map(el=>el.getAttribute('name'));
  const sheet=selected||sheets[0], chosen=worksheets[sheets.indexOf(sheet)];
  if(!chosen) throw new Error('找不到指定工作表。');
  const id=chosen.getAttributeNS(office,'id')||chosen.getAttribute('r:id');
  const relationship=children(relations,'Relationship').find(item=>item.getAttribute('Id')===id);
  if(!relationship||relationship.getAttribute('TargetMode')==='External') throw new Error('工作表路径无效。');
  const target=relationship.getAttribute('Target')||'';
  const path=new URL(target,'https://spreadsheet.invalid/xl/workbook.xml').pathname.slice(1);
  const sharedPath='xl/sharedStrings.xml';
  const shared=archive.has(sharedPath)?children(readXML(await archive.text(sharedPath)),'si').map(richText):[];
  const tab=readXML(await archive.text(path));
  const rows=children(tab,'row').slice(0,20002).map(el=>{
    const values=[];
    for(const cell of children(el,'c')) {
      const at=(cell.getAttribute('r')||'').match(/^[A-Z]+/i)?.[0]?.toUpperCase();
      const i=at?[...at].reduce((n,c)=>26*n+c.charCodeAt(0)-64,0)-1:values.length;
      if(i>=80) continue;
      const type=cell.getAttribute('t'), value=children(cell,'v')[0]?.textContent??'';
      values[i]=type==='s'?shared[Number(value)]??'':type==='inlineStr'?richText(cell):value;
    }
    return Array.from(values,v=>v??'');
  });
  return {rows,sheets,sheet};
}

export async function previewDataset(data) {
  let bytes;
  try {bytes=Uint8Array.from(atob(data.bytes),ch=>ch.charCodeAt(0));}
  catch {throw new Error('文件编码有误。');}
  if(bytes.length>12000000) throw new Error('数据文件须小于 12 MB。');
  const name=String(data.name).toLowerCase();
  let frame;
  if(name.endsWith('.csv')) frame={rows:readCSV(bytes),sheets:[],sheet:null};
  else if(name.endsWith('.xlsx')) frame=await readXLSX(bytes,data.sheet);
  else throw new Error('请选择 CSV 或 Excel .xlsx 文件。');
  const records=frame.rows.filter(row=>row.some(v=>v!==''));
  if(!records.length||records.length===1&&data.headers!==false) throw new Error('所选文件或工作表无试验记录。');
  if(records.length>20000+Number(data.headers!==false)) throw new Error('最多导入 20,000 条记录。');
  const head=data.headers!==false?records.shift():records[0].map(()=>'');
  const columns=head.slice(0,80).map((v,i)=>v.trim()||'列 '+(i+1));
  return {columns,rows:records.map(r=>r.slice(0,columns.length)),sheets:frame.sheets,sheet:frame.sheet};
}

function normalizeRow(row,index) {
  const lo=row.kind==='left'?0:Number(row.lo), interval=row.kind==='interval'||row.kind==='left';
  const hi=interval?Number(row.hi):'';
  if(!Object.hasOwn(labels,row.kind)||!Number.isFinite(lo)||lo<0||(row.kind!=='left'&&String(row.lo??'').trim()==='')
    ||(interval&&(!Number.isFinite(hi)||hi<=lo))) throw new Error('第 '+index+' 条记录的删失标记或时间无效。');
  return {id:String(row.id??index).slice(0,100),kind:row.kind,lo,hi};
}
export async function importDataset(data) {
  const preview=await previewDataset(data), unitsSeen=new Set();
  const rows=preview.rows.map((row,i)=>{
    const get=(name,fallback='')=>{
      const col=data.map?.[name];
      if(col==null||col===-1) return fallback;
      if(!Number.isInteger(col)||col<0||col>=preview.columns.length) throw new Error('列映射超出范围。');
      return (row[col]??'').trim();
    };
    const unit=get('unit').toLowerCase(), kind=kinds.get(get('kind','exact').toLowerCase());
    if(unit) {
      if(!unitMap.has(unit)) throw new Error('第 '+(i+1)+' 条记录的时间单位无法识别。');
      unitsSeen.add(unitMap.get(unit));
    }
    return normalizeRow({id:get('id',String(i+1)),kind,lo:get('lo'),hi:get('hi')},i+1);
  });
  if(unitsSeen.size>1) throw new Error('试验数据使用不同的时间单位，请先统一。');
  return {rows,unit:[...unitsSeen][0]??null};
}
export function exportDataset(data) {
  if(!data.rows?.length||data.rows.length>20000) throw new Error('请提供 1–20,000 条试验记录。');
  const records=data.rows.map((raw,i)=>{
    const {lo,hi,kind,id}=normalizeRow(raw,i+1);
    return [id,labels[kind],lo,hi,data.unit??'小时'];
  });
  if(data.format==='csv') {
    const field=text=>'"'+String(text).replaceAll('"','""')+'"';
    const safe=records.map(([id,...rest])=>[/^[=+\-@\t\r]/.test(id)?"'"+id:id,...rest]);
    return new Blob(['\ufeff',[headers,...safe].map(row=>row.map(field).join(',')).join('\r\n'),'\r\n'],{type:'text/csv;charset=utf-8'});
  }
  if(data.format!=='xlsx') throw new Error('数据导出格式无效。');
  const table=[headers,...records].map((row,i)=>'<row r="'+(i+1)+'">'+row.map((v,j)=>{
    const ref=String.fromCharCode(65+j)+(i+1);
    return typeof v==='number'?'<c r="'+ref+'"><v>'+v+'</v></c>'
      :'<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>';
  }).join('')+'</row>').join('');
  return zipBlob({
    '[Content_Types].xml':contentTypes([['xl/workbook.xml',mimeSheet+'.main+xml'],
      ['xl/worksheets/sheet1.xml','application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml']]),
    '_rels/.rels':relationships([['rId1','officeDocument','xl/workbook.xml']]),
    'xl/workbook.xml':rawXML('<workbook xmlns="'+spreadsheet+'" xmlns:r="'+office+'"><sheets><sheet name="试验数据" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels':relationships([['rId1','worksheet','worksheets/sheet1.xml']]),
    'xl/worksheets/sheet1.xml':rawXML('<worksheet xmlns="'+spreadsheet+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
      +'<cols><col min="1" max="5" width="19" customWidth="1"/></cols><sheetData>'+table+'</sheetData><autoFilter ref="A1:E'+(records.length+1)+'"/></worksheet>'),
  },mimeSheet);
}
