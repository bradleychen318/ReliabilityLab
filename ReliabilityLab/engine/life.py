"""Lifetime models, censored likelihood, and goodness-of-fit diagnostics."""

import math
import warnings

import numpy as np
from scipy import optimize, special, stats


FAMILIES = {
    "exp": ("指数", stats.expon, ("scale",)),
    "weibull": ("二参数威布尔", stats.weibull_min, ("shape", "scale")),
    "weibull3": ("三参数威布尔", stats.weibull_min, ("shape", "scale", "loc")),
    "normal": ("正态", stats.norm, ("loc", "scale")),
    "lognormal": ("对数正态", stats.lognorm, ("shape", "scale")),
    "gamma": ("伽马", stats.gamma, ("shape", "scale")),
}


def number(value, label, minimum=None, maximum=None):
    try:
        value = float(value)
    except (TypeError, ValueError):
        raise ValueError(f"{label}须为数字") from None
    if not math.isfinite(value) or (minimum is not None and value < minimum) or (
        maximum is not None and value > maximum
    ):
        raise ValueError(f"{label}超出允许范围")
    return value


def integer(value, label, minimum, maximum):
    result = number(value, label, minimum, maximum)
    if result != int(result):
        raise ValueError(f"{label}须为整数")
    return int(result)


def model(spec, physical=False):
    family = spec.get("family", "exp")
    if family not in FAMILIES:
        raise ValueError("未知寿命分布")
    _, dist, keys = FAMILIES[family]
    p = spec.get("params", {})
    shape = number(p.get("shape"), "形状参数", 1e-8) if "shape" in keys else None
    scale = number(p.get("scale"), "尺度参数", 1e-12)
    loc = number(p.get("loc"), "位置参数") if "loc" in keys else 0
    rv = dist(*(() if shape is None else (shape,)), loc=loc, scale=scale)
    if physical and rv.support()[0] < 0:
        if not spec.get("conditionPositive"):
            raise ValueError("该分布含负寿命。请显式启用 T>0 条件模型或选择非负寿命分布。")
        return PositiveLife(rv)
    return rv


class PositiveLife:
    """Lifetime distribution conditional on survival to initial time zero."""

    def __init__(self, rv):
        self.rv = rv
        self.log_s0 = float(rv.logsf(0))
        if not np.isfinite(self.log_s0):
            raise ValueError("该分布在零时刻的生存概率过小")

    def sf(self, x):
        return np.exp(np.minimum(0, self.rv.logsf(np.maximum(x, 0)) - self.log_s0))

    def cdf(self, x):
        return -np.expm1(np.minimum(0, self.rv.logsf(np.maximum(x, 0)) - self.log_s0))

    def pdf(self, x):
        return np.where(np.asarray(x) < 0, 0, np.exp(self.rv.logpdf(x) - self.log_s0))

    def mean(self):
        from scipy.integrate import quad
        return quad(self.sf, 0, np.inf)[0]

    def ppf(self, p):
        return self.rv.isf((1 - np.asarray(p)) * np.exp(self.log_s0))

    def rvs(self, size, random_state):
        return self.ppf(random_state.random(size))


