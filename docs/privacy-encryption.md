# MindMem 数据库加密与恢复

**本地候选版 · Windows x64 与 [Linux x64](linux-encryption.md) · Node.js 24 · DSH 0.2.2-rc.5**

已发布的 v1.0.0 没有此功能。请使用包含 `lib/memory/protected.js` 和加密依赖的构建。已有库保持明文，安装、升级和重启都不会自动迁移。所有示例都在插件目录运行，路径为示例，请先准备好有独立访问权限的本地目录。

| 配置模式 | 磁盘上的 SQLite | 谁能解锁 | 备份恢复 |
| --- | --- | --- | --- |
| `off`，默认 | Node 内置 SQLite，明文 | 有文件权限的用户 | 普通 SQLite 快照与删除检查点 |
| `local` | AES-256 加密页与逐页认证 | Windows 当前用户或 Linux 设备凭据 | 需要原设备的解锁能力 |
| `pq` | 与 `local` 相同 | 本机用户持有的设备密钥 | 加密快照、最新检查点、可信回执和离线恢复私钥 |
| `vault` | 与 `pq` 相同 | 设备凭据和独立的日常口令 | 与 `pq` 相同，恢复私钥必须加密并使用另一条口令 |

选 `local` 适合只在一台设备上工作的人。需要换机或长期保留备份时选 `pq`。**只有 `off` 会写明文数据库。** 只关闭后量子保护时，应迁移到 `local`。

## 双库协同

### 桌面主进程复用

在可信主进程中给每个已登录用户和工作区各建一个实例。先为专用的 DSH `headless` 配置安装同一版 MindMem，并按下文建立两库。传入独立 Node 可执行文件、DSH 的 `lib/bin.js`、工作目录和双库补丁的绝对路径。Windows 预加载要求补丁里的 `vaultPath` 是明确的绝对路径。应用自行接入电源事件，不会自动改写已有的桌面客户端。

```js
import { openDesktop } from 'dsh-mind-mem-plugin/desktop';

// password 是专用 Buffer。调用后内容会被清零。
const memory = await openDesktop(
  { node, cli, cwd, patch, env, powerMonitor, signal: session.signal },
  password,
);
try {
  await memory.command('set 标记色 = 青瓷绿');
  const result = await memory.command('get 标记色');
  // result.kind 为 success 或 error。只把允许展示的内容交给当前用户。
} finally {
  await memory.close();
}
```

- `env` 应只含该用户所需的系统环境和专用 `DSH_HOME`。Electron 需指定独立 Node。实例只处理串行的本地 `/mindmem` 命令，参数中省略前缀。命令结果可能含明文，请勿记录，把任意命令执行权保留在主进程内。
- 一次启动只交接一次解锁结果。Windows 专用包通过临时工作线程完成密钥准备，SQLite 连接始终属于当前 DSH 进程。热更新或切换身份、工作区前中止旧实例，再用新授权创建实例。不要把实例放进跨用户连接池。
- `command('lock')` 只锁私密库。普通读写不会延长私密库闲置时限。锁屏、挂起和关机事件由接入方通过 `powerMonitor` 转发，分别对应 `lock-screen`、`suspend` 和 `shutdown`。退出登录时调用 `session.abort()` 并等待 `close()`。中断时写操作可能已经提交，恢复后先查询结果。
- 无外部模型的验收命令为 `node scripts/benchmark-dual.mjs 20 fresh.json --control --desktop --gate`。它分别检验命令和桌面启动期间能直接测到的额外阻塞，同时保留整程耗时与单库重复启动的对照。主进程复用只减少后续命令的开销，首次启动仍需等待 DSH 就绪。

### 配置

需要跨会话自动记忆、又要在本机单独保管私人资料时，使用一个 `local` 或 `pq` 普通库和一个 `vault` 保险库。**普通库仍会把相关记忆交给配置的回答模型，保险库只供本机命令读取。** 两库分别管理连接、密钥、备份、恢复和删除，没有跨库复制或联合检索。

