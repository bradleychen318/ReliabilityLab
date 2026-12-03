import { number } from './browser-life.js';

export function integer(raw,label,lo,hi) {
  const v=number(raw,label,lo,hi);
  if (!Number.isInteger(v)) throw new Error(label+'须为整数。');
  return v;
}
const sum=(xs)=>xs.reduce((a,b)=>a+b,0);
const prod=(xs)=>xs.reduce((a,b)=>a*b,1);

export function fmea(data) {
  const high=integer(data.high??150,'高风险阈值',1,1000), middle=integer(data.medium??80,'中风险阈值',1,high);
  if (!data.rows?.length) throw new Error('请先添加至少一条失效模式。');
  const result=data.rows.map((r,i)=>{
    if (!String(r.mode??'').trim()) throw new Error('第 '+(i+1)+' 行未填写失效模式。');
    const [s,o,d]=['s','o','d'].map((k)=>integer(r[k],'第 '+(i+1)+' 行 '+k.toUpperCase(),1,10));
    const rpn=s*o*d;
    return {...r,s,o,d,rpn,risk:rpn>=high?'高':rpn>=middle?'中':'低'};
  }).sort((a,b)=>b.rpn-a.rpn || b.s-a.s);
  return {metrics:{'失效模式':result.length,'最高 RPN':result[0].rpn,'高风险项':result.filter((r)=>r.risk==='高').length},
    fmea:result,charts:[],notes:['高风险 RPN ≥ '+high+'，中风险 RPN ≥ '+middle+'。同 RPN 按严重度降序。']};
}

export function allocate(data) {
  const method=data.method, time=number(data.time,'任务时间',1e-10), target=number(data.target,'系统可靠度目标',1e-15,1);
  if (!['equal','agree','score'].includes(method)) throw new Error('未知分配方法。');
  if (!data.rows?.length) throw new Error('请添加子系统。');
  let base=0;
  const scores=data.rows.map((r)=>{
    if (method==='agree') {
      const n=integer(r.parts,'元件数',1,1000000);
      base+=n;
      return n/number(r.importance,'重要度',1e-10,1);
    }
    return method==='score'?prod(['complexity','technology','environment','duty'].map((k)=>number(r[k],'评分',1,10))):1;
  });
  const denom=sum(scores), rate=-Math.log(target)/time;
  const result=data.rows.map((r,i)=>{
    const weight=scores[i]/denom;
    return {name:r.name||'子系统 '+(i+1),score:scores[i],weight,rate:rate*weight,reliability:Math.exp(-time*rate*weight)};
  });
  return {metrics:{'系统可靠度目标':target,'系统分配失效率':rate,'分配校核可靠度':prod(result.map((x)=>x.reliability)),
    '重要度调整系数':method==='agree'?base/denom:null},allocation:result,charts:[],
  notes:['独立串联系统，恒定失效率，相同任务时长。']};
}

export function predict(data) {
  const time=number(data.time,'任务时间',0), method=data.method, stress=data.stressModel??'manual';
  if (!['count','stress'].includes(method) || !['manual','acceleration'].includes(stress)) throw new Error('未知预计方法。');
  if (!data.rows?.length) throw new Error('请添加元件类别。');
  const items=data.rows.map((r)=>{
    const count=integer(r.count,'数量',1,1000000), base=number(r.base,'基准失效率',0,1e12);
    let factor=number(r.quality,'质量修正因子',1e-10,1e6);
    if (method==='stress') {
      factor*=number(r.environment,'环境修正因子',1e-10,1e6);
      if (stress==='manual') factor*=number(r.temperature,'温度因子',1e-10,1e6)*number(r.stress,'应力因子',1e-10,1e6);
      else {
        const ref=number(r.tempRef,'基准温度',-273.14)+273.15, op=number(r.tempOp,'工作温度',-273.14)+273.15;
        const logTemp=number(r.activation,'活化能',0,10)/8.617333262145e-5*(1/ref-1/op);
        const logStress=number(r.stressExponent,'应力指数',0,50)*Math.log(number(r.stressRatio,'应力比',1e-8,1000));
        if (Math.max(Math.abs(logTemp),Math.abs(logStress))>100) throw new Error('应力加速系数超出可计算范围。');
        factor*=Math.exp(logTemp+logStress);
      }
    }
    return {name:r.name??'',count,base,factor,rate:count*base*factor,source:r.source??''};
  });
  const total=sum(items.map((r)=>r.rate));
  return {metrics:{'总预计失效率（每百万小时）':total,'预计任务可靠度':Math.exp(-total*time/1e6),
    '预计 MTTF（小时）':total?1e6/total:null},prediction:items,charts:[],
  notes:['独立串联系统，恒定失效率。基准失效率按每百万小时输入。']};
}