def indicators(data):
    spec = data["spec"]
    rv = model(spec, physical=True)
    t = number(data.get("time"), "任务时间", 0)
    horizon = number(data.get("horizon"), "曲线终点", max(t, 1e-10))
    x = np.linspace(0, horizon, 161)
    r, f = float(rv.sf(t)), float(rv.pdf(t))
    mu = number(data.get("repairRate", 0), "修复率", 0)
    mean = float(rv.mean())
    exp = spec["family"] == "exp"
    availability = steady = mtbf = None
    curves = {"可靠度 R(t)": rv.sf(x), "不可靠度 F(t)": rv.cdf(x)}
    if exp:
        rate = 1 / float(spec["params"]["scale"])
        steady = mu / (rate + mu)
        availability = steady + (1 - steady) * np.exp(-(rate + mu) * x)
        curves["可用度 A(t)"] = availability
        mtbf = mean if mu > 0 else None
    density, surv = rv.pdf(x), rv.sf(x)
    with np.errstate(divide="ignore", invalid="ignore"):
        if isinstance(rv, PositiveLife):
            hazard = np.exp(rv.rv.logpdf(x) - rv.rv.logsf(x))
            at_t = np.exp(rv.rv.logpdf(t) - rv.rv.logsf(t))
        else:
            hazard = np.exp(rv.logpdf(x) - rv.logsf(x))
            at_t = np.exp(rv.logpdf(t) - rv.logsf(t))
    bath_t = np.linspace(0, horizon, 121)
    # Illustrative sum of three rates, independent of the selected lifetime distribution.
    z = bath_t / horizon
    early = (7 / horizon) * np.exp(-12 * z)
    random = np.full_like(z, 1 / horizon)
    wear = (5.5 / horizon) * z**5
    return {
        "metrics": {"R(t)": r, "F(t)": float(rv.cdf(t)), "f(t)": "∞" if np.isposinf(f) else f,
                    "λ(t)": "∞" if np.isposinf(at_t) else at_t,
                    "MTTF": mean, "MTBF（运行时间口径）": mtbf,
                    "中位寿命": rv.ppf(.5), "特征寿命（63.2% 分位）": rv.ppf(-np.expm1(-1)),
                    "稳态可用度": steady,
                    "A(t)": steady + (1 - steady) * np.exp(-(rate + mu) * t) if exp else None},
        "charts": [chart("可靠度与可用度", x, curves),
                   chart("概率密度与失效率", x, {"概率密度 f(t)": density, "失效率 λ(t)": hazard}),
                   chart("浴盆曲线 · 三阶段示意", bath_t, {"总失效率": early + random + wear,
                         "早期失效": early, "偶然失效": random, "耗损失效": wear},
                         bands=[(0, horizon / 3, "早期失效"), (horizon / 3, horizon * 2 / 3, "偶然失效"),
                                (horizon * 2 / 3, horizon, "耗损失效")])],
        "notes": ["瞬时可用度采用初始正常的指数失效／指数维修模型。MTBF 采用可修系统两次故障间的平均运行时长。"
                  if exp else "该模型输出非维修的寿命指标。指数失效／指数维修模型可计算稳态和瞬时可用度。",
                  "特征寿命采用 F(t)=1−e⁻¹ 的分位数。浴盆曲线用于说明三个阶段。"],
    }


def chart(title, x, series, xlabel="时间", **extra):
    return {"title": title, "x": list(x), "series": series, "xlabel": xlabel, **extra}


def samples(rows):
    if not 1 <= len(rows) <= 20000:
        raise ValueError("请输入 1–20,000 条试验记录")
    lo, hi = [], []
    for index, row in enumerate(rows, 1):
        label = f"第 {index} 行"
        kind = row.get("kind")
        left = 0.0 if kind == "left" else number(row.get("lo"), f"{label}的时间或下界", 0)
        if kind == "exact":
            right = left
        elif kind == "right":
            right = np.inf
        elif kind in ("interval", "left"):
            right = number(row.get("hi"), f"{label}的上界", 0)
            if right <= left:
                raise ValueError(f"{label}的区间上界须大于下界")
        else:
            raise ValueError(f"{label}的删失标记无效")
        lo.append(left)
        hi.append(right)
    return np.asarray(lo), np.asarray(hi)


def empirical(lo, hi):
    exact = lo == hi
    if np.all(exact):
        order = np.sort(lo)
        return order, (np.arange(1, len(lo) + 1) - .3) / (len(lo) + .4)
    if np.all(exact | np.isinf(hi)):
        result = stats.ecdf(stats.CensoredData(uncensored=lo[exact], right=lo[~exact])).cdf
        return result.quantiles, result.probabilities
    # Turnbull EM on maximal intersections represented by compatible right endpoints.
    points = np.r_[np.unique(hi[np.isfinite(hi)]), np.inf]
    if len(lo) * len(points) > 8_000_000:
        raise ValueError("区间删失的经验分布规模过大。请缩小数据集。")
    mask = (lo[:, None] < points) & (points <= hi[:, None])
    mask[exact] = lo[exact, None] == points
    mask = mask.astype(float)
    mass = np.full(len(points), 1 / len(points))
    for _ in range(5000):
        update = mass * (mask.T @ (1 / np.maximum(mask @ mass, 1e-300))) / len(lo)
        if np.max(np.abs(update - mass)) < 1e-9:
            mass = update
            break
        mass = update
    else:
        raise ValueError("区间删失经验分布迭代未收敛")
    cumulative = np.cumsum(mass)
    selected = np.isfinite(points) & (mass > 1e-8)
    return points[selected], cumulative[selected]


