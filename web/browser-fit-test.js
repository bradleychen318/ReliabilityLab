// Parametric bootstrap. Regenerate the actual observation design before every refit.
const near = (a,b) => Math.abs(a-b) <= 1e-8 + 1e-5*Math.abs(b);
const sum = (xs) => xs.reduce((acc,x)=>acc+x,0);

export function observationRule(data, rows, number) {
  if (rows.every(([lo,hi])=>lo===hi)) return {kind:'complete'};
  const stops=rows.filter(([,hi])=>hi===Infinity).map(([lo])=>lo);
  let kind=data.testDesign??'auto';
  if (kind==='auto' && stops.length && stops.every((v)=>v===stops[0])
    && rows.every(([lo,hi])=>lo===hi || hi===Infinity)) kind='fixed';
  if (kind==='fixed') {
    const rawEnd=data.testDesign==='auto'?stops[0]:data.testEnd || stops[0];
    const stop=number(rawEnd,'试验截止时间',1e-12);
    if (rows.some(([lo,hi])=>hi===Infinity?!near(lo,stop):lo!==hi || lo>stop)) {
      throw new Error('记录与统一截止时间不一致。');
    }
    return {kind,stop};
  }
  if (kind==='inspection') {
    const times=(data.inspection??[]).map((x)=>number(x,'巡检时点',1e-12));
    if (times.length<2 || times.some((v,i)=>i>0 && times[i-1]>=v)) {
      throw new Error('请输入至少两个严格递增的巡检时点。');
    }
    const starts=[0,...times.slice(0,-1)];
    if (rows.some(([lo,hi])=>hi===Infinity?!near(lo,times.at(-1)):
      !times.some((t,i)=>near(hi,t) && near(lo,starts[i])))) {
      throw new Error('记录须与相邻的巡检时点对应。');
    }
    return {kind,times,starts};
  }
  return {kind:'unknown'};
}

export function seededRandom(seed) {
  let state=seed>>>0;
  return () => {
    state=(state+0x6D2B79F5)>>>0;
    let x=Math.imul(state^(state>>>15),state|1);
    x^=x+Math.imul(x^(x>>>7),x|61);
    return (((x^(x>>>14))>>>0)+.5)/4294967296;
  };
}

function binCounts(z, cells, edge) {
  const counts=Array(cells).fill(0);
  if (edge <= 0) return counts;
  for (const p of z) {
    if (p<=edge) counts[Math.min(cells-1,Math.floor(p/edge*cells))]++;
  }
  return counts;
}

function chiStatistic(observed, expected, params) {
  const merged=[];
  let obs=0, exp=0;
  for (const [i,value] of expected.entries()) {
    exp+=value; obs+=observed[i];
    if (exp>=5) {
      merged.push([obs,exp]);
      obs=0; exp=0;
    }
  }
  if (merged.length) {
    merged.at(-1)[0]+=obs;
    merged.at(-1)[1]+=exp;
  }
  return merged.length>params+1 ? sum(merged.map(([actual,mean])=>(actual-mean)**2/mean)) : null;
}

function testStats(rv, rows, rule, params) {
  const n=rows.length, cells=Math.min(10,Math.floor(n/5));
  const canChi=cells>=params+2;
  if (rule.kind==='inspection') {
    const observed=rule.times.map((t)=>rows.reduce((acc,[,hi])=>acc+Number(near(hi,t)),0));
    observed.push(rows.filter(([,hi])=>hi===Infinity).length);
    const cumulative=rule.times.map(rv.cdf);
    let count=0;
    const ks=Math.max(...cumulative.map((v,i)=>Math.abs((count+=observed[i])/n-v)));
    const expected=[...cumulative,1].map((v,i)=>n*(v-(cumulative[i-1]??0)));
    return [ks,canChi?chiStatistic(observed,expected,params):null];
  }
  const z=rows.filter(([lo,hi])=>lo===hi).map(([t])=>rv.cdf(t)).sort((a,b)=>a-b);
  const fixed=rule.kind==='fixed', edge=fixed?rv.cdf(rule.stop):1;
  const ks=z.reduce((distance,p,i)=>Math.max(distance,Math.abs(p-i/n),Math.abs((i+1)/n-p)),Math.abs(z.length/n-edge));
  if (!canChi) return [ks,null];
  const bins=fixed?cells-1:cells;
  const observed=binCounts(z,bins,edge), expected=Array(bins).fill(n*edge/bins);
  if (fixed) {
    observed.push(n-z.length);
    expected.push(n*(1-edge));
  }
  return [ks,chiStatistic(observed,expected,params)];
}

function observe(value, rule) {
  if (rule.kind==='complete') return [value,value];
  if (rule.kind==='fixed') return value<=rule.stop?[value,value]:[rule.stop,Infinity];
  const i=rule.times.findIndex((time)=>value<=time);
  return i<0?[rule.times.at(-1),Infinity]:[rule.starts[i],rule.times[i]];
}

export async function bootstrapTest({rv, rows, rule, rounds, random, params, refit, report, cancelled}) {
  const noTest=(testNote)=>({ks:null,ksP:null,chi:null,chiP:null,boot:0,testNote});
  if (!rounds) return noTest('未请求 Bootstrap。');
  if (rule.kind==='unknown') return noTest('缺少可复现的删失观察规则，无法校准 p 值。');
  if (rule.kind==='inspection' && rv.cdf(0)>1e-7) return noTest('当前模型有负寿命概率，无法按零时开始的巡检规则校准。');
  const [ks,chi]=testStats(rv,rows,rule,params);
  const simulatedKs=[],simulatedChi=[];
  let batchTime=performance.now();
  for (let i=0; i<rounds; i++) {
    if (performance.now()-batchTime>35 || i===0) {
      report(i/rounds);
      await new Promise((resolve)=>setTimeout(resolve,0));
      if (cancelled()) return null;
      batchTime=performance.now();
    }
    try {
      const replicate=rows.map(()=>observe(rv.draw(random),rule));
      const [a,b]=testStats(refit(replicate),replicate,rule,params);
      if (Number.isFinite(a)) simulatedKs.push(a);
      if (Number.isFinite(b)) simulatedChi.push(b);
    } catch {
      // Degenerate resamples can have insufficient observable failures.
    }
  }
  report(1);
  const p=(observed,simulated)=>observed===null || simulated.length<Math.max(20,.8*rounds)?null:
    (1+simulated.filter((v)=>v>=observed-1e-12).length)/(simulated.length+1);
  return {ks,ksP:p(ks,simulatedKs),chi,chiP:p(chi,simulatedChi),boot:simulatedKs.length,
    testNote:'按原观察规则重抽样和重拟合。有效重拟合 '+simulatedKs.length+'／'+rounds+
      ' 次。卡方仅在期望频数与自由度充分时给出；有效重拟合不足时省略 p 值。'};
}
