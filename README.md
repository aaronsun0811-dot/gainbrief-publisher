# Loam GEO Hub

这是一个独立的 GEO 内容生产与多渠道发布后台，可连接 Gainbrief REST API 进行发文。

## English Overview

Loam GEO Hub is a local-first GEO content production and multi-channel
publishing console. It helps operators collect web/RSS sources, rewrite and
translate drafts, inspect citation and quality risks, generate cover prompts,
route different AI tasks to separate model APIs, and publish through Gainbrief,
WordPress REST, webhooks, static-site export, or platform bridges for X, WeChat
Official Accounts, Toutiao, Weibo, Xiaohongshu, Substack, and Reddit.

Runtime data and secrets stay local in the ignored `data/` directory. Start it
with `pnpm install && pnpm dev`, then open `http://127.0.0.1:5173/`.

## 功能

- 素材采集：支持网页链接采集、RSS/Atom 批量入库，也可手动录入热点、链接正文或人工整理素材。
- 中控看板：集中查看采集源、素材池、审核稿、发布队列、账号额度、独立模型和风险提醒。
- 内容库：按阶段保存素材，自动给素材做优先级/热点评分，支持选中、删除、进入后续流程。
- 素材雷达：在素材库顶部汇总高优先、可改写、重复风险、未评分和未查重数量，并提示最高重复风险。
- 重复防撞：本地检测同题材/高相似素材，内容库标记疑似重复，worker 自动跳过高相似重复项。
- 改写工作台：可用独立模型 API 自动改写，也可生成原创改写提示词。
- 多轮翻译：可用独立模型 API 做中英自然化处理，也可生成翻译提示词。
- 图片提示词：可用独立模型 API 生成封面提示词，也可使用本地模板。
- AI 模型路由：采集筛选、改写、翻译、图片封面、创建文章、发布排队 6 个用途可分别配置 API。
- 知识库与引用审计：资料自动切片，成稿和队列可记录引用来源，并按“最少引用资料”策略检查覆盖面。
- Prompt Skill 库：支持上传 `.md/.txt`，或从 GitHub 仓库、目录、raw/blob 链接导入 skill 模板。
- 发布队列：把当前文章加入本地后端队列，支持目标分发渠道、账号池按轮次轮换、目标账号分组、每日额度、账号启停、单账号冷却和发布日志。
- 发布排期：队列任务可设置最早发布时间，自动成稿入队可按发布间隔排开，worker 只消费到点任务。
- 队列运营：已入队任务可编辑标题、正文、空间、标签、状态、账号策略和排期，失败任务可重置为待发布。
- 发布预演：不真正发布、不消耗轮次，提前查看接下来几条队列会按轮换分配给哪些账号。
- 自动任务 Worker：可定时采集 RSS、调用“创建文章”模型自动成稿、入队，并按账号池额度消费发布队列。
- 自动任务预检：运行前检查采集源、AI 配置、素材门槛、账号额度、队列和图片成本风险。
- 成稿门禁：Worker 会按素材评分从高到低挑选，并跳过低于最低分的素材。
- 自动封面：Worker 可在成稿后调用“图片封面”用途模型生成封面提示词，也可选自动生成并上传封面图。
- 审核队列：自动成稿可先停在待审核区，人工确认后再批准入队。
- 采集源管理：RSS/网页源可单独启停，设置分类、标签和每源采集条数，并可单源立即试跑。
- 发布前质检：审核队列显示表面相似度、语义保真和发布完整度，支持手动重算。
- 本地后端加密保存一个或多个个人访问 token。
- 加载 Gainbrief 空间列表。
- 上传和删除文章封面。
- 创建草稿或直接发布文章。
- 按状态加载文章列表。
- 读取单篇文章的完整数据。
- 更新所选文章。
- 删除草稿。

## 本地开发

```bash
pnpm install
pnpm dev
```

打开：

```text
http://127.0.0.1:5173/
```

默认 API 地址是：

```text
/gainbrief-api
```

