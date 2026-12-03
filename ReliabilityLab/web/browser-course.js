import { offlineCourse, result, chart, number, names, rows, ibeta, cdf } from './offline-course.js';
import { lifetimeModel, integrateSurvival, logGamma, normalTails, normalQuantile,
  gammaTails, samples, empirical } from './browser-life.js';
import { faultTree } from './browser-fault-tree.js';

const {exp, log, sqrt, expm1, log1p} = Math;
const sum = (items) => items.reduce((a,b)=>a+b,0);
const product = (items) => items.reduce((a,b)=>a*b,1);
const normal = (x) => exp(normalTails(x)[0]);
const integer = (x,label,min,max) => number(x,label,min,max,true);
const linspace = (end,n) => Array.from({length:n},(_,i)=>end*i/(n-1));
function bisect(low,high,above) {
  for (let i=0;i<105;i++) {
    const middle=low+(high-low)/2;
    if (above(middle)) high=middle;
    else low=middle;
  }
  return (low+high)/2;
}
const betaQuantile = (p,a,b) => bisect(0,1,x=>ibeta(x,a,b)>=p);
function gammaQuantile(p,a) {
  let high=Math.max(1,a);
  while (gammaTails(a,high)[0]<log(p)) high*=2;
  return bisect(0,high,x=>gammaTails(a,x)[0]>=log(p));
}

function probability(d) {
  const n=integer(d.n,'试验次数',1,1e6), k=integer(d.k,'事件数',0,1e6);
  const p=number(d.p,'单次事件概率',0,1),mean=number(d.poisson,'泊松均值',0,1e6);
  const prior=number(d.prior,'先验概率',0,1), a=number(d.positive,'P(B|A)',0,1),b=number(d.negative,'P(B|非 A)',0,1);
  const evidence=prior*a+(1-prior)*b;
  let mass=0;
  if (p===0 || p===1) mass=Number(k===n*p);
  else if (k<=n) mass=exp(logGamma(n+1)-logGamma(k+1)-logGamma(n-k+1)+k*log(p)+(n-k)*log1p(-p));
  return result({'二项 P(X=k)':mass,'二项 P(X≤k)':cdf(k,n,p),
    '泊松 P(X=k)':mean===0?Number(k===0):exp(-mean+k*log(mean)-logGamma(k+1)),
    '泊松 P(X≤k)':exp(gammaTails(k+1,mean)[1]),'P(B)':evidence,'贝叶斯 P(A|B)':evidence?prior*a/evidence:null,
    '二项正态近似（连续性修正）':Math.min(n*p,n*(1-p))>=5?normal((k+.5-n*p)/sqrt(n*p*(1-p))):null},
  ['二项正态近似仅在 np 与 n(1−p) 均达到 5 时显示。']);
}

function moments(family,k,scale,loc) {
  if (family==='exp') return [scale**2,2,6];
  if (family==='gamma') return [k*scale**2,2/sqrt(k),6/k];
  if (family==='lognormal') {
    const a=exp(k*k),b=expm1(k*k);
    return [b*a*scale**2,(a+2)*sqrt(b),a**4+2*a**3+3*a*a-6];
  }
  let raw;
  if (family==='normal' && -loc/scale<4) {
    const a=-loc/scale;
    raw=[1,exp(-a*a/2-log(2*Math.PI)/2-normalTails(a)[1])];
    for(let i=2;i<=4;i++) raw.push(a**(i-1)*raw[1]+(i-1)*raw[i-2]);
  } else if (family==='normal' || loc<0) {
    return null;
  } else raw=Array.from({length:5},(_,i)=>exp(logGamma(1+i/k)));
  const [,a,b,c,d]=raw,v=b-a*a;
  return [scale**2*v,(c-3*a*b+2*a**3)/v**1.5,(d-4*a*c+6*a*a*b-3*a**4)/v**2-3];
}

