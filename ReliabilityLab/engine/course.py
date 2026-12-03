"""Course exercises with explicit assumptions and reusable result objects."""

from math import exp, expm1, inf, log, sqrt

import numpy as np
from scipy import integrate, optimize, stats

from .life import chart, empirical, integer, model, number, samples


def result(metrics, notes=(), charts=(), headers=(), rows=()):
    return dict(metrics=metrics, notes=list(notes), charts=list(charts),
                courseTable={"headers": list(headers), "rows": list(rows)})


def split(text):
    return str(text).replace("，", ",").replace("；", "\n").replace(";", "\n").splitlines()


def values(text, label, minimum=None, maximum=None):
    tokens = " ".join(split(text)).replace(",", " ").split()
    if not tokens:
        raise ValueError(f"请输入{label}")
    return [number(token, label, minimum, maximum) for token in tokens]


def table(text, columns, limit=1000):
    rows = [line.replace(",", " ").split() for line in split(text) if line.strip()]
    if not 1 <= len(rows) <= limit or any(len(row) != columns for row in rows):
        raise ValueError(f"每行须有 {columns} 列，行数为 1–{limit}")
    return rows


def probability(data):
    n = integer(data["n"], "试验次数", 1, 1000000)
    k = integer(data["k"], "事件数", 0, 1000000)
    p = number(data["p"], "单次事件概率", 0, 1)
    mean = number(data["poisson"], "泊松均值", 0, 1e6)
    prior = number(data["prior"], "先验概率", 0, 1)
    a = number(data["positive"], "P(B|A)", 0, 1)
    b = number(data["negative"], "P(B|非 A)", 0, 1)
    evidence = prior * a + (1 - prior) * b
    variance = n * p * (1 - p)
    return result({"二项 P(X=k)": stats.binom.pmf(k, n, p),
                   "二项 P(X≤k)": stats.binom.cdf(k, n, p),
                   "泊松 P(X=k)": stats.poisson.pmf(k, mean),
                   "泊松 P(X≤k)": stats.poisson.cdf(k, mean),
                   "P(B)": evidence, "贝叶斯 P(A|B)": prior * a / evidence if evidence else None,
                   "二项正态近似（连续性修正）": stats.norm.cdf((k + .5 - n * p) / sqrt(variance))
                   if min(n * p, n * (1 - p)) >= 5 else None},
                  ["二项正态近似仅在 np 与 n(1−p) 均达到 5 时显示。"])


def lifetime(data):
    rv = model({"family": data["family"], "params": {"loc": data["loc"], "scale": data["scale"],
                                                     "shape": data["shape"]}, "conditionPositive": True}, physical=True)
    age = number(data["age"], "当前年龄", 0)
    mission = number(data["time"], "追加任务时间", 0)
    percent = number(data["percent"], "Bx 失效百分位", .001, 99.999)
    survival = float(rv.sf(age))
    if survival <= 1e-280:
        raise ValueError("当前年龄的生存概率太小，无法可靠计算条件指标")
    mean = float(rv.mean())
    mrl = integrate.quad(lambda t: rv.sf(t) / survival, age, inf, epsabs=1e-8)[0]
    lam_l = number(data["lower"], "失效率下限", 0)
    lam_u = number(data["upper"], "失效率上限", lam_l)
    span = max(rv.ppf(.99), age + mission, .001)
    t = np.linspace(0, span, 150)
    if hasattr(rv, "stats"):
        variance, skew, excess = rv.stats(moments="vsk")
    else:
        variance = integrate.quad(lambda x: (x - mean) ** 2 * rv.pdf(x), 0, inf)[0]
        skew = integrate.quad(lambda x: (x - mean) ** 3 * rv.pdf(x), 0, inf)[0] / variance**1.5
        excess = integrate.quad(lambda x: (x - mean) ** 4 * rv.pdf(x), 0, inf)[0] / variance**2 - 3
    return result({f"B{percent:g} 寿命": rv.ppf(percent / 100), "均值": mean, "方差": variance,
                   "偏度": skew, "超额峰度": excess, "条件可靠度": rv.sf(age + mission) / survival,
                   "平均剩余寿命": mrl, "失效率界给出的可靠度下界": exp(-lam_u * mission),
                   "失效率界给出的可靠度上界": exp(-lam_l * mission)},
                  ["可靠度界由用户输入的全时段失效率上下界独立计算。条件可靠度为 R(a+t)/R(a)。",
                   "平均剩余寿命同时用于衡量已通过老炼筛选的存活件。"],
                  [chart("当前年龄起的条件可靠度", t, {"R(a+t)/R(a)": rv.sf(age + t) / survival})])