1. 先在受限目录按下方[保险库步骤](#保险库)初始化 `vault.sqlite`，移走恢复文件。再执行 `node ./lib/memory/storage.js init D:/Private/MindMem/general.sqlite local` 新建普通库。需要 `pq` 时按[新建与启用](#新建与启用)另备一套恢复密钥。
2. 在已安装当前构建的专用 DSH profile 中使用以下本地 `dual.patch.yml`，路径替换为本机绝对路径。`privateFields` 填字段名称，切勿填写真实内容。Linux 先配置设备凭据。

```yaml
- id: dsh-mind-mem-plugin
  config:
    dbPath: D:/Private/MindMem/general.sqlite
    encryption: { mode: local }
    vaultPath: D:/Private/MindMem/vault.sqlite
    privateFields: [客户暗号, 项目保密代号]
    idleLockSeconds: 300
```

3. 在同一工作区运行 `node scripts/vault.mjs ./dual.patch.yml chat`。每次输入一条消息。口令留空可仅使用普通库。输入保险库口令后才允许保存或读取受支持的私人字段。输入不会回显，请使用可信终端。普通对话需要配置好 DSH 回答模型。

| 输入示例 | 处理结果 |
| --- | --- |
| 我的标记色是青瓷绿。 | 通过普通记忆流程自动提取，原话进入普通会话 |
| 我的标记色是什么？ | 即使保险库处于锁定状态，也可以按身份和工作区召回 |
| 我的客户暗号是琥珀绣球。 | 命中自定义字段，已解锁时写入保险库，跳过模型和普通会话入队 |
| 我的客户暗号是什么？ | 已解锁时仅在本地 Headless 输出答案 |
| `/mindmem vault set 私人备注 = 雨后看展` | 明确指定保险库，适用于无法自动识别的内容 |
| `/mindmem vault get 私人备注` | 在本机查看，Web 仅返回状态 |
| `/mindmem vault forget 私人备注` | 删除该私人字段，普通库保持不变 |
| `/mindmem lock` | 立即关闭当前进程的保险库，普通记忆继续工作 |

识别采用本机规则，支持手机号、邮箱、家庭住址、身份证号、生日、微信号、真实姓名及自定义字段的简单声明和查询。系统拦截可识别的口令、令牌、私钥和无法安全分开的混合聊天。保险库锁定时拒绝私人操作，不降级到普通库。普通库访问不会延长保险库解锁时间。`/mindmem forget all` 只清当前身份的普通库范围，清理私人范围需单独使用 `/mindmem vault forget all`。

**Web 使用**　运行 `node scripts/vault.mjs ./dual.patch.yml web`。普通聊天照常使用。私人内容请通过原生命令，例如 `/mindmem 我的客户暗号是琥珀绣球。`。直接粘贴到普通输入框时，已识别的敏感文字会被拒绝入队。默认 Web 会话彼此隔离，切换 profile 或工作区会改变可见范围，单人专用的 Web profile 可使用固定 `userId`。不要在多人共享的 profile 配置同一个 `userId`。

**范围变化**　为隔离历史数据，双库普通记忆使用独立的作用域。首次开启或改变私人字段清单后，之前的普通记忆暂时不可见。恢复原配置可以重新访问原范围，旧记录仍在原库。已有会话可能携带旧消息，请从新会话开始。

**保护边界**　规则不能识别所有隐私语义。不要在普通聊天中输入未经标记的秘密，特别是省略字段名的值。无法判断时用专用启动器和 `/mindmem vault set`。双库不清除旧日志，也不保护剪贴板、附件、终端输出、早于插件读取输入的程序或被控制的宿主。本构建在 DSH 0.2.2-rc.5 和 0.3.0-rc.4 上验证了 `agent.inbox.splice` 入队路径。升级 DSH 后请先在隔离环境执行 `node scripts/dual-smoke.mjs` 复测。

### 双库冷启动与复测

使用上面的单个绝对路径 `vaultPath` 和专用启动器时，Headless 与 Web 可以在 DSH 加载期间验证保险库。仅支持标准安装目录和示例格式的 YAML 或 JSON 数组。复杂配置、引号包裹的 YAML 路径或自定义安装位置可能回到插件加载后并行开库。口令留空的双库聊天只开普通库。

保险库连接只供本次启动领取一次。领取时再次核对路径、文件身份和密钥信封。30 秒内未领取即失效，启动超时或口令错误需要重启。两库都通过校验后才可使用。没有跨进程的解锁缓存，日常闲置锁定规则不变。

- 冷启动对照使用 `node scripts/benchmark-dual.mjs 20 report.json`，可设置 `DSH_SMOKE_PACKAGE` 指向待测安装包。每轮交替顺序，分别启动仅使用 `pq` 和同时解锁双库的真实 DSH 进程。加 `--local` 换成 `local` 主库。加 `--locked` 另测锁定启动。使用不存在的报告文件名。
- 加 `--control` 可在每轮再运行一次完全相同的单库命令。`wall.controlDelta` 衡量重复启动的波动，不从验收结果里扣除。完整命令以 `wall.pairedDelta.p95Ms` 判断，分别计算两组 P95 再相减会改变含义。
- `preOpen` 记录插件开始开库前的耗时。`dual.slack` 是开始开库的时间减去保险库准备完成的时间，正值表示准备工作提前完成，负值表示仍有重叠。
- `dual.prepare` 包含与宿主重叠的保险库准备时间。`open` 是插件打开并安装的时间，`dual.residual` 为双库这段时间减去同进程主库打开时间。`ready` 从 Node 进程启动计至插件就绪，`wall` 计入创建进程、执行读取和退出。`pairedDelta` 是每对的双库减单库。不能把提前完成的工作算作零成本。
- `node scripts/dual-smoke.mjs` 用回环模型检查隔离。实测在线模型时设置 `SODU_BASE_URL` 和 `SODU_MODEL`，运行 `node scripts/dual-smoke.mjs --live` 并在终端隐藏输入凭据。普通合成对话会发送至指定的兼容接口。测试代理在转发前检查私人测试标记，并验证模型原始响应和 DSH 最终答案。

## 保险库

适合需要隔离私人资料的工作区。需要含 `scripts/vault.mjs` 的构建和 [Node.js 24.7 或更高版本](https://nodejs.org/docs/latest-v24.x/api/crypto.html#cryptoargon2algorithm-parameters-callback)。Windows 使用当前账户 DPAPI，Linux 先准备[设备凭据](linux-encryption.md)。请在个人专用的可信 DSH profile 安装本构建，确认没有其他插件记录输入或输出。

**两种解锁途径请分开保管。** 正常工作用设备凭据和日常口令。离线恢复用受保护的恢复文件和恢复口令，无需原设备或原日常口令。请让密码管理器分别生成两条独立的长随机口令。两条口令均须单行且为 12 至 1024 字节，程序拒绝复用同一口令。若两种途径都丢失，数据无法找回。

先准备好限制访问的目录。以下示例中 `E:` 为可移除的离线介质。

```powershell
$tool = './lib/memory/storage.js'
$db = 'D:/Private/MindMem/vault.sqlite'
$key = 'E:/Recovery/vault.key'
node $tool keygen $key --protected
if ($LASTEXITCODE) { throw 'Recovery key creation failed' }
node $tool init $db vault $key
if ($LASTEXITCODE) { throw 'Initialization failed' }
node $tool check $db
```

在本机终端按提示输入，输入时不回显。先创建恢复口令，初始化时验证它，再设置日常口令。核验后请移走恢复介质。**已有库请先停写和备份**，将上面的 `init` 换成 `node $tool migrate 'D:/Private/MindMem/old.sqlite' $db vault $key`。换口令时也可用同一命令迁移到新路径。怀疑恢复密钥泄露时须重新生成恢复文件并重做备份。旧库、旧备份和已有 DSH 会话不会被改写，原有凭据对旧副本仍然有效。

将下面的配置保存为本地 `vault.patch.yml`，替换为实际绝对路径，文件中只放非敏感配置。

```yaml
- id: dsh-mind-mem-plugin
  config:
    dbPath: D:/Private/MindMem/vault.sqlite
    encryption: { mode: vault }
    idleLockSeconds: 300
```

在同一工作区执行 `node scripts/vault.mjs ./vault.patch.yml`。先输入日常口令，再按提示输入 `set 测试 = 青瓷绿`。再次运行并输入 `get 测试`，本地终端会显示结果。启动器自动加上 `/mindmem`，命令和口令分别通过标准输入与一次性专用管道传给 DSH。每次运行都需解锁。使用普通终端时避免录屏和输出重定向。

- **会话范围**　保险库强制关闭自动采集、召回注入和模型钩子。插件让 DSH 跳过命令参数记录，并在持久化前把输出和异常替换成状态。会话仍能看见命令发生的时间、名称及状态。其他模式可同时设置 `commandsOnly: true` 和 `privateCommands: true` 获得命令隔离。
- **Web**　运行 `node scripts/vault.mjs ./vault.patch.yml web`，仅监听本机。Web 只回报保存、命中、删除等状态。默认 Web 会话与 Headless 的身份范围不同，不保证互相可见。输入 `/mindmem lock` 或闲置 300 秒即关闭此进程的数据库连接，需重启解锁。超时可设 1 到 86400 秒，其他进程独立计时。
- **边界**　普通聊天、历史会话、浏览器、终端输出、外部日志及其他插件均不在保护范围内。不要把口令或私密资料发进普通聊天。掌握已解锁进程、得到明文数据库密钥或同时得到恢复文件和恢复口令的人仍可能读取数据。Windows 未接入 Hello 或 TPM 硬件证明，Linux 可按系统部署选用 TPM 绑定凭据。
- **实现**　沿用 `pq` 的混合密钥封套。设备私钥和恢复私钥分别使用独立随机盐、[RFC 9106 第二组推荐的 Argon2id 参数](https://www.rfc-editor.org/rfc/rfc9106.html#section-4)（64 MiB，3 遍，4 路）和 AES-256-GCM 保护。只在建库、解锁或恢复时派生密钥，已打开的连接仍走原有 SQLite 读写路径。程序尽可能清空可写缓冲区，无法保证运行时的所有副本都被立即擦除。
- **集成**　直接使用 TypeScript 时传入 `await MemoryEngine.open(path, { encryption: { mode: 'vault' } }, passwordBuffer)`，调用方在 `finally` 中清空口令并在使用后关闭连接。独立引擎由调用方管理超时。非交互启动器只在 `MINDMEM_UNLOCK_FD`、`MINDMEM_NEW_FD` 或 `MINDMEM_RECOVERY_FD` 中传递管道描述符编号（至少 3），日常启动仅用第一项。每条管道写入一次口令后立即关闭，禁止将口令写入参数、环境变量或配置。

## 新建与启用

Linux 用户请先按[桌面与服务器配置指南](linux-encryption.md)准备设备密钥。先停止使用目标文件的所有 DSH 进程。路径指向新文件，父目录须已存在。以下 PowerShell 示例的 `E:` 代表单独保管、已经限制访问权限的离线介质。恢复文件含私钥，切勿提交、粘贴到聊天或与备份放在同一个位置。Windows 下文件权限继承父目录的 ACL。

```powershell
$tool = './lib/memory/storage.js'
$db = 'D:/Private/MindMem/new.sqlite'
$key = 'E:/Recovery/mindmem.key'

node $tool keygen $key
if ($LASTEXITCODE) { throw 'Key creation failed' }
node $tool init $db pq $key
if ($LASTEXITCODE) { throw 'Initialization failed' }
node $tool check $db
```

只用本机保护时，跳过 `keygen`，改用 `node $tool init $db local`。初始化会验证设备解锁，`pq` 还会用恢复私钥核对能否解开同一把库密钥。完成一次独立恢复演练后断开恢复介质。常规使用和备份不需要这份私钥。

把下面的配置合并到当前 profile 的插件补丁，路径与模式必须对应。重启 DSH 后可使用 `/mindmem set 测试 = 青瓷绿` 和 `/mindmem get 测试` 验证。

```yaml
- id: dsh-mind-mem-plugin
  config:
    dbPath: D:/Private/MindMem/new.sqlite
    encryption:
      mode: pq
```

只想使用显式命令时，可在同级 `config` 中增加 `commandsOnly: true`。插件仅注册 `/mindmem`，跳过自动采集、召回注入、向量检索和辅助模型钩子。DSH 自己的命令输出、聊天历史和外部服务日志仍由宿主管理。

独立 TypeScript 调用使用 `await MemoryEngine.open(path, { encryption: { mode: 'pq' } })`，在 `finally` 中调用 `close()`。同步构造函数仅用于普通库。加密驱动、设备密钥或文件缺失，密钥不匹配，表不完整，打开都会失败。临时锁定需关闭所有访问该库的进程，重新启动时仍需可用的设备凭据。

## 切换模式与更换密钥

先在停写状态下备份并验证源库。每次迁移都创建新库、新数据密钥和新的 `.sealed` 文件。留出两份库及日志的空间。按需选择下面一条命令，每次指定未使用的新路径。

```powershell
# 明文或本机加密切到后量子保护，已准备好离线恢复密钥
node $tool migrate 'D:/Private/MindMem/old.sqlite' $db pq $key

# 关闭后量子，保留本机加密
node $tool migrate $db 'D:/Private/MindMem/local.sqlite' local

# 明确导出为明文，会在磁盘上产生可直接读取的完整副本
node $tool decrypt $db 'D:/Private/MindMem/plain.sqlite'
```

- 同模式迁移也会生成新密钥。更换恢复身份时先另行创建新私钥，再迁移并重做备份。旧快照仍需原私钥。
- 迁移期间源库持有 SQLite 写锁。完成后先检查新库，**人工同时切换 `dbPath` 与模式**，再重启，不要让两个路径继续各自写入。保留原 profile、工作区、角色和用户映射，换机时需重新核对可见范围。
- 主库与相邻的 `<dbPath>.sealed` 为一对。新文件先发布密钥封套再发布主库，不覆盖已有文件。断电可能只留下封套，出现这种情况时保持停写，保留原库并使用新路径重新迁移。缺少任一文件都不能将剩余文件当成可用库。
- 迁移不会删除旧明文、历史备份、同步盘或系统快照。确认成功并按照自己的留存策略单独处置。删除文件无法保证清除所有历史副本。

## 独立备份与恢复

```powershell
$backup = 'D:/Backups/memory-01.mmbackup'
$stamp = 'F:/Checkpoints/memory-latest-01.sealed'
$receipt = node $tool backup $db $backup | ConvertFrom-Json
if ($LASTEXITCODE) { throw 'Backup failed' }
node $tool checkpoint $db $stamp
if ($LASTEXITCODE) { throw 'Checkpoint failed' }

# 恢复演练。实际灾备应从独立可信的记录读取 SHA-256 和最新检查点。
$restored = 'D:/Private/MindMem/restored.sqlite'
node $tool restore $backup $stamp $receipt.sha256 $restored $key
if ($LASTEXITCODE) { throw 'Recovery failed' }
node $tool check $restored
```

`local` 恢复时省略最后的 `$key`。每份加密备份用独立的随机密钥，封套与加密 SQLite 快照组成单个文件。备份过程以一个读事务覆盖已提交的 WAL 数据，在另一个已设密钥的连接中逐表复制，逐行复核八张表，再校验完整性和外键。大库备份会扫描全库，建议避开写入高峰。普通库保留 SQLite 原生在线备份。

请独立保管可信回执与最新检查点。每次删除后重新生成检查点和备份，不要覆盖旧文件。恢复时验证包摘要、库身份和删除记录。旧快照和最新检查点不匹配时拒绝恢复。若备份、回执和检查点一并回滚，单机无法判断哪份最新。

**请在设备仍能解锁时准备备份。** 当前命令行的跨机恢复入口使用备份包和检查点。只有原始 SQLite 文件无法恢复。离线私钥遗失、且设备也不能再解锁时，无法恢复数据。

## 性能与安全边界

- 新建、迁移或从快照恢复出的加密库采用 [WAL](https://www.sqlite.org/wal.html)，每条加密连接显式要求 [synchronous=FULL](https://www.sqlite.org/pragma.html#pragma_synchronous)。使用同一台机器上的本地磁盘，目录须允许创建 `-wal` 和 `-shm`。运行期间不要删除这些文件，也不要只复制主库做备份。旧库保留原日志模式，停写后执行上面的同模式迁移可启用 WAL。
- Windows x64 离线包在当前进程内加载 `lib/memory/device.node`，用 [Rust age 0.13 的混合身份](https://docs.rs/age/0.13.0/age/pq/struct.Identity.html)解封设备密钥。每次开库都用当前用户的 DPAPI 和对应密文验证设备身份，解封后清理传入和返回的密钥缓冲区。组件缺失或认证失败会终止开库。生成密钥、离线恢复和直接运行源码仍使用 JavaScript 实现。
- 从旧版加密包升级时停掉 DSH，在新目录安装完整包，保留现有数据库、封套和模式。解封性能优化不需要迁移数据。构建 Windows 包需要 Rust MSVC 工具链与 Windows SDK，部署端不需要安装 Rust 或 Go。构建命令为 `npm run pack:windows`，不要用普通 npm 包替代优化包进行性能复测。

- [SQLite3 Multiple Ciphers](https://utelle.github.io/SQLite3MultipleCiphers/docs/ciphers/cipher_sqlcipher/) 使用 SQLCipher 4 兼容格式，4 KiB 页、AES-256-CBC 和逐页 HMAC。绑定采用原生二进制密钥接口和内存临时表。测试中用 SQLCipher 4.22.0 Community 交叉读写了合成文件。兼容驱动没有原版的 `cipher_integrity_check`，本工具执行页认证、SQLite 完整性、外键和数据复制校验。
- `local` 由 [Windows 当前用户 DPAPI](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata) 保护随机的 32 字节数据库密钥。`pq` 通过 [age-encryption](https://github.com/FiloSottile/typage) 的[混合接收者](https://github.com/FiloSottile/age/blob/main/pq.go)封装密钥，使用 [ML-KEM-768](https://csrc.nist.gov/pubs/fips/203/final) 和 X25519，Windows 的设备私钥由 DPAPI 保护。Linux 的设备封装使用系统交付的 32 字节密钥与 AES-256-GCM，`pq` 模式将完整的 age 密文作为认证数据的一部分。产品未经独立安全审计或 FIPS 认证。
- 加密驱动按需加载。后量子解封发生在每次打开连接时，已打开的连接复用至进程关闭，最多缓存 64 条 SQL 语句计划。加密路径不增加模型调用。命令行每次新进程需重新加载依赖、验证身份和解锁。
- 静态加密降低文件泄露风险。文件大小、访问时间和部分日志元数据仍可能可见。运行中的同账户程序、管理员、系统转储、DSH 消息与外发模型请求仍需单独防护。需要强隔离时应分开操作系统账户和数据库目录。
- 一并交付的设备密钥封套受当前用户保护，库标识在密封内容和数据库内交叉核对。当前没有独立的硬件计数器或外部登记服务，不能检测完整库和封套同时被换回同账户的旧副本。

## 验收与复测

当前 Windows 离线包的结果和复现命令见[冷启动与真实 DSH 并发实测](encryption-results.md)。本节下方保留早期源码测试，不能代表当前包。

使用与项目兼容的 DSH 0.2.2-rc.5。多版本共存时可将 `DSH_CLI_JS` 指向该版本的 `lib/bin.js`。下列命令均生成临时合成数据，不读取现有业务库。正式部署前请另用实际目标卷和运行账户执行磁盘检查。

```powershell
node scripts/check-volumes.mjs . $env:TEMP $env:TEMP $env:TEMP pq
node scripts/check-volumes.mjs . $env:TEMP $env:TEMP $env:TEMP vault
node scripts/benchmark-sqlite.mjs 120 10 20 --vault
node scripts/vault-smoke.mjs
node scripts/benchmark-sqlite.mjs 100 10 100
node scripts/benchmark-encryption.mjs 6 180
```

在同一台 Windows x64 机器、Node.js 24.18.0、DSH 0.2.2-rc.5 上运行两轮，每种模式使用独立临时 profile。通过真实 Web RPC 和独立 headless 进程轮流执行中文 `/mindmem set` 与 `get`，验证每一个返回值、文件头和明文标记。两轮分别执行 834 和 1,194 条命令，含预热。计时不含首次建库、插件安装与模型生成。常驻 Web 每项每种模式先预热 12 次，再分别测 120 和 180 次。每轮命令行每项每种模式预热 1 次，再测 6 次。

| 真实 DSH 操作，中位数（毫秒） | 明文 | 本机加密 | 后量子 |
| --- | ---: | ---: | ---: |
| 第一轮 Web 读 | 22.53 | 23.83 | 24.41 |
| 第一轮 Web 写 | 34.53 | 35.92 | 33.87 |
| 第一轮命令行读 | 5,561 | 5,673 | 5,722 |
| 第一轮命令行写 | 5,756 | 5,680 | 5,769 |
| 第二轮 Web 读 | 41.45 | 41.18 | 41.40 |
| 第二轮 Web 写 | 54.61 | 58.25 | 51.48 |
| 第二轮命令行读 | 6,730 | 10,190 | 8,559 |
| 第二轮命令行写 | 11,384 | 7,847 | 7,929 |

第一轮验证初版，第二轮加入了连接级语句复用和开库前的表结构检查。第二轮主机负载一度达到 100%。两轮常驻 Web 里，后量子模式相对本机加密的读取中位数分别多 0.59 和 0.23 毫秒。命令行包含整个 DSH 的启动，样本少且波动明显。不能由某些写入耗时更短推断加密会提高吞吐量。

### 早期源码的 SQLite 引擎对照

第二轮 DSH 结束后，使用上述脚本直接测量 MemoryEngine。三种模式交替测试，每组 1,000 次单事实提交和 1,000 次按键读回，另测 100 次同进程重开、20 次新进程首次开库。首次开库从公共模块加载后开始计时，包括按需加载加密依赖及解锁，排除 Node 进程启动时间。均使用系统临时目录的文件库。

| 操作，P50 / P95（毫秒） | 明文 | 本机加密 | 后量子 |
| --- | ---: | ---: | ---: |
| 按键读取 | 1.57 / 3.59 | 2.04 / 5.04 | 1.95 / 4.77 |
| 单条写入 | 10.65 / 24.74 | 11.15 / 30.09 | 11.10 / 31.66 |
| 同进程重开 | 4.08 / 26.04 | 5.06 / 13.32 | 8.01 / 18.61 |
| 新进程首次开库 | 4.38 / 8.02 | 53.18 / 88.83 | 282.23 / 374.16 |

**验收仍有缺口。** 此次后量子相对本机加密的首次开库 P95 多约 285 毫秒，超过 50 毫秒预算。写入 P95 多 1.57 毫秒，约 5.2%，略超 5% 预算。本机加密写入 P95 较明文高约 21.6%，也高于 20% 目标。建议高频读取使用常驻进程。数据是本机观察值，不代表生产负载承诺。十万条记忆、实际客户磁盘、断电恢复和跨物理设备恢复还需单独验证。
