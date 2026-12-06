# Mac mini：越南分流与 Claude 状态灯

这一目录包含 mini 使用的网络方案：双机场香港中转 → 同一越南专线、普通 Chrome 按网站分流、Claude 专用浏览器，以及菜单栏 `● Claude` 状态灯。它与仓库原有东京版、手机版分别构建，**不要混用三个入口**。

这是去除私人资料后的源码模板。保留截至 2026-12-05 的通用规则，去掉个人服务器的四条例外；主规则为 152 条。没有订阅链接、代理账号、登录资料、浏览器 Cookies、SSH 密钥或预编译软件。使用者需要填入自己的服务资料，并在自己的 Mac 上构建、安装和验收。

## 分流范围

| 使用方式 | 路线 |
| --- | --- |
| Claude 服务、安装在 `/Applications` 的 Desktop／Helper | 越南专线；不支持的 UDP 拒绝 |
| 普通 Chrome | 按网站分流：Claude 越南；ChatGPT／Codex 服务及相关规则美国；普通海外香港；国内直连 |
| Claude 专用 Chrome | 整个专用资料通过越南网关；本地管理除外 |
| ChatGPT、Grok、其他列入美国组的服务 | 美国专线，白月光中转优先、奶昔备用 |
| USB、局域网、Tailscale 管理 | 保留直接管理通路 |

普通 Chrome 依赖 Clash 的 TUN 和规则模式。专用浏览器使用独立资料和显式代理，不修改默认浏览器、日常 Chrome 语言或登录资料；专用资料的网页语言为越南语优先，中文、英文备用。

越南两条候选必须经过同一个已核验的最终出口。暂时连通故障按退避策略自动复核恢复；人工锁定、规则变化、出口核验不符保持锁定。没有退回机场直出或直接上网的候选。详见[保护边界](docs/BOUNDARIES.md)。

## 状态灯

| 灯色 | 含义 |
| --- | --- |
| 绿 | 主 Clash 分流检查通过、网关就绪，当前链路的近期出口检查通过 |
| 红 | 已锁定、关闭或最近检查失败；卡片显示具体原因 |
| 灰 | 等待核验、状态过期或不能确认 |

登录后只启动网络组件和状态灯，不启动 Claude。点击状态灯可查看中转、检查时间及说明。每 5 秒读取一次现有状态，状态超过 15 秒或出口检查超过 60 秒不再显示绿色，唤醒后重新读取。它不会测速、解锁、切换节点或改变网络。主动退出状态灯后，本次登录不会强行重开。

## 开始使用

从完整仓库根目录执行，`mini/` 会复用仓库的文件安全与二进制检查工具：

```sh
# 仅生成虚构示例，不安装、不改网络。
node mini/scripts/toolkit.mjs render \
  --config mini/examples/config.example.json \
  --out .private/mini-demo --demo

npm run test:mini
```

正式配置和安装见[安装指南](docs/INSTALL.md)。不要直接导入上面的演示配置；演示安装包也会被安装器拒绝。

## 文件入口

- `examples/config.example.json`：两家机场、越南及美国服务的虚构输入格式。
- `src/share-config.mjs`、`src/policy.json`：公开配置生成器与通用分流规则。
- `src/mini-vietnam-config.mjs`：越南链路、TUN、管理例外和 DNS。
- `scripts/mini-vietnam-service.mjs`：用户级网关与规则契约检查。
- `src/tokyo-practical-runtime.mjs`、`src/tokyo-egress-latch.mjs`：复用的探测、切换、恢复和锁定逻辑；文件名保留来源名称，服务传入的是越南配置。
- `src/mini-vietnam-status-input.mjs`、`src/vietnam-status-view.m`：只读输入适配器、原生菜单栏界面。
- `scripts/toolkit.mjs`：生成、构建、安装计划与首次安装。
- `src/mini-vietnam-clients.mjs`：浏览器及可选工具入口。工具适配源码一并提供，但本模板安装器不修改 `.claude`、SSH 或云端配置。

验证范围与尚未完成的实机测试见[验收记录](docs/VERIFICATION.md)。公开打包入口仍为仓库根目录的 `npm run pack:public`；只分享 `dist/` 中公开 ZIP，`.private/` 中的产物含服务资料。
