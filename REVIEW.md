# 小羊雀室 · 自动复盘与配对实验

[首轮报告和盲选题](results/S4-lead-v1/review.md) · [验证摘要](results/S4-lead-v1/confirmAB/summary.json) · [历史复现](results/S4-lead-v1/history/full/history.json) · [新增与原有测试](results/S4-lead-v1/tests.log)

使用已有 Git 工作区、Node.js 18 以上及内置模块即可。以下命令均从仓库根目录运行。首轮基于 `fffa74a`，第二轮基于 `cdc8646`，均使用 Node.js v22.17.1。阅读报告和单独重演不依赖交接包。续跑时 Node 版本、核心文件、评测代码和计划必须与清单匹配。审计已完成的两轮归档时，需要本地保留提交 `cdc8646` 和 `36a95be`。程序分别从这两次提交读取当时的裁判和已改动的实验脚本校验指纹，再用当前代码重算统计。这个兼容路径不能用于续跑。

## 第二轮 S4-lead-v2

[第二轮报告与复盘题](results/S4-lead-v2/review.md) · [冻结计划](review/plan-v2.json) · [验证摘要](results/S4-lead-v2/confirmAB/summary.json) · [完整验收](results/S4-lead-v2/audit.log)

在首轮的南四小幅领先条件下，v2 只在四家都未立直时降低防守倍率。每次摸牌或鸣牌后弃牌都重新判断。有人立直后使用原版，单有副露仍可触发。两轮均只与原版配对，使用不同种子，不能将两轮结果直接当成 v1 对 v2 的配对比较。

~~~sh
# 重算第二轮报告和验收已有结果
node review.js --plan review/plan-v2.json --stage report --out results/S4-lead-v2
node review/policy-v2-test.js
node review/audit-v2.js

# 单独重演第二轮第 4 题
D=results/S4-lead-v2/exploreAB/cases/152000213-r2
node review.js --game "$D/A.json" --against "$D/B.json" --samples 256 --seed 154000768

# 在新目录重复第二轮配对，保持这次的冻结种子
RUN=$(mktemp -d)
node review.js --plan review/plan-v2.json --stage all --out "$RUN" --workers 8
~~~

第二轮生成的单场牌谱带 `experiment`，可自动识别版本。对其他普通半庄加 `--plan review/plan-v2.json` 可指定 v2 进行影子比较。无标记且未传计划时默认使用 v1。批次可用下文相同的阶段参数，每次传入同一计划和目录。开发结束后可用 `node review/audit-v2.js --dev --out "$RUN"` 先验收前两阶段。

统计中的 `blockedByRiichi` 是本来满足首轮条件却因立直保留原版的决策次数。配对时对候选路径上每个这样的决策核对原版动作。开发集的 [first-profiles.json](results/S4-lead-v2/exploreAB/first-profiles.json) 记录每场首次分歧时两种弃牌的向听数、未见进张、危险度、宝牌损失及进张是否参与打分。每份原版轨迹都通过完整决策指纹校验。

## 先复盘一场

以第 11 题为例。先打开[无答案的题面](results/S4-lead-v1/exploreAB/cases/142000242-r3/view.json)。以下命令将 JSON 打到标准输出，可按需另存。

~~~sh
D=results/S4-lead-v1/exploreAB/cases/142000242-r3

# 只有一份原版谱时，在绝对座位 1 的每个目标决策询问候选
node review.js --game "$D/A.json" --player 1

# 自动寻找两版首个分歧，强制改一次，之后两路按 A 阵容续打
node review.js --game "$D/A.json" --against "$D/B.json" --samples 256 --seed 144002560

# 沿 B 的实际轨迹找出之后与原版不同的决定
node review.js --game "$D/B.json" --player 1
node review.js --game "$D/B.json" --hand 8 --decision 63 --tile 3m
~~~

