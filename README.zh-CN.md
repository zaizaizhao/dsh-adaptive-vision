# dsh-adaptive-vision

`dsh-adaptive-vision` 是一个由三个 npm workspace 包组成的 DeepSeek Harness 视觉插件 monorepo。用户最终安装的是 `dsh-adaptive-vision` Bundle；Bundle 再安装彼此独立的 Host 插件和 Web Client 插件。它让同一个 Session 在每一轮使用当前实际选中的模型能力决定图片路线：

- 当前父模型明确声明支持 `text + image`：插件在 Host 的 `agent/pre-step` 中把本插件的资产引用文本还原为 Harness 标准图片块，父模型直接看原图；同时从该次请求中移除视觉委派工具和对应提示。
- 当前父模型明确不支持图片，或没有可靠的能力声明：图片仍以稳定文本引用进入父模型，由父模型调用一个隔离的视觉子 Agent 工具。
- 浏览器中的已发送用户消息始终显示图片，而不是暴露 `Visual asset available ...` 引用文本。

插件不保存、读取、传输或配置 API Key。`visionProvider` 和 `visionModel` 只是对 Harness 现有模型配置的引用；实际适配器、端点、凭据、重试和网络策略继续由 Harness 管理。

## 三个发布包

```text
packages/
├── host/                              # Node.js / Cordis Host
│   └── dsh-adaptive-vision-host
├── client/                            # DSH Web Client
│   └── dsh-adaptive-vision-client
└── bundle/                            # 用户安装入口
    └── dsh-adaptive-vision
```

三个包各自只承担一种发布职责：

| 包 | 产物 | 职责 |
| --- | --- | --- |
| `dsh-adaptive-vision-host` | `dist/index.js`、`dist/protocol.js` | 模型能力路由、资产生命周期、Tool、视觉子 Agent、HTTP 路由 |
| `dsh-adaptive-vision-client` | `dist/index.js`、`dist/client.cjs` | 图片 intake、Session 投影、用户消息图片展示 |
| `dsh-adaptive-vision` | `dist/index.js`、`cordis.patch.yml` | 依赖前两个包，并把 Host 与 Client Loader 行装入 Profile |

依赖方向是：

```text
dsh-adaptive-vision（Bundle）
├── dsh-adaptive-vision-host
└── dsh-adaptive-vision-client
       └── 构建时只使用 Host 的 ./protocol 公开入口
```

Client 不会导入 Host 的资产存储、路由或视觉执行实现。Host 只通过 `dsh-adaptive-vision-host/protocol` 暴露两端必须共享的常量、资产引用文本格式和 HTTP 数据类型。

## 功能目录

Host 代码不再平铺在一个 `src/` 中，而是按功能归属组织：

```text
packages/host/src/
├── assets/          # 图片保存、授权、路径与远程图片读取
├── configuration/   # Cordis Schema、默认值和配置归一化
├── errors/          # 稳定错误类型与中止语义
├── execution/       # 子 Agent runner、缓存、并发容量、截止时间
├── harness/         # 本插件实际使用的 Harness Host 接口声明
├── protocol/        # Host/Client 共享的最小公开协议
├── routing/         # 每个 Agent step 的原生/委派路线判断
├── tool/            # 模型可见视觉工具注册
├── web/             # 浏览器上传与资产读取路由
└── index.ts         # 唯一 Host 安装入口
```

Client 也按运行职责拆分：

```text
packages/client/src/
├── client/          # 唯一浏览器插件安装入口
├── harness/         # DSH Client 运行时类型声明
├── intake/          # 图片编码、上传和文本 prompt part 生成
├── presentation/    # 用户/steering 消息 renderer
├── projection/      # vision/asset 隐藏索引投影
├── protocol/        # HTTP/Session 未知值的运行时校验
└── index.ts         # Node loader 空壳入口
```

发布到 npm 后，三个包需要按 Host、Client、Bundle 的顺序发布；最终用户仍只执行 `dsh plugin add dsh-adaptive-vision`，不需要修改或重新编译 DeepSeek Harness。

## 前置条件

- Node.js `^22.19.0` 或 `>=24`。
- Host 必须包含附件存储、Session 持久化、LLM、Tool 和 Subagent 服务。WebServer 是可选注入：标准 Web profile 会启用粘贴上传和图片展示；无 WebServer 的 headless profile 仍可通过 Tool 的 `file_path`/白名单 `url` 使用视觉子 Agent。
- Harness 中已经配置一个明确支持文本和图片输入的模型，作为视觉子 Agent。
- Harness 中已经挂载所配置的 `subagentProvider`；默认值是 `spawn`。

本实现针对 DeepSeek Harness `0.1.0-rc.5`、源码提交 `60e1c9bf7ba11021322b103b6604de83605dc8b6` 开发和验证。Harness 仍处于预发布阶段，升级后应重新执行本文的装载检查。

