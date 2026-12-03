"""Reliability block diagrams, standby lifetimes and simulation."""

import math

import numpy as np
from scipy import integrate, linalg, signal, stats

from .life import chart, integer, model, number


GROUPS = {"series", "parallel", "vote", "cold", "hot"}


def validate_tree(root):
    """Each RBD component is one independent physical item."""
    used = set()

    def visit(node, level):
        if not isinstance(node, dict) or level > 12 or len(used) >= 100:
            raise ValueError("可靠性框图最多 100 个节点、12 层")
        ident = node.get("id")
        if not ident or ident in used:
            raise ValueError("框图节点 ID 不能为空或重复")
        used.add(ident)
        kind = node.get("kind")
        if kind == "component":
            return
        children = node.get("children", [])
        if kind not in GROUPS or not children:
            raise ValueError(f"{node.get('name', ident)}需要有效结构和子节点")
        if kind == "vote":
            integer(node.get("k"), "表决阈值 k", 1, len(children))
        if kind == "cold":
            number(node.get("coverage", 1), "切换成功率", 0, 1)
            if any(child.get("kind") != "component" for child in children):
                raise ValueError("冷储备组按激活顺序包含组件节点")
        for child in children:
            visit(child, level + 1)
    visit(root, 0)


def vote_probability(values, k):
    """Poisson-binomial recurrence for unequal independent reliabilities."""
    shape = np.asarray(values[0]).shape
    state = [np.ones(shape)] + [np.zeros(shape) for _ in range(k)]
    for p in values:
        state[k] += state[k - 1] * p
        for i in range(k - 1, 0, -1):
            state[i] = state[i] * (1 - p) + state[i - 1] * p
        state[0] *= 1 - p
    return state[k]


def standby(children, c):
    """Survival of successive active lifetimes with independent switch coverage."""
    rvs = [model(child["spec"], physical=True) for child in children]
    n = len(rvs)
    weights = [(1 - c) * c**j for j in range(n - 1)] + [c**(n - 1)]
    means = np.asarray([rv.mean() for rv in rvs])
    mean = float(np.dot(c**np.arange(n), means))
    if c == 0 or n == 1:
        return rvs[0].sf, mean, "仅首个激活组件"
    if all(child["spec"]["family"] == "exp" for child in children):
        rates = 1 / means
        q = np.diag(-rates) + np.diag(c * rates[:-1], k=1)

        def evaluate(t):
            x = np.asarray(t)
            if np.allclose(rates, rates[0], rtol=1e-12, atol=0):
                return sum(w * stats.gamma.sf(x, j + 1, scale=means[0]) for j, w in enumerate(weights))
            return np.array([linalg.expm(q * v)[0].sum() for v in x.reshape(-1)]).reshape(x.shape)
        return evaluate, mean, "指数阶段模型"
    if n == 2:
        a, b = rvs

        def at_time(t):
            if t == 0:
                return 1.0
            contribution = integrate.quad(lambda z: a.pdf(z) * b.sf(t - z), 0, t,
                                          epsabs=1e-9, epsrel=1e-7,
                                          points=[p for p in (a.ppf(1e-6), t - b.ppf(1e-6)) if 0 < p < t])[0]
            return a.sf(t) + c * contribution

        def evaluate(t):
            x = np.asarray(t)
            return np.array([at_time(v) for v in x.reshape(-1)]).reshape(x.shape)
        return evaluate, mean, "两阶段寿命卷积（自适应积分）"
    # For longer non-exponential sequences, convolve binned probability masses.
    # Compare two grids, then refine around the largest observed discrepancy.
    horizons = [rv.ppf(1 - 1e-9 / n) for rv in rvs]
    horizon = float(sum(horizons))
    if not np.isfinite(horizon) or horizon <= 0:
        raise ValueError("冷储备分布尾部超出可计算范围")

    def grid(size):
        x = np.linspace(0, horizon, size + 1)
        edges = np.r_[0, (x[:-1] + x[1:]) / 2, horizon]
        combined = np.array([1.0])
        cumulative = np.zeros(size + 1)
        for rv, weight in zip(rvs, weights):
            mass = np.maximum(0, np.diff(rv.cdf(edges)))
            combined = np.maximum(0, signal.fftconvolve(combined, mass)[:size + 1])
            cumulative += weight * np.cumsum(combined)
        return x, np.maximum.accumulate(np.clip(1 - cumulative, 0, 1)[::-1])[::-1]

    small_x, small = grid(8192)
    for size in (16384, 32768, 65536):
        x, y = grid(size)
        error = np.max(np.abs(np.interp(small_x, x, y) - small))
        if error <= 2e-4:
            break
        small_x, small = x, y
    else:
        raise ValueError("多阶段冷储备卷积精度不足，寿命尺度差异过大")

    def evaluate(t):
        x_in = np.asarray(t)
        return np.where(x_in == 0, 1, np.interp(x_in, x, y, right=0))

    return evaluate, mean, f"FFT 数值卷积，双网格最大差 {error:.2g}"


