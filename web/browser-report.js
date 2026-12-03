import { escape, format, reportChartSvg } from './chart.js';
import { contentTypes, rawXML, relationships, xml } from './browser-files.js';
import { zipBlob } from './browser-zip.js';

const columns={
  fits:['候选分布',{name:'分布',params:'参数',aicc:'AICc',ks:'K–S',ksP:'K–S p',chi:'χ²',chiP:'χ² p'}],
  importance:['重要度',{event:'基本事件',probability:'概率',structural:'结构',birnbaum:'Birnbaum',critical:'临界',fv:'F–V'}],
  cuts:['最小割集或逻辑项',{terms:'条件',probability:'概率'}],
  stateResults:['状态概率',{name:'状态',transient:'瞬态',steady:'稳态'}],
  fmea:['FMEA',{mode:'失效模式',effect:'影响',cause:'原因',s:'S',o:'O',d:'D',rpn:'RPN',risk:'风险'}],
  allocation:['分配结果',{name:'子系统',score:'原始权重',weight:'归一化权重',rate:'分配失效率',reliability:'目标可靠度'}],
  prediction:['预计结果',{name:'器件',count:'数量',base:'基准',factor:'因子',rate:'预计失效率',source:'来源'}],
};
function display(value) {
  if(Array.isArray(value)) return value.map(v=>v&&typeof v==='object'&&'event' in v?
    (v.fails?'':'¬')+v.event:display(v)).join('、');
  if(value&&typeof value==='object') return Object.entries(value).map(([k,v])=>k+'='+display(v)).join('，');
  return format(value,8);
}
function reportSections(snapshot) {
  return snapshot.sections.map(section=>{
    const out=section.result, tables=[];
    if(out.metrics) tables.push(['关键结果',['指标','数值'],Object.entries(out.metrics)]);
    if(out.courseTable?.rows.length) tables.push(['计算明细',out.courseTable.headers,out.courseTable.rows]);
    for (const [key,[title,fields]] of Object.entries(columns)) if(out[key]?.length) {
      tables.push([title,Object.values(fields),out[key].map(r=>Object.keys(fields).map(k=>r[k]))]);
    }
    return {...section,tables,charts:out.charts||[],notes:out.notes||[],unit:section.context?.[0]?.split('：')[1]};
  });
}

export async function printReport(snapshot) {
  const table=([title,head,rows])=>'<h3>'+escape(title)+'</h3><table><thead><tr>'
    +head.map(x=>'<th>'+escape(x)+'</th>').join('')+'</tr></thead><tbody>'
    +rows.map(row=>'<tr>'+row.map(x=>'<td>'+escape(display(x))+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
  const body=reportSections(snapshot).map(s=>'<section><h2>'+escape(s.title)+'</h2>'
    +[...s.context??[],...s.notes].map(x=>'<p>'+escape(x)+'</p>').join('')
    +s.formulas.map(x=>'<p class="formula">'+escape(x)+'</p>').join('')
    +s.tables.map(table).join('')+s.charts.map(c=>'<figure>'+reportChartSvg(c,s.unit)+'</figure>').join('')+'</section>').join('');
  const html='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>'+escape(snapshot.title)+'</title>'
    +'<style>@page{size:A4;margin:16mm}body{font:10.5pt "Microsoft YaHei",sans-serif;color:#143534}h1{font-size:25pt}'
    +'h2{border-bottom:1.4pt solid #188675;padding-bottom:4pt}h2,h3{break-after:avoid}p{white-space:pre-wrap}'
    +'table{width:100%;border-collapse:collapse;margin-bottom:12pt;font-size:9pt}th,td{border-bottom:1px solid #a5bdb5;padding:4pt;overflow-wrap:anywhere}'
    +'thead{display:table-header-group}th{text-align:left}tr,figure{break-inside:avoid}figure{margin:8pt 0}svg{width:100%;height:auto}'
    +'.formula{font-family:Cambria,serif}</style><h1>'+escape(snapshot.title)+'</h1><p>'+escape(snapshot.subtitle)
    +'</p><h2>结论</h2><p>'+escape(snapshot.summary)+'</p>'+body+'</html>';
  const frame=document.createElement('iframe');
  frame.title='可靠性报告打印预览';
  frame.setAttribute('aria-hidden','true');
  frame.style.cssText='position:fixed;left:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
  try {
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('报告预览加载超时。')),10000);
      frame.onload=()=>{clearTimeout(timer);resolve();};
      frame.srcdoc=html;
      document.body.append(frame);
    });
    const printed=frame.contentWindow;
    printed.addEventListener('afterprint',()=>frame.remove(),{once:true});
    printed.focus();
    printed.print();
    setTimeout(()=>frame.remove(),600000);
  } catch (error) { frame.remove();throw error; }
}