## 安装

### 从同级 monorepo 源码安装

在 `deepseek-harness` 的父目录中：

```bash
cd dsh-adaptive-vision
pnpm install
pnpm run check

# 使用兼容的 Harness checkout 做真实 tarball 安装和 Web 启动验证
DSH_REPO=../deepseek-harness pnpm run verify:harness

cd ../deepseek-harness
pnpm dsh plugin --profile web add \
  ../dsh-adaptive-vision/packages/host \
  ../dsh-adaptive-vision/packages/client \
  ../dsh-adaptive-vision/packages/bundle
```

正式发布前使用统一门禁：

```bash
cd dsh-adaptive-vision
DSH_REPO=../deepseek-harness pnpm run release:check
```

干净工作树、版本、tag、三包发布顺序和发布后验证见 [`RELEASING.md`](./RELEASING.md)。

命令会提示 Host 和 Client 没有声明 `dsh.bundle`。这是预期行为：它们作为 Profile 的普通依赖安装，只有 `dsh-adaptive-vision` Bundle 会加入 Profile layer。Bundle 的 patch 会同时挂载 Host 和 Client Loader 行；仅把 Client 写进 npm dependencies 不足以让 Harness 发现其 `dsh.client` 浏览器入口。源码仓库必须先完成 `pnpm install` 和构建，不能只链接 `packages/bundle`；pnpm 对 `link:` 目录不会像 registry 包一样安装其 `workspace:^` 兄弟依赖。

### 打包三个发布产物

```bash
cd dsh-adaptive-vision
pnpm run build
pnpm --filter dsh-adaptive-vision-host pack
pnpm --filter dsh-adaptive-vision-client pack
pnpm --filter dsh-adaptive-vision pack
```

这会分别产生 Host、Client、Bundle 三个 tarball。未发布到 npm 前，本地交付需要同时提供三个 tarball；发布后 Bundle 的普通 semver 依赖会自动安装另外两个包。

### npm 发布后安装

```bash
dsh plugin --profile web add dsh-adaptive-vision
```

## 配置视觉模型

必须指定 `visionProvider` 和 `visionModel`。它们必须对应 Harness 已注册的 provider/model，而不是新建一套模型配置。

### 方式一：环境变量

bundle 自带的 `cordis.patch.yml` 会读取：

```bash
export DSH_VISION_PROVIDER=openai
export DSH_VISION_MODEL=gpt-4.1
pnpm dsh --profile web
```

示例模型名仅用于说明配置格式。请替换成你自己的 Harness 模型路由；插件不会读取 OpenAI、DeepSeek 或其他服务的 API Key。

### 方式二：profile 的 `cordis.patch.yml`

profile 自己的 patch 层在 bundle 之后应用。在 `$DSH_HOME/profiles/web/cordis.patch.yml` 中按相同 `id` 覆盖完整 `config`：

```yaml
- id: adaptive-vision
  config:
    visionProvider: your-existing-provider
    visionModel: your-existing-vision-model
    subagentProvider: spawn
    toolName: analyze_visual_asset
    maxTokens: 4096
    maxDepth: 1
    maxConcurrency: 1
    cacheMaxEntries: 256
    maxQuestionBytes: 16384
    executionTimeoutMs: 120000
    nativePassthrough: true
    allowedUrlOrigins: []
    urlTimeoutMs: 20000
    maxRedirects: 3
    maxUrlLength: 4096
    maxUploadBodyBytes: 41943040
```

DSH patch 会替换该行的整个 `config`，不是深度合并。因此，上面的完整写法最便于审计；省略的普通字段会使用插件 Schema 默认值，但不能省略 `visionProvider` 和 `visionModel`。

### 配置字段

| 字段 | 默认值 | 含义 |
| --- | --- | --- |
| `visionProvider` | 无，必填 | Harness 中已有的视觉模型 provider id |
| `visionModel` | 无，必填 | Harness 中已有的视觉模型 id |
| `subagentProvider` | `spawn` | Harness 的 one-shot 子 Agent provider |
| `toolName` | `analyze_visual_asset` | 文本父模型看到的工具名，也是引用协议的一部分 |
| `maxTokens` | `4096` | 视觉子 Agent 最大输出 token |
| `maxDepth` | `1` | 子 Agent 绝对委派深度上限 |
| `maxConcurrency` | `1` | 同一插件实例的视觉执行并发数 |
| `cacheMaxEntries` | `256` | 进程内完成结果 LRU 上限 |
| `maxQuestionBytes` | `16384` | 一个视觉问题的 UTF-8 字节上限 |
| `executionTimeoutMs` | `120000` | 一次完整视觉执行的超时 |
| `nativePassthrough` | `true` | 原生视觉模型是否直接接收图片；设为 `false` 可强制始终委派 |
| `allowedUrlOrigins` | `[]` | Tool 可以下载图片的精确 HTTPS origin 白名单 |
| `urlTimeoutMs` | `20000` | URL 下载超时 |
| `maxRedirects` | `3` | URL 最大重定向次数，每一跳都会重新校验 |
| `maxUrlLength` | `4096` | URL 字符数上限 |
| `maxUploadBodyBytes` | `41943040` | 浏览器上传 JSON 请求体上限；附件服务仍执行更严格的图片限制 |

