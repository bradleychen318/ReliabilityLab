const result = (metrics, notes=[], charts=[], headers=[], rows=[]) =>
  ({metrics,notes,charts,courseTable:{headers,rows}});
const chart = (title,x,series,xlabel='时间') => ({title,x,series,xlabel});

function number(raw,label,min,max=Infinity,whole=false) {
  const v=raw==null||raw===''?NaN:Number(raw);
  if (!Number.isFinite(v)||v<min||v>max||(whole&&!Number.isInteger(v))) throw new Error(label+'超出允许范围。');
  return v;
}

const names = (t) => String(t).trim().split(/[\s,，]+/).filter(Boolean);
function rows(t,len,limit=1000) {
  const values=String(t).split(/[\n；;]+/).filter(x=>x.trim()).map(names);
  if (!values.length||values.length>limit||values.some(x=>x.length!==len)) throw new Error('检查每行的列数和总行数。');
  return values;
}

const gammacoef=[676.5203681218851,-1259.1392167224028,771.3234287776531,-176.6150291621406,
  12.507343278686905,-.13857109526572012,9.984369578019572e-6,1.5056327351493116e-7];

function logGamma(y) {
  const z=y-1;
  const sum=gammacoef.reduce((a,b,i)=>a+b/(z+i+1),.9999999999998099);
  const t=z+7.5;
  return .5*Math.log(2*Math.PI)+(z+.5)*Math.log(t)-t+Math.log(sum);
}

// Modified Lentz continued fraction for the regularized incomplete beta.
function fraction(a,b,x) {
  const inv = v=>1/(Math.abs(v)>1e-300?v:1e-300);
  let c=1,d=inv(1-(a+b)*x/(a+1)),h=d;
  for (let m=1;m<=1000;m++){
    let v=m*(b-m)*x/((a+2*m-1)*(a+2*m));
    d=inv(1+v*d); c=1+v/c;
    if(Math.abs(c)<1e-300)c=1e-300;
    h*=d*c;
    v=-(a+m)*(a+b+m)*x/((a+2*m)*(a+2*m+1));
    d=inv(1+v*d);c=1+v/c;
    if(Math.abs(c)<1e-300)c=1e-300;
    const change=d*c;
    h*=change;
    if(Math.abs(change-1)<3e-13)return h;
  }
  throw new Error('概率迭代未收敛。');
}

function ibeta(x,a,b) {
  if (x<=0||x>=1) return Math.min(1,Math.max(0,x));
  const coefficient=Math.exp(logGamma(a+b)-logGamma(a)-logGamma(b)+a*Math.log(x)+b*Math.log1p(-x));
  const probability=x<(a+1)/(a+b+2)?coefficient*fraction(a,b,x)/a:1-coefficient*fraction(b,a,1-x)/b;
  return Math.max(0,Math.min(1,probability));
}

const cdf=(r,n,p)=>r<0?0:r>=n?1:ibeta(1-p,n-r,r+1);
const sf=(r,n,p)=>r<0?1:r>=n?0:ibeta(p,r+1,n-r);
function smallest(low,high,yes) {
  while(low<high){const mid=Math.floor((low+high)/2);if(yes(mid))high=mid;else low=mid+1;}
  return low;
}

function testPlan(d) {
  const n=number(d.tested,'样本数',1,100000,true),r=number(d.failed,'计划失效数',1,n,true);
  const m=number(d.mean,'假设 MTTF',1e-9), t=number(d.time,'定时试验期限',0);
  const target=number(d.confidence,'保证概率',.01,.99999), p=-Math.expm1(-t/m);
  let time=0,count=null,ttt=null;
  for(let i=0;i<r;i++)time+=m/(n-i);
  if(String(d.observed??'').trim()){
    const obs=rows(d.observed,2,20000).map(([x,y])=>[number(x,'观察时间',0),number(y,'失效标记',0,1,true)]);
    count=obs.reduce((a,x)=>a+x[1],0); ttt=obs.reduce((a,x)=>a+x[0],0);
  }
  const minN=sf(r-1,1000000,p)>=target?smallest(r,1000000,(size)=>sf(r-1,size,p)>=target):null;
  return result({'定数截尾预计历时':time,'定时试验预期失效数':n*p,'定时达到目标失效数的概率':sf(r-1,n,p),
    '达到规定概率所需最少样本数':minN,'观察总试验时间 TTT':ttt,'观察失效数':count,'指数 MTTF 估计':count?ttt/count:null},
  ['独立同分布指数寿命，样品失效后不更换。']);
}