def static_binomial(n, failures, confidence):
    a = (1 - confidence) / 2
    good = n - failures
    return (good / n, stats.beta.ppf(a, good, failures + 1) if good else 0.,
            stats.beta.ppf(1 - a, good + 1, failures) if failures else 1.)


def empirical_summary(data):
    confidence = number(data["confidence"], "置信度", .5, .99999)
    n = integer(data["tested"], "定时试验样本数", 1, 10000000)
    f = integer(data["failed"], "定时试验失效数", 0, n)
    point, lower, upper = static_binomial(n, f, confidence)
    main = {"定时可靠度点估计": point, "Clopper–Pearson 下限": lower, "Clopper–Pearson 上限": upper}
    grouped = str(data.get("bins", "")).strip()
    if grouped:
        bins = [(number(a, "下界", 0), number(b, "上界", 0), integer(c, "频数", 0, 10000000))
                for a, b, c in table(grouped, 3)]
        if any(b <= a or (i and a != bins[i-1][1]) for i, (a,b,_) in enumerate(bins)):
            raise ValueError("分组区间须严格递增且连续")
        total = sum(x[2] for x in bins)
        if not total:
            raise ValueError("分组频数总和必须为正")
        remaining = total
        rows = []
        for a, b, count in bins:
            rows.append([a,b,count,remaining/total,(remaining-count)/total,count/(total*(b-a)),
                         count/(remaining*(b-a)) if remaining else None])
            remaining -= count
        return result({**main, "分组记录总数": total}, ["分组内用分段常数密度；组风险率为单位时间失效比例。"],
                      [chart("分组经验可靠度", [bins[0][0], *[x[1] for x in bins]],
                             {"经验可靠度": [1, *[r[4] for r in rows]]})],
                      ["组下界", "组上界", "失效件数", "起点 R", "终点 R", "经验密度", "组风险率"], rows)
    lo, hi = samples(data["rows"])
    if np.all(lo == hi):
        t, counts = np.unique(lo, return_counts=True)
        survival = 1 - np.cumsum(counts) / len(lo)
        eps = sqrt(log(2/(1-confidence))/(2*len(lo)))
        curves = {"经验可靠度": survival, "DKW 下带": np.maximum(0, survival-eps),
                  "DKW 上带": np.minimum(1, survival+eps)}
        description = "完整样本显示经验生存率及 DKW 同时置信带。"
    elif np.all((lo == hi) | np.isinf(hi)):
        sample = stats.CensoredData(uncensored=lo[lo == hi], right=lo[np.isinf(hi)])
        km = stats.ecdf(sample).sf
        ci = km.confidence_interval(confidence_level=confidence, method="log-log")
        t, survival = km.quantiles, km.probabilities
        curves = {"KM 可靠度": survival, "逐点下限": ci.low.probabilities, "逐点上限": ci.high.probabilities}
        description = "右删失样本显示 Kaplan–Meier 与 Greenwood log-log 逐点区间。"
    else:
        t, cdf = empirical(lo,hi)
        survival = 1-cdf
        curves = {"Turnbull 可靠度": survival}
        description = "区间与零起点左删失使用 Turnbull 非参数极大似然估计。"
    return result({**main, "寿命样本量": len(lo)}, [description],
                  [chart("经验可靠度",t,curves)], ["时点", "经验可靠度"],
                  [[x,y] for x,y in zip(t[:300],survival[:300])])


