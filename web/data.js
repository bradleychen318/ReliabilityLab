export const families = {
  exp: ["指数分布", [["scale", "尺度 η = 1 / λ", 500]]],
  weibull: ["二参数威布尔", [["shape", "形状 β", 1.8], ["scale", "尺度 η", 600]]],
  weibull3: ["三参数威布尔", [["shape", "形状 β", 2], ["scale", "尺度 η", 600], ["loc", "位置 γ", 40]]],
  normal: ["正态分布", [["loc", "位置 μ", 500], ["scale", "标准差 σ", 90]]],
  lognormal: ["对数正态", [["shape", "对数标准差 σ", .35], ["scale", "尺度 exp(μ)", 500]]],
  gamma: ["伽马分布", [["shape", "形状 α", 3], ["scale", "尺度 θ", 150]]],
};

export const modules = {
  home: { label: "项目工作台", icon: "home" },
  course: { label: "课程实验", icon: "book", description: "计算寿命与统计指标、桥式网络、可靠性设计和试验方案。" },
  data: { label: "数据管理", icon: "data", description: "导入试验记录，编辑删失类型与时间区间。" },
  metrics: { label: "基础指标", icon: "activity", description: "计算寿命、失效率与可用度，查看三阶段浴盆曲线。" },
  fit: { label: "寿命分布拟合", icon: "fit", description: "比较候选寿命模型，检验拟合优度并绘制概率纸。" },
  rbd: { label: "可靠性框图", icon: "blocks", description: "搭建串并联、表决及储备系统，计算系统可靠度。" },
  fta: { label: "故障树分析", icon: "tree", description: "编排事件与逻辑门，求解最小割集和事件重要度。" },
  markov: { label: "马尔可夫过程", icon: "network", description: "编辑转移率矩阵，分析稳态、瞬态和首次失效。" },
  simulation: { label: "蒙特卡洛仿真", icon: "dice", description: "从组件寿命抽样，估计系统可靠度与置信区间。" },
  fmea: { label: "FMEA 分析", icon: "list", description: "记录失效模式、影响及原因，评定和排序风险。" },
  design: { label: "分配与预计", icon: "target", description: "分配子系统可靠度目标，预计元器件与整机失效率。" },
  report: { label: "报告与导出", icon: "report", description: "汇总结果、公式与图表，导出 PDF 或 Word 报告。" },
};

export const navGroups = [
  ["工作台", ["home", "course"]],
  ["试验与寿命", ["data", "metrics", "fit"]],
  ["系统建模", ["rbd", "fta", "markov"]],
  ["仿真与设计", ["simulation", "fmea", "design"]],
  ["交付", ["report"]],
];

