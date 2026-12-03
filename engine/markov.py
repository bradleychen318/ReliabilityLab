"""Continuous-time Markov chains, first passage, and long-run mixtures."""

import numpy as np
from scipy import linalg, sparse
from scipy.sparse.csgraph import connected_components

from .life import chart, number


def limiting_probabilities(q, initial):
    count, labels = connected_components(sparse.csr_matrix(q > 0), directed=True,
                                         connection="strong", return_labels=True)
    closed = []
    for j in range(count):
        a, b = np.flatnonzero(labels == j), np.flatnonzero(labels != j)
        if not np.any(q[np.ix_(a, b)] > 0):
            closed.append(a)
    transient = np.setdiff1d(np.arange(len(q)), np.concatenate(closed))
    final = np.zeros(len(q))
    for group in closed:
        w = initial[group].sum()
        if len(transient):
            qt = q[np.ix_(transient, transient)]
            exits = q[np.ix_(transient, group)].sum(axis=1)
            hit = linalg.solve(-qt, exits)
            w += initial[transient] @ hit
        sub = q[np.ix_(group, group)].T.copy()
        rhs = np.zeros(len(group))
        sub[-1] = 1
        rhs[-1] = 1
        p = linalg.solve(sub, rhs)
        final[group] = w * p
    return np.clip(final, 0, 1), len(closed)


def analyze(data):
    states = data.get("states", [])
    n = len(states)
    if not 1 <= n <= 24 or len({s["name"].strip() for s in states}) != n or any(
        not s["name"].strip() for s in states
    ):
        raise ValueError("请输入 1–24 个名称非空且互不重复的状态")
    try:
        q = np.asarray(data.get("matrix"), dtype=float)
    except (ValueError, TypeError):
        raise ValueError("转移率矩阵须为数字") from None
    if q.shape != (n, n) or not np.isfinite(q).all():
        raise ValueError("转移率矩阵须与状态数匹配且全部为有限值")
    diag = np.diag(q).copy()
    if np.max(np.abs(q)) > 1e10:
        raise ValueError("转移率过大，请调整时间单位")
    np.fill_diagonal(q, 0)
    if np.any(q < 0):
        raise ValueError("非对角转移率须非负")
    out = q.sum(axis=1)
    if data.get("explicitDiagonal") and not np.allclose(diag, -out, rtol=1e-9, atol=1e-13):
        raise ValueError("生成矩阵各行之和须为零")
    np.fill_diagonal(q, -out)
    work = np.array([bool(s.get("up")) for s in states])
    p0 = np.array([number(s.get("initial"), "初始状态概率", 0, 1) for s in states])
    if not np.isclose(p0.sum(), 1, atol=1e-10, rtol=0):
        raise ValueError("初始状态概率之和须为 1")
    time = number(data.get("time"), "任务时间", 0)
    horizon = number(data.get("horizon"), "曲线终点", max(time, 1e-8))
    if np.max(out, initial=0) * horizon > 1e12:
        raise ValueError("转移率与时间尺度差距过大，请缩短曲线终点")
    t = np.unique(np.r_[np.linspace(0, horizon, 121), time])
    ratescale = np.max(out, initial=0)
    stable, classes = limiting_probabilities(q / ratescale if ratescale else q, p0)
    pt = np.array([p0 @ linalg.expm(q * x) for x in t])
    pt = np.clip(pt, 0, 1)

    # Removing transitions out of failed states yields first-passage reliability:
    # mass cannot return from a prior failure.
    if work.any():
        q_up = q[np.ix_(work, work)]
        reliability = np.array([(p0[work] @ linalg.expm(q_up * x)).sum() for x in t])
    else:
        reliability = np.zeros_like(t)
    absorbing = q.copy()
    absorbing[~work] = 0
    forever, _ = limiting_probabilities(absorbing / ratescale if ratescale else absorbing, p0)
    avail = pt[:, work].sum(axis=1)
    at = np.searchsorted(t, time)
    return {"metrics": {"任务时间": time, "瞬时可用度": avail[at], "稳态可用度": stable[work].sum(),
                        "首次失效可靠度": reliability[at], "长期可靠度极限": forever[work].sum(),
                        "闭常返类数": classes},
            "matrix": q.tolist(),
            "stateResults": [{"name": s["name"], "transient": pt[at, i], "steady": stable[i]}
                             for i, s in enumerate(states)],
            "charts": [chart("系统可用度与可靠度", t, {"可用度 A(t)": avail, "可靠度 R(t)": reliability},
                             probability=True),
                       chart("状态概率随时间变化", t, {s["name"]: pt[:, i] for i, s in enumerate(states)},
                             probability=True)],
            "notes": ["工作状态概率之和为可用度。首次失效可靠度由工作子矩阵求解，已失效概率质量不会回流。",
                      "存在多个闭常返类，稳态按初始分布与各类到达概率加权。"
                      if classes > 1 else "单一闭常返类决定长期分布。"]}
