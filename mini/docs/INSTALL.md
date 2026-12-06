# 安装与使用

## 依赖与输入

在目标 Mac 上构建。需要 macOS、Node 22+、Xcode Command Line Tools、Clash Verge Rev／Mihomo，以及 Clash 已有的 GeoIP／GeoSite 数据。本地核验使用 Mihomo 1.19.31；不同版本需要重做验收。

公开包不附带第三方软件。Node 要使用只依赖系统库的独立发行版；Homebrew 动态链接版可能被构建器拒绝，不应直接复制到另一台机器。Mihomo 可使用已安装 Clash Verge 内的内核。

```sh
umask 077
mkdir -p .private
cp mini/examples/config.example.json .private/mini-input.json
chmod 600 .private/mini-input.json
```

编辑这份私有输入：

1. 将 `demo` 改为 `false`。
2. 填入两家机场的节点快照。白月光使用 VLESS，奶昔使用 AnyTLS；本版按 `🇭🇰 V香港 01`／`🇭🇰 Hong Kong 01` 等已有命名筛选香港节点，也需要各家的美国节点。若供应商改了类型或名称，先改适配器并测试，不能把其他地区改名冒充香港。
3. 填入越南、美国服务的 `server`、`port`、`username`、`password`、`expectedIp`。越南的最终出口必须稳定且已独立核实。
4. `subscriptionUrl` 可留空，使用离线节点快照；需要主 Clash 刷新时可填写自己的 HTTPS 订阅。越南网关仍使用构建时快照，**不会随主订阅自动同步**。

示例全部无效。不能把真实输入、生成配置、安装包或回执提交到 Git。

## 构建

在目标 Mac 把三个变量改成自己的绝对路径。Geo 数据目录通常在 Clash 的应用支持目录中。

```sh
MINI_NODE_BINARY='/absolute/path/to/standalone/node'
MINI_MIHOMO_BINARY='/Applications/Clash Verge.app/Contents/MacOS/verge-mihomo'
MINI_GEO_DIRECTORY="$HOME/Library/Application Support/io.github.clash-verge-rev.clash-verge-rev"

node mini/scripts/toolkit.mjs prepare \
  --config .private/mini-input.json --out .private/mini-install \
  --node "$MINI_NODE_BINARY" --mihomo "$MINI_MIHOMO_BINARY" \
  --geo "$MINI_GEO_DIRECTORY"
```

构建会编译状态灯、运行原生断言，并用禁止出站的独立内核解析候选规则。它不启动第二个 TUN，也不安装或加载生产配置。构建出的私有包绑定当前用户名目录及账户编号，并记录文件摘要。公开源码本身没有固定用户名、设备名或账户编号。

输出目录必须不存在；失败后使用新的目录，先检查错误，不要覆盖一个来源不明的旧包。

## 首次安装

先看安装计划，再执行：

```sh
node mini/scripts/toolkit.mjs install --package .private/mini-install
node mini/scripts/toolkit.mjs install --package .private/mini-install --apply
```

安装器只面向**尚未安装本组件**的目标账户。已有同名网关、指示灯、文稿目录或登录项会被拒绝，专线端口被占用也会被拒绝；它不是旧版升级器。若安装中途失败，先查看已经创建的目录及登录项，不能靠重复运行覆盖。

安装位置：

| 内容 | 位置 |
| --- | --- |
| 网关、独立浏览器资料、私有服务输入与状态 | `~/Library/Application Support/ClaudeVietnam/` |
| 状态灯 | `~/Applications/Claude 越南状态.app` |
| 网络检查、专用浏览器与待导入配置 | `~/Documents/网络配置/Mac-mini-越南分流/` |
| 登录启动项 | `~/Library/LaunchAgents/local.claude-vietnam.*.plist`、`local.mini-clash.startup.plist` |

接着在 Clash Verge 中：

1. 保存现有任务并备份原配置。
2. 通过 Clash 自己的界面安装／启用 TUN 所需系统服务；此处可能需要一次本机管理员确认。本包不配置免密码 sudo，也不索取管理员密码。
3. 导入文稿目录中的 `MiniVietnam.private.yaml`，切换到它；保持规则模式、TUN 开启，关闭会改写这份候选规则的全局脚本／合并规则。
4. 等待网关核验。安装成功只表示文件和登录项就位，**绿灯及实际分流测试通过后才算网络验收通过**。

不要关闭正在承担当前通信的代理后再操作。首次导入会改变目标 Mac 的路由，应在能接受连接重连时进行。

## 验收与维护

先运行文稿目录中的“检查 Claude 越南网络”，或从仓库读取脱敏状态：

```sh
node mini/src/mini-vietnam-status-input.mjs
```

核对 `clashCheck=VERIFIED`、`latch.state=READY`，再在 Clash“连接”页分别核对 Claude、ChatGPT、普通海外、国内网站的新请求。用专用浏览器做公开出口检查；不要用登录、付款或交易来做首轮测试。

在没有正在运行的任务时，再单独验收：临时故障及恢复、TUN 关闭／恢复、Clash 重启、睡眠／唤醒和整机重启。人工锁定测试应保持锁定，必须由操作者明确恢复；不要为显示绿灯而绕过契约检查。若规则被 Clash 改写，核对实际规则与候选差异，修正来源后重新构建，不要把任意活动规则登记成“已批准”。

当前分享版不自动迁移旧组件，也不提供覆盖升级。机场更换节点参数后，越南网关快照必须重新构建并重新验收；主订阅刷新不等于网关快照刷新。源代码中的显式 `lock`／`arm` 控制仅用于已了解状态的维护者，状态灯从不调用它们。

停止使用时，先退出 Claude 和专用浏览器，在 Clash 中切回已验证的原配置，再卸载三个对应登录项并归档本组件目录。不要先删网关再继续使用仍指向它的规则。用户已有其他 Clash、浏览器或云端配置不属于本组件，应保留。