export const formulas = {
  metrics: [
    [String.raw`R(t)=1-F(t),\quad \lambda(t)=\frac{f(t)}{R(t)}`, "R(t) = 1 − F(t)，λ(t) = f(t) / R(t)"],
    [String.raw`\operatorname{MTTF}=\int_0^\infty R(t)\,dt`, "MTTF = ∫₀∞ R(t) dt"],
    [String.raw`A_\infty=\frac{\mu}{\lambda+\mu},\quad A(t)=A_\infty+(1-A_\infty)e^{-(\lambda+\mu)t}`, "A∞ = μ / (λ + μ)，A(t) = A∞ + (1 − A∞) exp[−(λ + μ)t]"],
  ],
  fit: [
    [String.raw`L(\theta)=\prod_{i\in E} f(t_i)\prod_{i\in C} R(c_i)\prod_{i\in I}[F(U_i)-F(L_i)]`, "L(θ) = ∏完整 f(tᵢ) × ∏右删失 R(cᵢ) × ∏区间 [F(Uᵢ) − F(Lᵢ)]"],
    [String.raw`\mathrm{AIC}=2k-2\log L,\quad \mathrm{AICc}=\mathrm{AIC}+\frac{2k(k+1)}{n-k-1}`, "AIC = 2k − 2 ln L，AICc = AIC + 2k(k + 1) / (n − k − 1)"],
    [String.raw`\ln[-\ln(1-F(t))]=\beta[\ln(t-\gamma)-\ln\eta]`, "ln[−ln(1 − F(t))] = β[ln(t − γ) − ln η]"],
  ],
  rbd: [
    [String.raw`R_\mathrm{series}=\prod_i R_i,\quad R_\mathrm{parallel}=1-\prod_i(1-R_i)`, "R串联 = ∏ Rᵢ，R并联 = 1 − ∏ (1 − Rᵢ)"],
    [String.raw`R_{k/n}=P\bigl(\sum_i X_i\geq k\bigr),\quad \operatorname{MTTF}=\int_0^\infty R_\mathrm{sys}(t)\,dt`, "Rₖ/ₙ = P(∑ Xᵢ ≥ k)，MTTF = ∫₀∞ R系统(t) dt"],
  ],
  fta: [
    [String.raw`P(T)=P\bigl(\bigcup_j C_j\bigr)\leq\sum_j P(C_j)`, "P(T) = P(⋃ Cⱼ) ≤ ∑ P(Cⱼ)"],
    [String.raw`I_i^B=Q(q_i=1)-Q(q_i=0),\quad I_i^C=q_i I_i^B/Q`, "Iᴮᵢ = Q(qᵢ = 1) − Q(qᵢ = 0)，Iᶜᵢ = qᵢ Iᴮᵢ / Q"],
  ],
  markov: [
    [String.raw`p(t)=p(0)e^{Qt},\quad R(t)=p_U(0)e^{Q_{UU}t}\mathbf{1}`, "p(t) = p(0) exp(Qt)，R(t) = pᵁ(0) exp(Qᵁᵁ t) 1"],
    [String.raw`\pi Q=0,\quad A(t)=\sum_{i\in U}p_i(t)`, "π Q = 0，A(t) = ∑工作状态 pᵢ(t)"],
  ],
  simulation: [
    [String.raw`\widehat R(t)=\frac{1}{N}\sum_{j=1}^N \mathbf{1}(T_j>t)`, "R̂(t) = (1/N) ∑ 𝟙(Tⱼ > t)，置信区间采用 Wilson 方法"],
  ],
  fmea: [[String.raw`\mathrm{RPN}=S\times O\times D`, "RPN = S × O × D"]],
  allocation: [
    [String.raw`\lambda_S=-\frac{\ln R^*(t)}{t},\quad \lambda_i=\lambda_S\frac{w_i}{\sum_j w_j}`, "λₛ = −ln R*(t) / t，λᵢ = λₛ wᵢ / ∑ wⱼ"],
    [String.raw`w_i=\frac{n_i}{\omega_i}\quad(\mathrm{AGREE})`, "AGREE 原始权重 wᵢ = nᵢ / ωᵢ"],
  ],
  prediction: [
    [String.raw`\lambda_S=\sum_i n_i \lambda_{b,i}\prod_j \pi_{ij},\quad R(t)=e^{-\lambda_S t}`, "λₛ = ∑ nᵢ λ基准,ᵢ ∏ πᵢⱼ，R(t) = exp(−λₛ t)"],
    [String.raw`\pi_T=e^{\frac{E_a}{k_B}(1/T_\mathrm{ref}-1/T_\mathrm{op})},\quad \pi_S=(s/s_\mathrm{ref})^m`,
      "Arrhenius 模型 πₜ = exp[(Eₐ/kᵦ)(1/T基准 − 1/T工作)]，幂函数 πₛ = (应力 / 基准应力)ᵐ"],
  ],
};

