# Clash Verge macOS、Mac mini 与 Android 模板

将双机场分流、美国住宅链路和 Claude 东京通道整理为可配置的本地工程，并提供独立的 Android / FlClash 全局东京住宅脚本。仓库只包含公开源码、虚构示例和测试；使用者提供自己的订阅、住宅账号及预期出口 IP。

**当前为 0.3.0 分享候选。** 新增 Mac mini 越南分流、只读 Claude 菜单栏状态灯和首次安装工具；保留原有东京版与手机版。已有源码回归、隔离解析及本机编译检查，尚未在另一台干净 Mac 完成管理员安装、真实出口、重启和登录验收。详见 [验证记录](docs/VERIFICATION.md)。

**Mac mini 从这里开始：[越南网络与 Claude 状态灯](mini/README.md)。** 普通 Chrome 按网站分流，Claude 专用浏览器走越南。使用独立的 `mini/scripts/toolkit.mjs`，不要与下面东京版的安装命令混用。

**安卓手机从这里开始：[FlClash 手机版配置与导入](docs/MOBILE.md)。** 默认全部走东京住宅，使用单机场，不需要安装 macOS 服务。

## 两个层级

以下两个层级针对电脑；手机版使用独立入口，保持原有电脑分流方案。

| 层级 | 功能 | 依赖 |
|---|---|---|
| `basic` | 双机场；美国主备中转 → 美国住宅；两条日本中转 → 同一东京住宅；应用和域名分流 | 支持相关字段的 Mihomo／Clash Verge；需按实际版本验证 |
| `macos` | 基础分流＋独立东京网关、核验出口、故障锁定、符合条件后恢复、菜单栏状态灯、登录后预检 | macOS、Node 22+、Clash Verge/Mihomo、Xcode Command Line Tools |

可选模块：独立 Chrome、防护扩展、登录链接接管、Claude 工具分流，以及 Claude 调用 Codex 时单独使用美国线路。登录接管的系统原生认证窗口路径尚未验收，默认不开启。

```mermaid
flowchart LR
  A[Claude Desktop / 已配置的工具] --> G[东京本机网关]
  G --> J1[机场一日本中转]
  G --> J2[机场二日本中转]
  J1 --> JP[同一东京住宅]
  J2 --> JP
  B[ChatGPT / Codex / Grok] --> US[机场一美国优先 · 机场二备用]
  US --> R[美国住宅]
  C[其他海外流量] --> HK[双机场香港]
```

东京不可用时，网关拒绝连接，没有机场裸出口或 DIRECT 选项。自动恢复只处理明确的暂时故障；人工锁定、规则变化、出口不符保持锁定。这里是应用代理与 TUN 规则配合，**不是独立于 Clash 的整机防火墙**，也不是账户或设备指纹隔离工具。

## 先离线体验

从 GitHub 获取模板后，在仓库目录执行：

```sh
git clone https://github.com/MeiYanDong/clash-verge-macos-template.git
cd clash-verge-macos-template
node scripts/toolkit.mjs init --out .private/config.json
# 编辑自己的私有配置；示例不能部署。
node scripts/toolkit.mjs render --config examples/config.example.json --out .private/demo --demo
npm test
npm run audit:public
```

这些命令不安装服务、不改当前 Clash、不切换默认浏览器、不连接机场。安装和卸载入口不带 `--apply` 时只显示计划。

正式步骤见 [安装指南](docs/INSTALL.md)；配置项见 [配置与更新](docs/CONFIGURATION.md)；授权与保护范围见 [边界](docs/BOUNDARIES.md)。

## 分享

```sh
npm run check
npm test
npm run audit:public
npm run pack:public
```

只分享 `dist/clash-verge-macos-template-0.3.0.zip`，其中包含 mini、手机版及原 macOS 版源码和说明。导出严格使用 `PUBLIC-FILES.json` 清单，包含源码而不包含 Node/Mihomo 可执行文件；`.private`、安装包、浏览器数据、回执和 Git 历史不会进入压缩包。首次修改公开文件集后必须人工复核并更新清单。已存在的同名导出不会被覆盖。

不要直接压缩工作目录，也不要分享生成的 `main.private.yaml` 或手机版 `.private.js`。它们含有使用者自己的订阅或代理凭据。

## 工程组织

- `src/`：配置生成、东京故障状态机、安装包校验与本机操作。
- `templates/`：macOS 服务、原生应用、工具入口，以及独立的手机脚本源码。
- `examples/`：仅保留文档专用 IP、`.invalid` 域名和无效凭据。
- `tests/`：隔离的状态机、路由、参数化、隐私和安装包测试。
- `.private/`：使用者私有输入与测试／安装产物，已排除分享。

仓库公开可见，工程整体的开源许可证尚未指定；第三方代码继续遵循其原有许可证。详见 [许可说明](LICENSE-NOTICE.md)和[第三方清单](THIRD-PARTY-NOTICES.md)。
