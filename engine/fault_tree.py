"""Reduced ordered BDD evaluation and minimal Boolean implicants."""

from functools import lru_cache
from itertools import combinations

from .life import integer, number


class DecisionDiagram:
    """Terminals are 0 and 1. Each nonterminal stores variable, low, high."""

    def __init__(self):
        self.nodes = [None, None]
        self.unique = {}
        self.cache = {}

    def make(self, variable, low, high):
        if low == high:
            return low
        key = variable, low, high
        if key not in self.unique:
            if len(self.nodes) >= 120000:
                raise ValueError("故障树决策图超过 120,000 个节点，请简化模型")
            self.unique[key] = len(self.nodes)
            self.nodes.append(key)
        return self.unique[key]

    def combine(self, op, a, b):
        if a < 2 and b < 2:
            return {"and": a & b, "or": a | b, "xor": a ^ b}[op]
        if a == b:
            return 0 if op == "xor" else a
        if op == "and" and (a == 0 or b == 0):
            return 0
        if op == "or" and (a == 1 or b == 1):
            return 1
        key = op, min(a, b), max(a, b)
        if key not in self.cache:
            va = self.nodes[a][0] if a > 1 else float("inf")
            vb = self.nodes[b][0] if b > 1 else float("inf")
            v = min(va, vb)
            _, al, ah = self.nodes[a] if va == v else (v, a, a)
            _, bl, bh = self.nodes[b] if vb == v else (v, b, b)
            self.cache[key] = self.make(v, self.combine(op, al, bl), self.combine(op, ah, bh))
        return self.cache[key]

    def at_least(self, members, k):
        threshold = [1] + [0] * k
        for value in members:
            for j in range(k, 0, -1):
                threshold[j] = self.combine("or", threshold[j], self.combine("and", threshold[j - 1], value))
        return threshold[k]

    def probability(self, root, probabilities):
        @lru_cache(None)
        def evaluate(current):
            if current < 2:
                return float(current)
            v, lo, hi = self.nodes[current]
            p = probabilities[v]
            return (1 - p) * evaluate(lo) + p * evaluate(hi)
        return evaluate(root)

    def cube(self, terms):
        current = 1
        for variable, fail in sorted(terms, reverse=True):
            current = self.make(variable, 0, current) if fail else self.make(variable, current, 0)
        return current

    def prime_implicants(self, root, coherent, limit=1500):
        """Shannon decomposition, followed by removal of subsumed terms."""
        @lru_cache(None)
        def collect(node):
            if node == 0:
                return ()
            if node == 1:
                return (frozenset(),)
            v, low, high = self.nodes[node]
            if coherent:
                candidates = [*collect(low), *(term | {(v, True)} for term in collect(high))]
            else:
                common = self.combine("and", low, high)
                candidates = [*collect(common), *(term | {(v, True)} for term in collect(high)),
                              *(term | {(v, False)} for term in collect(low))]
            minimal = []
            for term in sorted(set(candidates), key=lambda x: (len(x), sorted(x))):
                if not any(existing.issubset(term) for existing in minimal):
                    minimal.append(term)
                    if len(minimal) > limit:
                        raise ValueError("最小逻辑项超过 1,500 个")
            return tuple(minimal)
        return collect(root)


def fault_tree(data):
    root = data["root"]
    probabilities, names, ids = [], [], {}
    bdd = DecisionDiagram()
    noncoherent = False
    size = 0

    def compile_node(node, level):
        nonlocal noncoherent, size
        size += 1
        if level > 12 or size > 130:
            raise ValueError("故障树最多 130 个节点、12 层")
        kind = node.get("kind")
        if kind == "event":
            ident = str(node.get("event", "")).strip()
            if not ident:
                raise ValueError("基本事件 ID 不能为空")
            p = number(node.get("probability"), f"{ident}的失效概率", 0, 1)
            if ident in ids and probabilities[ids[ident]] != p:
                raise ValueError(f"重复事件 {ident} 的失效概率须一致")
            if ident not in ids:
                ids[ident] = len(probabilities)
                probabilities.append(p)
                names.append(ident)
            return bdd.make(ids[ident], 0, 1)
        children = node.get("children", [])
        if kind not in ("or", "and", "vote", "xor") or len(children) < 2:
            raise ValueError("逻辑门至少需要两个输入")
        args = [compile_node(child, level + 1) for child in children]
        if kind == "xor":
            noncoherent = True
            # Multi-input XOR is an odd-parity gate. The UI explains this.
            result = 0
            for arg in args:
                result = bdd.combine("xor", result, arg)
            return result
        threshold = len(args) if kind == "and" else (
            integer(node.get("k"), "故障表决阈值", 1, len(args)) if kind == "vote" else 1
        )
        return bdd.at_least(args, threshold)

    top = compile_node(root, 0)
    total = bdd.probability(top, probabilities)
    try:
        terms = bdd.prime_implicants(top, not noncoherent)
        cut_note = ""
    except ValueError as error:
        terms = None
        cut_note = str(error) + "。仍显示精确概率和适用的重要度。"
    cuts, sums = [], 0.0
    joined = [0] * len(names)
    if terms is not None:
        for term in terms:
            item = [{"event": names[v], "fails": fail} for v, fail in sorted(term)]
            probability = bdd.probability(bdd.cube(term), probabilities)
            sums += probability
            cuts.append({"terms": item, "probability": probability})
            if not noncoherent:
                for v, _ in term:
                    joined[v] = bdd.combine("or", joined[v], bdd.cube(term))
    importance = []
    for i, (ident, p) in enumerate(zip(names, probabilities)):
        p_yes, p_no = probabilities.copy(), probabilities.copy()
        p_yes[i], p_no[i] = 1.0, 0.0
        birnbaum = bdd.probability(top, p_yes) - bdd.probability(top, p_no)
        yes, no = [.5] * len(names), [.5] * len(names)
        yes[i], no[i] = 1.0, 0.0
        structural = bdd.probability(top, yes) - bdd.probability(top, no)
        importance.append({"event": ident, "probability": p, "structural": structural,
                           "birnbaum": birnbaum, "critical": p * birnbaum / total
                           if total and not noncoherent else None,
                           "fv": bdd.probability(joined[i], probabilities) / total
                           if total and not noncoherent and terms is not None else None})
    importance.sort(key=lambda row: abs(row["birnbaum"]), reverse=True)
    return {"metrics": {"顶事件精确概率": total, "割集概率之和（并集上界）": sums if terms is not None else None,
                        "近似与精确的差": max(0, sums - total) if terms is not None else None,
                        "基本事件数": len(names), "最小逻辑项数": len(cuts) if terms is not None else None},
            "cuts": cuts, "importance": importance, "noncoherent": noncoherent, "charts": [],
            "notes": ["独立基本事件，同一事件 ID 表示同一个随机变量。割集概率和可大于 1，适于稀有事件近似。",
                      "含异或门时最小项标记失效与成功，重要度显示带符号的 Birnbaum 和结构敏感度。"
                      if noncoherent else "临界重要度采用 qᵢIᴮᵢ/Q。Fussell–Vesely 用含该事件的割集并集概率除以 Q。",
                      *([cut_note] if cut_note else [])]}