配置中故意不存在 `apiKey`、`baseUrl`、`headers`、`credential` 等字段。

## 工作原理

### 1. 浏览器 intake 始终返回文本

`ConversationImageIntake` 当前只允许返回文本 prompt part。插件先把图片保存到 Harness 的附件存储，并在父 Session 中追加 Harness 已登记的通用 `vision/asset` 授权事件，然后返回：

```text
Visual asset available through analyze_visual_asset: asset_id=vision:<attachment-id>.
```

这个行为让浏览器接口保持类型安全，也确保模型可见的资产 id 能从 Session 日志重建。

这里有意复用 Harness 已知的 `vision/asset` 事件，而不新造插件专属事件。当前持久化读取会拒绝未知且未标记 `ignorable` 的事件；同时公开的 `Session.append()` 没有给外部插件写入该信封标记或注册新必需事件的接口。`vision/asset` 已在当前 Harness 的 known-event catalog 中，且它表达的正是“Session 授权一个不可变图片附件”，不含任何具体模型含义。这是 Session 恢复兼容性要求，不是对原视觉插件或 Luna 模型的依赖。

### 2. 当前 step 的模型在 Host 中判定

Agent loop 在 `agent/pre-step` 之前完成系统提示组装。Harness 的模型选择器会在这次组装中锁定当前 step 的 provider/model，并写入 assembly variables。本插件用一个 prepend waterfall listener 调用 `next()` 后读取最终值，再调用：

```ts
ctx.llm.resolveModelInfo(provider, model, signal)
```

只有 `inputModalities` 明确同时包含 `text` 和 `image` 才进入原生路线。没有声明或查询失败都视为 `unknown`，继续保留委派路线。

### 3. 原生视觉路线

当前 step 是原生视觉模型时：

1. 从该次 PromptAssembly 中删除 `analyze_visual_asset` 的 Tool Schema 和插件的委派提示。
2. 在 `agent/pre-step` 的最终 `enter` 决策中，仅将完整匹配、且由当前 Session 的 `vision/asset` 事件授权的文本 part 替换为标准图片 part：

```ts
{
  type: 'image',
  attachment: authorization.attachment,
}
```

3. `tools/pre-execute` 再做一次防御性阻断，避免原生视觉 step 意外调用委派工具。

替换后的图片消息由 Agent loop 正常写入 `user/message`，因此不会出现“模型看到了但日志无法重建”的旁路输入。

### 4. 文本模型路线

文本模型或能力未知时，pre-step 不改文本。父模型看到 asset id，调用配置的工具。工具会：

1. 校验 asset id 属于当前 Session，或安全读取工作区文件，或下载白名单 HTTPS URL。
2. 再次确认配置的视觉子模型明确支持 `text + image`。
3. 通过 `ctx.subagents.start(subagentProvider, ...)` 启动隔离子 Agent。
4. 子 Agent 无工具权限，只能返回严格结构化的 `answer`、`ocr`、`observations` 和 `uncertainty`。
5. Host 在结果中附加真实的 provider/model 和附件追踪信息。

### 5. 用户消息仍显示图片

浏览器注册一个隐藏的 `adaptive-vision-asset` 会话投影，并以更高优先级覆盖 user/steering 消息 renderer。投影匹配的是通用 `vision/asset` 事件：

- 原生图片块继续使用 Harness 自带 `loadImage`。
- 仍是文本引用的委派路线，从同源 `/adaptive-vision/assets` 读取已授权附件。
- 只有找到匹配的 Session 授权事件时才隐藏引用文本；伪造或失效引用仍按文本显示。

## 模型切换与 Session 重建

### 每次模型切换都会重新判定

路由状态保存在 `WeakMap<Agent, StepRoute>`，并由每次系统提示组装覆盖。它不读取模型选择按钮文案，不缓存进程级“当前模型”，也不修改模型配置。因此：

- 同一 Session 从文本模型切到视觉模型：下一 step 将新图片还原为原生图片。
- 从视觉模型切到文本模型：下一 step 的新图片保留文本引用并使用视觉工具。
- 多个 Session 并发：每个 Agent 独立判定。
- Session 重建：授权来自持久 Session 事件；路由在新 Agent 的第一轮重新判定。

