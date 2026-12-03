import { escape } from './chart.js';
import { button, field, selector } from './ui.js';

const sample = [ ['confidence','置信度',.95], ['tested','定时试验样本数',40], ['failed','定时试验失效数',3] ];
export const exercises = {
  probability: { name:'S2 · 概率与统计', fields:[
    ['n','二项试验次数',20],['p','单次事件概率',.12],['k','事件数 k',3],['poisson','泊松均值',3],
    ['prior','先验 P(A)',.1],['positive','P(B | A)',.9],['negative','P(B | 非 A)',.05]],
    note:'输出二项、泊松的点概率与累积概率，以及全概率、贝叶斯后验和二项正态近似。' },
  lifetime: { name:'S3–4 · 寿命特征、条件可靠度与老炼', fields:[
    ['family','寿命分布','weibull','select',[['weibull','二参数威布尔'],['weibull3','三参数威布尔'],['exp','指数'],['normal','正态'],['lognormal','对数正态'],['gamma','伽马']]],
    ['shape','形状参数 β 或 α',.7],['scale','尺度 η 或标准差 σ',500],['loc','位置参数 γ 或 μ',0],
    ['percent','Bx 失效百分数',10],['age','已工作或老炼年龄',100],['time','追加任务时间',200],
    ['lower','供计算可靠度界的 λ 下限',.001],['upper','供计算可靠度界的 λ 上限',.003]],
    note:'已存活至 a 的条件可靠度为 R(a+t)/R(a)，通过老炼的样品使用相同条件模型。' },
  competing: { name:'S4 · 多失效模式与恒定失效率', fields:[
    ['time','任务时间',300],['modes','失效模式（名称、形状 β、尺度 η）','电子失效,1,900\n磨损失效,2.1,500','text']],
    note:'独立失效模式以风险率相加，计算任务期内各模式的实际发生概率。' },
  empirical_summary: { name:'S5 · 分组估计、经验曲线与置信区间', fields:[
    ...sample,['bins','分组频数（留空时读取当前数据集）','','text']],
    note:'分组输入每行「下界,上界,失效频数」。留空时按数据的删失类型选择经验生存估计。', data:true },
  inference: { name:'S6 · 矩估计、贝叶斯与置信区间', fields:[
    ['scheme','卡方区间试验方案','I','select',[['I','Type I · 定时'],['II','Type II · 定数'],['complete','完整试验']]],
    ['confidence','置信／可信水平',.95],['priorShape','Gamma 先验形状',1],['priorRate','Gamma 先验率',30]],
    note:'读取当前数据集。完整样品支持矩估计，右删失样品可计算指数 MLE、课件卡方区间和 Gamma 后验。', data:true },
  network: { name:'S7 · 桥式网络、最小路割集与可靠度界', fields:[
    ['start','起点','S','string'],['finish','终点','T','string'],['pivot','枢轴组件序号',5],
    ['edges','无向网络边（每行起点、终点、可靠度）','S,A,.9\nS,B,.9\nA,T,.95\nB,T,.95\nA,B,.8','text']],
    note:'默认是课件桥式例题。使用共享边的同一随机状态进行精确计算，并输出最小路集、最小割集及其上下界。' },
  design_methods: { name:'S8 · ARINC、应力–强度、冗余分配与 FMECA', fields:[
    ['rates','现有部件失效率（逗号分隔）','.003,.002,.001','string'],['target','系统可靠度目标',.95],['time','任务时间',50],
    ['stress','应力均值',60],['stressSD','应力标准差',10],['strength','强度均值',85],['strengthSD','强度标准差',12],
    ['stressRated','额定应力',100],['modeProb','失效模式比例 α',.35],['effectProb','影响条件概率 β',.7],
    ['budget','冗余预算（整数）',12],['parts','冗余子系统（单件可靠度、单价、最多件数）','.9,2,4\n.85,3,4\n.96,1,4','text']],
    note:'ARINC 按现有失效率占比分配。应力–强度干涉求 P(强度>应力)，冗余模型求整数预算下的最优配置。' },
  cost_allocation: { name:'S8 · 二次成本最优可靠性分配', fields:[
    ['target','目标系统可靠度',.9],['costParts','组件（基准可靠度、可达上限、成本系数）','.85,.99,10\n.80,.99,12\n.90,.99,16','text']],
    note:'最小化课件中的二次改进成本，直接限制各组件可达上限。默认系数为可编辑教学取值。' },
  fta_success: { name:'S8 · 故障树转成功结构函数', fields:[],
    note:'读取当前故障树。输出成功逻辑与系统可靠度，保留重复事件依赖；可继续在故障树编辑器中修改输入。' },
  life_cycle: { name:'S8 · 生命周期成本与使用可用度', fields:[
    ['discount','年折现率',.08],['meanUp','平均工作时长',600],['meanDown','平均停机时长',18],
    ['costs','年度现金流（年、成本、可回收收入）','0,30000,0\n1,4500,0\n2,4500,0\n3,6000,5500','text']],
    note:'以零年为基准累计净现值。可用度按平均工作时长与包含全部停机的平均周期时长之比。' },
  test_plan: { name:'S9 · 总试验时间与定时／定数方案', fields:[
    ['tested','在试样本数',20],['failed','计划产生失效数',8],['mean','假设 MTTF',55],
    ['time','定时试验期限',72],['confidence','至少达到失效目标的概率',.90],
    ['observed','观察表（时间、1=失效 / 0=右删失）','10.8,1\n12.6,0\n15.7,1\n28.1,1\n30.5,1\n36,0\n42.1,1\n48.2,1\n'+Array(12).fill('50,0').join('\n'),'text']],
    note:'定数方案给出期望试验历时。定时方案给出达到失效目标的概率和所需最少样本数；可填观察表复算 TTT。' },
  acceptance: { name:'S9 · 二项与序贯验收抽样', fields:[
    ['good','合格可靠度 R₁',.95],['bad','拒收可靠度 R₂',.8],['alpha','生产方风险 α',.1],['beta','使用方风险 β',.1],
    ['sequence','序贯观察（0=通过，1=失效）','0,0,0,1,0,0,0,0,0,0,0,0,0,0,0','text']],
    note:'求最小固定样本方案及接受上限，同时输出 OC 曲线、实际风险和 Wald 序贯判断。' },
  acceleration: { name:'S9 · 加速试验与等效时间', fields:[
    ['useTemp','使用温度 °C',25],['testTemp','试验温度 °C',85],['energy','活化能 eV',.6],['compression','时间压缩倍数',1],['time','加速试验时间',100]],
    note:'可同时比较 Arrhenius 热加速与循环率压缩。综合因子需要相同失效机制及可分离假设。' },
  growth: { name:'S9 · Duane 可靠性增长', fields:[
    ['records','各试验阶段（阶段时长、失效数）','50,24\n50,17\n50,9\n50,5\n50,3\n50,2\n50,1','text'],
    ['time','评价或外推累计时间',350],['goal','目标瞬时 MTTF',20]],
    note:'默认使用课件第 45–46 页例 6 的数据。按累计时间和累计失效拟合 Duane 模型。' },
};

