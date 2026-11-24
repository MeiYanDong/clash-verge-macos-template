# Android / FlClash：全局东京住宅

这是独立的手机版模板。使用**一个机场订阅**，只保留名称符合日本地区的中转节点，经过同一个东京 SOCKS5 静态住宅出口。白月光或奶昔任选其一；切换机场时，要给新的订阅也选择这个脚本。

```text
被 Android VPN 接管的应用 TCP → 当前机场的日本中转 → 东京住宅 → 目标网站
被规则捕获的应用 UDP / QUIC → REJECT
```

“全局”表示规则的默认出口也是东京住宅：Claude、ChatGPT、查 IP 网站及国内网站都采用这条路。它与电脑上的 Claude 东京／ChatGPT 美国／日常香港分流不同。中转组采用手动选择，首次默认优先名称为 `🇯🇵 V日本 01` 或 `🇯🇵 Japan 01` 的节点；保存过的选择可能优先，不承诺自动选最低延迟或自动换机场。

## 准备自己的私有脚本

需要一个支持 JavaScript 扩展脚本、`dialer-proxy` 和相应 DNS 字段的 FlClash/Mihomo 版本；机场订阅必须在 `proxies` 数组中提供节点。只有 `proxy-providers` 的配置、非 Clash 订阅链接、没有日本节点的订阅不受支持。地区筛选依据名称，并不能证明中转的真实地理位置。

在下载的仓库目录，用 Mac 或 Linux 上的 Node 22+ 生成文件；手机不需要 Node，也不需要运行 macOS 安装器：

```sh
node scripts/mobile.mjs init --out .private/mobile.json
```

编辑 **`.private/mobile.json`**，将 `demo` 改成 `false`，填写自己的东京住宅 `server`、数字类型的 `port`、`username`、`password`，保留 `type: "socks5"`。支持普通 SOCKS5 用户名密码认证，住宅连接本身不启用 TLS；地址填域名或 IPv4，不带协议、端口和路径。不要把真实值填回 `examples/mobile.example.json`。

```sh
node scripts/mobile.mjs render \
  --config .private/mobile.json \
  --out .private/mobile-all-tokyo.private.js
```

生成器不读取本机 Clash、订阅、浏览器或原有住宅配置，也不发起网络请求；输入与输出默认权限为 `0600`，已有文件不会被覆盖。重复生成时使用新的输出文件名。若编辑器改变了输入权限，执行 `chmod 600 .private/mobile.json` 后再生成。

生成的 **`mobile-all-tokyo.private.js` 含住宅账号密码**，只通过自己的本地文件传输导入手机。不要上传 GitHub、公开网盘或订阅转换网站。公开仓库里的 `.js.in` 是带占位符的源码，不能直接导入使用。

## 在 FlClash 中启用

1. 先备份手机当前配置，保留原机场订阅。新建或选择准备使用的那一个机场订阅。
2. 在脚本管理中选择“从文件导入”，导入生成的 `.private.js`；也可以在本地脚本编辑器粘贴内容并保存。
3. 打开**该订阅的扩展脚本设置，选择／勾选刚导入的脚本并保存**。只看到它出现在脚本列表里不代表订阅已使用它。版本不同，入口可能在订阅的“编辑／扩展”或“覆写”页面。
4. 使用“规则”模式，开启 Android VPN 接管需要走东京的应用，确认浏览器、Claude 均不在绕过列表中。首次加载或更换脚本应在空闲时重新加载配置、关闭旧测试连接后再验证。
5. 代理页面应出现“🗼 全部流量 · 东京静态住宅”和“🇯🇵 日本中转（仅中转）”。前者只有住宅；后者只有当前订阅的日本节点。不要同时叠加旧的 AI 分流脚本或其他规则／DNS 覆写。

