import { number } from './browser-life.js';

// A reduced ordered diagram shares repeated events and identical subexpressions.
class Diagram {
  nodes=[null,null];
  unique=new Map();
  cache=new Map();

  make(v,low,high) {
    if (low===high) return low;
    const key=[v,low,high].join(',');
    if (!this.unique.has(key)) {
      if (this.nodes.length>=120000) throw new Error('故障树决策图超过 120,000 个节点。');
      this.unique.set(key,this.nodes.length);
      this.nodes.push([v,low,high]);
    }
    return this.unique.get(key);
  }

  combine(op,a,b) {
    if (a<2 && b<2) return op==='and'?a&b:op==='or'?a|b:a^b;
    if (a===b) return op==='xor'?0:a;
    if (op==='and' && (!a || !b)) return 0;
    if (op==='or' && (a===1 || b===1)) return 1;
    const key=[op,Math.min(a,b),Math.max(a,b)].join(',');
    if (!this.cache.has(key)) {
      const va=this.nodes[a]?.[0]??Infinity, vb=this.nodes[b]?.[0]??Infinity;
      const v=Math.min(va,vb), [,al,ah]=va===v?this.nodes[a]:[v,a,a], [,bl,bh]=vb===v?this.nodes[b]:[v,b,b];
      this.cache.set(key,this.make(v,this.combine(op,al,bl),this.combine(op,ah,bh)));
    }
    return this.cache.get(key);
  }

  threshold(args,k) {
    const state=[1,...Array(k).fill(0)];
    for (const a of args) for (let j=k;j>0;j--) state[j]=this.combine('or',state[j],this.combine('and',state[j-1],a));
    return state[k];
  }

  chance(root,probabilities) {
    const cache=new Map([[0,0],[1,1]]);
    const evaluate=(node)=>{
      if (!cache.has(node)) {
        const [v,lo,hi]=this.nodes[node], p=probabilities[v];
        cache.set(node,(1-p)*evaluate(lo)+p*evaluate(hi));
      }
      return cache.get(node);
    };
    return evaluate(root);
  }

  // Literal 2*v is success; 2*v+1 is failure. Sets stay in variable order.
  cube(terms) {
    return terms.reduceRight((node,t)=>t%2?this.make(t>>1,0,node):this.make(t>>1,node,0),1);
  }

  implicants(root,coherent) {
    const cache=new Map([[0,[]],[1,[[]]]]);
    const collect=(node)=>{
      if (cache.has(node)) return cache.get(node);
      const [v,lo,hi]=this.nodes[node];
      const high=collect(hi).map((xs)=>[2*v+1,...xs]);
      const low=collect(lo);
      const candidates=coherent?[...low,...high]:
        [...collect(this.combine('and',lo,hi)),...high,...low.map((xs)=>[2*v,...xs])];
      const minimum=[];
      for (const term of candidates.sort((a,b)=>a.length-b.length || a.join(',').localeCompare(b.join(',')))) {
        if (minimum.some((s)=>s.every((t)=>term.includes(t)))) continue;
        minimum.push(term);
        if (minimum.length>1500) throw new Error('最小逻辑项超过 1,500 个。');
      }
      cache.set(node,minimum);
      return minimum;
    };
    return collect(root);
  }
}

export function faultTree(data) {
  const bdd=new Diagram(), ids=new Map(), names=[], probabilities=[];
  let noncoherent=false, size=0;
  function compile(node,depth) {
    if (!node || depth>12 || ++size>130) throw new Error('故障树最多 130 个节点、12 层。');
    if (node.kind==='event') {
      const name=String(node.event??'').trim();
      if (!name) throw new Error('基本事件 ID 不能为空。');
      const p=number(node.probability,name+'的失效概率',0,1);
      if (ids.has(name) && probabilities[ids.get(name)]!==p) throw new Error('重复事件 '+name+' 的失效概率须一致。');
      if (!ids.has(name)) {
        ids.set(name,names.length);
        names.push(name); probabilities.push(p);
      }
      return bdd.make(ids.get(name),0,1);
    }
    if (!['or','and','vote','xor'].includes(node.kind) || !(node.children?.length>=2)) throw new Error('有效逻辑门至少需要两个输入。');
    const args=node.children.map((item)=>compile(item,depth+1));
    if (node.kind==='xor') {
      noncoherent=true;
      return args.reduce((a,b)=>bdd.combine('xor',a,b),0);
    }
    const k=node.kind==='and'?args.length:node.kind==='vote'?number(node.k,'故障表决阈值',1,args.length):1;
    if (!Number.isInteger(k)) throw new Error('表决阈值须为整数。');
    return bdd.threshold(args,k);
  }
  const root=compile(data.root,0), total=bdd.chance(root,probabilities), cuts=[], unions=names.map(()=>0);
  let cutSum=null, note;
  try {
    const terms=bdd.implicants(root,!noncoherent);
    cutSum=0;
    for (const term of terms) {
      const cube=bdd.cube(term), probability=bdd.chance(cube,probabilities);
      cutSum+=probability;
      cuts.push({terms:term.map((t)=>({event:names[t>>1],fails:Boolean(t%2)})),probability});
      if (!noncoherent) for (const literal of term) unions[literal>>1]=bdd.combine('or',unions[literal>>1],cube);
    }
  } catch (error) {
    cuts.length=0;
    cutSum=null;
    note=error.message+' 仍显示精确概率。';
  }
  const importance=names.map((event,i)=>{
    const modify=(values,p)=>values.map((v,j)=>i===j?p:v);
    const difference=(values)=>bdd.chance(root,modify(values,1))-bdd.chance(root,modify(values,0));
    const birnbaum=difference(probabilities), probability=probabilities[i];
    return {event,probability,structural:difference(names.map(()=>.5)),birnbaum,
      critical:total && !noncoherent?probability*birnbaum/total:null,
      fv:total && !noncoherent && cutSum!==null?bdd.chance(unions[i],probabilities)/total:null};
  }).sort((a,b)=>Math.abs(b.birnbaum)-Math.abs(a.birnbaum));
  return {metrics:{'顶事件精确概率':total,'割集概率之和（并集上界）':cutSum,
    '近似与精确的差':cutSum===null?null:Math.max(0,cutSum-total),'基本事件数':names.length,
    '最小逻辑项数':cutSum===null?null:cuts.length},cuts,importance,noncoherent,charts:[],
  notes:['独立基本事件，同一事件 ID 复用同一概率变量。含异或门的逻辑项同时标明失效和成功。',...(note?[note]:[])]};
}
