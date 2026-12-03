const indexURL='https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
let packageText, core, office, output, current;

function errorDetail(error) {
  const lines=String(error?.message||error).split('\n').map((line)=>line.trim()).filter(Boolean);
  const python=lines.filter((line)=>/^(?:[.\w]+)?(?:Error|Exception):/.test(line)).at(-1);
  const firstUseful=lines.find((line)=>!/^Traceback|^File |^See https:/.test(line));
  return (python||firstUseful||'浏览器计算失败。').slice(0,360);
}

async function loadBundled(runtime, names, imports) {
  const failures=[];
  await runtime.loadPackage(names,{
    messageCallback:()=>postMessage({id:current,progress:[0,'正在加载 '+names.join('、')]}),
    errorCallback:(message)=>failures.push(errorDetail(message)),
  });
  try {
    runtime.runPython('import '+imports.join(', '));
  } catch (error) {
    throw new Error([errorDetail(error),...failures.slice(0,2)].join(' '));
  }
}

async function initialize() {
  importScripts(indexURL+'pyodide.js');
  const runtime=await loadPyodide({indexURL});
  await loadBundled(runtime,['numpy','scipy'],['numpy','scipy']);
  runtime.FS.mkdirTree('/home/pyodide/engine');
  for (const [file,source] of Object.entries(packageText)) runtime.FS.writeFile('/home/pyodide/'+file,source);
  runtime.runPython('import sys; sys.path.insert(0, "/home/pyodide")');
  runtime.globals.set('announce',(fraction,message)=>{
    if (current) postMessage({id:current,progress:[fraction,message]});
  });
  return runtime;
}

async function packages(runtime,type) {
  const install=async (names)=>{
    const report=type==='report';
    await loadBundled(runtime,report?['micropip','matplotlib','Pillow','lxml']:['micropip'],
      report?['micropip','matplotlib','PIL','lxml.etree']:['micropip']);
    await runtime.runPythonAsync('import micropip; await micropip.install('+JSON.stringify(names)+')');
    runtime.runPython(report?'import docx, reportlab':'import openpyxl');
  };
  if (type==='report') {
    output ||= install(['reportlab==4.4.6','python-docx==1.2.0']).catch((error)=>{output=null;throw error;});
    await output;
  } else if (['dataset','import','preview'].includes(type)) {
    office ||= install(['openpyxl==3.1.5']).catch((error)=>{office=null;throw error;});
    await office;
  }
}

async function runJob({id,action,data}) {
  try {
    current=id;
    postMessage({id,progress:[0,'正在读取 SciPy 计算引擎']});
    core ||= initialize().catch((error)=>{
      core=null;
      throw new Error('高级计算引擎加载失败。'+errorDetail(error)+' 可使用完整工具包的 start.bat。');
    });
    const runtime=await core;
    await packages(runtime,action).catch((error)=>{
      throw new Error('该功能的 Python 依赖未能加载。'+errorDetail(error)+' 可使用完整工具包的 start.bat。');
    });
    runtime.globals.set('action_name',action);
    runtime.globals.set('payload_string',JSON.stringify(data??{}));
    const value=await runtime.runPythonAsync('from engine.browser import invoke\ninvoke(action_name, payload_string, announce)');
    postMessage({id,value:JSON.parse(value)});
  } catch (error) {
    postMessage({id,error:errorDetail(error)});
  } finally { current=null; }
}

let queue=Promise.resolve();
onmessage=({data})=>{
  if (data.type==='configure') packageText=data.sources;
  else queue=queue.then(()=>runJob(data));
};