function lifetime(d) {
  const age=number(d.age,'当前年龄',0), mission=number(d.time,'追加任务时间',0);
  const percent=number(d.percent,'Bx 失效百分位',.001,99.999), low=number(d.lower,'失效率下限',0);
  const upper=number(d.upper,'失效率上限',low);
  const loc=['normal','weibull3'].includes(d.family)?number(d.loc,'位置',-Infinity):0;
  const scale=number(d.scale,'尺度',1e-12);
  const shape=['exp','normal'].includes(d.family)?1:number(d.shape,'形状',1e-8);
  const model=lifetimeModel({family:d.family,params:{loc,scale,shape},conditionPositive:true});
  const logR=model.logsf(age);
  if(logR<log(1e-280)) throw new Error('当前年龄的生存概率太小，无法可靠计算条件指标。');
  const remaining=t=>exp(model.logsf(age+t)-logR);
  const span=Math.max(model.quantile(.99),age+mission,.001);
  let upperAge=span;
  while (remaining(upperAge)>.5) upperAge*=2;
  const median=bisect(0,upperAge,t=>remaining(t)<=.5);
  const mean=model.mean();
  let stats=moments(d.family,shape,scale,loc);
  if (!stats) {
    // Integrate centered powers against the conditioned density on nonnegative time.
    const m=model.quantile(.5);
    const center=(power)=>integrateSurvival(t=>(t-mean)**power*exp(model.logpdf(t)),m);
    const variance=center(2);
    stats=[variance,center(3)/variance**1.5,center(4)/variance**2-3];
  }
  const [variance,skew,excess]=stats;
  const x=linspace(span,150);
  return result({['B'+percent+' 寿命']:model.quantile(percent/100),'均值':mean,'方差':variance,'偏度':skew,
    '超额峰度':excess,'条件可靠度':remaining(mission),'平均剩余寿命':integrateSurvival(remaining,median),
    '失效率界给出的可靠度下界':exp(-upper*mission),'失效率界给出的可靠度上界':exp(-low*mission)},
  ['条件可靠度为 R(a+t)/R(a)。平均剩余寿命也用于评估老炼筛选后的存活件。'],
  [chart('当前年龄起的条件可靠度',x,{'R(a+t)/R(a)':x.map(remaining)})]);
}

