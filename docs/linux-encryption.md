# Linux 上的 MindMem 加密

适用于 Linux x64、Node.js 24、DSH 0.2.2-rc.5 的源码候选版。**插件索引中的 v1.0.0 仍只支持明文。** 已有库不会自动转换。请先备份，使用新路径试运行。

| 模式 | 数据文件 | 下次启动需要 |
| --- | --- | --- |
| `off`（默认） | 明文 SQLite | 无设备密钥 |
| `local` | 加密 SQLite | 原来的 Linux 设备凭据。丢失后连同备份一起无法解锁 |
| `pq` | 相同的加密 SQLite，另用 ML-KEM-768 + X25519 封装密钥 | 日常只需设备凭据。换机时使用备份、最新删除检查点、可信 SHA-256 回执和离线恢复私钥 |

## 准备安装包

在仓库根目录执行。部署机需要 DSH 和 pnpm。使用已有候选包时，在包所在目录解压到新目录，后文的 `tool` 指向其中的 `package/lib/memory/storage.js`。

```bash
npm ci --ignore-scripts
archive=$(npm pack --silent)
dsh plugin --profile headless add "file:$PWD/$archive"
tool="$PWD/lib/memory/storage.js"
```

Web 用户换成 `--profile web`。请保留安装包，使用服务时以 DSH 的运行账户安装。设备凭据从下面两种方式中选一种。**密钥内容不要填入环境变量、命令行参数、插件配置或 Git。**

## 桌面用户

需要已解锁的 Secret Service（例如 GNOME Keyring）和 `/usr/bin/secret-tool`，Debian 或 Ubuntu 可安装 `libsecret-tools`。请在本人桌面会话的 Bash 中执行一次。

```bash
set -eo pipefail
test -z "${CREDENTIALS_DIRECTORY+x}"
MINDMEM_KEYRING_ID=$(node -p 'crypto.randomUUID()')
export MINDMEM_KEYRING_ID
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))" |
  /usr/bin/secret-tool store --label='MindMem device' application mindmem device "$MINDMEM_KEYRING_ID"
printf 'export MINDMEM_KEYRING_ID=%s\n' "$MINDMEM_KEYRING_ID"
```

