import { number, chart } from './browser-life.js';

const sum=(values)=>values.reduce((a,b)=>a+b,0);
const indices=(n)=>Array.from({length:n},(_,i)=>i);
const clamp=(x)=>Math.min(1,Math.max(0,x));

function multiply(a,b) {
  return a.map((row)=>b[0].map((_,j)=>sum(row.map((v,k)=>v*b[k][j]))));
}

export function transition(q,time) {
  const n=q.length, step=indices(n), id=step.map((i)=>step.map((j)=>Number(i===j)));
  const rate=Math.max(...q.map((row,i)=>-row[i]));
  const scale=rate*time;
  if (scale===0) return id;
  if (!Number.isFinite(scale)) throw new Error('任务时间和转移率的乘积超出数值范围。');
  // Uniformization at a small time step, then repeated squaring. Each square
  // remains stochastic, which controls rounding drift over long time horizons.
  const squares=Math.max(0,Math.ceil(Math.log2(scale)));
  const lambda=scale*2**(-squares);
  const jump=q.map((row,i)=>row.map((v,j)=>id[i][j]+v/rate));
  let power=id, weight=Math.exp(-lambda), p=id.map((row)=>row.map((v)=>v*weight));
  for (let k=1;k<=25;k++) {
    power=multiply(power,jump);
    weight*=lambda/k;
    p.forEach((row,i)=>row.forEach((_,j)=>{row[j]+=weight*power[i][j];}));
    if (weight<1e-16) break;
  }
  const normalize=(m)=>m.map((r)=>{
    const s=sum(r);
    return r.map((v)=>clamp(v/s));
  });
  for (let i=0;i<squares;i++) p=normalize(multiply(p,p));
  return normalize(p);
}

function linearSolve(a,b) {
  const n=a.length;
  const rows=a.map((r,i)=>[...r,b[i]]);
  for (let i=0;i<n;i++) {
    let selected=i;
    for (let j=i+1;j<n;j++) if (Math.abs(rows[j][i])>Math.abs(rows[selected][i])) selected=j;
    [rows[i],rows[selected]]=[rows[selected],rows[i]];
    const pivot=rows[i][i];
    if (!Number.isFinite(pivot) || Math.abs(pivot)<1e-300) throw new Error('生成矩阵病态，请检查转移率。');
    for (let j=i+1;j<n;j++) {
      const factor=rows[j][i]/pivot;
      for (let k=i;k<=n;k++) rows[j][k]-=factor*rows[i][k];
    }
  }
  const result=Array(n).fill(0);
  for (let i=n-1;i>=0;i--) result[i]=(rows[i][n]-sum(result.slice(i+1).map((v,j)=>v*rows[i][i+1+j])))/rows[i][i];
  return result;
}

function limiting(q,initial) {
  const nodes=indices(q.length), reach=q.map((row,i)=>row.map((v,j)=>v>0 || i===j));
  for (const k of nodes) for (const i of nodes) if (reach[i][k]) for (const j of nodes) reach[i][j] ||= reach[k][j];
  const seen=new Set(), groups=[];
  for (const i of nodes) {
    if (seen.has(i)) continue;
    const group=nodes.filter((j)=>reach[i][j] && reach[j][i]);
    group.forEach((j)=>seen.add(j));
    if (nodes.every((j)=>!reach[i][j] || reach[j][i])) groups.push(group);
  }
  const closed=new Set(groups.flat()), transient=nodes.filter((v)=>!closed.has(v)), final=nodes.map(()=>0);
  const leaving=transient.map((i)=>transient.map((j)=>-q[i][j]));
  for (const group of groups) {
    let weight=sum(group.map((j)=>initial[j]));
    if (transient.length) {
      const rhs=transient.map((i)=>sum(group.map((j)=>q[i][j])));
      const hit=linearSolve(leaving,rhs);
      weight+=sum(transient.map((i,j)=>initial[i]*clamp(hit[j])));
    }
    const equations=group.map((i)=>group.map((j)=>q[j][i]));
    equations[equations.length-1]=group.map(()=>1);
    const proportions=linearSolve(equations,group.map((_,i)=>Number(i===group.length-1)));
    group.forEach((j,i)=>{final[j]=clamp(weight*proportions[i]);});
  }
  return {final,classes:groups.length};
}

export function markov(data) {
  const states=data.states??[], n=states.length, names=states.map((s)=>String(s.name??'').trim());
  if (n<1 || n>24 || names.some((name)=>!name) || new Set(names).size!==n) throw new Error('请输入 1–24 个互不重复且非空的状态名称。');
  if (data.matrix?.length!==n || data.matrix.some((row)=>row.length!==n)) throw new Error('转移率矩阵须与状态数量匹配。');
  const q=data.matrix.map((row,i)=>{
    const rates=row.map((p,j)=>number(p,'转移率',i===j?-1e10:0,1e10));
    const d=rates[i];
    rates[i]=0; rates[i]=-sum(rates);
    if (data.explicitDiagonal && Math.abs(d-rates[i])>1e-13+1e-9*Math.abs(rates[i])) throw new Error('生成矩阵各行之和须为零。');
    return rates;
  });
  const initial=states.map((s)=>number(s.initial,'初始状态概率',0,1));
  if (Math.abs(sum(initial)-1)>1e-10) throw new Error('初始状态概率之和须为 1。');
  const time=number(data.time,'任务时间',0), horizon=number(data.horizon,'曲线终点',Math.max(time,1e-8));
  const rate=Math.max(...q.map((row,i)=>-row[i]));
  if (rate*horizon>1e12) throw new Error('转移率与时间尺度差距过大，请缩短曲线终点。');
  const work=states.map((s)=>Boolean(s.up));
  const absorb=q.map((row,i)=>work[i]?row:row.map(()=>0));
  const normalized=(m)=>rate?m.map((row)=>row.map((v)=>v/rate)):m;
  const stable=limiting(normalized(q),initial), forever=limiting(normalized(absorb),initial).final;
  const totalUp=(row)=>clamp(sum(row.filter((_,i)=>work[i])));
  const propagate=(m,t)=>multiply([initial],transition(m,t))[0];
  const t=[...new Set([...Array.from({length:121},(_,i)=>i*horizon/120),time])].sort((a,b)=>a-b);
  const values=t.map((x)=>propagate(q,x)), avail=values.map(totalUp);
  const reliability=t.map((x)=>totalUp(propagate(absorb,x)));
  const i=t.indexOf(time);
  return {metrics:{'任务时间':time,'瞬时可用度':avail[i],'稳态可用度':totalUp(stable.final),
    '首次失效可靠度':reliability[i],'长期可靠度极限':totalUp(forever),'闭常返类数':stable.classes},
  matrix:q,stateResults:states.map((s,j)=>({name:s.name,transient:values[i][j],steady:stable.final[j]})),
  charts:[chart('系统可用度与可靠度',t,{'可用度 A(t)':avail,'可靠度 R(t)':reliability},{probability:true}),
    chart('状态概率随时间变化',t,Object.fromEntries(states.map((s,j)=>[s.name,values.map((r)=>r[j])])),{probability:true})],
  notes:['工作状态概率之和为可用度。将失效状态设为吸收态后计算首次失效可靠度。',
    '稳态按初始分布与各闭常返类到达概率加权。']};
}
