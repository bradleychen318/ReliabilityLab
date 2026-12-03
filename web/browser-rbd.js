import { chart, integrateSurvival, lifetimeModel, normalQuantile, number } from './browser-life.js';
import { seededRandom } from './browser-fit-test.js';
import { transition } from './browser-markov.js';

export function canUseLocalRbd(node) {
  if (!node) return true;
  if (node.kind === 'cold') return Array.isArray(node.children)&&node.children.length<=25
    &&node.children.every(v=>v.kind==='component'&&v.source!=='point'&&v.spec?.family==='exp');
  return !Array.isArray(node.children) || node.children.every(canUseLocalRbd);
}

function vote(probabilities, k) {
  const distribution = Array(k).fill(0);
  distribution[0] = 1;
  let success = 0;
  for (const p of probabilities) {
    success += distribution[k - 1] * p;
    for (let i = k-1; i>0; i--) distribution[i] = (1-p)*distribution[i]+p*distribution[i-1];
    distribution[0] *= 1-p;
  }
  return Math.min(1,Math.max(0,success));
}

export function rbd(data) {
  const identifiers = new Set();
  let fixed = false;
  const standbyMeans=new Map();
  function compile(node, depth) {
    if (!node || depth > 12 || identifiers.size >= 100) throw new Error('检查框图结构和节点数量。');
    if (identifiers.has(node.id)) throw new Error('框图的组件与组 ID 须唯一。');
    identifiers.add(node.id);
    if (node.kind === 'component') {
      if (node.source !== 'point') return lifetimeModel(node.spec).sf;
      fixed = true;
      const p = number(node.reliability,'单时点可靠度',0,1);
      return () => p;
    }
    if (!node.children?.length) throw new Error('每个框图组至少需要一个子节点。');
    const children = node.children.map((child)=>compile(child,depth+1));
    if (node.kind==='cold') {
      const c=number(node.coverage??1,'切换成功率',0,1);
      const scales=node.children.map(v=>number(v.spec.params.scale,'尺度参数',1e-12));
      standbyMeans.set(node.id,scales.reduce((v,m,i)=>v+c**i*m,0));
      const n=scales.length;
      const q=Array.from({length:n+1},(_,i)=>Array.from({length:n+1},(_,j)=>{
        if(i===n) return 0;
        if(i===j) return -1/scales[i];
        if(j===n) return (i===n-1?1:1-c)/scales[i];
        return j===i+1?c/scales[i]:0;
      }));
      return (t)=>transition(q,t)[0].slice(0,n).reduce((p,v)=>p+v,0);
    }
    if (node.kind==='series') return (t)=>children.reduce((p,sf)=>p*sf(t),1);
    if (node.kind==='parallel' || node.kind==='hot') return (t)=>vote(children.map((sf)=>sf(t)),1);
    if (node.kind!=='vote') throw new Error('该框图结构需使用高级计算。');
    const k=number(node.k,'表决阈值',1,children.length);
    if (!Number.isInteger(k)) throw new Error('表决阈值须为整数。');
    return (t)=>vote(children.map((sf)=>sf(t)),k);
  }
  const time=number(data.time,'任务时间',0), horizon=number(data.horizon,'曲线终点',Math.max(time,1e-8));
  const sf=compile(data.root,0);
  const p=sf(time);
  let mean=null;
  const charts=[];
  if (!fixed) {
    let high=horizon, low=0;
    for (let i=0; i<100 && sf(high)>.5; i++) high*=10;
    for (let i=0;i<90;i++) {
      const mid=(low+high)/2;
      if (sf(mid)>.5) low=mid;
      else high=mid;
    }
    mean=standbyMeans.get(data.root.id)??integrateSurvival(sf,(low+high)/2);
    const x=Array.from({length:161},(_,i)=>horizon*i/160);
    charts.push(chart('系统可靠度',x,{'系统 R(t)':x.map(sf)},{probability:true}));
  }
  return {
    metrics:{'任务时间':time,'系统可靠度':p,'系统不可靠度':1-p,'系统 MTTF':mean},
    charts,notes:['浏览器离线计算。组件相互独立；热储备从初始时刻同时运行。',
      fixed?'单时点可靠度只支持当前任务时点。':'系统 MTTF 由可靠度曲线积分得到。'],
  };
}