保存最后输出的**非秘密标识**。以后在启动 DSH 和管理工具的环境中设置相同标识。保留密钥环里的原条目。[secret-tool](https://manpages.debian.org/bookworm/libsecret-tools/secret-tool.1.en.html) 在属性相同时会覆盖旧值，切勿用原标识重新生成密钥。插件只查询该条目，最长等待 5 秒。若已设置 `CREDENTIALS_DIRECTORY`，即使其为空或不可读也不会尝试桌面钥匙串。

```bash
umask 077
dir="$HOME/.local/share/mindmem"
mkdir -p "$dir"
db="$dir/private.sqlite"
key=/media/offline/mindmem-recovery.key
node "$tool" keygen "$key"
node "$tool" init "$db" pq "$key"
node "$tool" check "$db"
```

将 `/media/offline` 换成你已挂载且限制访问的离线介质。选 `local` 时省略 `keygen`，使用 `node "$tool" init "$db" local`。已有明文库请先停写，改用 `node "$tool" migrate "$old" "$db" pq "$key"`。旧库及其备份仍是明文。

## 服务器

推荐 [systemd 凭据](https://systemd.io/CREDENTIALS/) 和独立服务账户。以下示例使用系统服务、systemd 250 或以上、已存在的 `mindmem` 用户和仅该用户可写的 `/var/lib/mindmem`。按实际环境修改工具路径。以下初始化只做一次。

```bash
sudo bash -euo pipefail <<'ROOT'
umask 077
dir=/etc/credstore.encrypted
mkdir -p "$dir"
work=$(mktemp -d "$dir/.mindmem-XXXXXX")
trap 'rm -rf -- "$work"' EXIT
head -c 32 /dev/urandom | systemd-creds encrypt --with-key=host --name=mindmem.key - "$work/blob"
ln -T "$work/blob" "$dir/mindmem.key"
ROOT
```

最后一步在目标已存在时会失败，不会替换原凭据。`host` 依赖系统主机密钥，拥有整盘访问权限的人可能同时获得它。具备 TPM 2.0 的机器如果要求硬件绑定，应在首次创建前按 [systemd-creds 手册](https://www.freedesktop.org/software/systemd/man/latest/systemd-creds.html) 验证可用性，并显式选用 `--with-key=host+tpm2`。本项目没有验证物理 TPM 或固件更新后的解锁。

在现有 DSH 系统服务的配置中加入以下设置。修改后需让 systemd 重新加载配置并重启相应服务。

```ini
[Service]
User=mindmem
PrivateMounts=yes
LoadCredentialEncrypted=mindmem.key:/etc/credstore.encrypted/mindmem.key
```

初始化、检查、迁移和备份也必须获得同一份凭据。以下 Bash 示例以临时服务执行，先确认服务用户有权访问工具、数据库目录和恢复介质。

```bash
storage() {
  sudo systemd-run --wait --pipe --collect -p User=mindmem -p PrivateMounts=yes \
    -p LoadCredentialEncrypted=mindmem.key:/etc/credstore.encrypted/mindmem.key \
    /usr/bin/node /opt/mindmem/package/lib/memory/storage.js "$@"
}
db=/var/lib/mindmem/private.sqlite
key=/media/offline/mindmem-recovery.key
storage keygen "$key" && storage init "$db" pq "$key" && storage check "$db"
```

设备凭据由 systemd 在 `$CREDENTIALS_DIRECTORY/mindmem.key` 提供，内容为 32 个原始随机字节。容器接入同样的接口时要挂载独立的私有目录，目录和文件归运行用户所有，推荐权限分别为 `0700` 和 `0400`，需要可访问 `/proc/self/fd`。拒绝符号链接、硬链接、过宽的普通目录权限及错误长度。systemd 在 `/run/credentials/<unit>` 下用 root 持有、通过 ACL 授权的只读目录和文件另行识别。

## 接入 DSH 与恢复

将下列内容合并到对应 profile 的插件补丁。请填实际绝对路径，桌面用户不能直接照抄服务路径。重启后分两次执行 `/mindmem set 测试 = 青瓷绿` 和 `/mindmem get 测试`，确认能读回。保管好数据库及相邻的 `.sealed` 文件。

```yaml
- id: dsh-mind-mem-plugin
  config:
    dbPath: /var/lib/mindmem/private.sqlite
    encryption:
      mode: pq
```

服务器的备份和换机恢复示例见下。桌面运行时将 `storage` 换成 `node "$tool"`。按[恢复要求](privacy-encryption.md#独立备份与恢复)分开保管备份、回执、最新检查点与私钥。发生删除后应更新检查点。常规读写与备份无需连接离线介质。

```bash
storage backup "$db" "$backup"
storage checkpoint "$db" "$checkpoint"
# 在新设备准备新的 Linux 凭据，使用备份时独立保存的 sha256。
storage restore "$backup" "$checkpoint" "$sha256" "$new_db" "$key"
storage check "$new_db"
```

设备密钥只用于封装和解封。Linux 使用 Node.js Web Crypto 的 AES-256-GCM，独立随机 12 字节 IV 和 16 字节认证标签。`pq` 将本机私钥与对应的 age 密文绑定。开库失败时不会降级成明文。连接打开后不会在每次查询时读取凭据，撤销凭据后应关闭现有进程。同一账户中的其他程序、已解锁的进程内存、DSH 历史和外发模型请求不在静态加密保护范围内。

## 验收范围

Linux x86_64 容器，Node.js 24.24.0、DSH 0.2.2-rc.5、pnpm 11.28.5。使用打包安装、隔离的 profile 和合成中文数据，未请求外部模型。

- 私有凭据目录与 GNOME Keyring 各执行 18 次全新命令行读写、84 次常驻 Web 读写，共 204 次，含预热。三种模式均核对返回值，并检查主库文件头和明文标记。复测使用临时内存盘，仅验证功能。
- 另用 systemd 252 的 `systemd-creds` 和主机密钥生成、解密凭据，在模拟服务目录以非 root 用户验证 `local`、`pq`。没有启动完整 systemd 服务或接入物理 TPM。
- 在已安装上述依赖、D-Bus 和 GNOME Keyring 的 Linux 测试机上，执行以下命令复现。脚本创建临时目录和独立的桌面总线。

```bash
node --test test/{keys,encryption,linux-device,observation-vectors}.test.mjs
DSH_SMOKE_PACKAGE="$PWD/$archive" bash scripts/linux-encryption-smoke.sh
```