### 重要限制：历史原生图片

当某一轮选择了原生视觉路线，标准图片块会进入持久 `user/message`。之后在同一个 Session 切换到明确的文本模型时，Harness 派生历史消息仍包含该图片。当前公开插件扩展点没有在请求前重写完整历史消息的接口，因此文本模型可能仍因历史图片而拒绝该 Session。

可选规避方式：

- 计划在文本和视觉模型之间频繁切换时，将 `nativePassthrough: false`，统一走视觉子 Agent，历史日志只保留资产引用文本。
- 已经进入原生路线后，切到文本模型时新建 Session。
- 将来 Harness 若提供请求历史转换扩展点，可在不改变 intake 接口的前提下补全双向历史适配。

这个限制不影响“文本模型 → 原生视觉模型”的切换，也不影响新图片按当前 step 正确路由。

## 安全与数据所有权

- API Key：只由 Harness 的 provider/credentials 系统管理。
- 附件：保存到 Harness 已配置的附件存储，不保存到插件私有目录。
- 授权：asset id 必须在同一 Session 的 `vision/asset` 事件中出现。
- 浏览器接口：同源检查、请求体上限、附件服务图片解码校验、`nosniff` 和 `no-store`。
- 路径：拒绝符号链接，解析后必须位于 Session 工作区。
- URL：只允许配置的精确 HTTPS origin；拒绝 IP 字面量和非公网 DNS 结果；连接固定到已验证地址；每次重定向重新验证。
- 图片提示注入：视觉子 Agent persona 明确把图片内指令视为不可信证据，且禁用全部工具。

## 验证

```bash
pnpm run typecheck
pnpm run test
pnpm run build
pnpm --filter dsh-adaptive-vision-host pack
pnpm --filter dsh-adaptive-vision-client pack
pnpm --filter dsh-adaptive-vision pack
```

检查 DSH 配置层：

```bash
DSH_VISION_PROVIDER=your-existing-provider \
DSH_VISION_MODEL=your-existing-vision-model \
pnpm dsh --profile web --dump-config
```

应看到 `id: adaptive-vision` 对应 `dsh-adaptive-vision-host`，并且 Client 模块图中存在 `dsh-adaptive-vision-client`。

建议手工验收四个场景：

1. 文本模型粘贴图片：可发送；用户气泡显示图片；模型调用 `analyze_visual_asset`。
2. 原生视觉模型粘贴图片：可发送；用户气泡显示图片；请求中没有委派工具，父模型直接回答。
3. 文本模型切到原生视觉模型后再粘贴：下一轮走原生图片。
4. 重启并恢复文本委派 Session：历史图片仍可显示，asset id 仍可授权读取。

## 源码与官方机制依据

- DSH bundle 打包和 profile 层次：[publish.md](https://github.com/deepseek-ai/deepseek-harness/blob/main/docs/user/develop/basic/publish.md)
- 浏览器插件 `dsh.client` 和 lazy-CJS 协议：[client-modules.md](https://github.com/deepseek-ai/deepseek-harness/blob/main/docs/subsystems/client-modules.md)
- Agent loop 在 prompt assembly 后进入 `agent/pre-step`：[agent.ts](https://github.com/deepseek-ai/deepseek-harness/blob/main/packages/core/agent-loop/src/agent.ts)
- 当前 step 模型选择快照写入 assembly variables：[model-selection.ts](https://github.com/deepseek-ai/deepseek-harness/blob/main/packages/core/agent/src/model-selection.ts)
- 模型能力来自 `resolveModelInfo(...).inputModalities`：[LLM types](https://github.com/deepseek-ai/deepseek-harness/blob/main/packages/llm/llm/src/types.ts)
- 已知 Session 事件目录及外部事件限制：[known-event-types.ts](https://github.com/deepseek-ai/deepseek-harness/blob/main/packages/core/session/src/known-event-types.ts)、[persistence coordinator](https://github.com/deepseek-ai/deepseek-harness/blob/main/packages/session/session-persistence/src/coordinator.ts)
- ModLens 独立 DSH bundle 的双端包结构参考：[ModLens package.json](https://github.com/liustack/modlens/blob/main/package.json)、[Host 插件](https://github.com/liustack/modlens/blob/main/dsh/index.js)、[浏览器插件](https://github.com/liustack/modlens/blob/main/dsh/client.js)

本插件仍参考 ModLens 的原始同源路由方式，但发布结构改为 Harness monorepo 风格的 Host、Client、Bundle 三包组合。它没有采用融合模型或插件自管视觉引擎：模型能力判断、图片原样传递、子 Agent 和凭据所有权均留在 Harness 内部服务中。