def inference(data):
    lo, hi = samples(data["rows"])
    exact = lo == hi
    failure = int(exact.sum())
    ci = number(data["confidence"], "置信度", .5, .99999)
    a = (1-ci)/2
    if np.all(exact):
        mu = float(np.mean(lo))
        variance = float(np.var(lo))
        shape = scale = None
        if mu > 0 and variance > 0:
            cv2 = variance/mu**2
            fun = lambda k: (stats.weibull_min.var(k) / stats.weibull_min.mean(k)**2) - cv2
            if fun(.2) * fun(100) < 0:
                shape = optimize.brentq(fun,.2,100)
                scale = mu/stats.weibull_min.mean(shape)
    else:
        mu = shape = scale = None
    metrics = {"指数矩估计 MTTF": mu, "威布尔矩估计 β": shape, "威布尔矩估计 η": scale}
    if not np.all(exact | np.isinf(hi)):
        return result(metrics, ["本页指数共轭模型和卡方区间使用完整或右删失数据。区间删失可在分布拟合页走完整似然。"])
    exposure = float(lo.sum())
    if exposure <= 0:
        raise ValueError("总暴露时间须大于零")
    shape_post = number(data["priorShape"], "Gamma 先验形状", .00001) + failure
    rate_post = number(data["priorRate"], "Gamma 先验率", .00001) + exposure
    post = stats.gamma(shape_post, scale=1/rate_post)
    scheme = data["scheme"]
    if scheme == "complete" and not np.all(exact):
        raise ValueError("请选择与数据一致的截尾方案")
    if scheme == "II" and (not failure or np.any(~exact & (lo != max(lo[exact])))):
        raise ValueError("定数截尾须在末次失效时结束，其余样本统一在该时刻删失")
    if scheme == "I" and np.any(~exact):
        censored = lo[~exact]
        if np.ptp(censored)>0 or np.any(lo[exact]>censored[0]):
            raise ValueError("定时截尾须采用同一截止时刻")
    k = 2*failure + (2 if scheme == "I" else 0)
    low = 2*exposure/stats.chi2.ppf(1-a,k) if k else None
    high = 2*exposure/stats.chi2.ppf(a,2*failure) if failure else None
    t, cdf = empirical(lo,hi)
    selected = (cdf>0)&(cdf<1)
    charts = [chart("指数概率图",t[selected],{"经验点 −ln(1−F)":-np.log1p(-cdf[selected]),
                    "MLE 参考线":t[selected]*failure/exposure})] if selected.any() else []
    notes = ["Gamma 先验以形状–率参数化。贝叶斯区间为 λ 的后验等尾可信区间。",
             "课件卡方口径。定数截尾与完整试验分别按实际方案选择。"]
    if scheme == "I" and np.any(~exact):
        notes.append("定时截尾使用课件给出的自由度口径。")
    return result({**metrics,"总试验时间":exposure,"失效数":failure,"指数 MLE MTTF":exposure/failure if failure else None,
                   "MTTF 置信下限":low,"MTTF 置信上限":high,"后验均值 λ":post.mean(),
                   "后验 λ 下界":post.ppf(a),"后验 λ 上界":post.ppf(1-a)},notes,charts)