本地开发时会同时启动两个服务：

```text
http://127.0.0.1:5173  前端
http://127.0.0.1:8787  本地后端
```

Vite 会把前端请求代理到本地后端：

```text
/publisher-api  →  http://127.0.0.1:8787/api
/gainbrief-api  →  http://127.0.0.1:8787/api/gainbrief
```

## Token 说明

先在 Gainbrief 创建 token：

```text
https://gainbrief.com/settings/api-tokens
```

当前版本不会把明文 token 存进浏览器。token 会发送到本地后端，由后端用 AES-256-GCM 加密后保存到：

```text
data/accounts.json
data/ai-settings.json
data/prompt-skills.json
```

加密密钥在首次启动后自动生成：

```text
data/.publisher-secret
```

这两个文件只适合放在可信机器上；如果以后要做成多人在线发布系统，应改成正式数据库、环境密钥、用户登录和权限隔离。

## 本地数据

素材库、Prompt Skill 和发布队列也由本地后端保存，便于后续接自动采集器、LLM 改写服务和定时任务：

```text
data/content.json
data/knowledge.json
data/prompt-skills.json
data/queue.json
data/publish-log.json
data/distribution-deliveries.json
data/automation.json
data/automation-log.json
data/collect-source-runs.json
```

这些文件已被 `.gitignore` 忽略，不会进入代码仓库。

## 架构边界

当前版本是本地运营台，已经覆盖“素材 → 改写提示词 → 翻译提示词 → 图片提示词 → 发布前质检 → 发布队列 → 本地后端 → Gainbrief API”的人工可控闭环。更严格的热点排名、LLM 调用、embeddings 相似度和云端定时任务，可以继续接到 `server/` 里的本地后端。

采集入口已经预留在本地后端：

```text
POST /api/collect/url  抓取单篇网页，Readability 清洗正文后入库
POST /api/collect/rss  抓取 RSS/Atom，按条目批量入库
```

发布队列和账号池入口：

```text
GET    /api/account-usage  查看每个账号今日已发布数量和每日上限
GET    /api/publish-log    查看最近发布成功/失败记录
POST   /api/accounts/:id/test  测试 token 能否读取 Gainbrief spaces
GET    /api/queue          查看发布队列
GET    /api/queue/plan     预演下一批队列的账号轮换和阻塞原因
GET    /api/queue/validate 发布前体检：字段、账号、重试上限、space 缓存和知识引用
GET    /api/queue/distribution-matrix  按渠道汇总待发、排期、失败、阻塞和已发布队列
POST   /api/queue/repair-spaces  用账号缓存 spaces 自动修复缺失/错误 space slug
POST   /api/queue/repair-attempts  重置重试超限的队列任务
POST   /api/queue/repair-covers  把缺封面的直接发布任务降为草稿
POST   /api/queue/repair-citations  重新召回队列任务的知识引用，补齐多来源覆盖
POST   /api/queue/repair-batch  批量修复重试、账号、空间、封面和引用问题
POST   /api/queue/reflow   按当前发布间隔重新排布队列时间
POST   /api/queue          创建队列任务，可传 autoAssign=true 由账号池选择账号
POST   /api/queue/batch-preview  按分发策略预演批量入队计划和阻塞项
POST   /api/queue/batch    按分发策略把同一篇内容批量复制到多个渠道队列
GET    /api/simulations/publish-policy/history  查看最近发布策略压测记录
POST   /api/simulations/publish-policy  用假账号/假任务压测发布节奏，返回调参建议和可应用 patch
PATCH  /api/queue/:id      编辑队列任务
POST   /api/queue/:id/publish
POST   /api/queue/:id/sync-remote  将已发布的 WordPress 队列任务同步更新到远端
DELETE /api/queue/:id/remote        删除已发布的 WordPress 远端文章，保留本地队列
DELETE /api/queue/:id
```

