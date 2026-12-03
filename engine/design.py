"""Classroom reliability allocation, parts prediction, and FMEA."""

import math

from scipy.constants import physical_constants

from .life import chart, integer, number


def fmea(data):
    rows = data.get("rows", [])
    high = integer(data.get("high", 150), "高风险阈值", 1, 1000)
    medium = integer(data.get("medium", 80), "中风险阈值", 1, high)
    if not rows:
        raise ValueError("请先添加至少一条失效模式")
    results = []
    for i, row in enumerate(rows, 1):
        if not str(row.get("mode", "")).strip():
            raise ValueError(f"第 {i} 行失效模式不能为空")
        s, o, d = (integer(row.get(k), f"第 {i} 行 {k.upper()}", 1, 10) for k in ("s", "o", "d"))
        rpn = s * o * d
        result = {k: str(row.get(k, "")) for k in ("item", "mode", "effect", "cause", "control")}
        result.update(s=s, o=o, d=d, rpn=rpn, risk="高" if rpn >= high else ("中" if rpn >= medium else "低"))
        results.append(result)
    results.sort(key=lambda row: (-row["rpn"], -row["s"]))
    return {"metrics": {"失效模式": len(results), "最高 RPN": results[0]["rpn"],
                        "高风险项": sum(row["risk"] == "高" for row in results)},
            "fmea": results, "charts": [], "notes": [f"高风险 RPN ≥ {high}，中风险 RPN ≥ {medium}。同 RPN 按严重度降序。"]}


def allocate(data):
    method = data.get("method")
    if method not in ("equal", "agree", "score"):
        raise ValueError("未知分配方法")
    time = number(data.get("time"), "任务时间", 1e-10)
    reliability = number(data.get("target"), "系统可靠度目标", 1e-15, 1)
    rows = data.get("rows", [])
    if not rows:
        raise ValueError("请添加子系统")
    scores, base = [], []
    rate = -math.log(reliability) / time
    for i, row in enumerate(rows, 1):
        if method == "agree":
            n = integer(row.get("parts"), f"第 {i} 行元件数", 1, 1000000)
            w = number(row.get("importance"), f"第 {i} 行重要度", 1e-10, 1)
            base.append(n)
            scores.append(n / w)
        elif method == "score":
            factors = [number(row.get(k), f"第 {i} 行评分", 1, 10)
                       for k in ("complexity", "technology", "environment", "duty")]
            scores.append(math.prod(factors))
        else:
            scores.append(1.0)
    weights = [v / sum(scores) for v in scores]
    adjustment = sum(base) / sum(scores) if method == "agree" else None
    result = [{"name": str(row.get("name") or f"子系统 {i}"), "score": raw, "weight": weight,
               "rate": rate * weight, "reliability": math.exp(-time * rate * weight)}
              for i, (row, raw, weight) in enumerate(zip(rows, scores, weights), 1)]
    return {"metrics": {"系统可靠度目标": reliability, "系统分配失效率": rate,
                        "分配校核可靠度": math.prod(row["reliability"] for row in result),
                        "重要度调整系数": adjustment},
            "allocation": result, "charts": [],
            "notes": ["独立串联系统、恒定失效率、相同任务时长。",
                      {"equal": "等分配以等权重分配失效率。",
                       "agree": "课程 AGREE 先按元件数分配，再除以重要度后整体归一化。",
                       "score": "评分分配以复杂度、技术成熟度风险、环境严酷度和工作负荷评分之积为权重。"}[method]]}


def predict(data):
    mode = data.get("method")
    if mode not in ("count", "stress"):
        raise ValueError("未知预计方法")
    stress_model = data.get("stressModel", "manual")
    if stress_model not in ("manual", "acceleration"):
        raise ValueError("未知应力系数模型")
    time = number(data.get("time"), "任务时间", 0)
    rows = data.get("rows", [])
    if not rows:
        raise ValueError("请添加元件类别")
    items = []
    for i, row in enumerate(rows, 1):
        label = f"第 {i} 行"
        count = integer(row.get("count"), label + "数量", 1, 1000000)
        base = number(row.get("base"), label + "基准失效率（每百万小时）", 0, 1e12)
        keys = ["quality"] if mode == "count" else ["quality", "environment"]
        values = [number(row.get(k), label + "修正因子", 1e-10, 1e6) for k in keys]
        if mode == "stress" and stress_model == "manual":
            values.extend(number(row.get(k), label + "修正因子", 1e-10, 1e6) for k in ("temperature", "stress"))
        elif mode == "stress":
            t_ref = number(row.get("tempRef"), label + "基准温度", -273.14) + 273.15
            t_op = number(row.get("tempOp"), label + "工作温度", -273.14) + 273.15
            e_a = number(row.get("activation"), label + "活化能（eV）", 0, 10)
            ratio = number(row.get("stressRatio"), label + "工作与基准应力比", 1e-8, 1000)
            exponent = number(row.get("stressExponent"), label + "应力指数", 0, 50)
            k = physical_constants["Boltzmann constant in eV/K"][0]
            log_temp = e_a / k * (1 / t_ref - 1 / t_op)
            log_stress = exponent * math.log(ratio)
            if max(abs(log_temp), abs(log_stress)) > 100:
                raise ValueError(label + "应力加速系数过大或过小，请检查工况及模型适用范围")
            values.extend([math.exp(log_temp), math.exp(log_stress)])
        total = count * base * math.prod(values)
        items.append({"name": str(row.get("name", "")), "count": count, "base": base,
                      "factor": math.prod(values), "rate": total, "source": str(row.get("source", ""))})
    total = sum(item["rate"] for item in items)
    return {"metrics": {"总预计失效率（每百万小时）": total, "预计任务可靠度": math.exp(-total * time / 1e6),
                        "预计 MTTF（小时）": 1e6 / total if total else None},
            "prediction": items, "charts": [],
            "notes": ["独立串联系统和恒定失效率。元件类别的基准失效率按每百万小时输入。",
                      "计数法采用数量 × 对应环境基准失效率 × 质量因子。"
                      if mode == "count" else "应力分析按类别基准值与质量、环境、温度和应力系数计算。",
                      *(["温度系数采用 Arrhenius 模型，温度换算为 Kelvin。应力系数采用工作与基准应力比的幂函数。"]
                        if mode == "stress" and stress_model == "acceleration" else [])]}