def log_interval(rv, left, right):
    sf1, sf2 = rv.logsf(left), rv.logsf(right)
    cdf1, cdf2 = rv.logcdf(left), rv.logcdf(right)
    with np.errstate(invalid="ignore", divide="ignore"):
        above = sf1 + np.log(-np.expm1(np.minimum(0, sf2 - sf1)))
        below = cdf2 + np.log(-np.expm1(np.minimum(0, cdf1 - cdf2)))
    return np.where(cdf2 <= np.log(.5), below, above)


def likelihood(rv, lo, hi):
    complete = lo == hi
    right = np.isinf(hi)
    interval = ~(complete | right)
    return float(np.sum(rv.logpdf(lo[complete])) + np.sum(rv.logsf(lo[right]))
                 + np.sum(log_interval(rv, lo[interval], hi[interval])))


def estimate(family, lo, hi, method="mle", points=None, location_min=None):
    _, dist, keys = FAMILIES[family]
    exact, right = lo == hi, np.isinf(hi)
    has_event = ~right
    finite = hi[has_event]
    if len(finite) < len(keys):
        raise ValueError("有效失效观测数不足")
    positive_families = family in ("weibull", "gamma", "lognormal")
    if positive_families and np.any(lo[exact] <= 0):
        raise ValueError("该分布要求精确失效时间为正数")
    if len(finite) > 1 and np.ptp(finite) == 0 and np.all(exact):
        if family != "exp":
            raise ValueError("相同失效时间无法辨识此分布参数")
    if family == "exp" and method == "mle" and np.all(exact | right):
        scale = float(lo.sum() / exact.sum())
        if scale <= 0:
            raise ValueError("试验总时长须大于零")
        return {"scale": scale}, dist(scale=scale)

    # Optimize dimensionless variables. For 3P Weibull, profile location below
    # first observable failure and constrain β≥1 to avoid singular likelihood.
    ref = max(float(np.max(lo)), float(np.max(finite)), 1e-8)
    lower, upper = lo / ref, hi / ref
    first = float(min(np.min(finite), np.min(lo[exact]) if np.any(exact) else np.inf)) / ref
    delta = max(1e-8, 1e-7 * first)
    if family == "weibull3":
        floor = 0 if location_min is None else number(location_min, "三参数位置下限") / ref
        if floor >= first - delta:
            raise ValueError("三参数威布尔的位置下限须小于首个失效观测上界")
    else:
        floor = -10
    bounds_all = {"scale": (-23, 12), "shape": ((0 if family == "weibull3" and method == "mle" else -7), 7),
                  "loc": (floor, first - delta) if family == "weibull3" else (-20, 20)}
    bounds = [bounds_all[k] for k in keys]

    def unpack(theta):
        return {k: float(v if k == "loc" else np.exp(v)) for k, v in zip(keys, theta)}

    def freeze(p):
        return dist(*((p["shape"],) if "shape" in p else ()), loc=p.get("loc", 0), scale=p["scale"])

    if method == "ls":
        ex, ey = points if points is not None else empirical(lo, hi)
        use = (ey > 1e-9) & (ey < 1 - 1e-9)
        if len(np.unique(ex[use])) < len(keys):
            raise ValueError("最小二乘所需的不同概率绘图点不足")
        ex, ey = ex[use] / ref, ey[use]

    def objective(theta):
        rv = freeze(unpack(theta))
        with np.errstate(all="ignore"):
            loss = -likelihood(rv, lower, upper) if method == "mle" else np.sum((rv.cdf(ex) - ey)**2)
        return float(loss) if np.isfinite(loss) else 1e30

    values = finite / ref
    typical = float(np.median(values))
    guesses = [{"shape": np.log(s), "scale": np.log(max(typical, .05)),
                "loc": (floor + (first - delta - floor) * fraction) if family == "weibull3" else typical}
               for s, fraction in [(1.25, .02), (2.5, .35), (4.0, .8)]]
    if family == "normal":
        guesses[0]["scale"] = np.log(max(np.std(values), .03))
    if family != "weibull3":
        guesses = guesses[:2] if "shape" in keys else guesses[:1]
    best = None
    for guess in guesses:
        start = [np.clip(guess[k], *b) for k, b in zip(keys, bounds)]
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            fitted = optimize.minimize(objective, start, bounds=bounds, method="L-BFGS-B",
                                       options={"maxiter": 400, "ftol": 1e-12})
            if not fitted.success or fitted.fun > 1e25:
                fitted = optimize.minimize(objective, start, bounds=bounds, method="Powell",
                                           options={"maxiter": 400, "ftol": 1e-10})
        if fitted.success and np.isfinite(fitted.fun) and fitted.fun < 1e25 and (
            best is None or fitted.fun < best.fun
        ):
            best = fitted
    if best is None:
        raise ValueError("参数估计未收敛，请检查分布支持范围和数据")
    p = unpack(best.x)
    p["scale"] *= ref
    if "loc" in p:
        p["loc"] *= ref
    return p, freeze(p)