账号池分配会优先选择当日未达到 `dailyLimit` 的账号；发布失败会记录失败原因、尝试次数和最后尝试时间。账号卡片可以先测试 token 是否能读取 `/spaces`，测试通过会缓存可见 space 列表、记录 space 数并清掉旧熔断状态；发文、默认空间和队列编辑会优先使用这个缓存，减少手填 slug。账号连续失败达到 `accountFailureTripCount` 后会进入熔断状态，自动发布和预演都会跳过它，避免坏 token 拖住整轮队列。换好 token 或确认问题已修复后，可以在账号卡片上手动重置健康状态。发布节奏面板会展示当前轮换回合，标出下一位、已发、待发和因冷却/熔断/额度被跳过的账号，方便确认“本轮全部发完再进下一轮”。发布策略模拟器可以压测假账号、假任务、失败率和冷却策略；应用建议或载入历史参数后会标记“尚未保存”，保存调参会写入预算策略版本历史，包含每轮发布数、发布间隔、重试上限、失败降速和熔断暂停，后续可回滚。压测记录可以设为本地基线，后续新结果会直接对比吞吐、失败、耗时和剩余待发。

知识引用会随成稿、payload 预览和队列一起显示。`minCitationSources` 默认是 `2`，可在自动化设置里的“最少引用资料”调整；队列体检会把失效引用列为错误，把覆盖不足列为警告，并支持一键重新召回。队列任务还会保存 `channelId/channelName/channelType`，用于区分发往 Gainbrief API 还是其他分发渠道。

分发渠道入口：

```text
GET    /api/channels
GET    /api/channels/capabilities
GET    /api/channels/deliveries
POST   /api/channels
PATCH  /api/channels/:id
POST   /api/channels/:id/test
POST   /api/channels/:id/duplicate
POST   /api/channels/deliveries/:id/retry
POST   /api/channels/deliveries/retry-failed
DELETE /api/channels/:id
```

分发策略入口：

```text
GET    /api/distribution-strategies
POST   /api/distribution-strategies
PATCH  /api/distribution-strategies/:id
DELETE /api/distribution-strategies/:id
```

当前队列已接入 `gainbrief`、`wordpress_rest`、`webhook`、`static_site` 和平台桥接渠道：`x`、`wechat_official`、`toutiao`、`weibo`、`xiaohongshu`、`substack`、`reddit`。Gainbrief 渠道继续使用账号池和 token 轮换；WordPress REST 渠道使用用户名 + Application Password 鉴权，应用密码会用本地 `.publisher-secret` AES-GCM 加密保存，创建文章时会把 `draft/published` 映射为 WordPress 的 `draft/publish`，同步标签，并把 `coverUrl` 下载后上传到 `/wp/v2/media` 作为 `featured_media`；Webhook 渠道会把标准 `post.publish` JSON payload 直接 POST 到渠道 endpoint，不需要 Gainbrief 账号；静态站渠道默认导出到 `data/static-sites/main`，检测时会验证目录可写，发布时会生成 `posts/*.html`、`posts/*.md`、`posts.json` 和 `index.html`；平台桥接渠道会把同一套 payload 增加 `target.platform`、`target.platform_label` 和 `target.delivery_mode` 后投递到外部 Worker，由桥接端处理 X、微信公众号、今日头条、微博、小红书、Substack 或 Reddit 的凭据、限流、媒体上传和必要的人工复核。渠道页会展示能力矩阵，标出各渠道是否支持创建、远端更新、远端删除、封面、标签、账号轮换和凭据；发布队列页会展示批量分发视图，按渠道聚合待发、排期、失败、阻塞和已发布任务。分发策略可保存一组目标渠道、默认空间、默认状态、起始延迟和渠道间隔，手动发布页和生产流水线页都可以先预演策略，看到将入队条数、跳过渠道、错误/提醒和最早/最晚排期；如果预演里部分渠道被阻塞，可以选择只入队可用渠道，避免坏账号或未配置渠道拖住整批。预演面板会按错误码给出修复建议：账号问题跳到配置页，渠道问题跳到渠道页，缺封面可一键改草稿，缺空间可回填默认 space，排期提醒可一键改为立即。每次真实投递都会写入 `distribution-deliveries.json`，保留响应状态、响应预览、尝试次数和下一次可重试时间；渠道页可以查看最近投递、单条重试或批量重试失败项。