function empiricalSummary(d) {
  const confidence=number(d.confidence,'置信度',.5,.99999), a=(1-confidence)/2;
  const n=integer(d.tested,'试验样本数',1,1e7), f=integer(d.failed,'失效数',0,n), good=n-f;
  const main={'定时可靠度点估计':good/n,'Clopper–Pearson 下限':good?betaQuantile(a,good,f+1):0,
    'Clopper–Pearson 上限':f?betaQuantile(1-a,good+1,f):1};
  if (String(d.bins??'').trim()) {
    const bins=rows(d.bins,3).map(([lo,hi,n])=>[number(lo,'下界',0),number(hi,'上界',0),integer(n,'频数',0,1e7)]);
    if (bins.some(([l,r],i)=>r<=l||(i>0&&l!==bins[i-1][1]))) throw new Error('分组区间须严格递增且连续。');
    const total=sum(bins.map(b=>b[2]));
    if (!total) throw new Error('分组频数总和必须为正。');
    let risk=total;
    const table=bins.map(([l,r,k])=>{
      const entry=[l,r,k,risk/total,(risk-k)/total,k/(total*(r-l)),risk?k/(risk*(r-l)):null];
      risk-=k;
      return entry;
    });
    return result({...main,'分组记录总数':total},['组内按分段常数密度，组风险率为单位时间失效比例。'],
      [chart('分组经验可靠度',[bins[0][0],...bins.map(b=>b[1])],{'经验可靠度':[1,...table.map(r=>r[4])]})],
      ['组下界','组上界','失效件数','起点 R','终点 R','经验密度','组风险率'],table);
  }
  const sample=samples(d.rows), exact=sample.every(([l,r])=>l===r);
  let t,survival,lines,description;
  if (exact || sample.every(([l,r])=>l===r || r===Infinity)) {
    const events=new Map();
    for (const [l,r] of sample) {
      const {count=0,failed=0}=events.get(l)||{};
      events.set(l,{count:count+1,failed:failed+Number(l===r)});
    }
    t=[...events.keys()].sort((a,b)=>a-b); survival=[];
    const low=[], high=[], eps=sqrt(log(2/(1-confidence))/(2*sample.length)),z=normalQuantile(1-a);
    let risk=sample.length, alive=1, greenwood=0;
    for (const time of t) {
      const {count,failed}=events.get(time);
      alive*=1-failed/risk;
      survival.push(alive);
      if (exact) {low.push(Math.max(0,alive-eps)); high.push(Math.min(1,alive+eps));}
      else if (alive===0 || alive===1) {low.push(alive); high.push(alive);}
      else {
        greenwood+=failed/(risk*(risk-failed));
        const term=log(-log(alive)), width=z*sqrt(greenwood)/-log(alive);
        low.push(exp(-exp(term+width)));high.push(exp(-exp(term-width)));
      }
      risk-=count;
    }
    lines=exact?{'经验可靠度':survival,'DKW 下带':low,'DKW 上带':high}
      : {'KM 可靠度':survival,'逐点下限':low,'逐点上限':high};
    description=exact?'完整样本显示经验生存率及 DKW 同时置信带。':'右删失样本显示 Kaplan–Meier 与 Greenwood log-log 逐点区间。';
  } else {
    const pairs=empirical(sample);
    t=pairs.map(([time])=>time); survival=pairs.map(([,cdf])=>1-cdf);
    lines={'Turnbull 可靠度':survival};
    description='区间与零起点左删失使用 Turnbull 非参数极大似然估计。';
  }
  return result({...main,'寿命样本量':sample.length},[description],[chart('经验可靠度',t,lines)],
    ['时点','经验可靠度'],t.slice(0,300).map((v,i)=>[v,survival[i]]));
}

function inference(d) {
  const sample=samples(d.rows), failure=sample.filter(([l,r])=>l===r).length;
  const a=(1-number(d.confidence,'置信度',.5,.99999))/2;
  const complete=failure===sample.length, exposure=sum(sample.map(([v])=>v));
  let mean=null,shape=null,scale=null;
  if (complete) {
    mean=exposure/sample.length;
    const variance=sum(sample.map(([v])=>(v-mean)**2))/sample.length;
    if (mean>0 && variance>0) {
      const cv=variance/mean**2;
      const excess=k=>expm1(logGamma(1+2/k)-2*logGamma(1+1/k))-cv;
      if (excess(.2)>0 && excess(100)<0) {
        shape=bisect(.2,100,k=>excess(k)<=0);
        scale=mean/exp(logGamma(1+1/shape));
      }
    }
  }
  const main={'指数矩估计 MTTF':mean,'威布尔矩估计 β':shape,'威布尔矩估计 η':scale};
  if (!sample.every(([l,r])=>l===r||r===Infinity))
    return result(main,['指数共轭模型和卡方区间使用完整或右删失数据。区间删失可在分布拟合页走完整似然。']);
  if (exposure<=0) throw new Error('总暴露时间须大于零。');
  const censored=sample.filter(([,r])=>r===Infinity).map(([l])=>l);
  const last=Math.max(...sample.filter(([l,r])=>l===r).map(([v])=>v));
  if (d.scheme==='complete'&&!complete) throw new Error('请选择与数据一致的截尾方案。');
  if (d.scheme==='II'&&(!failure||censored.some(v=>v!==last))) throw new Error('定数截尾须在末次失效时结束。');
  if (d.scheme==='I'&&censored.some(v=>v!==censored[0]||last>v)) throw new Error('定时截尾须采用同一截止时刻。');
  const postShape=number(d.priorShape,'Gamma 先验形状',.00001)+failure;
  const rate=number(d.priorRate,'Gamma 先验率',.00001)+exposure;
  const lowerShape=failure+Number(d.scheme==='I');
  const selected=empirical(sample).filter(([,p])=>p>0&&p<1);
  const x=selected.map(([t])=>t);
  return result({...main,'总试验时间':exposure,'失效数':failure,'指数 MLE MTTF':failure?exposure/failure:null,
    'MTTF 置信下限':lowerShape?exposure/gammaQuantile(1-a,lowerShape):null,
    'MTTF 置信上限':failure?exposure/gammaQuantile(a,failure):null,'后验均值 λ':postShape/rate,
    '后验 λ 下界':gammaQuantile(a,postShape)/rate,'后验 λ 上界':gammaQuantile(1-a,postShape)/rate},
  ['Gamma 先验采用形状–率参数。MTTF 区间使用所选截尾方案的课件卡方口径。'],
  selected.length?[chart('指数概率图',x,{'经验点 −ln(1−F)':selected.map(([,p])=>-log1p(-p)),
    'MLE 参考线':x.map(t=>t*failure/exposure)})]:[]);
}

