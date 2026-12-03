import csv
import json
import math
from pathlib import Path
import unittest

from scipy.stats import binom

from engine import course, life
from engine.browser import invoke


class CourseExercises(unittest.TestCase):
    def checked(self, name, **inputs):
        answer = course.run({"exercise":name, **inputs})
        serial = invoke("course",json.dumps({"exercise":name,**inputs}),lambda *_:None)
        self.assertEqual(json.loads(serial)["metrics"].keys(),answer["metrics"].keys())
        return answer

    def test_bridge_matches_course(self):
        answer=self.checked("network",start="S",finish="T",pivot=5,
                            edges="S,A,.9\nS,B,.9\nA,T,.95\nB,T,.95\nA,B,.8")
        m=answer["metrics"]
        self.assertAlmostEqual(m["系统精确可靠度"],.985815,places=12)
        self.assertAlmostEqual(m["课件下界"],(1-.01)*(1-.0025)*(1-.001)**2)
        self.assertAlmostEqual(m["课件上界"],.9979005296,places=6)
        self.assertEqual(len(answer["courseTable"]["rows"]),8)

    def test_duane_classroom_data(self):
        r="\n".join(f"50,{fails}" for fails in [24,17,9,5,3,2,1])
        m=self.checked("growth",records=r,time=350,goal=20)["metrics"]
        self.assertAlmostEqual(m["增长指数 b"],.53,places=2)
        self.assertAlmostEqual(m["外推瞬时 MTTF"],11,delta=.2)
        self.assertAlmostEqual(m["达到目标的累计试验时间"],1071,delta=20)

    def test_acceptance_plan_minimal_and_feasible(self):
        m=self.checked("acceptance",good=.95,bad=.8,alpha=.1,beta=.1,sequence="0,0,0,1")["metrics"]
        n,c=m["最小固定样本量"],m["最大接收失效数"]
        self.assertLessEqual(binom.sf(c,n,.05),.1)
        self.assertLessEqual(binom.cdf(c,n,.2),.1)
        for i in range(1,n):
            self.assertGreater(binom.cdf(binom.ppf(.9,i,.05),i,.2),.1)

    def test_test_plan(self):
        m=self.checked("test_plan",tested=20,failed=8,mean=55,time=72,confidence=.9,
                       observed="10,1\n20,1\n15,0")["metrics"]
        self.assertEqual(m["观察总试验时间 TTT"],45)
        self.assertEqual(m["指数 MTTF 估计"],22.5)
        self.assertGreaterEqual(binom.sf(7,m["达到规定概率所需最少样本数"],-math.expm1(-72/55)),.9)

    def test_conditioning_and_competing(self):
        r=self.checked("lifetime",family="exp",scale=500,shape=1,loc=0,age=100,time=200,
                       percent=10,lower=.001,upper=.003)["metrics"]
        self.assertAlmostEqual(r["平均剩余寿命"],500)
        self.assertAlmostEqual(r["条件可靠度"],math.exp(-.4))
        x=self.checked("competing",time=200,modes="a,1,300\nb,2,500")
        self.assertAlmostEqual(sum(v[2] for v in x["courseTable"]["rows"]),x["metrics"]["总故障概率"])

    def test_cost_allocation_and_fta_duality(self):
        m=self.checked("cost_allocation",target=.9,costParts=".85,.99,10\n.8,.99,12\n.9,.99,16")["metrics"]
        self.assertAlmostEqual(m["分配后的系统可靠度"],.9)
        self.assertGreater(m["总改进成本"],0)
        events=[{"kind":"event","event":name,"probability":r} for name,r in [("A",.1),("B",.2)]]
        r=self.checked("fta_success",tree={"kind":"or","children":events})
        self.assertAlmostEqual(r["metrics"]["成功概率"],.72)

    def test_actual_threshold_data(self):
        for name,expected in [("laser",(15,3)),("alloy",(21,12))]:
            path=Path(__file__).resolve().parents[1]/"examples"/f"{name}-threshold-life.csv"
            with path.open(encoding="utf-8") as handle:
                records=[{"id":r[0],"kind":r[1],"lo":r[2],"hi":r[3]} for r in list(csv.reader(handle))[1:]]
            lo,hi=life.samples(records)
            self.assertEqual(len(lo),expected[0])
            self.assertEqual(sum(r["kind"]=="interval" for r in records),expected[1])
            fit=life.fit({"rows":records,"families":["weibull"],"method":"mle","bootstrap":0})
            self.assertEqual(len(fit["fits"]),1)

    def test_empirical_left_and_life_cycle(self):
        rows=[
            {"kind":"left","lo":"","hi":"5"},
            {"kind":"exact","lo":9,"hi":""},
            {"kind":"right","lo":12,"hi":""},
        ]
        r=self.checked("empirical_summary",rows=rows,bins="",confidence=.95,tested=10,failed=2)
        self.assertAlmostEqual(r["metrics"]["定时可靠度点估计"],.8)
        self.assertLess(r["metrics"]["Clopper–Pearson 下限"],.8)
        m=self.checked("life_cycle",meanUp=80,meanDown=20,discount=.1,costs="0,100,0\n1,30,8")["metrics"]
        self.assertAlmostEqual(m["使用可用度"],.8)
        self.assertAlmostEqual(m["生命周期成本现值"],120.)


if __name__ == "__main__":
    unittest.main()