function acceptance(d) {
  const good=number(d.good,'合格可靠度',1e-8,.99999999),bad=number(d.bad,'拒收可靠度',1e-8,.99999999);
  const a=number(d.alpha,'生产方风险',1e-6,.499999),b=number(d.beta,'使用方风险',1e-6,.499999);
  if(bad>=good)throw new Error('合格可靠度须大于拒收可靠度。');
  let n=null,c=null;
  for(let i=1;i<=10000;i++){
    const q=smallest(0,i,(j)=>cdf(j,i,1-good)>=1-a);
    if(cdf(q,i,1-bad)<=b){n=i;c=q;break;}
  }
  const observations=names(d.sequence).map(x=>number(x,'顺序样本',0,1,true));
  let ratio=0,verdict='继续抽样';
  const ordered=[];
  for(let i=0;i<observations.length;i++){
    const v=observations[i];ratio+=v?Math.log((1-bad)/(1-good)):Math.log(bad/good);
    if(ratio>=Math.log((1-b)/a))verdict='拒收';
    if(ratio<=Math.log(b/(1-a)))verdict='接收';
    ordered.push([i+1,v,ratio,verdict]);
    if(verdict!=='继续抽样')break;
  }
  const x=Array.from({length:101},(_,i)=>i/100);
  return result({'最小固定样本量':n,'最大接收失效数':c,'实际生产方风险':n?sf(c,n,1-good):null,
    '实际使用方风险':n?cdf(c,n,1-bad):null,'序贯判断':verdict},['固定样本方案搜索至 10,000；序贯采用 Wald 近似界。'],
  n?[chart('二项验收 OC 曲线',x,{'接收概率':x.map(r=>cdf(c,n,1-r))},'真实可靠度')]:[],
  ['观察序号','失效标记','对数似然比','判断'],ordered);
}

function growth(d) {
  let t=0,f=0;
  const data=rows(d.records,2).map(([a,b])=>{
    t+=number(a,'阶段时间',1e-10);f+=number(b,'失效数',0,10000000,true);return [t,f,f?t/f:null];
  });
  const selected=data.filter((r)=>r[1]>0);
  if(selected.length<2)throw new Error('需要至少两个非零累计失效时点。');
  const get=(j)=>selected.map(r=>Math.log(r[j]));
  const avg=(a)=>a.reduce((x,y)=>x+y,0)/a.length;
  const x=get(0),y=get(2),x0=avg(x),y0=avg(y);
  const covariance=avg(x.map((v,i)=>(v-x0)*(y[i]-y0)));
  const variance=avg(x.map((v)=>(v-x0)**2));
  const slope=covariance/variance,intercept=y0-slope*x0,fit=Math.exp(intercept);
  const predict=(time)=>fit*time**slope;
  const current=predict(number(d.time,'评价时间',1e-9));
  const goal=number(d.goal,'目标瞬时 MTTF',1e-9);
  const required=slope>0&&slope<1?(goal*(1-slope)/fit)**(1/slope):null;
  const denominator=variance*avg(y.map(v=>(v-y0)**2));
  return result({'ln(k)':intercept,'增长指数 b':slope,k:fit,'拟合 R²':denominator?covariance**2/denominator:0,
    '外推累计 MTTF':current,'外推瞬时 MTTF':slope<1?current/(1-slope):null,
    '达到目标的累计试验时间':Number.isFinite(required)?required:null,
    '仍需试验时间':Number.isFinite(required)?Math.max(0,required-t):null},
  ['输入每阶段测试时长和阶段失效数，回归使用非零累计失效时点。'],
  [chart('Duane 累计 MTTF',selected.map(r=>r[0]),{'观测累计 MTTF':selected.map(r=>r[2]),'拟合':selected.map(r=>predict(r[0]))})],
  ['累计时间','累计失效','累计 MTTF'],data);
}

function acceleration(d) {
  const a=number(d.useTemp,'使用温度',-273.149)+273.15,b=number(d.testTemp,'试验温度',-273.149)+273.15;
  const log=number(d.energy,'活化能',0,10)/8.617333262145e-5*(1/a-1/b);
  if(Math.abs(log)>100)throw new Error('检查温度与计量单位。');
  const af=Math.exp(log),factor=number(d.compression,'时间压缩倍数',.00001);
  return result({'Arrhenius 加速因子':af,'循环时间压缩因子':factor,'综合加速因子':af*factor,
    '等效使用时间':number(d.time,'加速试验时间',0)*af*factor},
  ['综合因子适用于相同失效机制，且温度与时间压缩作用可分离。']);
}

export { result, chart, number, names, rows, ibeta, cdf };
export const offlineCourse = {test_plan:testPlan,acceptance,growth,acceleration};