function network(d) {
  const edges=rows(d.edges,3,16).map(([a,b,r])=>[a,b,number(r,'组件可靠度',0,1)]);
  const start=String(d.start).trim(), finish=String(d.finish).trim();
  if (!start||!finish||start===finish||edges.some(([a,b])=>a===b)) throw new Error('起点与终点须不同，组件两端也须不同。');
  const paths=new Set();
  function visit(node,seen,mask) {
    if (node===finish) {
      paths.add(mask);
      if(paths.size>256) throw new Error('简单路径超过 256 条，请缩小网络。');
      return;
    }
    edges.forEach(([a,b],i)=>{
      const next=node===a?b:node===b?a:null;
      if (next!==null&&!seen.has(next)) visit(next,new Set([...seen,next]),mask|(1<<i));
    });
  }
  visit(start,new Set([start]),0);
  if (!paths.size) throw new Error('所有组件正常时网络仍不连通。');
  const bits=(m)=>edges.flatMap((_,i)=>(m&(1<<i))?[i]:[]);
  const order=(a,b)=>bits(a).length-bits(b).length||a-b;
  let cuts=[0];
  for (const path of [...paths].sort(order)) {
    const next=new Set(cuts.flatMap(c=>c&path?[c]:bits(path).map(i=>c|(1<<i))));
    cuts=[];
    for (const c of [...next].sort(order)) if (!cuts.some(x=>(c&x)===x)) cuts.push(c);
  }
  const pivot=integer(d.pivot,'枢轴组件',1,edges.length)-1;
  const pathList=[...paths];
  const probability=(mask,failed)=>product(bits(mask).map(i=>failed?1-edges[i][2]:edges[i][2]));
  let up=0,down=0;
  for (let s=0;s<1<<edges.length;s++) {
    if (!pathList.some(p=>(s&p)===p)) continue;
    let mass=1;
    for (let i=0;i<edges.length;i++) if (i!==pivot) mass*=s&(1<<i)?edges[i][2]:1-edges[i][2];
    if (s&(1<<pivot)) up+=mass;
    else down+=mass;
  }
  const pathRows=pathList.sort(order).map(m=>['最小路集',bits(m).map(i=>'E'+(i+1)).join('、'),probability(m,false)]);
  const cutRows=cuts.map(m=>['最小割集',bits(m).map(i=>'E'+(i+1)).join('、'),probability(m,true)]);
  const structure=pathList.slice(0,20).map(m=>'('+bits(m).map(i=>'X'+(i+1)).join(' ∧ ')+')').join(' ∨ ');
  const rp=edges[pivot][2];
  return result({'系统精确可靠度':rp*up+(1-rp)*down,'课件下界':product(cutRows.map(r=>1-r[2])),
    '课件上界':1-product(pathRows.map(r=>1-r[2])),'枢轴正常条件可靠度':up,'枢轴失效条件可靠度':down},
  ['各边独立、无向，按输入顺序编号。','成功结构函数 φ = '+structure+(pathList.length>20?' ∨ …':'')],
  [],['集合','组件','集合概率'],[...pathRows,...cutRows]);
}

