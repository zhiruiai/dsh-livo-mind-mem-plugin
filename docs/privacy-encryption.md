# MindMem 数据库加密与恢复

**本地候选版 · Windows x64 与 [Linux x64](linux-encryption.md) · Node.js 24 · DSH 0.2.2-rc.5**

已发布的 v1.0.0 没有此功能。请使用包含 `lib/memory/protected.js` 和加密依赖的构建。已有库保持明文，安装、升级和重启都不会自动迁移。所有示例都在插件目录运行，路径为示例，请先准备好有独立访问权限的本地目录。

| 配置模式 | 磁盘上的 SQLite | 谁能解锁 | 备份恢复 |
| --- | --- | --- | --- |
| `off`，默认 | Node 内置 SQLite，明文 | 有文件权限的用户 | 普通 SQLite 快照与删除检查点 |
| `local` | AES-256 加密页与逐页认证 | Windows 当前用户或 Linux 设备凭据 | 需要原设备的解锁能力 |
| `pq` | 与 `local` 相同 | 本机用户持有的设备密钥 | 加密快照、最新检查点、可信回执和离线恢复私钥 |

选 `local` 适合只在一台设备上工作的人。需要换机或长期保留备份时选 `pq`。**只有 `off` 会写明文数据库。** 只关闭后量子保护时，应迁移到 `local`。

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
