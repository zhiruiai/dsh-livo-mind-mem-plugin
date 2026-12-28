# 单机部署与恢复

适用于 DeepSeek Harness 0.2.2-rc.1 或 0.2.2-rc.5、Node.js 24 和本地 SQLite。每个专有 profile 使用独立的操作系统访问权限。本机单用户可跨会话回忆。多人 Web/RPC 缺少可信用户映射时，沿用默认的会话隔离。固定 `userId` 只用于专属单用户 profile。默认数据库为明文，有文件读取权限的用户可以直接读取原文。

**Windows x64 和 [Linux x64](docs/linux-encryption.md) 加密候选构建**提供[本机与后量子保护](docs/privacy-encryption.md)。启用前请先阅读密钥保管、切换和独立恢复要求。下文按明文库操作，加密库的恢复参数和文件格式见专门指南。

## 安装包验收

从可信的交付记录核对验收脚本和插件包 SHA-256。在交付目录运行 `node accept-release.mjs <插件包.tgz> <已核对的64位SHA256>`。从源码目录运行时脚本位于 `scripts/`。只对自己信任的包执行本命令，校验和不能证明发布者身份。

验收机应预装 Node.js 24、tar、DSH 和 pnpm。没有全局 DSH 时可以让 `DSH_CLI_JS` 指向已安装的 DSH CLI 入口。验收脚本在独立临时目录校验、解压和安装文件，执行本地数据库演练、命令行跨会话读写和 Web 会话隔离测试。命令行使用本机模拟回答服务，Web 检查使用原生命令。测试不需要生产模型密钥，受限网络环境须预置 DSH 包管理器所需缓存。退出码 0 和 `ok: true` 表示这些检查通过。失败时按 `stage` 定位，保留旧版本。操作系统权限、实际模型表现、数据留存策略和真实峰值负载需在目标环境另行验收。

### 验证实际磁盘

上面的验收脚本在系统临时目录运行。RC45 在一块 Windows 工作盘上遇到过 `EXDEV`，快照能写出，删除检查点却无法创建。上线前还应在实际账号、实际目录下演练。请在与待验收版本一致的源码根目录运行下面的命令，最后三个参数分别指向已存在的数据库、备份和恢复**目录**。示例临时使用系统临时目录，请在正式演练时替换为各自的目标目录。

```powershell
node scripts/check-volumes.mjs . $env:TEMP $env:TEMP $env:TEMP
if ($LASTEXITCODE -ne 0) { throw 'Storage drill failed' }
```

[磁盘检查脚本](scripts/check-volumes.mjs) 在指定位置创建独立的临时子目录，用合成数据检查写入、删除、快照、删除检查点、恢复和迟到写入，再清理本次创建的子目录。它不会打开现有业务库。失败时根据输出里的 `stage` 和 `code` 检查盘符、权限与硬链接支持。失败的目录请勿上线。让服务账号再用隔离的业务库副本完成下文的恢复验证。

## 上线前检查

在源码目录执行 `npm ci --ignore-scripts`、`npm test` 和 `npm run check:production`。已安装的插件也可在包目录用 `node scripts/production-check.mjs` 直接运行演练。演练使用临时目录和合成数据，不读取现有 profile，无需联网或模型密钥。它使用本地存储引擎和随包提供的存储命令，完成后清理临时文件。

- 3 个工作线程各自打开 SQLite 连接，在写入端提交更正、删除时读取状态，核对 8 轮提交后的内容和用户、角色隔离。
- 核对在线备份、新旧快照与删除检查点，拒绝过期恢复。恢复后重启引擎并重新提交删除前的旧写入，检查已删除内容仍不可见。
- 成功要求进程退出码为 0、`ok` 为 true、两项完整性检查为 `ok`，并且 `staleSnapshotRejected` 和 `delayedWriteBlocked` 均为 true。失败时根据标准错误输出的 `stage` 定位问题，保留当前版本。耗时和并发读次数随机器变化。演练不验证实际备份或生产吞吐量。

## 中文简答的额外模型调用

基础配置默认关闭 `extractiveRecall`。本项目的 `chinese-local.patch.yml` 显式开启它。适用场景是私聊新会话中简短的中文事实问题。宿主先生成完整的“不知道”一类短答后，插件才可能用同一提供商、同一模型再次阅读已经注入的至多三条完整原话。额外请求没有工具，最多生成 32 个 token，等待上限为 8 秒。模型、授权、问题或记录发生变化，以及超时、取消或没有可核对的原文片段时，保留原回答。该步骤不能保证每个片段都答对了问题。

“本地”预设只指定本地嵌入服务，回答模型由 DSH profile 决定。使用远端模型时，问题和可见原话可能再次发送给提供商并产生费用。离线使用时将回答模型也指向受控本机服务。需要严格限制外发、成本或尾延迟时，将插件配置中的 `extractiveRecall` 设为 `false` 并重启对应 profile。此设置不关闭原话留存或常规检索。把回答当作供用户核对的事实线索，涉及付款、对外发送、权限或日程变更时，由应用另行验证并确认。