function designMethods(d) {
  const baseline=names(d.rates).map(v=>number(v,'现有失效率',1e-12));
  if (!baseline.length) throw new Error('请输入现有失效率。');
  const goal=number(d.target,'系统目标可靠度',1e-8,.99999999),time=number(d.time,'任务时间',1e-9);
  const cap=-log(goal)/time,arinc=baseline.map(v=>cap*v/sum(baseline));
  const stress=number(d.stress,'实际应力',0), strength=number(d.strength,'强度均值',-Infinity);
  const sd=Math.hypot(number(d.stressSD,'应力标准差',0),number(d.strengthSD,'强度标准差',0));
  const budget=integer(d.budget,'预算',1,2000);
  const parts=rows(d.parts,3,40).map(([r,c,n])=>[number(r,'单件可靠度',1e-6,1),integer(c,'单件成本',1,budget),
    integer(n,'单组冗余上限',1,100)]);
  let states=new Map([[0,{score:0,qty:[]}]]);
  for (const [r,c,max] of parts) {
    const next=new Map(), gains=Array.from({length:max},(_,i)=>log(-expm1((i+1)*log1p(-r))));
    for (const [used,{score,qty}] of states) for (let n=1;n<=max&&used+n*c<=budget;n++) {
      const spend=used+n*c, value=score+gains[n-1];
      if (!next.has(spend)||value>next.get(spend).score) next.set(spend,{score:value,qty:[...qty,n]});
    }
    states=next;
  }
  if (!states.size) throw new Error('预算不足，无法保证每个子系统至少一件。');
  const [cost,best]=[...states].reduce((a,b)=>b[1].score>a[1].score||(b[1].score===a[1].score&&b[0]<a[0])?b:a);
  const critical=number(d.modeProb,'故障模式比例',0,1)*number(d.effectProb,'影响概率',0,1)*baseline[0]*time;
  return result({'目标失效率':cap,'ARINC分配总失效率':sum(arinc),'应力–强度可靠度 P(强度>应力)':sd?normal((strength-stress)/sd):Number(strength>stress),
    '冗余优化可靠度':exp(best.score),'冗余采购成本':cost,'冗余件数（各子系统）':best.qty.join('、'),
    'FMECA模式危害度':critical,'降额系数':stress/number(d.stressRated,'额定应力',1e-12)},
  ['应力与强度为独立正态变量。冗余优化按组内并联、组间串联，整数预算内求最大可靠度。'],
  [],['子系统','现有 λ','ARINC 目标 λ','目标可靠度'],baseline.map((r,i)=>[i+1,r,arinc[i],exp(-arinc[i]*time)]));
}

function costAllocation(d) {
  const parts=rows(d.costParts,3,200).map(([r,b,c])=>[number(r,'基准可靠度',1e-8,1),
    number(b,'可靠度上限',1e-8,1),number(c,'二次成本系数',1e-8,1e10)]);
  const target=number(d.target,'系统可靠度目标',1e-8,1);
  const baseline=product(parts.map(([r])=>r)), upper=product(parts.map(([,u])=>u));
  if(parts.some(([r,b])=>r>b)||upper<target-1e-12) throw new Error('请检查组件可靠度上限及系统目标可行性。');
  const allocation=nu=>parts.map(([r,b,c])=>Math.min(b,(r+sqrt(r*r+2*nu/c))/2));
  const limit=Math.max(...parts.map(([r,b,c])=>2*c*b*(b-r)));
  const solution=baseline>=target?parts.map(([r])=>r):upper<=target+1e-13?parts.map(([,b])=>b)
    :allocation(bisect(0,limit,nu=>sum(allocation(nu).map(v=>log(v)))>=log(target)));
  const table=parts.map(([r,b,c],i)=>[i+1,r,b,solution[i],c*(solution[i]-r)**2]);
  return result({'基准可靠度':baseline,'分配后的系统可靠度':product(solution),'总改进成本':sum(table.map(r=>r[4]))},
    ['独立串联系统。对数可靠度约束与组件上限纳入二次成本模型的 KKT 求解。'],
    [],['组件','基准','上限','分配可靠度','改进成本'],table);
}