当前官方源码将“导入脚本”和“给订阅选择扩展脚本”分开实现，见 [脚本管理](https://github.com/chen08209/FlClash/blob/afe7136002271fd64f098b154e7fff40be721eb8/lib/views/config/scripts.dart) 与 [订阅脚本选择](https://github.com/chen08209/FlClash/blob/afe7136002271fd64f098b154e7fff40be721eb8/lib/views/profiles/extend/script.dart)。这是源码核对，不代表所有已发布 APK 的菜单位置相同。

## 验收：以手机实际生效结果为准

| 检查 | 应看到的结果 |
|---|---|
| 生效规则 | `NETWORK,UDP,REJECT`，随后 `MATCH,🗼 全部流量 · 东京静态住宅`；没有旧机场的直连、香港或美国规则 |
| 代理链 | 默认组 → 东京住宅；住宅的 `dialer-proxy` 指向日本中转组；没有 DIRECT 或机场裸出口作为默认组的备选 |
| 节点列表 | 当前机场日本节点与一个住宅；没有原机场其他地区的节点或额外 providers |
| DNS | 目标域名的 DoH 指定经过住宅组；未被客户端自己的 DNS 覆写替换 |
| 查出口 | 在 VPN 接管的浏览器打开 [ipify](https://api4.ipify.org)，应等于住宅商提供的固定 IPv4；换另一个独立查 IP 服务复核 |
| Claude | 建立一条新请求，在连接详情中确认经过住宅组；不能只根据 `Claude` 进程名或日本节点的延迟判断 |

如果查到机场 IP，先检查第 3 步的脚本选择和生效规则，不要反复改住宅密码。若报 `MOBILE_NO_JAPAN_TRANSIT`，检查订阅格式、日本节点名称、协议以及是否夹带了其他代理链字段；不要将所有节点直接加入默认出口作为补救。

订阅刷新、切换机场、修改节点选择或更新客户端后，重复上述验收。日本中转测速只代表那一段，不能代替整条住宅链路检查。

## 保护范围

- 生成规则不会在住宅失败后主动回退到机场裸出口或 DIRECT；住宅不可用时，经这条已生效链路的连接会失败。**没有移植 Mac 的出口 IP 核验、自动恢复状态机或菜单栏状态灯**，也不会自动判断住宅商是否换了出口 IP。
- VPN 关闭、应用被排除、客户端强制直连模式、脚本报错后保留旧配置、以及客户端覆盖规则，都可能不受此脚本约束。因此脚本抛错不等于整部手机已断网。
- 代理服务器域名需要单独的启动 DNS；它不是目标网站 DNS。机场订阅下载、VPN 外流量和所有系统级 IPv6 旁路也不在“全部 TCP”的承诺内。需要更强约束时，必须另行验证设备的系统 VPN 限制。
- 拒绝的是应用 UDP/QUIC，不禁止机场协议自身使用 UDP 传输；Hysteria/TUIC 中转可能仍使用 UDP。视频或语音服务可能受影响。规则不添加局域网／国内直连例外。
- 普通 SOCKS5 住宅这一段不额外启用 TLS；网站 HTTPS 的加密由应用和目标网站负责。模板不验证住宅商信誉、地区标签或账号是否可登录。

链式代理与 DNS 字段依据 [Mihomo dialer-proxy](https://wiki.metacubex.one/config/proxies/dialer-proxy/) 和 [DNS 配置](https://wiki.metacubex.one/config/dns/)。不要用“模板检查通过”代替手机上的最终验收。

## 离线复核与分享

```sh
# 仅生成虚构示例，不能用于真实上网。
node scripts/mobile.mjs render --config examples/mobile.example.json \
  --out .private/mobile-demo.private.js --demo
node --test tests/mobile.test.mjs
# 可选：只调用另一个 Mihomo 进程的 -t，不启动 TUN 或加载生产配置。
MIHOMO_BINARY=/path/to/mihomo node --test tests/mobile.test.mjs
```

`--demo` 只允许虚构资料用于离线检查，不是可使用的机场／住宅。没有提供 `MIHOMO_BINARY` 时，Mihomo 检查显示跳过。全仓库测试、公开文件扫描与打包见根目录 README；只分享公开源码包，不分享 `.private` 或生成的脚本。