def compile_rbd(node, rules):
    kind = node["kind"]
    if kind == "component":
        if node.get("source") == "point":
            return None, number(node.get("reliability"), "组件可靠度", 0, 1), None
        rv = model(node["spec"], physical=True)
        return rv.sf, None, float(rv.mean())
    children = node["children"]
    if kind == "cold":
        if any(child.get("source") == "point" for child in children):
            raise ValueError("冷储备卷积需要逐个组件的寿命分布")
        sf, mean, rule = standby(children, float(node.get("coverage", 1)))
        rules.append(f"{node.get('name', '冷储备')}：{rule}")
        return sf, None, mean
    parts = [compile_rbd(child, rules) for child in children]
    k = int(node.get("k", 1))

    def evaluate(t):
        r = [function(t) if function else constant for function, constant, _ in parts]
        if kind == "series":
            return np.prod(r, axis=0)
        if kind in ("parallel", "hot"):
            return vote_probability(r, 1)
        return vote_probability(r, k)

    time_dependent = all(p[0] is not None and p[1] is None for p in parts)
    return evaluate, (None if time_dependent else "point"), None


def rbd(data):
    root = data["root"]
    validate_tree(root)
    time = number(data.get("time"), "任务时间", 0)
    horizon = number(data.get("horizon"), "曲线终点", max(time, 1e-8))
    rules = []
    function, point, mean = compile_rbd(root, rules)
    value = float(function(time) if function else point)
    if point is None:
        t = np.linspace(0, horizon, 161)
        charts = [chart("系统可靠度", t, {"系统 R(t)": function(t)}, probability=True)]
        if mean is None:
            # Scaling makes infinite-range quadrature stable with time units from
            # microseconds through years; solve a central survival crossing.
            from scipy.optimize import brentq
            high = max(horizon, 1e-8)
            for _ in range(100):
                if function(high) < .1:
                    break
                high *= 10
            mid = brentq(lambda x: function(x) - .5, 0, high, xtol=max(1e-300, high * 1e-15))
            result, error = integrate.quad(lambda z: function(z * mid), 0, np.inf,
                                           epsabs=1e-8, epsrel=2e-7, limit=300)
            mean = float(result * mid)
            rules.append(f"MTTF 由可靠度积分得到，积分器误差估计 {error * mid:.3g}。")
    else:
        charts = []
        rules.append("当前包含单时点输入，结果适用于所设任务时间。完整寿命曲线和 MTTF 需要各组件寿命分布。")
    return {"metrics": {"任务时间": time, "系统可靠度": value, "系统不可靠度": 1 - value,
                        "系统 MTTF": mean}, "charts": charts,
            "notes": ["组件独立。热储备组件同时运行，冷储备待机阶段无失效且按子节点顺序切换。", *rules]}


def simulate(data, progress=lambda *_: None):
    root = data["root"]
    validate_tree(root)
    n = integer(data.get("count"), "仿真次数", 100, 1000000)
    seed = integer(data.get("seed", 42), "随机种子", 0, 2**32 - 1)
    confidence = number(data.get("confidence", .95), "置信水平", .5, .999)
    t = number(data.get("time"), "任务时间", 0)
    horizon = number(data.get("horizon"), "曲线终点", max(t, 1e-8))
    rng = np.random.default_rng(seed)

    def sampler(node):
        kind = node["kind"]
        if kind == "component":
            if node.get("source") == "point":
                raise ValueError("随机抽样需要每个组件的寿命分布")
            rv = model(node["spec"], physical=True)
            return lambda count: rv.rvs(size=count, random_state=rng)
        children = [sampler(child) for child in node["children"]]

        def draw(count):
            x = np.array([child(count) for child in children])
            if kind == "series":
                return np.min(x, axis=0)
            if kind in ("parallel", "hot"):
                return np.max(x, axis=0)
            if kind == "vote":
                index = len(x) - int(node["k"])
                return np.partition(x, index, axis=0)[index]
            active = np.ones(count, dtype=bool)
            total = x[0].copy()
            for next_life in x[1:]:
                active &= rng.random(count) < float(node.get("coverage", 1))
                total += np.where(active, next_life, 0)
            return total
        return draw

    sample = sampler(root)
    batches = []
    for start in range(0, n, 10000):
        progress(start / n, "抽样并推演系统寿命")
        batches.append(sample(min(n - start, 10000)))
    lifetime = np.sort(np.concatenate(batches))
    x = np.unique(np.r_[np.linspace(0, horizon, 161), t])
    p = (n - np.searchsorted(lifetime, x, side="right")) / n
    z = stats.norm.ppf((1 + confidence) / 2)
    center = (p + z**2 / (2 * n)) / (1 + z**2 / n)
    radius = z * np.sqrt(p * (1 - p) / n + z**2 / (4 * n**2)) / (1 + z**2 / n)
    low, high = np.clip(center - radius, 0, 1), np.clip(center + radius, 0, 1)
    j = np.searchsorted(x, t)
    progress(1, "仿真完成")
    frequency, edges = np.histogram(lifetime, bins=25)
    return {"metrics": {"仿真次数": n, "随机种子": seed, "任务时间": t, "任务可靠度": p[j],
                        "置信区间下界": low[j], "置信区间上界": high[j],
                        "系统平均寿命": np.mean(lifetime), "寿命标准差": np.std(lifetime, ddof=1),
                        "寿命中位数": np.median(lifetime)},
            "charts": [chart("蒙特卡洛可靠度与置信区间", x, {"经验可靠度": p, "区间下界": low, "区间上界": high},
                             probability=True),
                       chart("系统寿命频数", (edges[1:] + edges[:-1]) / 2, {"样本频数": frequency}, bars=True)],
            "notes": [f"{confidence:.1%} Wilson 逐时点置信区间，反映仿真抽样误差。组件寿命分布参数按输入值固定。"]}