// Integrate over the cause-specific cumulative hazard to remove the time-zero singularity.
function competing(d) {
  const t=number(d.time,'任务时间',0);
  const modes=rows(d.modes,3,30).map(([name,k,s])=>[name,number(k,'形状 β',.01,100),number(s,'尺度 η',1e-10)]);
  const cumulative=x=>sum(modes.map(([,k,s])=>(x/s)**k));
  const x=linspace(Math.max(t*1.5,Math.min(...modes.map(([, ,s])=>s))),120);
  const reliability=exp(-cumulative(t));
  const table=modes.map(([name,k,s])=>{
    if(!t) return [name,k<1?'∞':k===1?1/s:0,0];
    const cap=Math.min(45,(t/s)**k);
    const probability=cap*integrateSurvival(y=>exp(-cumulative(s*(cap*Math.min(1,y))**(1/k)))
      *Number(y<1),.5);
    const hazard=k/s*(t/s)**(k-1);
    return [name,Number.isFinite(hazard)?hazard:'∞',probability];
  });
  return result({'任务可靠度':reliability,'总故障概率':-expm1(-cumulative(t))},
    ['模式相互独立。模式累积发生概率是系统生存率与该模式风险率乘积在任务期内的积分。'],
    [chart('多失效模式系统可靠度',x,{'系统可靠度':x.map(v=>exp(-cumulative(v)))})],
    ['失效模式','该时点失效率','任务内模式发生概率'],table);
}

function successTree(d) {
  const top=faultTree({root:d.tree});
  const events=new Set();
  function expression(node) {
    if (node.kind==='event') { const event=String(node.event).trim(); events.add(event);return '正常('+event+')'; }
    const children=node.children.map(expression);
    if(node.kind==='and'||node.kind==='or') return '('+children.join(node.kind==='and'?' ∨ ':' ∧ ')+')';
    if(node.kind==='vote') return '至少'+(children.length-Number(node.k)+1)+'项正常('+children.join('，')+')';
    return (children.length%2===0?'偶数':'奇数')+'项正常('+children.join('，')+')';
  }
  const formula=expression(d.tree);
  return result({'成功概率':1-top.metrics['顶事件精确概率'],'基本事件个数':events.size},
    ['重复基本事件沿用同一 ID。','成功结构函数 φ = '+formula]);
}

function lifeCycle(d) {
  const discount=number(d.discount,'年度折现率',-.99,10);
  const up=number(d.meanUp,'平均工作时长',0),down=number(d.meanDown,'平均停机时长',0);
  if(!up&&!down) throw new Error('平均周期时长须大于零。');
  const table=rows(d.costs,3).map(([y,c,r])=>{
    const year=integer(y,'年份',0,100),cost=number(c,'成本',0),refund=number(r,'可回收收入',0);
    return [year,cost,refund,(cost-refund)/(1+discount)**year];
  }).sort((a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2]);
  return result({'生命周期成本现值':sum(table.map(r=>r[3])),'使用可用度':up/(up+down)},
    ['现金流以年末折现，零年支出不折现。平均停机包括维修与保障停机。'],
    [],['年份','成本','可回收收入','净成本现值'],table);
}

export const courseExercises={...offlineCourse,probability,lifetime,empirical_summary:empiricalSummary,inference,
  network,design_methods:designMethods,cost_allocation:costAllocation,competing,fta_success:successTree,life_cycle:lifeCycle};
