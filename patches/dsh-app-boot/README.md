# DSH 启动补丁

适用于 DSH 0.3.0-rc.4 的独立源码副本。MindMem 自身可直接安装到原版 DSH，插件不会改动宿主。补丁沿用本目录的上游 MIT 许可。[本轮 Windows 复测](RESULTS.md)记录了完整冷启动结果、主库与私密库的连接时刻以及首次使用代价，增量 P95 尚未达到 50 ms。

| 补丁 | 启动时减少的工作 | 隔离与刷新 |
|---|---|---|
| `resolver.patch` | 首次启动且无外部链接时跳过安装目录前缀计算。同一代路由中的插件复用所属 bundle 的真实清单路径。相对导入和 `node:` 交给原生加载器。首次受管理的 `#imports` 导入才加载对应的条件与解析接口。 | 保留来源、参数和导入属性。每次解析完成后检查最新的目录迁移状态。热切换后重建目录和路由。 |
| `tool-fs.patch` | 直接使用 diff 9.0.0 导出的补丁计算子路径，少加载 15 个文件。 | 升级依赖时核对公开子路径与函数身份，未验证时可单独省略。 |
| `layers.patch` | 每份清单按需创建一个 `require`。Windows 上第二次访问同一父目录时，索引普通子目录。精确命中的包直接读取清单，成功时省去存在性探测。 | 每次遍历重建索引。读取失败、链接、拼写差异、枚举失败和未命中均回退到原解析路径。损坏的清单仍会报错。 |
| `web.patch` | 首次转换未超深度限制的 HTML 时加载 Turndown 和 GFM。 | 保留同步接口和过滤规则，转换器仅在当前模块内复用。 |
| `otel.patch` | 创建普通事件导出器时才加载 got。空闲会话通道只检查配置，在首次处理日志时加载序列化模块，实际导出时创建传输组件。 | 保留通道隔离、大小限制、发送超时和取消。首次使用承担导入成本，空闲通道可直接关闭。 |
| `preflight.patch` | 初次兼容性检查直接使用刚读出的清单。同一次同步预检中只读取一次有效的宿主版本。 | 新一轮预检重新读取宿主版本，失败时仍拒绝对应条目。再次检查已命中的包时重读磁盘，保留删除、损坏等错误，不覆盖普通元数据读取者持有的对象。 |
| `semver.patch` | 从 semver 7.8.6 的函数入口加载版本解析、比较与校验代码，避免加载完整工具集。 | 仅在 rc.4 锁定依赖上验证，保留每个宿主包自己的查找路径。升级依赖后需核对函数入口，或省略此补丁。 |
| `manager.patch` | 首次实际调用包管理或 Git 功能时才加载进程库 execa。 | 使用各包自己的模块路径，保留原有取消、进程树和命令参数。首次操作需负担导入耗时。 |
| `session.patch` | Windows 新建会话时沿完整路径检查一次所有上级目录。各平台关闭会话时，若缓冲已空，取消并发写入期间重建的批处理定时器。 | 保留未完成的写入、租约、文件同步、错误传播和持久发布顺序。 |

Windows 原生接口返回的路径与输入逐字相同时才走路径捷径。打包虚拟文件系统、原生接口缺失、抛错或拼写不同时保留原有解析。没有新增跨进程模块缓存、凭据缓存或数据库连接复用。

Node 26 实验补丁 `cli-yield.patch` 在解析完 profile 后、加载插件前通过一次 `setImmediate` 让等待中的异步操作继续。应用和代理释放后，CLI 仅解绑本次注册的终止信号与异常监听器。保留启动审计和退出超时。它会改变启动回调顺序，请先在独立环境验证。

## 使用与验收

在独立 DSH 源码副本根目录设置 `P` 为本目录的绝对路径，再用 Git Bash 执行以下命令。检查通过后按上游说明构建。

```sh
git apply --check "$P"/{resolver,layers,preflight,manager,session,cli-yield,web,otel,tool-fs,semver}.patch
git apply "$P"/{resolver,layers,preflight,manager,session,cli-yield,web,otel,tool-fs,semver}.patch
```