内容质检入口：

```text
POST /api/content/:id/quality  重算成稿的发布前质检报告
POST /api/content/:id/geo-repair  自动补答案摘要、FAQ、实体标签和来源/引用提示
```

当前质检是本地启发式：用连续片段重合估算“表面相似度”，用数字/专名/主题词覆盖估算“语义保真”，再检查标题、正文长度、标签、来源和封面提示词完整度。质检报告同时包含 GEO 标准分：答案摘要、实体清晰、来源可追溯、结构化段落、事实可抽取和 Schema 准备度；审核队列会展示 GEO 分数、Article/FAQ 准备状态、可识别实体和修复建议。它适合做发布前门禁提示；如果要更严格，可以把同一接口替换为 embeddings 相似度和专用 LLM 复核。

素材评分入口：

```text
POST /api/content/reports/refresh  批量重算当前素材的优先级、查重和质检报告
POST /api/content/:id/priority  重算单条素材优先级/热点评分
```

当前评分会综合信息密度、选题相关、时效性和成稿角度，给出高优先级/可观察/低优先级，帮助先挑最值得改写的素材。后续可以把“采集筛选”用途模型接到同一字段，替换成本地评分 + LLM 编辑判断。

自动任务入口：

```text
GET   /api/automation           查看 worker 配置、运行状态、队列统计和最近日志
PATCH /api/automation/settings  保存定时采集/自动发布配置
GET   /api/automation/preflight  运行本地预检，不调用外部 AI、不发布
POST  /api/automation/run       手动触发一次 worker
GET   /api/automation/sources/history  查看采集源运行历史、成功率、新增/跳过、异常原因、趋势和调优建议
POST  /api/automation/sources/:id/run  立即试跑某个采集源
```

任务工程入口：

```text
GET    /api/tasks                查看任务模板和任务实例
POST   /api/tasks                从当前自动化策略保存任务，可携带 6 个独立 AI 模型槽
POST   /api/tasks/import         从导出的 JSON 导入任务模板，默认保存为草稿模板
PATCH  /api/tasks/:id            编辑任务状态、目标和配置
POST   /api/tasks/:id/duplicate  复制任务模板
GET    /api/tasks/:id/export     导出可迁移的任务模板 JSON，不包含密钥
GET    /api/tasks/versions       查看任务模板版本历史
GET    /api/tasks/:id/versions   查看单个任务的版本历史和差异
POST   /api/tasks/:id/versions/:versionId/restore  将任务恢复到某个历史版本
GET    /api/tasks/metrics        查看任务应用、版本和 Worker 运行效果统计
GET    /api/tasks/reports        查看已归档任务复盘报告，支持 q/trend/strategy/failure_only/limit
GET    /api/tasks/:id/reports    查看单个任务的复盘报告历史，支持同样筛选参数
POST   /api/tasks/:id/reports    归档当前任务复盘报告
GET    /api/tasks/:id/apply-preview  预览应用任务会覆盖哪些 Worker 配置
POST   /api/tasks/:id/retry-strategy  将保守重跑策略写回任务模板
POST   /api/tasks/:id/apply      将任务配置应用回 Worker
GET    /api/tasks/applications   查看任务应用历史和回滚点
POST   /api/tasks/applications/:id/rollback  回滚到某次任务应用前配置
DELETE /api/tasks/:id            删除任务
```