def ks_complete(rv, data):
    z = rv.cdf(np.sort(data))
    uniform = np.arange(1, len(z) + 1) / len(z)
    return float(max(np.max(uniform - z), np.max(z - uniform + 1 / len(z))))


def observation_rule(data, lo, hi):
    if np.all(lo == hi):
        return "complete", None
    mode = data.get("testDesign", "auto")
    if mode == "auto":
        censored = lo[np.isinf(hi)]
        if len(censored) and len(np.unique(censored)) == 1 and np.all((lo == hi) | np.isinf(hi)):
            mode = "fixed"
    if mode == "fixed":
        inferred = lo[np.isinf(hi)]
        end = number(data.get("testEnd") or (inferred[0] if len(inferred) else None), "试验截止时间", 1e-12)
        if np.any((lo == hi) & (lo > end)) or np.any(np.isinf(hi) & ~np.isclose(lo, end)) or np.any(
            (lo != hi) & np.isfinite(hi)
        ):
            raise ValueError("记录与统一截止时间不一致")
        return "fixed", end
    if mode == "inspection":
        schedule = np.asarray([number(t, "巡检时点", 1e-12) for t in data.get("inspection", [])])
        if len(schedule) < 2 or np.any(np.diff(schedule) <= 0):
            raise ValueError("请输入至少两个严格递增的巡检时点")
        edges = np.r_[0, schedule]
        for left, right in zip(lo, hi):
            if np.isinf(right):
                valid = np.isclose(left, edges[-1])
            else:
                valid = np.any(np.isclose(edges[:-1], left) & np.isclose(edges[1:], right))
            if not valid:
                raise ValueError("记录与巡检计划不一致，区间须对应相邻巡检时点")
        return "inspection", edges
    return "unknown", None


