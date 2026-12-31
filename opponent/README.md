# RiverRead-v1 · 离线对手听牌预测

从项目根目录运行，使用 Node.js v22.17.1、Git 和 Node 内置模块。无需安装包。先读[中文报告](../results/RiverRead-v1/report.md)。本轮只研究出牌前的形听概率，保留原版 `tuned` 决策，S4-lead-v3 暂缓。

## 直接使用已发布的模型

下面的命令读取题面中的 `view` 和 `actions`，按下家、对家、上家输出三个概率。将 B2 改为 B1 或 B0 可复查两组对照。已接受立直的对手直接返回 1。

~~~sh
OUT=results/RiverRead-v1
node opponent/run.js --out "$OUT" --model B2 --view "$OUT/predictionHoldout/miss-view.json"
node opponent/run.js --out "$OUT" --model B1 --view "$OUT/predictionHoldout/falseAlarm-view.json"
~~~

从其他代码调用时，只加载[推理模块](model.js)和权重。以下示例以第一题的可见信息为输入。

~~~js
const {predictor} = require('./opponent/model');
const {B2} = require('./results/RiverRead-v1/models.json');
const {view, actions} = require('./results/RiverRead-v1/predictionHoldout/falseAlarm-view.json');
const predict = predictor(B2);
console.log(predict(view, actions));
~~~

[特征](features.js)仅依赖传入的本家视图与基础牌理。调用处负责提供裁判在出牌前给出的合法动作。勿将其他玩家的暗牌、未来事件、牌谱对象、索引、身份或标签传给推理器。`relative` 取 1、2、3，对应绝对座位 `(view.player + relative) % 4`，分数取 `view.scores[relative]`。当前模型对每个对手只输出一个形听概率。

## 复核已有成果

以下检查不依赖交接包或逐决策缓存。历史脚本重演旧的 26 场复盘牌谱和六筒题。核验脚本根据公开索引重建牌山，检查各区种子、轮座、冻结摘要、指标和两个误判样例。隔离测试只用构造局、旧题及试跑区。

~~~sh
OUT=results/RiverRead-v1
node check.js
node review/policy-v2-test.js
node opponent/history.js
node opponent/features-test.js
node opponent/fit-test.js
node opponent/metrics-test.js
node opponent/isolation-test.js "$OUT/models.json"
node opponent/audit.js "$OUT"
~~~

原始[开工记录](../results/RiverRead-v1/preflight.log)、[裁判修改后测试](../results/RiverRead-v1/referee-check.log)、[冻结前测试](../results/RiverRead-v1/tests.log)和[回归与审计](../results/RiverRead-v1/audit.log)均已保存。要核查两轮南四局归档，可另运行 `node review/cases-test.js` 和 `node review/audit-v2.js`，需要 [REVIEW.md](../REVIEW.md) 中注明的历史提交。

## 重建同一批实验

使用新的输出目录以保留已发布的原始结果。一次执行的命令如下。训练阶段要同时保存训练和开发的 Float32 矩阵，合计约 2.11 GiB，另需 Node 进程与训练的额外内存。并行度仅控制采集，首轮使用 8 个线程。

~~~sh
RUN=$(mktemp -d results/RiverRead-reproduction.XXXXXX)
node opponent/run.js --stage all --out "$RUN" --workers 8
node opponent/audit.js "$RUN"
~~~

也可逐步执行。命令中 `RUN` 取同一个独立研究目录。初次复现请先运行上面的历史核验。中断后，从对应阶段继续即可。

~~~sh
node opponent/run.js --stage pilot     --out "$RUN" --workers 8
node opponent/run.js --stage collect   --out "$RUN" --workers 8
node opponent/run.js --stage train     --out "$RUN"
node opponent/run.js --stage calibrate --out "$RUN"
node opponent/run.js --stage freeze    --out "$RUN"
node opponent/run.js --stage holdout   --out "$RUN" --workers 8
node opponent/run.js --stage report    --out "$RUN"
~~~

| 步骤 | 读取与产出 |
| --- | --- |
| pilot | 根据 [plan.json](plan.json) 校验历史台账，生成清单与试跑区，核对标签和牌山。 |
| collect | 依次采集训练、开发、校准区。每个种子组完成四轮座后写入摘要，重启时验证文件内容。 |
| train | 仅用训练和开发，输出 `models-raw.json` 和包含全部候选的 `fit.json`。 |
| calibrate | 单独用校准区输出 `models.json` 和 `calibrate.json`。 |
| freeze | 执行四项测试和开发区评估，固定代码、模型、计划、指标与选例规则。 |
| holdout | 验证冻结标识后才采集、检查牌山并计算留出指标。已有有效的 `validation.json` 时只核对回执。 |
| report | 读取已归档的摘要和案例，重建 `report.md`。 |

[离线采集器](data.js)在 `cache/分区/种子/` 分开保存题面与动作 `views.gz`、坐标 `keys.gz` 和裁判标签 `truth.bin`。一条决策对应一个字节，低三位按下、对、上表示是否形听。坐标为轮座、局索引、裁判回调索引和本家绝对座位，均从零起。只有离线训练和评分需要联表。原始缓存不随仓库发布，重建时可与各区 `summary.json` 的 `content` 比对。各区 `games.jsonl` 按种子组记录真实局种子、牌山摘要、轮座和结果。`metrics.json` 中 `groups` 的四个模型字段是组内损失总和，合并时按样本总数相除。

[已用种子](../results/RiverRead-v1/seed-ledger.json)含本轮五区。重复使用原种子只能核验实现，计时、运行时间戳与依赖计时的摘要会变动。若调整特征、阈值或训练方法，请另立实验，延续已用台账并分配全新留出种子。保持原冻结目录、源码版本和报告供对照。
