import { courseExercises } from './browser-course.js';
import { fit, indicators } from './browser-life.js';
import { canUseLocalRbd, rbd, simulation } from './browser-rbd.js';
import { faultTree } from './browser-fault-tree.js';
import { markov } from './browser-markov.js';
import { allocate, fmea, predict } from './browser-design.js';
import { exportDataset, importDataset, previewDataset } from './browser-files.js';
import { wordReport } from './browser-report.js';

const jobs = new Map();
let worker;
let sequence = 0;
const requests = new Map();
const ENGINE_TIMEOUT = 45000;
const ENGINE_ERROR = '高级计算引擎未能加载。请检查网络、使用支持脚本的 Chrome／Edge，或用完整工具包的 start.bat 运行。';
const localRoutes={metrics:indicators,fta:faultTree,markov,fmea,allocation:allocate,prediction:predict,
  dataset:exportDataset,import:importDataset,preview:previewDataset,report:wordReport};

function closeWorker(active, error) {
  active?.terminate();
  worker = null;
  for (const req of requests.values()) {
    clearTimeout(req.timer);
    req.reject(error);
  }
  requests.clear();
}

async function createWorker() {
  const payload = globalThis.RELIABILITY_BROWSER_PAYLOAD
    || await fetch(new URL('./browser-payload.json', import.meta.url), { signal:AbortSignal.timeout(15000) }).then((response) => {
      if (!response.ok) throw new Error('无法加载网页版计算引擎。');
      return response.json();
    });
  const url = URL.createObjectURL(new Blob([payload.worker], {type:'text/javascript'}));
  const instance = new Worker(url);
  instance.onmessage = (event) => {
    const packet = event.data;
    const req = requests.get(packet.id);
    if (!req) return;
    if (packet.progress) {
      req.restartClock();
      return req.report?.(...packet.progress);
    }
    clearTimeout(req.timer);
    requests.delete(packet.id);
    if (packet.error) req.reject(new Error(packet.error));
    else req.resolve(packet.value);
  };
  instance.onerror = () => closeWorker(instance,new Error(ENGINE_ERROR));
  instance.postMessage({ type:'configure', sources:payload.sources });
  setTimeout(() => URL.revokeObjectURL(url),10000);
  return instance;
}

async function request(action,data,report) {
  if (!worker && navigator.onLine === false) {
    throw new Error(action==='fit'
      ? '超过 1000 条样本的浏览器拟合需要加载高级计算引擎。请联网后重试，或用完整工具包的 start.bat。'
      : ENGINE_ERROR);
  }
  if (!worker) {
    worker = createWorker().catch(() => { worker=null; throw new Error(ENGINE_ERROR); });
  }
  const active = await worker;
  const id = ++sequence;
  return new Promise((resolve,reject) => {
    const req={resolve,reject,report,timer:null,restartClock() {
      clearTimeout(this.timer);
      this.timer=setTimeout(()=>closeWorker(active,new Error(ENGINE_ERROR)),ENGINE_TIMEOUT);
    }};
    req.restartClock();
    requests.set(id,req);
    active.postMessage({id,action,data});
  });
}

export async function browserApi(action,data,binary=false) {
  if(action==='course'&&Object.hasOwn(courseExercises,data.exercise)) return courseExercises[data.exercise](data);
  if(Object.hasOwn(localRoutes,action)) return localRoutes[action](data);
  if(action==='rbd'&&canUseLocalRbd(data.root)) return rbd(data);
  const [section,id,operation] = action.split('/');
  if (section==='jobs') {
    const job = jobs.get(id);
    if (!job) throw new Error('找不到该任务。');
    if (operation==='cancel') {
      job.state='cancelled';
      job.message='已取消。';
      if (!job.local && worker) {
        const instance = await worker.catch(()=>null);
        closeWorker(instance,new Error('任务已取消。'));
      }
    }
    return {...job};
  }
  if (['fit','simulation'].includes(section)) {
    const id = 'web-' + (++sequence);
    const local = section==='simulation' || (data.rows?.length??0)<=1000;
    const job = {id,local,state:'running',progress:0,message:local?'正在启动离线计算…':'正在加载高级计算引擎…'};
    jobs.set(id,job);
    const report=(progress,message)=>Object.assign(job,{progress,message});
    const calculation=local
      ? (section==='simulation'?simulation:fit)(data,report,()=>job.state==='cancelled') : request(action,data,report);
    calculation
      .then((result)=>{ if (job.state!=='cancelled') Object.assign(job,{state:'done',progress:1,result}); })
      .catch((error)=>{ if (job.state!=='cancelled') Object.assign(job,{state:'error',error:error.message,message:error.message}); });
    return {...job};
  }
  const value=await request(action,data);
  return binary ? new Blob([Uint8Array.from(atob(value.base64), v=>v.charCodeAt(0))],{type:value.mime}) : value;
}