export async function simulation(data,report,cancelled) {
  const count=number(data.count,'仿真次数',100,1000000), seed=number(data.seed??42,'随机种子',0,2**32-1);
  if (!Number.isInteger(count) || !Number.isInteger(seed)) throw new Error('仿真次数与种子须为整数。');
  const confidence=number(data.confidence??.95,'置信水平',.5,.999);
  const time=number(data.time,'任务时间',0), horizon=number(data.horizon,'曲线终点',Math.max(time,1e-8));
  const rng=seededRandom(seed), identifiers=new Set();
  function sampler(node,depth) {
    if (!node?.id || depth>12 || identifiers.size>=100 || identifiers.has(node.id)) throw new Error('请检查框图节点 ID 和层数。');
    identifiers.add(node.id);
    if (node.kind==='component') {
      if (node.source==='point') throw new Error('仿真需要每个组件的寿命分布。');
      const rv=lifetimeModel(node.spec);
      return ()=>rv.draw(rng);
    }
    if (!node.children?.length) throw new Error('每个框图组至少需要一个组件。');
    const children=node.children.map((v)=>sampler(v,depth+1));
    if (node.kind==='series') return ()=>Math.min(...children.map((s)=>s()));
    if (node.kind==='parallel' || node.kind==='hot') return ()=>Math.max(...children.map((s)=>s()));
    if (node.kind==='vote') {
      const k=number(node.k,'表决阈值',1,children.length);
      if (!Number.isInteger(k)) throw new Error('表决阈值须为整数。');
      return ()=>children.map((s)=>s()).sort((a,b)=>b-a)[k-1];
    }
    if (node.kind==='cold' && node.children.every((v)=>v.kind==='component')) {
      const coverage=number(node.coverage??1,'切换成功率',0,1);
      return ()=>{
        let total=children[0]();
        for (let i=1;i<children.length && rng()<coverage;i++) total+=children[i]();
        return total;
      };
    }
    throw new Error('无效的系统结构。');
  }
  const draw=sampler(data.root,0), lives=new Float64Array(count);
  let mean=0, m2=0, frame=performance.now();
  for (let j=0;j<count;j++) {
    if ((j&255)===0 && (j===0 || performance.now()-frame>35)) {
      report(j/count,'抽样并推演系统寿命');
      await new Promise((resolve)=>setTimeout(resolve,0));
      if (cancelled()) return null;
      frame=performance.now();
    }
    const value=draw();
    if (!Number.isFinite(value)) throw new Error('抽取的寿命超出计算范围，请检查分布参数。');
    lives[j]=value;
    const delta=value-mean;
    mean+=delta/(j+1);
    m2+=delta*(value-mean);
  }
  lives.sort();
  const x=[...new Set([...Array.from({length:161},(_,i)=>i*horizon/160),time])].sort((a,b)=>a-b);
  let j=0;
  const p=x.map((t)=>{
    while (j<count && lives[j]<=t) j++;
    return (count-j)/count;
  });
  const z=normalQuantile((1+confidence)/2), offset=z*z/count, divisor=1+offset;
  const ci=p.map((v)=>{
    const center=(v+offset/2)/divisor, margin=z*Math.sqrt((v*(1-v)+offset/4)/count)/divisor;
    return [Math.max(0,center-margin),Math.min(1,center+margin)];
  });
  const at=x.indexOf(time), low=lives[0], width=(lives[count-1]-low || 1)/25, bins=Array(25).fill(0);
  for (const value of lives) bins[Math.min(24,Math.floor((value-low)/width))]++;
  report(1,'仿真完成');
  return {metrics:{'仿真次数':count,'随机种子':seed,'任务时间':time,'任务可靠度':p[at],
    '置信区间下界':ci[at][0],'置信区间上界':ci[at][1],'系统平均寿命':mean,
    '寿命标准差':Math.sqrt(m2/(count-1)),'寿命中位数':(lives[(count-1)>>1]+lives[count>>1])/2},
  charts:[chart('蒙特卡洛可靠度与置信区间',x,{'经验可靠度':p,'区间下界':ci.map((v)=>v[0]),'区间上界':ci.map((v)=>v[1])},{probability:true}),
    chart('系统寿命频数',bins.map((_,i)=>low+(i+.5)*width),{'样本频数':bins},{bars:true})],
  notes:['Wilson 逐时点置信区间反映抽样误差。离线版使用独立的可设种子伪随机序列。']};
}
