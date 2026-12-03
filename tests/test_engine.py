"""Independent teaching answers and complete-data/edge case regressions."""

import base64
import io
import math
import unittest
from zipfile import ZipFile

import numpy as np
from openpyxl import load_workbook

from engine import design, fault_tree, files, life, markov, report, systems
from server import plain


def specimen(kind, lo, hi=""):
    return {"id": str(lo), "kind": kind, "lo": lo, "hi": hi}


NIST = [specimen("exact", t) for t in [54, 187, 216, 240, 244, 335, 361, 373, 375, 386]] + [
    specimen("right", 500) for _ in range(10)
]


def component(id, rate):
    return {"id": id, "name": id, "kind": "component",
            "spec": {"family": "exp", "params": {"scale": 1 / rate}}}


def event(id, p):
    return {"id": id, "kind": "event", "event": id, "probability": p}


class ReliabilityTests(unittest.TestCase):
    def test_indicators_exponential(self):
        result = life.indicators({"time": 100, "horizon": 1000, "repairRate": .018,
                                  "spec": {"family": "exp", "params": {"scale": 500}}})["metrics"]
        self.assertAlmostEqual(result["R(t)"], math.exp(-.2))
        self.assertAlmostEqual(result["λ(t)"], .002)
        self.assertAlmostEqual(result["MTTF"], 500)
        self.assertAlmostEqual(result["稳态可用度"], .9)

    def test_nist_fit(self):
        result = life.fit({"rows": NIST, "families": ["weibull"], "bootstrap": 0})
        fit = result["fits"][0]
        self.assertAlmostEqual(fit["params"]["shape"], 1.7208, places=3)
        self.assertAlmostEqual(fit["params"]["scale"], 606.528, delta=.02)
        self.assertAlmostEqual(fit["logLik"], -75.135, delta=.001)
        self.assertEqual("威布尔概率纸", result["charts"][1]["title"])

    def test_families_and_least_squares(self):
        rows = [specimen("exact", t) for t in [13, 20, 21, 34, 43, 55, 63, 120, 150, 200, 240, 330]]
        for method in ["mle", "ls"]:
            result = life.fit({"rows": rows, "method": method})
            self.assertEqual(len(result["fits"]), 6)

    def test_right_and_interval_likelihood(self):
        rv = life.model({"family": "exp", "params": {"scale": 10}})
        lo, hi = life.samples([specimen("exact", 3), specimen("right", 12), specimen("interval", 2, 5)])
        expected = math.log(.1 * math.exp(-.3) * math.exp(-1.2) * (math.exp(-.2) - math.exp(-.5)))
        self.assertAlmostEqual(life.likelihood(rv, lo, hi), expected)
        q = life.fit({"rows": [specimen("interval", 0, 3), specimen("interval", 3, 6), specimen("right", 6)],
                      "method": "mle", "families": ["exp"]})
        self.assertGreater(q["fits"][0]["params"]["scale"], 1)

    def test_goodness_calibrates_refits(self):
        samples = np.random.default_rng(13).exponential(50, size=60)
        complete = [specimen("exact", t) for t in samples]
        result = life.fit({"rows": complete, "families": ["exp"], "bootstrap": 25})
        self.assertIn(result["fits"][0]["ksP"], np.arange(1, 27) / 26)
        self.assertIsNotNone(result["fits"][0]["chiP"])
        fixed = [specimen("exact", t) if t <= 60 else specimen("right", 60) for t in samples]
        result = life.fit({"rows": fixed, "families": ["exp"], "bootstrap": 25})
        self.assertIsNotNone(result["fits"][0]["ksP"])
        schedule = [20, 40, 60, 80, 100]
        edges = [0] + schedule
        interval = [specimen("interval", edges[i], schedule[i]) if i < len(schedule) else specimen("right", 100)
                    for i in np.searchsorted(schedule, samples)]
        result = life.fit({"rows": interval, "families": ["exp"], "bootstrap": 25,
                           "inspection": schedule, "testDesign": "inspection"})
        self.assertIsNotNone(result["fits"][0]["ksP"])

    def test_vote_series_hot_and_mix(self):
        rate = -math.log(.9) / 100
        components = [component(i, rate) for i in "ABC"]
        root = {"id": "S", "kind": "vote", "k": 2, "children": components}
        result = systems.rbd({"root": root, "time": 100, "horizon": 600})["metrics"]
        self.assertAlmostEqual(result["系统可靠度"], .972)
        self.assertAlmostEqual(result["系统 MTTF"], (1 / 2 + 1 / 3) / rate, places=6)
        root["kind"] = "series"
        self.assertAlmostEqual(systems.rbd({"root": root, "time": 100, "horizon": 600})["metrics"]["系统可靠度"], .729)
        root["kind"] = "hot"
        self.assertAlmostEqual(systems.rbd({"root": root, "time": 100, "horizon": 600})["metrics"]["系统可靠度"], .999)
        root["kind"] = "series"
        root["children"] = [components[0], {"id": "P", "kind": "parallel", "children": components[1:]}]
        self.assertAlmostEqual(systems.rbd({"root": root, "time": 100, "horizon": 600})["metrics"]["系统可靠度"], .891)

    def test_cold_standby(self):
        root = {"id": "S", "kind": "cold", "coverage": .8, "children": [component("a", .01), component("b", .01)]}
        result = systems.rbd({"root": root, "time": 100, "horizon": 300})["metrics"]
        self.assertAlmostEqual(result["系统可靠度"], 1.8 * math.exp(-1))
        self.assertAlmostEqual(result["系统 MTTF"], 180)
        for index, child in enumerate(root["children"]):
            child["spec"] = {"family": "weibull", "params": {"shape": 1, "scale": 100}}
        result = systems.rbd({"root": root, "time": 100, "horizon": 300})["metrics"]
        self.assertAlmostEqual(result["系统可靠度"], 1.8 * math.exp(-1), places=6)

    def test_fta_with_repeated_event_and_xor(self):
        a, b, c = event("A", .1), event("B", .2), event("C", .03)
        root = {"kind": "or", "children": [{"kind": "and", "children": [a, b]}, c]}
        result = fault_tree.fault_tree({"root": root})
        self.assertAlmostEqual(result["metrics"]["顶事件精确概率"], .0494)
        self.assertAlmostEqual(result["metrics"]["割集概率之和（并集上界）"], .05)
        self.assertEqual([row["event"] for row in result["importance"]], ["C", "A", "B"])
        root["children"].append(a)
        self.assertAlmostEqual(fault_tree.fault_tree({"root": root})["metrics"]["顶事件精确概率"], .127)
        root = {"kind": "xor", "children": [a, b]}
        out = fault_tree.fault_tree({"root": root})
        self.assertAlmostEqual(out["metrics"]["顶事件精确概率"], .26)
        self.assertEqual(len(out["cuts"]), 2)
        self.assertTrue(any(not v["fails"] for row in out["cuts"] for v in row["terms"]))

    def test_markov_stationary_and_reducible(self):
        states = [{"name": "正常", "up": True, "initial": 1}, {"name": "故障", "up": False, "initial": 0}]
        result = markov.analyze({"states": states, "matrix": [[-.01, .01], [.09, -.09]], "time": 10, "horizon": 20})
        m = result["metrics"]
        self.assertAlmostEqual(m["稳态可用度"], .9)
        self.assertAlmostEqual(m["瞬时可用度"], .9 + .1 * math.exp(-1))
        self.assertAlmostEqual(m["首次失效可靠度"], math.exp(-.1))
        states.append({"name": "降级", "up": True, "initial": 0})
        result = markov.analyze({"states": states, "matrix": [[0, .2, .8], [0, 0, 0], [0, 0, 0]],
                                 "time": 10, "horizon": 20})
        self.assertAlmostEqual(result["metrics"]["稳态可用度"], .8)
        self.assertAlmostEqual(result["metrics"]["长期可靠度极限"], .8)

    def test_simulation_repeatable(self):
        rate = -math.log(.9) / 100
        root = {"id": "S", "kind": "vote", "k": 2, "children": [component(i, rate) for i in "ABC"]}
        opts = {"root": root, "time": 100, "horizon": 500, "count": 30000, "seed": 42}
        a, b = (systems.simulate(opts)["metrics"] for _ in range(2))
        self.assertEqual(a, b)
        self.assertLess(abs(a["任务可靠度"] - .972), .006)

    def test_fmea_and_allocation_prediction(self):
        rows = [{"mode": "过热", "s": 8, "o": 4, "d": 5}, {"mode": "振动", "s": 6, "o": 3, "d": 2}]
        self.assertEqual(design.fmea({"rows": rows})["fmea"][0]["rpn"], 160)
        parts = [{"name": "电源", "parts": 2, "importance": .5}, {"name": "控制", "parts": 3, "importance": 1}]
        m = design.allocate({"time": 100, "target": .96, "method": "agree", "rows": parts})["metrics"]
        self.assertAlmostEqual(m["分配校核可靠度"], .96)
        self.assertAlmostEqual(m["重要度调整系数"], 5 / 7)
        part = {"name": "元件", "count": 5, "base": .4, "quality": 2, "environment": 1,
                "temperature": 2, "stress": 1.5}
        for method, rate in [("count", 4), ("stress", 12)]:
            rs = design.predict({"method": method, "time": 1000, "rows": [part]})
            self.assertAlmostEqual(rs["metrics"]["总预计失效率（每百万小时）"], rate)
        part.update(tempRef=25, tempOp=25, activation=.6, stressRatio=2, stressExponent=2)
        rs = design.predict({"method": "stress", "stressModel": "acceleration", "time": 1000, "rows": [part]})
        self.assertAlmostEqual(rs["metrics"]["总预计失效率（每百万小时）"], 16)

    def test_csv_excel_roundtrip_and_reports(self):
        rows = [specimen("exact", 5), specimen("right", 7), specimen("interval", 9, 12)]
        for kind in ["csv", "xlsx"]:
            raw, _, name = files.data_export({"rows": rows, "format": kind, "unit": "小时"})
            matches = files.data_import({"name": name, "bytes": base64.b64encode(raw).decode("ascii"),
                                         "map": {"id": 0, "kind": 1, "lo": 2, "hi": 3, "unit": 4}})
            self.assertEqual(matches["rows"], rows)
            self.assertEqual(matches["unit"], "小时")
            if kind == "xlsx":
                self.assertEqual(load_workbook(io.BytesIO(raw)).active["A1"].value, "试验编号")
        snapshot = {"title": "可靠性分析", "summary": "教学示例", "sections": [{
            "title": "寿命分布拟合", "context": ["内置 NIST 教学示例"], "formulas": ["R(t) = 1 − F(t)"],
            "result": plain(life.fit({"rows": NIST, "families": ["weibull"]})),
        }]}
        pdf, _, _ = report.export({**snapshot, "format": "pdf"})
        self.assertTrue(pdf.startswith(b"%PDF"))
        doc, _, _ = report.export({**snapshot, "format": "docx"})
        with ZipFile(io.BytesIO(doc)) as zipped:
            self.assertIn("word/media/image1.png", zipped.namelist())
            self.assertIn("寿命分布拟合", zipped.read("word/document.xml").decode("utf-8"))


if __name__ == "__main__":
    unittest.main()