const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const r='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const wp='http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const a='http://schemas.openxmlformats.org/drawingml/2006/main';
const pic='http://schemas.openxmlformats.org/drawingml/2006/picture';
const mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function paragraph(value,size=21,bold=false) {
  return '<w:p><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:eastAsia="Microsoft YaHei"/><w:sz w:val="'+size+'"/>'
    +(bold?'<w:b/>':'')+'</w:rPr><w:t xml:space="preserve">'+xml(value)+'</w:t></w:r></w:p>';
}
function wordTable([title,headers,rows]) {
  const cells=(tr,bold)=>'<w:tr>'+(bold?'<w:trPr><w:tblHeader/></w:trPr>':'')+tr.map(v=>'<w:tc>'
    +paragraph(display(v),18,bold)+'</w:tc>').join('')+'</w:tr>';
  return paragraph(title,25,true)+'<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>'
    +['top','bottom','insideH'].map(k=>'<w:'+k+' w:val="single" w:sz="4" w:color="B5C9C4"/>').join('')
    +'</w:tblBorders></w:tblPr><w:tblGrid>'+headers.map(()=>'<w:gridCol w:w="'+Math.floor(9400/headers.length)+'"/>').join('')
    +'</w:tblGrid>'+cells(headers,true)+rows.map(row=>cells(row,false)).join('')+'</w:tbl>';
}
async function chartPng(chart,unit) {
  const svg=new Blob([reportChartSvg(chart,unit)],{type:'image/svg+xml;charset=utf-8'});
  const url=URL.createObjectURL(svg), img=new Image();
  try {
    await new Promise((resolve,reject)=>{
      img.onload=resolve;img.onerror=()=>reject(new Error('无法生成图表：'+chart.title));img.src=url;
    });
    const canvas=document.createElement('canvas');
    canvas.width=1440;canvas.height=606;
    canvas.getContext('2d').drawImage(img,0,0,1440,606);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if(!blob) throw new Error('无法导出图表：'+chart.title);
    return new Uint8Array(await blob.arrayBuffer());
  } finally {URL.revokeObjectURL(url);}
}
function wordImage(index,title) {
  const ext='cx="5669280" cy="2385822"', name=xml(title);
  return '<w:p><w:r><w:drawing><wp:inline><wp:extent '+ext+'/><wp:docPr id="'+index+'" name="'+name
    +'"/><a:graphic><a:graphicData uri="'+pic+'"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="'+name
    +'"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId'+index
    +'"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext '+ext
    +'/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
}
export async function wordReport(snapshot) {
  const entries={
    '[Content_Types].xml':contentTypes([['word/document.xml',mime+'.main+xml']],[['png','image/png']]),
    '_rels/.rels':relationships([['rId1','officeDocument','word/document.xml']]),
  };
  const links=[];
  let body=paragraph(snapshot.title,48,true)+paragraph(snapshot.subtitle)+paragraph('结论',31,true)+paragraph(snapshot.summary);
  for (const s of reportSections(snapshot)) {
    body+=paragraph(s.title,33,true)+[...s.context??[],...s.notes,...s.formulas].map(v=>paragraph(v)).join('')
      +s.tables.map(wordTable).join('');
    for (const c of s.charts) {
      const i=links.length+1,target='media/chart-'+i+'.png';
      entries['word/'+target]=await chartPng(c,s.unit);
      links.push(['rId'+i,'image',target]);
      body+=wordImage(i,c.title);
    }
  }
  entries['word/_rels/document.xml.rels']=relationships(links);
  entries['word/document.xml']=rawXML('<w:document xmlns:w="'+w+'" xmlns:r="'+r+'" xmlns:wp="'+wp+'" xmlns:a="'+a+'" xmlns:pic="'+pic+'"><w:body>'
    +body+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="907" w:right="907" w:bottom="907" w:left="907"/></w:sectPr></w:body></w:document>');
  return zipBlob(entries,mime);
}
