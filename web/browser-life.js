import { families } from './data.js';
import { bootstrapTest, observationRule, seededRandom } from './browser-fit-test.js';

const range = (end, count = 161, start = 0) =>
  Array.from({ length: count }, (_, i) => start + (end - start) * i / (count - 1));
const total = (values) => values.reduce((sum, value) => sum + value, 0);
const clampProbability = (value) => Math.min(1, Math.max(0, value));
const logComplement = (x) => x < -Math.LN2 ? Math.log1p(-Math.exp(x)) : Math.log(-Math.expm1(x));

export function number(value, label, minimum = -Infinity, maximum = Infinity) {
  const converted = value === '' || value == null ? NaN : Number(value);
  if (!Number.isFinite(converted) || converted < minimum || converted > maximum) {
    throw new Error('请检查' + label + '，输入值超出范围或为空。');
  }
  return converted;
}

const lanczos = [676.5203681218851, -1259.1392167224028, 771.3234287776531, -176.6150291621406,
  12.507343278686905, -.13857109526572012, 9.984369578019572e-6, 1.5056327351493116e-7];

export function logGamma(x) {
  if (x < .5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  const z = x - 1;
  const sum = lanczos.reduce((acc, coefficient, i) => acc + coefficient / (z + i + 1), .9999999999998099);
  return .5 * Math.log(2 * Math.PI) + (z + .5) * Math.log(z + 7.5) - (z + 7.5) + Math.log(sum);
}

// Regularized incomplete gamma in log space. The power series evaluates the
// lower tail and the continued fraction evaluates the upper tail.
export function gammaTails(a, x, logGa = logGamma(a)) {
  if (x <= 0) return [-Infinity, 0];
  if (!Number.isFinite(x)) return [0, -Infinity];
  const base = a * Math.log(x) - x - logGa;
  if (x < a + 1) {
    let term = 1 / a, sum = term;
    for (let i = 1; i <= 20000; i++) {
      term *= x / (a + i);
      sum += term;
      if (Math.abs(term) <= 1e-14 * sum) {
        const cdf = Math.min(0, base + Math.log(sum));
        return [cdf, logComplement(cdf)];
      }
    }
  } else {
    let numerator = 1e300, denominator = 1 / (x + 1 - a);
    let fraction = denominator;
    const nonzero = (value) => Math.abs(value) < 1e-300 ? 1e-300 : value;
    for (let i = 1; i <= 3000; i++) {
      const n = i * (a - i), b = x + 2 * i + 1 - a;
      denominator = 1 / nonzero(b + n * denominator);
      numerator = nonzero(b + n / numerator);
      const change = numerator * denominator;
      fraction *= change;
      if (Math.abs(change - 1) <= 1e-14) {
        const sf = Math.min(0, base + Math.log(fraction));
        return [logComplement(sf), sf];
      }
    }
  }
  throw new Error('伽马分布尾概率数值迭代未收敛。');
}

export function normalTails(z) {
  const tail = gammaTails(.5, z * z / 2, .5 * Math.log(Math.PI))[1] - Math.LN2;
  return z < 0 ? [tail, logComplement(tail)] : [logComplement(tail), tail];
}

function drawNormal(random) {
  return Math.sqrt(-2*Math.log(random()))*Math.cos(2*Math.PI*random());
}

export function normalQuantile(p) {
  let low=-12, high=12;
  for (let i=0;i<65;i++) {
    const x=(low+high)/2;
    if (Math.exp(normalTails(x)[0])<p) low=x;
    else high=x;
  }
  return (low+high)/2;
}

function drawGamma(shape,random) {
  if (shape<1) return drawGamma(shape+1,random)*random()**(1/shape);
  const d=shape-1/3, c=1/Math.sqrt(9*d);
  for (;;) {
    const z=drawNormal(random), u=1+c*z;
    if (u<=0) continue;
    const v=u**3, p=random();
    if (p<1-.0331*z**4 || Math.log(p)<.5*z*z+d*(1-v+Math.log(v))) return d*v;
  }
}

function model(family, params, physical = false, conditionPositive = false) {
  const scale = number(params.scale, '尺度参数', 1e-12);
  const shape = 'shape' in params ? number(params.shape, '形状参数', 1e-8) : 1;
  const loc = 'loc' in params ? number(params.loc, '位置参数') : 0;
  const support = family === 'normal' ? -Infinity : loc;
  const logGa = family === 'gamma' ? logGamma(shape) : 0;
  const tails = (x) => {
    if (family === 'normal') return normalTails((x - loc) / scale);
    if (x <= support) return [-Infinity, 0];
    const z = (x - loc) / scale;
    if (family === 'lognormal') return normalTails(Math.log(z) / shape);
    if (family === 'gamma') return gammaTails(shape, z, logGa);
    const exponent = family === 'exp' ? -z : -(z ** shape);
    return [logComplement(exponent), exponent];
  };
  const density = (x) => {
    const z = (x - loc) / scale;
    if (family === 'normal') return -.5 * z * z - Math.log(scale * Math.sqrt(2 * Math.PI));
    if (x < support || (z === 0 && family === 'lognormal')) return -Infinity;
    if (family === 'exp') return -z - Math.log(scale);
    if (family === 'lognormal') return -.5 * (Math.log(z) / shape) ** 2 - Math.log(x * shape * Math.sqrt(2 * Math.PI));
    if (z === 0) return shape === 1 ? -Math.log(scale) : shape < 1 ? Infinity : -Infinity;
    if (family === 'gamma') return (shape - 1) * Math.log(z) - z - logGa - Math.log(scale);
    return Math.log(shape / scale) + (shape - 1) * Math.log(z) - z ** shape;
  };
  const truncated = physical && support < 0;
  if (truncated && !conditionPositive) throw new Error('该分布含负寿命，请启用正寿命条件化或修改位置参数。');
  const logS0 = truncated ? tails(0)[1] : 0;
  const logsf = (x) => truncated && x <= 0 ? 0 : Math.min(0, tails(x)[1] - logS0);
  const logcdf = (x) => truncated ? logComplement(logsf(x)) : tails(x)[0];
  const sf = (x) => Math.exp(logsf(x));
  const cdf = (x) => Math.exp(logcdf(x));
  const quantile = (p) => {
    if (family === 'exp' || family.startsWith('weibull')) {
      return loc + scale * (-Math.log1p(-p) - logS0) ** (1 / shape);
    }
    let high = Math.max(1, scale, loc), low = Math.max(0, support);
    while (cdf(high) < p && high < 1e280) high *= 2;
    for (let i = 0; i < 100; i++) {
      const middle = low + (high - low) / 2;
      if (cdf(middle) < p) low = middle;
      else high = middle;
    }
    return (low + high) / 2;
  };
  const mean = () => {
    if (family === 'exp') return scale;
    if (family === 'gamma') return shape * scale;
    if (family === 'lognormal') return scale * Math.exp(shape * shape / 2);
    if (family === 'normal') return loc + scale * Math.exp(-.5 * (loc / scale) ** 2 - .5 * Math.log(2 * Math.PI) - logS0);
    if (!truncated) return loc + scale * Math.exp(logGamma(1 + 1 / shape));
    return integrateSurvival(sf, quantile(.5));
  };
  const draw = (random) => {
    if (truncated) return quantile(random());
    if (family==='normal') return loc+scale*drawNormal(random);
    if (family==='lognormal') return scale*Math.exp(shape*drawNormal(random));
    if (family==='gamma') return scale*drawGamma(shape,random);
    return quantile(random());
  };
  return { cdf, sf, logcdf, logsf, logpdf: (x) => truncated && x < 0 ? -Infinity : density(x) - logS0,
    quantile, mean, support, draw };
}

// Adaptive Simpson quadrature on a median-scaled transform of [0, infinity).
export function integrateSurvival(sf, median) {
  if (!(median > 0)) return null;
  const f = (x) => x === 1 ? 0 : sf(median * x / (1 - x)) / (1 - x) ** 2;
  function area(a, b, fa, fm, fb) { return (b - a) * (fa + 4 * fm + fb) / 6; }
  function integrate(a, b, fa, fm, fb, old, tolerance, depth) {
    const m = (a + b) / 2, fl = f((a + m) / 2), fr = f((m + b) / 2);
    const left = area(a, m, fa, fl, fm), right = area(m, b, fm, fr, fb);
    const delta = left + right - old;
    if (Math.abs(delta) <= 15 * tolerance || depth === 0) return left + right + delta / 15;
    return integrate(a, m, fa, fl, fm, left, tolerance / 2, depth - 1)
      + integrate(m, b, fm, fr, fb, right, tolerance / 2, depth - 1);
  }
  const intervals = [0, .5, .9, .99, .999, 1];
  return median * total(intervals.slice(1).map((b, i) => {
    const a = intervals[i], fa = f(a), fb = f(b), fm = f((a + b) / 2);
    return integrate(a, b, fa, fm, fb, area(a, b, fa, fm, fb), 2e-8, 22);
  }));
}

export function lifetimeModel(spec) {
  if (!Object.hasOwn(families, spec.family)) throw new Error('未知寿命分布。');
  const params = spec.params || {};
  for (const [key] of families[spec.family][1]) number(params[key], '分布参数');
  return model(spec.family, Object.fromEntries(families[spec.family][1].map(([key])=>[key,params[key]])),
    true, spec.conditionPositive);
}

export function chart(title, x, series, extra = {}) {
  return { title, x, series, xlabel: '时间', ...extra };
}

export function indicators(data) {
  const rv = lifetimeModel(data.spec);
  const t = number(data.time, '任务时间', 0);
  const horizon = number(data.horizon, '曲线终点', Math.max(t, 1e-10));
  const x = range(horizon), mu = number(data.repairRate ?? 0, '修复率', 0);
  const isExp = data.spec.family === 'exp';
  const rate = isExp ? 1 / Number(data.spec.params.scale) : 0;
  const steady = isExp ? mu / (rate + mu) : null;
  const availability = (time) => steady + (1 - steady) * Math.exp(-(rate + mu) * time);
  const hazard = (time) => Math.exp(rv.logpdf(time) - rv.logsf(time));
  const scalar = (v) => Number.isNaN(v) ? null : v === Infinity ? '∞' : v;
  const graph = (v) => Number.isFinite(v) ? v : null;
  const early = x.map((time) => (7 / horizon) * Math.exp(-12 * time / horizon));
  const wear = x.map((time) => (5.5 / horizon) * (time / horizon) ** 5);
  const mean = rv.mean();
  return {
    metrics: { 'R(t)':rv.sf(t), 'F(t)':rv.cdf(t), 'f(t)':scalar(Math.exp(rv.logpdf(t))), 'λ(t)':scalar(hazard(t)),
      MTTF:mean, 'MTBF（运行时间口径）':isExp && mu > 0 ? mean : null,
      '中位寿命':rv.quantile(.5), '特征寿命（63.2% 分位）':rv.quantile(-Math.expm1(-1)),
      '稳态可用度':steady, 'A(t)':isExp ? availability(t) : null },
    charts: [chart('可靠度与可用度', x, { '可靠度 R(t)':x.map(rv.sf), '不可靠度 F(t)':x.map(rv.cdf),
      ...(isExp ? {'可用度 A(t)': x.map(availability)} : {}) }),
    chart('概率密度与失效率', x, { '概率密度 f(t)':x.map((time)=>graph(Math.exp(rv.logpdf(time)))),
      '失效率 λ(t)':x.map((time)=>graph(hazard(time))) }),
    chart('浴盆曲线 · 三阶段示意', x, { '总失效率':x.map((_, i)=>early[i]+1/horizon+wear[i]),
      '早期失效':early, '偶然失效':x.map(()=>1/horizon), '耗损失效':wear },
    { bands:[[0,horizon/3,'早期失效'],[horizon/3,2*horizon/3,'偶然失效'],[2*horizon/3,horizon,'耗损失效']] })],
    notes: ['指标在浏览器本地计算。浴盆曲线为三阶段示意。', isExp
      ? '可用度采用初始正常的指数失效／指数维修模型。' : '当前分布给出不可修产品的寿命指标。'],
  };
}

export function samples(rows) {
  if (!rows?.length || rows.length > 1000) throw new Error('离线拟合接受 1–1000 条样本。较大的数据可使用本机版或开启联网计算。');
  return rows.map((row, i) => {
    const kind = row.kind;
    const left = kind === 'left' ? 0 : number(row.lo, '第 ' + (i + 1) + ' 条记录时间', 0);
    if (kind === 'exact') return [left, left];
    if (kind === 'right') return [left, Infinity];
    if (kind !== 'left' && kind !== 'interval') throw new Error('第 ' + (i + 1) + ' 条记录的删失类型无效。');
    const right = number(row.hi, '第 ' + (i + 1) + ' 条记录上界', 0);
    if (right <= left) throw new Error('第 ' + (i + 1) + ' 条记录的上界须大于下界。');
    return [left, right];
  });
}

export function empirical(rows) {
  const ordered = [...rows].sort((a, b) => a[0] - b[0]);
  if (rows.every(([l, r]) => l === r)) {
    return ordered.map(([time], i) => [time, (i + .7) / (rows.length + .4)]);
  }
  if (rows.every(([l, r]) => l === r || r === Infinity)) {
    const data = [];
    let risk = rows.length, alive = 1, i = 0;
    while (i < ordered.length) {
      const time = ordered[i][0];
      let observed = 0, failed = 0;
      while (i < ordered.length && ordered[i][0] === time) {
        observed++;
        if (ordered[i++][1] === time) failed++;
      }
      alive *= 1 - failed / risk;
      data.push([time, 1 - alive]);
      risk -= observed;
    }
    return data;
  }
  const points = [...new Set(rows.map(([, hi]) => hi).filter(Number.isFinite))].sort((a,b)=>a-b);
  points.push(Infinity);
  const memberships = rows.map(([l,r]) => points.flatMap((time,i)=>
    (l===r ? time===l : l<time && time<=r) ? [i] : []));
  if (total(memberships.map((set) => set.length)) > 150000) {
    throw new Error('区间删失数据过大，请使用本机版。');
  }
  let mass = points.map(()=>1/points.length);
  for (let step=0; step<5000; step++) {
    const next = points.map(()=>0);
    for (const set of memberships) {
      const denominator = total(set.map((i)=>mass[i]));
      for (const i of set) next[i]+=mass[i]/(denominator * rows.length);
    }
    const error = Math.max(...next.map((v,i)=>Math.abs(v-mass[i])));
    mass=next;
    if (error<=1e-9) {
      let cumulative=0;
      return points.flatMap((p,i)=>{
        cumulative+=mass[i];
        return Number.isFinite(p) && mass[i]>1e-8 ? [[p,cumulative]] : [];
      });
    }
  }
  throw new Error('区间删失经验分布迭代未收敛，请检查试验区间。');
}

function likelihood(rv, rows) {
  let result = 0;
  for (const [left, right] of rows) {
    if (left === right) result += rv.logpdf(left);
    else if (right === Infinity) result += rv.logsf(left);
    else {
      const upper = rv.logcdf(right);
      const [large, small] = upper < -Math.LN2 ? [upper, rv.logcdf(left)] : [rv.logsf(left), rv.logsf(right)];
      result += large <= small ? -Infinity : large + logComplement(small - large);
    }
  }
  return result;
}

function minimize(score, initial, bounds) {
  const evaluated = (x) => {
    const point = x.map((v,i)=>Math.min(bounds[i][1],Math.max(bounds[i][0],v)));
    return { point, value:score(point) };
  };
  const simplex = [evaluated(initial), ...initial.map((v,j)=> {
    const point=[...initial], [lo,hi]=bounds[j], delta=Math.min(.2,(hi-lo)/7);
    point[j] += v+delta <= hi ? delta : -delta;
    return evaluated(point);
  })];
  for (let i=0; i<550; i++) {
    simplex.sort((a,b)=>a.value-b.value);
    const first=simplex[0], last=simplex.at(-1);
    if (Math.abs(last.value-first.value)<1e-10
      && simplex.every(({point})=>point.every((v,k)=>Math.abs(v-first.point[k])<1e-6))) return first;
    const center = initial.map((_,k)=>total(simplex.slice(0,-1).map(({point})=>point[k]))/initial.length);
    const direction = center.map((v,k)=>v-last.point[k]);
    const reflected = evaluated(center.map((v,k)=>v+direction[k]));
    if (reflected.value < first.value) {
      const expanded = evaluated(center.map((v,k)=>v+2*direction[k]));
      simplex[simplex.length-1]=expanded.value<reflected.value?expanded:reflected;
    } else if (reflected.value < simplex.at(-2).value) simplex[simplex.length-1]=reflected;
    else {
      const anchor=reflected.value<last.value?reflected:last;
      const contracted=evaluated(center.map((v,k)=>(v+anchor.point[k])/2));
      if (contracted.value<anchor.value) simplex[simplex.length-1]=contracted;
      else for (let j=1;j<simplex.length;j++) {
        simplex[j]=evaluated(simplex[j].point.map((v,k)=>(v+first.point[k])/2));
      }
    }
  }
  return null;
}

function estimate(family, rows, points, method, locMin) {
  const keys = families[family][1].map(([key])=>key);
  const ends = rows.map(([,hi])=>hi).filter(Number.isFinite).sort((a,b)=>a-b);
  if (ends.length < keys.length) throw new Error('有效失效观测数不足。');
  const exact = rows.filter(([lo,hi])=>lo===hi);
  if (['weibull','gamma','lognormal'].includes(family) && exact.some(([lo])=>lo<=0)) {
    throw new Error('该分布要求精确失效时间为正值。');
  }
  if (family !== 'exp' && exact.length===rows.length && ends[0]===ends.at(-1)) {
    throw new Error('相同失效时间无法辨识此分布参数。');
  }
  if (family==='exp' && method==='mle' && rows.every(([lo,hi])=>lo===hi || hi===Infinity)) {
    return {scale:number(total(rows.map(([lo])=>lo))/exact.length,'总试验时长与失效数',1e-12)};
  }
  const ref=Math.max(1e-8,ends.at(-1),...rows.map(([lo])=>lo));
  const sorted=ends.map((v)=>v/ref);
  const typical=sorted[Math.floor(sorted.length/2)];
  const median=Math.max(typical,.05);
  const admissible=points.filter(([,p])=>p>1e-9 && p<1-1e-9);
  if (method==='ls' && new Set(admissible.map(([t])=>t)).size<keys.length) {
    throw new Error('最小二乘所需的不同概率绘图点不足。');
  }
  const kind3=family==='weibull3';
  const locLower=kind3 ? number(locMin??0,'三参数位置下限')/ref : -20;
  const first=sorted[0];
  const locUpper=kind3 ? first-Math.max(1e-8,1e-7*first) : 20;
  if (locLower>=locUpper) throw new Error('位置下限须小于第一个失效观测上界。');
  const allBounds={scale:[-23,12],shape:[kind3 && method==='mle'?0:-7,7],loc:[locLower,locUpper]};
  const bounds=keys.map((key)=>allBounds[key]);
  const unpack=(theta)=>Object.fromEntries(keys.map((k,i)=>[k,k==='loc'?theta[i]:Math.exp(theta[i])]));
  const normalized=rows.map(([lo,hi])=>[lo/ref,hi/ref]);
  const loss=(theta)=>{
    try {
      const rv=model(family,unpack(theta));
      const ans=method==='mle' ? -likelihood(rv,normalized)
        : total(admissible.map(([x,p])=>(rv.cdf(x/ref)-p)**2));
      return Number.isFinite(ans) ? ans : 1e100;
    } catch { return 1e100; }
  };
  const mean=total(sorted)/sorted.length;
  const sd=Math.sqrt(total(sorted.map((x)=>(x-mean)**2))/sorted.length);
  const initial=[.01,.35,.8].map((portion,i)=>{
    const params={shape:Math.log([1.25,2.5,4][i]),
      scale:Math.log(family==='normal'?Math.max(sd,.03):median),
      loc:kind3 ? locLower+(locUpper-locLower)*portion : typical};
    if (family==='gamma') params.scale-=params.shape;
    if (family==='lognormal') params.shape=Math.log([.3,.7,1.3][i]);
    return keys.map((key)=>params[key]);
  });
  const best=initial.map((start)=>minimize(loss,start,bounds)).filter((v)=>v && v.value<1e90)
    .sort((a,b)=>a.value-b.value)[0];
  if (!best) throw new Error('参数估计未收敛。');
  const p=unpack(best.point);
  p.scale*=ref;
  if ('loc' in p) p.loc*=ref;
  return p;
}

export async function fit(data, report, isCancelled) {
  const rows=samples(data.rows);
  const selected=[...new Set(data.families||[])];
  if (!selected.length || selected.some((key)=>!Object.hasOwn(families,key))) throw new Error('请至少选择一个候选分布。');
  if (!['mle','ls'].includes(data.method)) throw new Error('未知估计方法。');
  if (!rows.some(([,hi])=>Number.isFinite(hi))) throw new Error('至少需要一条精确失效、区间删失或左删失观测。');
  const rounds=number(data.bootstrap??0,'Bootstrap 次数',0,1000);
  if (!Number.isInteger(rounds) || (rounds>0 && rounds<25)) throw new Error('Bootstrap 次数须为 0 或 25–1000 的整数。');
  const seed=number(data.seed??42,'随机种子',0,2**32-1);
  if (!Number.isInteger(seed)) throw new Error('随机种子须为整数。');
  const alpha=number(data.alpha??.05,'显著性水平',.001,.25);
  const rule=rounds?observationRule(data,rows,number):{kind:'unknown'};
  const random=seededRandom(seed);
  const points=empirical(rows);
  const x=range(1.2*Math.max(1e-10,...rows.map(([l,h])=>h===Infinity?l:h)),200);
  const fits=[], curves={}, rejected=[];
  for (const [i,family] of selected.entries()) {
    await new Promise((resolve)=>setTimeout(resolve,0));
    if (isCancelled()) return null;
    const name=families[family][0];
    report(i/selected.length,'正在拟合'+name);
    try {
      const params=estimate(family,rows,points,data.method,data.locationMin);
      const rv=model(family,params), logLik=likelihood(rv,rows), k=Object.keys(params).length;
      if (!Number.isFinite(logLik)) throw new Error('该候选的观测似然为零。');
      const aic=2*k-2*logLik;
      const rmse=Math.sqrt(total(points.map(([t,p])=>(rv.cdf(t)-p)**2))/points.length);
      const test=await bootstrapTest({rv, rows, rule, rounds, random,params:k,cancelled:isCancelled,
        refit:(replicate)=>model(family,estimate(family,replicate,
          data.method==='ls'?empirical(replicate):[],data.method,data.locationMin)),
        report:(f)=>report((i+f)/selected.length,'Bootstrap 检验 · '+name+' · '+Math.round(f*rounds)+'／'+rounds)});
      if (!test) return null;
      curves[name]=x.map(rv.cdf);
      const note=family==='weibull3' && data.method==='mle' ? '三参数威布尔 MLE 约束 β≥1。' : '';
      fits.push({family,name,params,logLik,rmse,aic:data.method==='mle'?aic:null,
        aicc:data.method==='mle' && rows.length>k+1?aic+2*k*(k+1)/(rows.length-k-1):null,notes:note,
        ...test});
    } catch (error) { rejected.push(name+'：'+error.message); }
  }
  if (!fits.length) throw new Error(rejected.join(' '));
  const key=data.method==='ls'?'rmse':fits.every((row)=>row.aicc!==null)?'aicc':'aic';
  fits.sort((a,b)=>a[key]-b[key]);
  const charts=[chart('拟合累积分布 F(t)',x,curves,{points:{'经验分布':points},probability:true})];
  const wb=fits.find((f)=>f.family==='weibull')||fits.find((f)=>f.family==='weibull3');
  if (wb) {
    const {loc=0,shape,scale}=wb.params;
    const paper=points.filter(([t,p])=>t>loc && p>0 && p<1)
      .map(([t,p])=>[Math.log(t-loc),Math.log(-Math.log1p(-p))]);
    if (paper.length) {
      const xs=range(paper.at(-1)[0],100,paper[0][0]);
      charts.push(chart('威布尔概率纸',xs,{'拟合直线':xs.map((v)=>shape*(v-Math.log(scale)))},
        {xlabel:'ln(t − γ)',ylabel:'ln[−ln(1−F)]',points:{'观测点':paper},weibullPaper:true}));
    }
  }
  return {metrics:{'样本量':rows.length,'精确失效':rows.filter(([l,h])=>l===h).length,
    '右删失':rows.filter(([,h])=>h===Infinity).length,'区间删失':rows.filter(([l,h])=>h!==Infinity && l!==h).length},
  fits,recommended:fits.find((item)=>[item.ksP,item.chiP].every((p)=>p===null || p>=alpha))?.family??null,
  charts,criterion:key.toUpperCase(),
  notes:['浏览器离线计算，按 '+key.toUpperCase()+' 比较候选分布；仅在已计算的检验 p 值均不低于 α='+alpha+' 时推荐。',...rejected]};
}