export function exerciseDefaults(key = 'test_plan') {
  return { exercise: key, ...Object.fromEntries(exercises[key].fields.map(([name, , value]) => [name,value])) };
}

export function courseInputs(state) {
  const current = state.course;
  const entry = exercises[current.exercise];
  const fields = entry.fields.map(([key,label,,type,choices]) => {
    if (type==='select') return selector('course.'+key,current[key],label,choices);
    if (type==='text') return '<label class="field span"><span>'+escape(label)
      +'</span><textarea rows="6" data-bind="course.'+key+'">'+escape(current[key])+'</textarea></label>';
    return field('course.'+key,current[key],label,{ type:type==='string'?'text':'number' });
  }).join('');
  return selector('course.exercise',current.exercise,'选择课程实验',Object.entries(exercises).map(([key,x])=>[key,x.name]))
    +'<p class="note">'+escape(entry.note)+'</p>'
    +(entry.data?'<p class="hint">当前数据集 · '+escape(state.datasetName)+' · '+state.rows.length+' 条　<a href="#data">编辑数据</a></p>':'')
    +'<div class="field-grid">'+fields+'</div><div class="flow" style="margin-top:12px">'
    +button('恢复本实验参数','course-reset','slim')
    +(current.exercise==='fta_success'?button('转为框图草稿','course-rbd','slim'):'')+'</div>';
}