- 输入为含 `hands` 的竞技场完整对局 JSON。可用 `node arena.js play --mode hanchan --seed 91300033 --bots tuned,defend,sheep,attack --out game.json` 生成。省略 `--player` 默认观察绝对座位 0。单谱默认只扫描本轮目标局面。要检查其他策略，可向 `review/replay.js` 的 `scan(game, player, choose)` 传入只依赖可见视图和合法动作的函数。
- `--hand` 和 `--decision` 都从零开始。前者为半庄内的局索引，后者为本局四家合计真实调用的序号。裁判直接执行唯一选择。`scores` 在视图中按自己、下家、对家、上家排序，完整牌谱的终局分数与顺位按绝对座位读取。
- 双谱默认核验规则、起始状态、动作前缀、可见字段和合法动作。另给坐标可比较分叉后指定局面的局内前缀、初始差异和视图差异。分叉后两条路径可能连庄次数不同，单凭局号无法认定两步可比。自动取另一谱动作要求当前局内前缀、人物、视图及选项一致。
- `--tile` 选择非立直弃牌。其他动作从输出的 `actions` 复制一项，如 `--action '{"type":"discard","tile":"3m","riichi":false}'`。替代动作必须合法且不同于记录。明确指定动作时默认只重演原山。双谱给 `--samples 0` 可让程序自动选择另一谱的动作，正数则另加指定次数的共享重洗。
- 两路均重放记录至指定动作，后续都采用第一份谱的阵容，可通过 `--lineup tuned,defend,sheep,attack` 覆盖，顺序为绝对座位。历史谱缺少阵容时应明确指定。支持半庄和东风战。含随机型的阵容缺少决策随机流，不能可靠续打。`tunedComparison` 始终解释当前 tuned 和本轮候选，`action` 才是实谱选择。更改续打阵容后，原选分支也可能和实谱的最终结果不同。
- `fork.observed` 对照原山，`fork.sampling` 对照重洗。固定已知前缀、对手暗牌和王牌，扣除杠后封入王牌的尾张。尚未使用的活牌在同一组内共享，后续局按新种子配对。完整对局沿用裁判的流局、连庄、供托、同点排序、飞人和西入。单题结果不能推算真实对手暗牌的概率。

## 复现实验与中断恢复

只重算已有结果、验证清单、统计与入选牌谱，并重建报告和种子表，可执行第一条命令。第二组命令会新建独立目录并按冻结计划重现原批次，使用相同种子，不增加独立证据。

~~~sh
node review.js --stage report --out results/S4-lead-v1

RUN=$(mktemp -d)
node review.js --plan review/plan.json --stage all --out "$RUN" --workers 8
~~~

也可按顺序分段运行。保持同一个 `RUN`，中断后在原目录执行相同命令。每次只启动一个写入进程，`--workers` 可取 1 至 32，每个工作线程处理完整组。

~~~sh
node review.js --stage smokeAA   --out "$RUN" --workers 4
node review.js --stage exploreAB --out "$RUN" --workers 8
node review.js --stage confirmAB --out "$RUN" --workers 8
~~~

1. `smokeAA` 双方都用原版。按种子轮座四次，核对每个决策及结算。A/A 不一致立即停止。
2. `exploreAB` 独立打完两路。建立败局索引，按点差和威胁分组，优先选跌位数和损失高的不同种子。只有真正产生异选的目标局面才能做本轮换打。用 `trace:true` 重演并核对轻记录，再生成最多十题和三道守成对照。
3. `confirmAB` 要求自检与开发数据齐全、有真实异选且已验证入选谱。首次开跑前检查报告及测试套件。留出只做全样本验证，不选题、不提前停跑、不据此回调参数。每个种子在四座求平均，对手排列内计算样本方差。平均终局顺位差以候选减原版为准，负值有利。门槛及区间见报告。
4. 运行中每个完整组写入带指纹的 `.pending`。恢复时剔除末尾未写完的一行，拒绝中间损坏、重复组、异常轮座或配置变化。完成后排序并核算。已完成阶段重读审计，不重复模拟。耗时受机器和线程负载影响，单独保存。

## 数据、模块与回退