def network(data):
    """Enumerate independent edge states and compute minimal paths and cuts."""
    edges = [(a,b,number(r,"组件可靠度",0,1)) for a,b,r in table(data["edges"],3,16)]
    start, finish = str(data["start"]).strip(), str(data["finish"]).strip()
    if not start or not finish or start == finish or any(a==b for a,b,_ in edges):
        raise ValueError("起点与终点须不同，且组件两端不能为同一节点")
    paths = set()
    def visit(node, seen, mask):
        if node == finish:
            paths.add(mask)
            if len(paths)>256:
                raise ValueError("简单路径超过 256 条，请缩小网络")
            return
        for i,(a,b,_) in enumerate(edges):
            nxt = b if a==node else a if b==node else None
            if nxt is not None and nxt not in seen:
                visit(nxt, seen | {nxt}, mask | 1<<i)
    visit(start,{start},0)
    if not paths:
        raise ValueError("所有组件正常时网络仍不连通")
    cuts = {0}
    for path in sorted(paths, key=int.bit_count):
        new = {y for c in cuts for y in ([c] if c&path else [c|(1<<i) for i in range(len(edges)) if path&(1<<i)])}
        minimal = []
        for c in sorted(new,key=int.bit_count):
            if not any(c&x==x for x in minimal):
                minimal.append(c)
        cuts = set(minimal)
    states = np.arange(1<<len(edges))
    success = np.logical_or.reduce([(states&p)==p for p in paths])
    mass = np.ones(len(states))
    for i,(_,_,r) in enumerate(edges):
        mass *= np.where(states&(1<<i),r,1-r)
    path_p = lambda mask, failing=False: np.prod([(1-r if failing else r) for i,(_,_,r) in enumerate(edges) if mask&(1<<i)])
    paths_p = [path_p(p) for p in paths]
    cuts_p = [path_p(c,True) for c in cuts]
    selected = integer(data["pivot"],"枢轴组件",1,len(edges))-1
    up = (states&(1<<selected))>0
    other = np.ones(len(states))
    for i,(_,_,r) in enumerate(edges):
        if i!=selected:
            other*=np.where(states&(1<<i),r,1-r)
    rows=[]
    for group,kind in [(paths,"最小路集"),(cuts,"最小割集")]:
        for mask in sorted(group,key=lambda x:(x.bit_count(),x)):
            rows.append([kind,"、".join("E"+str(i+1) for i in range(len(edges)) if mask&(1<<i)),
                         path_p(mask,kind=="最小割集")])
    function = " ∨ ".join("("+" ∧ ".join("X"+str(i+1) for i in range(len(edges)) if mask&(1<<i))+")"
                          for mask in sorted(paths)[:20])
    if len(paths)>20:
        function += " ∨ …"
    return result({"系统精确可靠度":mass[success].sum(),"课件下界":np.prod(1-np.array(cuts_p)),
                   "课件上界":1-np.prod(1-np.array(paths_p)),
                   "枢轴正常条件可靠度":other[success&up].sum(),"枢轴失效条件可靠度":other[success&~up].sum()},
                  ["每行代表一条独立的无向边，按输入顺序编号。枢轴分解显示在两种条件下的系统可靠度。",
                   "成功结构函数 φ = "+function],
                  headers=["集合","组件","集合概率"],rows=rows)