def test_fit(family, rv, lo, hi, method, rule, count, rng, report, location_min=None):
    design, schedule = rule
    if count == 0 or design == "unknown":
        return {"ks": None, "ksP": None, "chi": None, "chiP": None, "boot": 0,
                "testNote": "未请求检验。" if not count else "缺少可复现的删失观察规则。"}
    if design == "inspection" and rv.cdf(0) > 1e-7:
        return {"ks": None, "ksP": None, "chi": None, "chiP": None, "boot": 0,
                "testNote": "巡检从零时开始，当前分布存在负寿命概率，无法按此观察规则校准。"}
    n = len(lo)
    cells = min(10, n // 5)
    chi_possible = cells >= len(FAMILIES[family][2]) + 2
    if design == "inspection":
        chi_possible = chi_possible and len(schedule) >= len(FAMILIES[family][2]) + 2

    def merge_chi(observed, expected):
        pairs = []
        obs = exp = 0.0
        for a, b in zip(observed, expected):
            obs, exp = obs + a, exp + b
            if exp >= 5:
                pairs.append([obs, exp])
                obs = exp = 0.0
        if exp and pairs:
            pairs[-1][0] += obs
            pairs[-1][1] += exp
        if len(pairs) <= len(FAMILIES[family][2]) + 1:
            return None
        observed, expected = np.asarray(pairs).T
        return float(stats.chisquare(observed, expected * (observed.sum() / expected.sum())).statistic)

    def test_stats(fitted, l, h):
        if design == "complete":
            z = fitted.cdf(l)
            chi = merge_chi(np.histogram(z, np.linspace(0, 1, cells + 1))[0],
                            np.full(cells, n / cells)) if chi_possible else None
            return ks_complete(fitted, l), chi
        if design == "fixed":
            exact = l == h
            z = np.sort(fitted.cdf(l[exact]))
            pos = np.arange(1, len(z) + 1) / n
            edge = float(fitted.cdf(schedule))
            ks = float(max(np.max(np.abs(z - pos), initial=0),
                           np.max(np.abs(z - pos + 1 / n), initial=0), abs(exact.mean() - edge)))
            if chi_possible:
                bin_edges = np.linspace(0, edge, cells)
                observed = np.r_[np.histogram(z, bin_edges)[0], (~exact).sum()]
                expected = n * np.r_[np.diff(bin_edges), 1 - edge]
                chi = merge_chi(observed, expected)
            else:
                chi = None
            return ks, chi
        frequencies = np.asarray([np.isclose(h, v).sum() for v in schedule[1:]] + [np.isinf(h).sum()])
        cdf = fitted.cdf(schedule[1:])
        expected = n * np.diff(np.r_[0, cdf, 1])
        ks = float(np.max(np.abs(np.cumsum(frequencies)[:-1] / n - cdf)))
        return ks, merge_chi(frequencies, expected) if chi_possible else None

    ks, chi = test_stats(rv, lo, hi)
    k_values, c_values = [], []
    for i in range(count):
        report((i + 1) / count)
        draws = rv.rvs(size=n, random_state=rng)
        if design == "complete":
            left = right = draws
        elif design == "fixed":
            left = np.minimum(draws, schedule)
            right = np.where(draws > schedule, np.inf, draws)
        else:
            j = np.searchsorted(schedule[1:], draws, side="left")
            left, right = schedule[j], np.r_[schedule[1:], np.inf][j]
        try:
            _, fitted = estimate(family, left, right, method, location_min=location_min)
            a, b = test_stats(fitted, left, right)
        except (ValueError, FloatingPointError):
            continue
        k_values.append(a)
        if b is not None:
            c_values.append(b)

    def pvalue(observed, simulated):
        if observed is None or len(simulated) < max(20, count * .8):
            return None
        return (1 + np.sum(np.asarray(simulated) >= observed)) / (len(simulated) + 1)

    return {"ks": ks, "ksP": pvalue(ks, k_values), "chi": chi, "chiP": pvalue(chi, c_values),
            "boot": len(k_values),
            "testNote": ("经典 K–S 统计量" if design == "complete" else "与观察规则匹配的 K–S 型统计量")
            + "，参数 Bootstrap 校准。卡方合并期望频数不足的组。空白表示有效分组或重拟合次数不足。"}


def fit(data, progress=lambda *_: None):
    lo, hi = samples(data.get("rows", []))
    if not np.any(np.isfinite(hi)):
        raise ValueError("需要至少一条可定位失效时间的记录")
    selected = data.get("families", list(FAMILIES))
    if not selected or any(f not in FAMILIES for f in selected):
        raise ValueError("请选择有效候选分布")
    method = data.get("method", "mle")
    if method not in ("mle", "ls"):
        raise ValueError("未知估计方法")
    rounds = integer(data.get("bootstrap", 0), "Bootstrap 次数", 0, 1000)
    if 0 < rounds < 25:
        raise ValueError("Bootstrap 次数须为 0 或至少 25")
    rng = np.random.default_rng(integer(data.get("seed", 42), "随机种子", 0, 2**32 - 1))
    design = observation_rule(data, lo, hi) if rounds else ("unknown", None)
    ex, ey = empirical(lo, hi)
    bridge = (ex, ey)
    x = np.linspace(0, max(np.max(lo), np.max(hi[np.isfinite(hi)])) * 1.2 + 1e-10, 200)
    fit_rows, rejected, curves = [], [], {}
    weibull = None
    location_min = data.get("locationMin")
    for i, family in enumerate(dict.fromkeys(selected)):
        progress(i / len(selected), f"拟合{FAMILIES[family][0]}")
        try:
            p, rv = estimate(family, lo, hi, method, bridge, location_min)
            ll = likelihood(rv, lo, hi)
            if not np.isfinite(ll):
                raise ValueError("该参数组合的观测似然为零")
            k = len(p)
            aic = 2 * k - 2 * ll
            ls_dist = float(np.sqrt(np.mean((rv.cdf(ex) - ey)**2))) if len(ex) else None
            test = test_fit(family, rv, lo, hi, method, design, rounds, rng,
                            lambda f: progress((i + .96 * f) / len(selected), f"检验{FAMILIES[family][0]}"),
                            location_min)
            note = ""
            if family == "weibull3":
                note = "MLE 约束形状 β≥1，位置范围低于首个失效观测上界。"
                if method == "ls":
                    note = "位置范围低于首个失效观测上界。"
                first = np.min(hi[np.isfinite(hi)])
                if (method == "mle" and p["shape"] < 1.00001) or first - p["loc"] < max(first, 1) * 1e-5:
                    note += " 参数接近约束边界。"
            if rv.support()[0] < 0:
                note += f" 原始模型的 P(T≤0)={rv.cdf(0):.3g}。系统计算支持显式条件化。"
            fit_rows.append({"family": family, "name": FAMILIES[family][0], "params": p,
                             "logLik": ll, "aic": aic if method == "mle" else None,
                             "aicc": aic + 2 * k * (k + 1) / (len(lo) - k - 1)
                             if method == "mle" and len(lo) > k + 1 else None,
                             "rmse": ls_dist, "notes": note, **test})
            curves[FAMILIES[family][0]] = rv.cdf(x)
            if family == "weibull":
                weibull = (p, rv)
            elif family == "weibull3" and weibull is None:
                weibull = (p, rv)
        except (ValueError, FloatingPointError) as error:
            rejected.append(f"{FAMILIES[family][0]}：{error}")
    if not fit_rows:
        raise ValueError("；".join(rejected))
    key = ("aicc" if all(row["aicc"] is not None for row in fit_rows) else "aic") if method == "mle" else "rmse"
    fit_rows.sort(key=lambda row: row[key] if row[key] is not None else math.inf)
    alpha = number(data.get("alpha", .05), "显著性水平", .001, .25)
    eligible = [row for row in fit_rows if all(row[k] is None or row[k] >= alpha for k in ("ksP", "chiP"))]
    recommended = eligible[0] if eligible else None
    charts = [chart("拟合累积分布 F(t)", x, curves,
                    points={"经验分布": list(zip(ex, ey))}, probability=True)]
    if weibull:
        p, rv = weibull
        offset = p.get("loc", 0)
        use = (ex > offset) & (ey > 0) & (ey < 1)
        if np.any(use):
            xx = np.log(ex[use] - offset)
            yy = np.log(-np.log1p(-ey[use]))
            axis = np.linspace(np.min(xx), np.max(xx), 100)
            charts.append(chart("威布尔概率纸", axis,
                                {"拟合直线": p["shape"] * (axis - np.log(p["scale"]))},
                                "ln(t − γ)", ylabel="ln[−ln(1−F)]", points={"观测点": list(zip(xx, yy))},
                                weibullPaper=True))
    progress(1, "拟合完成")
    return {"metrics": {"样本量": len(lo), "精确失效": int(np.sum(lo == hi)),
                        "右删失": int(np.sum(np.isinf(hi))), "区间删失": int(np.sum((lo != hi) & np.isfinite(hi)))},
            "fits": fit_rows, "recommended": recommended["family"] if recommended else None,
            "charts": charts, "criterion": key.upper(),
            "notes": [f"候选按 {key.upper()} 排序，推荐时排除任一已出值检验在 α={alpha:g} 下拒绝的模型。"
                      if recommended else f"所有有效候选均有检验在 α={alpha:g} 下拒绝。", *rejected]}