export const formulaMarkup = {
  metrics: [
    '<mrow><mi>R</mi><mo>(</mo><mi>t</mi><mo>)</mo><mo>=</mo><mn>1</mn><mo>−</mo><mi>F</mi><mo>(</mo><mi>t</mi><mo>)</mo><mo>,</mo><mspace width="1em"/><mi>λ</mi><mo>(</mo><mi>t</mi><mo>)</mo><mo>=</mo><mfrac><mrow><mi>f</mi><mo>(</mo><mi>t</mi><mo>)</mo></mrow><mrow><mi>R</mi><mo>(</mo><mi>t</mi><mo>)</mo></mrow></mfrac></mrow>',
    '<mrow><mtext>MTTF</mtext><mo>=</mo><msubsup><mo>∫</mo><mn>0</mn><mi>∞</mi></msubsup><mi>R</mi><mo>(</mo><mi>t</mi><mo>)</mo><mi>d</mi><mi>t</mi></mrow>',
    '<mrow><msub><mi>A</mi><mi>∞</mi></msub><mo>=</mo><mfrac><mi>μ</mi><mrow><mi>λ</mi><mo>+</mo><mi>μ</mi></mrow></mfrac><mo>,</mo><mspace width="1em"/><mi>A</mi><mo>(</mo><mi>t</mi><mo>)</mo><mo>=</mo><msub><mi>A</mi><mi>∞</mi></msub><mo>+</mo><mo>(</mo><mn>1</mn><mo>−</mo><msub><mi>A</mi><mi>∞</mi></msub><mo>)</mo><msup><mi>e</mi><mrow><mo>−</mo><mo>(</mo><mi>λ</mi><mo>+</mo><mi>μ</mi><mo>)</mo><mi>t</mi></mrow></msup></mrow>',
  ],
  fit: [
    '<mrow><mi>L</mi><mo>(</mo><mi>θ</mi><mo>)</mo><mo>=</mo><msub><mo>∏</mo><mrow><mi>i</mi><mo>∈</mo><mi>E</mi></mrow></msub><mi>f</mi><mo>(</mo><msub><mi>t</mi><mi>i</mi></msub><mo>)</mo><msub><mo>∏</mo><mrow><mi>i</mi><mo>∈</mo><mi>C</mi></mrow></msub><mi>R</mi><mo>(</mo><msub><mi>c</mi><mi>i</mi></msub><mo>)</mo><msub><mo>∏</mo><mrow><mi>i</mi><mo>∈</mo><mi>I</mi></mrow></msub><mo>[</mo><mi>F</mi><mo>(</mo><msub><mi>U</mi><mi>i</mi></msub><mo>)</mo><mo>−</mo><mi>F</mi><mo>(</mo><msub><mi>L</mi><mi>i</mi></msub><mo>)</mo><mo>]</mo></mrow>',
  ],
  simulation: ['<mrow><mover><mi>R</mi><mo>^</mo></mover><mo>(</mo><mi>t</mi><mo>)</mo><mo>=</mo><mfrac><mn>1</mn><mi>N</mi></mfrac><munderover><mo>∑</mo><mrow><mi>j</mi><mo>=</mo><mn>1</mn></mrow><mi>N</mi></munderover><mn>𝟙</mn><mo>(</mo><msub><mi>T</mi><mi>j</mi></msub><mo>&gt;</mo><mi>t</mi><mo>)</mo></mrow>'],
  fmea: ['<mrow><mtext>RPN</mtext><mo>=</mo><mi>S</mi><mo>×</mo><mi>O</mi><mo>×</mo><mi>D</mi></mrow>'],
};

export const exampleRows = [
  ...[54, 187, 216, 240, 244, 335, 361, 373, 375, 386].map((t, i) => ({ id: 'F' + (i + 1), kind: 'exact', lo: t, hi: '' })),
  ...Array.from({ length: 10 }, (_, i) => ({ id: 'C' + (i + 1), kind: 'right', lo: 500, hi: '' })),
];
export const completeRows = [123, 187, 225, 260, 293, 323, 360, 369, 393, 420, 442, 469, 501, 514, 537, 560, 598, 627, 655, 679, 713, 745, 779, 836, 919, 987, 1130, 1361]
  .map((t, i) => ({ id: 'W' + (i + 1), kind: 'exact', lo: t, hi: '' }));
export const intervalRows = [6, 5, 7, 9, 8, 6, 5, 5, 4, 5].flatMap((count, group) =>
  Array.from({ length: count }, (_, i) => ({ id: 'I' + (group + 1) + '-' + (i + 1),
    kind: group === 9 ? 'right' : 'interval', lo: group * 100, hi: group === 9 ? '' : (group + 1) * 100 })));

export const structures = {
  series: "串联", parallel: "并联", vote: "表决", cold: "冷储备", hot: "热储备",
  component: "组件", and: "与门", or: "或门", xor: "异或门", event: "基本事件",
};

export function spec(family = "exp") {
  return { family, params: Object.fromEntries(families[family][1].map(([key, , value]) => [key, value])),
    conditionPositive: family === 'normal' };
}

export function pointComponent(id, name, source = 'distribution') {
  return { id, name, kind: 'component', source, reliability: .9,
    spec: { family: "exp", params: { scale: -100 / Math.log(.9) }, conditionPositive: false } };
}