def design_methods(data):
    baseline = np.array(values(data["rates"],"现有失效率",1e-12))
    goal = number(data["target"],"系统目标可靠度",1e-8,.99999999)
    duration = number(data["time"],"任务时间",1e-9)
    cap = -log(goal)/duration
    arinc = cap * baseline / baseline.sum()
    sd_s = number(data["stressSD"],"应力标准差",0)
    sd_t = number(data["strengthSD"],"强度标准差",0)
    diff = number(data["strength"],"强度均值")-number(data["stress"],"应力均值")
    overlap = stats.norm.cdf(diff/np.hypot(sd_s,sd_t)) if sd_s+sd_t else float(diff>0)
    budget = integer(data["budget"],"预算",1,2000)
    parts = [(number(r,"单件可靠度",.000001,1),integer(c,"单件成本",1,budget),
              integer(m,"单组冗余上限",1,100)) for r,c,m in table(data["parts"],3,40)]
    states = {0:(0.0,[])}
    for r,c,m in parts:
        next_states={}
        for spend,(score,qty) in states.items():
            for n in range(1,min(m,(budget-spend)//c)+1):
                new_cost = spend + n*c
                value = score + log(-expm1(n*np.log1p(-r))) if r<1 else score
                if new_cost not in next_states or value>next_states[new_cost][0]:
                    next_states[new_cost] = (value,qty+[n])
        states=next_states
    if not states:
        raise ValueError("预算不足，无法保证每个子系统至少一件")
    best_cost,(best_log,qty)=max(states.items(),key=lambda item:(item[1][0],-item[0]))
    criticality = number(data["modeProb"],"故障模式比例",0,1) * number(data["effectProb"],"影响概率",0,1) * baseline[0] * duration
    derating = number(data["stressRated"],"额定应力",1e-12)
    return result({"目标失效率":cap,"ARINC分配总失效率":arinc.sum(),
                   "应力–强度可靠度 P(强度>应力)":overlap,"冗余优化可靠度":exp(best_log),
                   "冗余采购成本":best_cost,"冗余件数（各子系统）":"、".join(map(str,qty)),
                   "FMECA模式危害度":criticality,"降额系数":number(data["stress"],"实际应力",0)/derating},
                  ["应力与强度按相互独立的正态分布；FMECA 使用首个部件的基准失效率。",
                   "冗余设计按串联子系统且组内相同部件并联，整数预算内动态规划最大化可靠度。"],
                  headers=["子系统","现有 λ","ARINC 目标 λ","目标可靠度"],
                  rows=[[i+1,r,a,exp(-a*duration)] for i,(r,a) in enumerate(zip(baseline,arinc))])


def cost_allocation(data):
    parts = [(number(r,"原可靠度",1e-8,1),number(b,"可靠度上限",1e-8,1),
              number(c,"二次成本系数",1e-8,1e10)) for r,b,c in table(data["costParts"],3,200)]
    r,b,c = np.asarray(parts).T
    target = number(data["target"],"系统可靠度目标",1e-8,1)
    if np.any(r>b):
        raise ValueError("组件上限须不低于基准可靠度")
    if b.prod()<target-1e-12:
        raise ValueError("所有组件达到上限时仍无法实现系统目标")
    if r.prod()>=target:
        final = r
    elif b.prod()<=target+1e-13:
        final = b
    else:
        # KKT for sum c_i (y_i-r_i)^2 with sum ln(y_i)>=ln(target).
        def allocation(nu): return np.minimum(b,(r+np.sqrt(r*r+2*nu/c))/2)
        limit=float(np.max(2*c*b*(b-r)))
        nu=optimize.brentq(lambda z: np.sum(np.log(allocation(z)))-log(target),0,limit)
        final=allocation(nu)
    costs=c*(final-r)**2
    return result({"基准可靠度":r.prod(),"分配后的系统可靠度":final.prod(),"总改进成本":costs.sum()},
                  ["独立串联系统。课件二次成本模型经对数变换后使用 KKT 根求解，组件可靠度上限直接纳入公式。"],
                  headers=["组件","基准","上限","分配可靠度","改进成本"],
                  rows=[[i+1,a,u,x,k] for i,(a,u,x,k) in enumerate(zip(r,b,final,costs))])


def competing(data):
    t=number(data["time"],"任务时间",0)
    models=[]
    for name,k,scale in table(data["modes"],3,30):
        models.append((name,number(k,"形状 β",.01,100),number(scale,"尺度 η",1e-10)))
    horizon=max(t*1.5,min(s for _,_,s in models))
    def cumulative(x): return sum((x/s)**k for _,k,s in models)
    reliability=exp(-cumulative(t))
    rows=[]
    for name,k,s in models:
        if t>0:
            q=integrate.quad(lambda x: (k/s)*(x/s)**(k-1)*exp(-cumulative(x)),0,t)[0]
            hazard=(k/s)*(t/s)**(k-1)
        else:
            q=0
            hazard="∞" if k<1 else (1/s if k==1 else 0)
        rows.append([name,hazard,q])
    x=np.linspace(0,horizon,120)
    return result({"任务可靠度":reliability,"总故障概率":1-reliability},
                  ["模式相互独立。β=1 对应恒定失效率；模式累积发生概率使用系统生存率乘以该模式风险率后积分。"],
                  [chart("多失效模式系统可靠度",x,{"系统可靠度":np.exp(-cumulative(x))})],
                  ["失效模式","该时点失效率","任务内模式发生概率"],rows)


def fta_success(data):
    names=set()

    def expression(node,depth=0):
        if depth>12:
            raise ValueError("故障树超过最大深度")
        kind=node["kind"]
        if kind=="event":
            label=str(node.get("event","")).strip()
            names.add(label)
            return "正常("+label+")"
        children=[expression(item,depth+1) for item in node.get("children",[])]
        if len(children)<2:
            raise ValueError("门节点至少需要两个输入")
        if kind=="and":
            return "("+" ∨ ".join(children)+")"
        if kind=="or":
            return "("+" ∧ ".join(children)+")"
        if kind=="vote":
            goal=len(children)-integer(node["k"],"故障门阈值",1,len(children))+1
            return f"至少{goal}项正常("+", ".join(children)+")"
        if kind=="xor":
            parity="偶数" if len(children)%2==0 else "奇数"
            return f"{parity}项正常("+", ".join(children)+")"
        raise ValueError("不支持的故障树门型")

    from .fault_tree import fault_tree
    top=expression(data["tree"])
    solved=fault_tree({"root":data["tree"]})
    probability=solved["metrics"]["顶事件精确概率"]
    return result({"成功概率":1-probability,"基本事件个数":len(names)},
                  ["故障与门转换为并联成功逻辑，故障或门转换为串联成功逻辑。",
                   "重复基本事件保留同一 ID。互相交叠的成功分支不能当作独立组件重新相乘。",
                   "成功结构函数 φ = "+top])


def life_cycle(data):
    discount=number(data["discount"],"年度折现率",-.99,10)
    up=number(data["meanUp"],"平均工作时长",0)
    down=number(data["meanDown"],"平均停机时长",0)
    if up+down==0:
        raise ValueError("平均周期时长须大于零")
    rows=[]
    for year,cost,refund in table(data["costs"],3):
        j=integer(year,"年份",0,100)
        cost=number(cost,"年度成本",0)
        refund=number(refund,"年度可回收收入",0)
        rows.append([j,cost,refund,(cost-refund)/(1+discount)**j])
    return result({"生命周期成本现值":sum(r[-1] for r in rows),"使用可用度":up/(up+down)},
                  ["现金流以年末折现，零年支出不折现。平均停机包括维修与保障停机。"],
                  headers=["年份","成本","可回收收入","净成本现值"],rows=sorted(rows))


def test_plan(data):
    n = integer(data["tested"],"样本数",1,100000)
    r = integer(data["failed"],"计划失效数",1,n)
    mttf = number(data["mean"],"假设 MTTF",1e-9)
    stop = number(data["time"],"定时试验长度",0)
    need = number(data["confidence"],"至少 r 次失效的保证概率",.01,.99999)
    p = float(-expm1(-stop/mttf))
    expectation = mttf * sum(1/(n-k) for k in range(r))
    minimum = None
    if stats.binom.sf(r-1,1_000_000,p)>=need:
        left,right=r,1_000_000
        while left<right:
            mid=(left+right)//2
            if stats.binom.sf(r-1,mid,p)>=need: right=mid
            else: left=mid+1
        minimum=left
    seen = str(data.get("observed","")).strip()
    ttt = observed_mttf = count = None
    if seen:
        observed = [(number(t,"观察时间",0),integer(c,"失效标记",0,1)) for t,c in table(seen,2,20000)]
        ttt = sum(t for t,_ in observed)
        count = sum(c for _,c in observed)
        observed_mttf = ttt/count if count else None
    return result({"定数截尾预计历时":expectation,"定时试验预期失效数":n*p,
                   "定时达到目标失效数的概率":stats.binom.sf(r-1,n,p),"达到规定概率所需最少样本数":minimum,
                   "观察总试验时间 TTT":ttt,"观察失效数":count,"指数 MTTF 估计":observed_mttf},
                  ["独立同分布指数寿命，样品失效后不更换。观察表第二列 1=失效、0=右删失。"])


def acceptance(data):
    good = number(data["good"],"合格可靠度",1e-8,.99999999)
    bad = number(data["bad"],"拒收可靠度",1e-8,.99999999)
    alpha = number(data["alpha"],"生产方风险",1e-6,.499999)
    beta = number(data["beta"],"使用方风险",1e-6,.499999)
    if bad>=good:
        raise ValueError("合格可靠度须大于拒收可靠度")
    n,c=None,None
    for size in range(1,10001):
        ceiling=int(stats.binom.ppf(1-alpha,size,1-good))
        if stats.binom.cdf(ceiling,size,1-bad)<=beta:
            n,c=size,ceiling
            break
    seq_rows=[]
    ratio=0.
    verdict="继续抽样"
    for i,flag in enumerate(values(data["sequence"],"顺序样本",0,1),1):
        if flag not in (0,1):
            raise ValueError("顺序样本只能含 0（通过）或 1（失效）")
        ratio+=log((1-bad)/(1-good)) if flag else log(bad/good)
        if ratio>=log((1-beta)/alpha): verdict="拒收"
        if ratio<=log(beta/(1-alpha)): verdict="接收"
        seq_rows.append([i,int(flag),ratio,verdict])
        if verdict!="继续抽样": break
    x=np.linspace(0,1,101)
    return result({"最小固定样本量":n,"最大接收失效数":c,
                   "实际生产方风险":stats.binom.sf(c,n,1-good) if n else None,
                   "实际使用方风险":stats.binom.cdf(c,n,1-bad) if n else None,"序贯判断":verdict},
                  ["固定样本方案穷举搜索 n≤10,000，使用精确二项概率。序贯采用 Wald SPRT 近似界。"],
                  [chart("二项验收 OC 曲线",x,{"接收概率":stats.binom.cdf(c,n,1-x)},xlabel="真实可靠度")] if n else [],
                  ["观察序号","失效标记","对数似然比","判断"],seq_rows)


def growth(data):
    records=[(number(t,"阶段测试小时",1e-10),integer(v,"阶段失效数",0,10000000)) for t,v in table(data["records"],2)]
    t,f=np.cumsum(records,axis=0).T
    keep=f>0
    if np.count_nonzero(keep)<2:
        raise ValueError("Duane 拟合需要至少两个非零累计失效时点")
    a=stats.linregress(np.log(t[keep]),np.log(t[keep]/f[keep]))
    k=exp(a.intercept)
    target=number(data["time"],"外推时间",1e-9)
    goal=number(data["goal"],"目标瞬时 MTTF",1e-9)
    current=k*target**a.slope
    log_time = log(goal*(1-a.slope)/k)/a.slope if 0<a.slope<1 else inf
    required = exp(log_time) if log_time<700 else None
    return result({"ln(k)":a.intercept,"增长指数 b":a.slope,"k":k,"拟合 R²":a.rvalue**2,
                   "外推累计 MTTF":current,"外推瞬时 MTTF":current/(1-a.slope) if a.slope<1 else None,
                   "达到目标的累计试验时间":required,"仍需试验时间":max(0,required-t[-1]) if required is not None else None},
                  ["输入每阶段测试时长和该阶段失效数。累计失效首次达到正值后进入回归。"],
                  [chart("Duane 累计 MTTF",t[keep],{"观测累计 MTTF":t[keep]/f[keep],"拟合":k*t[keep]**a.slope})],
                  ["累计时间","累计失效","累计 MTTF"],
                  [[x,y,x/y if y else None] for x,y in zip(t,f)])


def acceleration(data):
    from scipy.constants import physical_constants
    use = number(data["useTemp"],"使用温度 °C",-273.149)+273.15
    hot = number(data["testTemp"],"试验温度 °C",-273.149)+273.15
    energy = number(data["energy"],"活化能 eV",0,10)
    rate = number(data["compression"],"循环或开机率压缩倍数",.00001)
    hours = number(data["time"],"加速试验时间",0)
    k = physical_constants["Boltzmann constant in eV/K"][0]
    power = energy/k*(1/use-1/hot)
    if abs(power)>100:
        raise ValueError("加速因子超出常见计算范围，请检查温度与单位")
    af = exp(power)
    return result({"Arrhenius 加速因子":af,"循环时间压缩因子":rate,"综合加速因子":af*rate,
                   "等效使用时间":hours*af*rate},
                  ["仅在应力与时间压缩作用可分离且失效机制不变时使用综合因子。"])


COURSE = {f.__name__:f for f in (probability,lifetime,empirical_summary,inference,network,
                                 design_methods,cost_allocation,competing,fta_success,life_cycle,test_plan,
                                 acceptance,growth,acceleration)}


def run(data):
    key = data.get("exercise")
    if key not in COURSE:
        raise ValueError("未知课程实验")
    return COURSE[key](data)