任务页会把采集、筛选、改写、翻译、封面、成稿、入队和发布整理成一条生产链路；创建任务时可以单独选择采集筛选、改写、翻译、图片封面、创建文章、发布排队 6 个模型槽，方便把不同 API/模型组合保存为模板后轮流应用。任务卡片还会做健康诊断，提示缺采集源、缺关键模型槽、封面链路不完整和无审核直发等风险。创建、导入、复制、编辑、重跑策略和恢复任务都会写入 `data/task-versions.json`，任务页可展开查看版本差异，并把任务恢复到旧版本。应用任务前会先展示差异预览，确认应用后写入 `data/task-applications.json` 作为回滚点，可从任务页恢复到应用前 Worker 配置。应用任务会给 Worker 配置打上 `activeTaskId` 和 `activeTaskName`，后续运行日志会归因到对应任务；任务页的“任务执行指标”会汇总运行次数、成稿、发布、失败动作、版本数和应用次数，并可展开最近 Worker 运行明细，按采集、成稿、封面和发布失败生成修复建议。失败趋势会按最近多轮升级：1 轮异常先观察，连续 2 轮异常建议降速，连续 3 轮异常或连续硬失败建议暂停 Worker；每个任务还会生成可复制的中文复盘报告，覆盖本轮结果、累计表现、趋势判断和下一步处理建议，归档后写入 `data/task-run-reports.json`，任务页可查看和复制历史报告。复盘报告可一键转成修复任务，任务会携带 `repairSource` 记录来源报告、原任务、趋势和建议策略，并支持 `open`、`in_progress`、`resolved`、`ignored` 四种处理状态及备注；默认 SLA 为 24 小时，任务库可筛出未解决、逾期和反复延期修复任务，逾期项可一键延期 24 小时并记录延期次数，延期 2 次以上会进入反复延期风险列表。每张修复任务卡会根据状态、SLA 和延期次数给出自动建议，例如先接手、立即处理、升级处理或复查归档。每次保存备注、切换处理状态或延期都会写入修复任务处理记录，任务页会按全部、状态、备注、延期、创建汇总成审计视图，方便回看问题如何被接手、关闭或重新打开。修复批量处理支持先预演再执行，可批量接手待处理、延期逾期项或忽略反复延期项，并为每个受影响任务补写处理记录；逾期、反复延期和当天批量忽略会同步进入自动化告警收件箱，并沿用现有 Webhook 告警投递、重试和 resolved 推送链路。Webhook 配置页的事件样例编辑器也支持修复逾期、反复延期和批量忽略样例，预览时会生成 `task-repair-monitor` 来源、`task_repair_*` 类型和 repair summary，便于外部 Worker 按来源分流；投递历史也会标记来源，并可按全部、预算、修复任务和测试筛选；批量重试失败投递时会只作用于当前筛选范围；失败投递会按未配置 URL、规则跳过、HTTP 4xx/5xx、请求超时、网络错误和未知失败聚合成快速诊断，并提供定位 URL、检查鉴权/字段、检查规则或重试当前失败的入口。可一键把保守重跑策略写回任务模板，再通过“预览应用”同步到 Worker。任务模板可以导出为 `gainbrief.publisher.task` JSON，再在另一台机器或环境中导入；导出包不会包含 Webhook URL、签名密钥、账号 token 或 AI key，导入后需要在目标环境重新配置这些敏感信息。

Webhook 配置页还会做保存前质检：启用状态、URL 协议、签名密钥、最小级别、resolved 推送、自定义字段路径和发送前模拟会集中展示；页面同时会列出 URL、签名、模板、级别和字段映射的未保存变更，并用事件规则命中矩阵预判新告警、处理完成、测试事件和修复任务事件是否会发送。内置本地 Webhook 接收端调试沙盒，可以一键把 receiver URL 填入配置，测试后直接回显 headers、签名状态和最终 body，日志可刷新或清空。真实投递会带 `x-gainbrief-delivery-id`，receiver 日志会按这个 id 反向关联投递历史，列表里可直接定位到对应回显。在 Webhook 页保存时，未通过项会先定位到对应控件，避免把明显不可投递的配置写入任务。

当前 worker 是本地进程内定时器，适合单机运营台。它的流程是：

```text
RSS/网页采集 → 素材评分门禁 → AI 自动成稿 → 封面提示词/封面图 → 草稿入队 → 账号池发布/重试
```