export function fresh() {
  return {
    schema: 1, project: "可靠性课程案例", unit: "小时", rows: structuredClone(exampleRows),
    datasetName: "NIST 威布尔寿命试验", saved: {}, positions: { rbd: {}, fta: {}, markov: {} },
    metrics: { spec: spec(), time: 100, horizon: 1000, repairRate: .018 },
    fit: { families: Object.keys(families), method: "mle", bootstrap: 0, seed: 42, alpha: .05,
      testDesign: "auto", testEnd: 500, inspectionText: "100,200,300,400,500,600,700,800,900", locationMin: 0 },
    rbd: { time: 100, horizon: 600, root: { id: "S", kind: "vote", name: "2/3 表决系统", k: 2,
      children: ["A", "B", "C"].map(id => pointComponent(id, "组件 " + id)) } },
    fta: { root: { id: "T", kind: "or", name: "系统失效", children: [
      { id: "G", kind: "and", name: "双通道失效", children: [
        { id: "EA", kind: "event", name: "通道 A", event: "A", probability: .1 },
        { id: "EB", kind: "event", name: "通道 B", event: "B", probability: .2 },
      ] },
      { id: "EC", kind: "event", name: "电源 C", event: "C", probability: .03 },
    ] } },
    markov: { time: 10, horizon: 100, explicitDiagonal: false,
      states: [{ name: "正常", initial: 1, up: true }, { name: "故障", initial: 0, up: false }],
      matrix: [[-.01, .01], [.09, -.09]] },
    simulation: { count: 30000, seed: 42, confidence: .95 },
    fmea: { high: 150, medium: 80, rows: [
      { item: "驱动电机", mode: "持续过热", effect: "停机", cause: "散热受阻", control: "温度监控", s: 8, o: 4, d: 5 },
      { item: "轴承", mode: "磨损", effect: "振动增大", cause: "润滑不足", control: "巡检保养", s: 6, o: 4, d: 4 },
      { item: "连接器", mode: "接触不良", effect: "信号间歇中断", cause: "端子松动", control: "装配检查", s: 5, o: 3, d: 4 },
    ] },
    allocation: { time: 1000, target: .96, method: "agree",
      rows: [{ name: "电源", parts: 2, importance: .9, complexity: 4, technology: 3, environment: 3, duty: 5 },
        { name: "控制", parts: 3, importance: .6, complexity: 5, technology: 3, environment: 2, duty: 5 },
        { name: "驱动", parts: 2, importance: .5, complexity: 5, technology: 4, environment: 4, duty: 5 }] },
    prediction: { time: 1000, method: "count", stressModel: "manual", rows: [
      { name: "电容", count: 12, base: .2, quality: 1, environment: 1.2, temperature: 1.1, stress: 1.4, source: "教学参数",
        tempRef: 25, tempOp: 40, activation: .45, stressRatio: 1.1, stressExponent: 2 },
      { name: "电阻", count: 25, base: .08, quality: 1.5, environment: 1.3, temperature: 1.2, stress: 1.1, source: "教学参数",
        tempRef: 25, tempOp: 45, activation: .3, stressRatio: 1.05, stressExponent: 2 },
    ] },
    report: { title: "可靠性分析报告", summary: "", included: null },
  };
}

export const examples = {
  data: "NIST 右删失样本，10 条精确失效和 10 条在 500 小时截止的记录。",
  metrics: "固定失效率 λ = 0.002 / 小时。100 小时可靠度为 0.818731，MTTF 为 500 小时。",
  fit: "NIST 二参数威布尔 MLE：形状 β ≈ 1.7208，尺度 η ≈ 606.528 小时。",
  rbd: "三个独立组件在 100 小时的可靠度均为 0.9，2/3 表决系统可靠度为 0.972。",
  fta: "T = (A ∧ B) ∨ C，顶事件精确概率 0.0494，割集概率之和 0.05。",
  markov: "失效率 0.01、修复率 0.09。初始正常时，A(10) ≈ 0.936788、R(10) ≈ 0.904837。",
  simulation: "使用 2/3 表决寿命模型和种子 42。解析可靠度为 0.972。",
  fmea: "驱动电机过热，S = 8、O = 4、D = 5，RPN 为 160。",
  design: "课程口径的 AGREE 示例，三个子系统分配后的串联系统可靠度校核为 0.96。",
  report: "载入试验数据后完成拟合、建模与仿真。报告自动汇总所选计算快照。",
};