`web` 和 `otel` 仅供使用 rc.4 锁定依赖的 Node CLI。两处都从当前模块的 URL 解析依赖。实测 Node 24.24.0 和 26.15.1 下，got、Turndown 和 GFM 三个模块的 `import` 与 `require` 对应同一文件和实例。`otel` 需要 `node -p "process.features.require_module"` 输出 `true`。禁用该功能时，请从两条命令中移除 `otel`。更换依赖或加载器后须复核解析路径，未验证前可同时移除这两项。

较新上游 `c66d0951` 引入了 Cordis 包别名检查，需保留对应真实路径快照。请勿将 rc.4 补丁套到该版本。[独立分支提交](https://github.com/zhiruiai/deepseek-harness/commit/58ec7cdb5406fefaf2b0ace017660dbae2182385) 只含首轮路径复用。

从 MindMem 项目根目录将 `DSH_CLI_JS` 指向独立副本的 `lib/bin.js`，将 `DSH_SMOKE_PACKAGE` 指向安装包的绝对路径。先运行 `node scripts/dual-smoke.mjs`，再分别在无附加负载和有压力时运行 `node scripts/benchmark-dual.mjs 20 <新的结果文件.json> --control`，负载测试期间避开其他回归任务。

在相同环境中运行 `node patches/dsh-app-boot/verify-modules.mjs` 验证实际构建的同名包隔离、URL 查询参数、清单刷新、每轮预检的版本读取次数、错误传播和链接切换。脚本仅在一次性目录内创建测试包和链接，结束时清理。用 `node patches/dsh-app-boot/verify-session-timer.mjs` 检查关闭期间的并发写入、失败重试和双重错误。对原版追加 `--original` 可复现空缓冲区的残留定时器。

## 如何区分解锁阻塞与整程耗时

运行 `node scripts/benchmark-dual.mjs 20 fresh.json --control --desktop --gate`。使用独立的 `DSH_HOME` 和临时数据库。单库对照使用 PQ 主库，双库使用同一主库和受口令保护的私密库。每轮在三个独立进程内读取，轮换顺序。随后另起 20 个独立桌面宿主，最后一个宿主连续读写 20 轮。桌面接入见[双库协同](../../docs/privacy-encryption.md)。

每次双库启动按以下四段相加。对每个样本先求和，按从小到大排列，取第 `ceil(0.95 × n)` 项。

| 字段 | 计时范围 |
| --- | --- |
| `setup` | 父进程准备补丁和预加载参数、向专用口令管道提交写入的同步时间 |
| `dispatch` | 子进程加载私密库预加载入口，直到派发后台任务。包含读口令、检查文件和启动工作线程 |
| `finish` | 主线程收到结果，直到私密库 SQLite 连接完成验证 |
| `residual` | 同进程的插件激活耗时减去主库打开区间，包含未重叠的交接和注册工作 |

门槛检查 `dual.blocking` 与 `desktop.blocking` 各自的未舍入 P95，不允许缺失计时、连接数量不符或私密库未能在插件激活前准备好。后台执行与主库重叠的时段不重复计入。这个观测值包含窗口内的调度等待，不能隔离后台线程对其他宿主工作的间接影响。诊断事件只携带阶段、角色和时间等信息。

完整进程耗时仍保留原有的 `wall.pairedDelta.p95Ms`。逐轮用双库完整进程耗时减去单库完整进程耗时，再取第 95 百分位。另报双库本身的 `wall.dual.p95Ms` 和单库复测的 `wall.controlDelta.p95Ms`。保留全部轮次，不从差值中扣掉主机波动。桌面首次等待见 `desktop.startup`。后续读写包含进程通信、命令执行和会话刷新。

新包的 `toPrimary` 是从父进程开始启动到主库进入加密 SQLite 接口的估计耗时。用 `launch + vaultAt` 查看私密库对应时刻。两个时刻都在密钥解锁后、连接及 schema 校验前。只发布库角色，未记录文件名、口令或密钥。旧包可继续测完整进程，缺少连接时刻时不补算。