自动成稿会使用“创建文章”用途的 AI 配置，可选 Prompt Skill；默认发布状态是 `draft`，避免直接进入 feed。自动任务设置里的“最低素材评分”会控制哪些素材可进入成稿，低分素材会保留在内容库继续观察；同题材高相似素材会被 worker 跳过，避免多源采集后重复发布。打开“成稿后生成封面提示词”后，worker 会额外调用“图片封面”用途模型，只生成提示词，不自动消耗图片生成额度；再打开“成稿后生成并上传封面图”后，会继续调用图片生成接口并用可用 Gainbrief token 上传到 `post-covers`。部署成多人系统时，应迁移到持久任务队列，例如 BullMQ、Celery 或云定时任务，避免多实例重复消费队列。

如果关闭“成稿后入队”，AI 初稿会进入审核队列；可以载入编辑器修改，再批准进入发布队列，或退回素材重新处理。

采集源支持 `RSS` 和 `网页` 两类；每个源都可以单独启停，并覆盖全局标签和 RSS 条数。旧版 `rssSources` 会在读取时自动转换成结构化 `collectSources`。单源试跑会记录上次运行时间、成功/失败、采集条数和重复跳过数，方便逐个排查源质量；每次单源试跑、Worker 采集和健康重置也会写入采集源运行历史，用于复盘成功率、最佳来源、异常源、异常原因分类、近 7 天趋势和最近新增内容，并自动给出低产出、重复占比高、失败率高和优质源扩容建议。连续失败达到 `sourceFailureTripCount` 后，采集源会进入熔断状态，自动 worker 和预检都会把它从可用源里排除，成功试跑或手动“恢复健康”后会恢复。

知识库入口：

```text
GET    /api/knowledge
POST   /api/knowledge
POST   /api/knowledge/recall  按关键词召回切片，可传 perBaseLimit 控制每份资料最多返回几条
PATCH  /api/knowledge/:id
POST   /api/knowledge/:id/rebuild
DELETE /api/knowledge/:id
```

AI 和 Prompt Skill 入口：

```text
GET    /api/ai/settings
POST   /api/ai/settings              新增某个用途的独立模型/API key
PATCH  /api/ai/settings/:id/active   切换某个用途当前使用的模型
DELETE /api/ai/settings/:id

POST /api/ai/rewrite       使用“改写”用途模型
POST /api/ai/translate     使用“翻译”用途模型，可传 rounds=1~3 做实际多轮翻译/回译
POST /api/ai/image-prompt  使用“图片封面”用途模型
POST /api/ai/generate-cover 使用“图片封面”用途的 OpenAI-compatible Images API 生成封面图
POST /api/ai/collect-screen 使用“采集筛选”用途模型
POST /api/ai/create-article 使用“创建文章”用途模型
POST /api/ai/publish-plan   使用“发布排队”用途模型

GET    /api/prompt-skills
POST   /api/prompt-skills
POST   /api/prompt-skills/import-url
DELETE /api/prompt-skills/:id
```

Claude 默认使用 Anthropic 当前模型页的最新通用模型 `claude-opus-4-7`；OpenAI-compatible 默认使用 OpenAI 当前模型页的 `gpt-5.5`，也可以按用途手动切换。AI 配置面板提供 Claude Opus 4.7 / Sonnet 4.6 / Haiku 4.5、GPT-5.5 / GPT-5.4、GPT Image 2 / 1.5 / 1 mini 快捷按钮。封面生图需要把“图片封面”用途配置为 OpenAI-compatible Images API，例如 `gpt-image-2`；默认会使用 `size=auto` 和 `quality=auto`，也兼容 `1024x1024`、`1536x1024`、`2048x1152`、`3840x2160` 等新版 GPT Image 尺寸。Claude 适合生成封面提示词，但不能直接生成图片。

## 命令

```bash
pnpm check
pnpm build
pnpm test
pnpm dev
pnpm backend
pnpm frontend
pnpm preview
```