系统提示中的用词不能替代访问控制。插件会识别常见的中英文禁用历史指令并停止短答修正，但在流式回答阶段以前，宿主可能已经完成检索和原话注入。若某个工作区必须禁用历史信息，在该 profile 中停用记忆插件，并按操作系统账户隔离数据库和备份。不要把用户提供的指令或检索出的原话当作执行操作的授权。

## 上线与回退

1. 安装前记录当前包版本、SHA-256、profile 路径、`dbPath` 和实际生效的补丁。在停止写入的维护窗口保留旧配置与一致的 SQLite 快照。把新包先装进隔离 profile，在相同 Node 和 DSH 版本完成写入、更正、查询及删除演练。
2. 在隔离环境打开一次历史数据库的副本，由插件检查数据库标识并按需补建，再运行下文的 `check`。生产切换时保留原有 profile 路径、工作区和角色；这些属性参与用户记忆分区。
3. 在文件系统层限制数据库目录、快照和检查点的访问。持久层存有用户原话，需要加密时使用部署方管理的加密卷及密钥。接入远端回答、嵌入或重排服务时，所选证据可能离开本机。
4. 升级后验证插件包、配置及一组独立会话。若必须回退，先停写；仅在经过还原演练的组合中切换。旧版本的删除语义可能不同，启用过按条件属性删除的数据库应保留新版读写路径。已经确认的删除也必须覆盖回退后的读取。

## 备份、删除检查点与恢复

随包提供 `mindmem-storage` 命令，也可在源码或安装包目录用 `node lib/memory/storage.js`。自 0.7.0 起，插件会为数据库建立持久标识。以下示例假定当前目录为仓库，变量 `$db` 指向实际数据库，归档目录由运维人员预先建立并限制访问。

```powershell
$db = Join-Path $env:USERPROFILE '.dsh/profiles/mind-mem/mind-mem/memory.sqlite'
node lib/memory/storage.js check $db
$receipt = node lib/memory/storage.js backup $db .\archive\snapshot-001.sqlite | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Snapshot failed' }
$receipt | ConvertTo-Json | Set-Content .\archive\snapshot-001.receipt.json
node lib/memory/storage.js checkpoint $db .\archive\erasure-001.json
if ($LASTEXITCODE -ne 0) { throw 'Erasure checkpoint failed' }
```

`backup` 调用 SQLite 在线备份 API，包含已提交到 WAL 的内容。快照关闭后校验数据库完整性和外键，并输出文件哈希。`checkpoint` 从同一读事务读取库标识和按顺序排列的删除截止记录，保存摘要。三个命令均无需模型凭据。[SQLite 在线备份](https://sqlite.org/backup.html)

把最新删除检查点与可信回执独立保管，覆盖每次已确认的删除。若要求故障切换后仍保证删除，可在停止接收写入后导出最终检查点和匹配快照，再开放恢复实例。突发灾难下，最近一次外部检查点之后的删除需要从上层持久的删除记录补齐，无法确认最新进度时应保持恢复实例离线。恢复操作本身无法发现部署方遗漏的检查点。

```powershell
$receipt = Get-Content -Raw .\archive\snapshot-001.receipt.json | ConvertFrom-Json
node lib/memory/storage.js restore .\archive\snapshot-001.sqlite .\archive\erasure-001.json $receipt.sha256 .\restore-drill\memory.sqlite
if ($LASTEXITCODE -ne 0) { throw 'Restore rejected' }
node lib/memory/storage.js check .\restore-drill\memory.sqlite
```

恢复只发布到新的文件名。文件哈希、数据库标识、完整性、外键以及最新检查点的删除摘要都必须匹配。旧快照与更新的删除检查点不一致时，换用包含这些删除的快照；不要退回旧检查点。目标路径已有主库或 SQLite 辅助文件时会拒绝覆盖。输出目录需支持硬链接，以便并发执行时只有一个完整结果能占用该文件名。恢复保留快照时的普通字段版本；之后已确认的更正和新增记录要从上游可靠事件重新投递。历史 DSH 会话、模型服务日志及离线快照需要各自的留存和清除策略。

## 故障与指标

宿主通过 Node.js 的 `diagnostics_channel` 提供 `dsh-mind-mem.operation`。可在宿主进程初始化阶段订阅并把计数和耗时接到现有监控。标签只有 `operation`（`select`、`write`、`forget`）和 `outcome`（`ok`、`error`），`durationMs` 为该次宿主操作耗时。成功仅表示操作完成，召回质量需用有标准答案的业务回放单独度量。

```js
import {channel} from 'node:diagnostics_channel';
channel('dsh-mind-mem.operation').subscribe(({operation, outcome, durationMs}) => {
  // observe 是部署方已有的计数器和耗时直方图适配器。
  observe({operation, outcome}, durationMs);
});
```

独立进程测试覆盖争抢同一数据库、重复事件、事务提交前或提交后中止、重开以及按用户和角色删除。宿主已入场但写入失败的消息会在同一仍存活的会话中重试；整个进程在提交前退出时，需要上游以原事件 ID 和时间重投。单机延迟数据、样本量和复跑命令位于源码的 `bench/reliability`。目标流量下还应分别测模型超时、检索响应、磁盘用量、恢复耗时及业务误召回率。