| 路径 | 用途 |
| --- | --- |
| [review.js](review.js) · [plan.json](review/plan.json) | CLI、冻结设计、阶段、对手、样本量及判据 |
| [history.js](review/history.js) · [ledger.js](review/ledger.js) | 交接归档核验、历史种子及重洗续局种子查重 |
| [policy.js](review/policy.js) · [strategies.js](review/strategies.js) · [explain.js](review/explain.js) | 版本选择、候选开关、逐项评分、未见进张、现物和跨顺位门槛 |
| [replay.js](review/replay.js) · [cases.js](review/cases.js) | 影子比较、可见局面、单次干预、活牌重洗、开发集出题 |
| [paired.js](review/paired.js) · [runner.js](review/runner.js) · [statistics.js](review/statistics.js) | 配对运行、按组恢复、分层统计和换版判断 |
| [report.js](review/report.js) | 生成中文报告，沿候选实谱逐次检查后续异选 |
| `每个阶段/manifest.json` | 运行前保存提交、工作区摘要、参数、规则、文件指纹、对手顺序和计划 |
| `pairs.jsonl`、`timings.jsonl`、`summary.json` | 每种子每轮座一行，另存按组耗时分布，以及统计和指纹 |
| `exploreAB/losses.jsonl`、`review-check.json` | 败局队列与入选名单。未分歧行的 loss 按 25,000 减末分计，分歧行按首次分歧分数减末分计，仅用于排队 |
| `exploreAB/cases/种子-r轮座/` | `view.json` 只含可见信息和合法动作。`analysis.json` 保存评分，`outcome.json` 保存换打和终局，`A.json` 和 `B.json` 是含隐藏信息的裁判原谱 |
| [seed-ledger.json](results/S4-lead-v2/seed-ledger.json) | 至第二轮为止预留的起始种子、重洗种子和后续局种子段 |

**关闭候选**　默认游戏和竞技场仍使用原版 `createBot('tuned')`。候选仅在离线复盘里创建，A/A 阶段两边均关闭。无需回滚 `bots.js`、`tuned.json` 或重建网页。

**进入下一轮**　保存当前结果。复制计划，把已完成批次的 `seed-ledger.json` 作为新计划的 `priorSeeds`，给三个阶段和诊断分配不相交的新段。用独立的实验名注册新策略，更新相应评分解释、版本校验与测试后再冻结代码。仅修改 JSON 无法改变策略逻辑。分层配对、重放与换打模块可继续使用。若只做单牌例练习，无需运行批次。

## 历史核验与测试

解压到临时目录，保留交接包和所有既有结果。默认历史核验包含指纹、四谱、原榜汇总和两组 12 次试跑。`--full` 额外逐组重跑原榜、12,000 组第 99 页、4,800 组南四和旧鸣牌开发及留出。此处的全量历史复现使用交接包里的试验策略，当前候选没有叠加旧鸣牌逻辑。

~~~sh
TMP=$(mktemp -d)
unzip -q SheepRiichi-Handoff.zip -d "$TMP"
export LAB="$TMP/SheepRiichi-Handoff"
node review/history.js --lab "$LAB" --out "$TMP/history/full" --full --workers 6
node check.js
node review/policy-test.js
node review/replay-test.js
node review/runner-test.js
node review/cases-test.js results/S4-lead-v1
~~~

不设置 `LAB` 时，两个依赖交接牌谱的测试跳过历史部分。最后一项专门验收这次已完成的研究，独立按种子和阵容重算区间，核对全部入选牌谱、决策指纹、单谱和双谱命令、原山与 3,328 对重洗。若只想重现交接书中后续局面的分数差异，可在解压后执行下列命令。这里两路都以当前原版阵容续打。

~~~sh
P="$LAB/WitchLab/pairs"
node review.js --game "$P/91300033-trial.json" --against "$P/91300033-tuned.json" --hand 10 --decision 39 --tile 7p --lineup tuned,defend,sheep,attack --samples 12 --seed 58100000
~~~
