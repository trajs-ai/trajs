# DESIGN.md

Agent loop 的整体运行方式与 effect ai Chat 类似，都是在内部维护一个 Prompt.Prompt history。

区别在于，该 history 并非原地操作，而是通过维护一条 Trajectory 来映射生成；
而 Trajectory 则是由 Model，以及 Agent 注册的所有 Plugin 来更新的。

## Model

Model 负责根据当前最新的 Prompt.Prompt 来生产新的 Response Part 并推入 Trajectory。

同一个 Harness 应当可以注册多个 Model（需要自带相应协议的 Client），通过 modelId 区分。

Model 的用途不按具体模型区分，而按语义角色区分，比如主模型、subagent、标题、review。
角色由 Plugin 声明：Plugin 在自己的类型里带上所需角色，不需要一份全局的角色表；
唯一的例外是 `Default`，Harness 自己需要它，所以由官方提供。

角色是 effect 的 `Context.Service` key；
Harness 运行时的需求是 `models` 里的角色、`Default`，以及所有已注册 Plugin 所需角色的并集，
由调用方用 Layer 提供。
漏绑一个角色是编译期错误，而不是运行期才暴露；代价是角色名必须是静态字面量。
Layer 只管绑定，不预先创建：没被需要的角色不会建出 Client。

模型种类由角色绑定的 AI 服务区分：`ModelRole.ts` 的 `language`、`decision`、`embedding`、`transcription` 四个 kind
分别绑定语言模型、决策模型、嵌入模型与转写模型。
不同 kind 的角色类型互不相容，绑错种类是编译期错误；
角色的运行时 key 是 `pkg/kind/name`，所以不同 kind 下的同名角色不会占用同一个槽。

一个角色绑定的是一个已经绑好身份与 Client 的 Model 服务实例，而不是一份配置；
单次调用的 temperature、toolChoice 属于方法参数，不属于绑定。
多个 Plugin 需要同一个角色时共享同一个实例；需要同一语义的两个实例时，绑成两个不同的角色。

Trajectory 里只记 modelId，不记角色名：
角色是配置期的语义，modelId 是数据期的事实，改了角色的绑定不影响既有历史。

Plugin 在 Event 的 prompt 上声明下一轮由哪个 modelId 响应；
Harness 读 Event Part 的 modelId 查表取实例。
Model 实例本身不能进 Part：Part 要编码持久化，能记的只有字符串。
Harness 注册的是 `models` 里的角色加上 `Default`，
启动时把每个角色的实例按 modelId 建成表；
同一个 modelId 只能绑一个实例，两个角色绑到同一 modelId 是配置错误，
否则历史指不回唯一的实例。
一轮里多个 Event 各自声明了 modelId 时，按 Event 顺序最后一个赢。
没有任何 Event 声明 modelId 的轮次（包括第一轮）由 `Default` 响应。
`Default` 不是配置项，而是 `run` 恒定的一项需求：
调用方只提供一个绑定，漏绑是编译期错误；
需要「与默认模型相同」的模型时声明 `Default`，
而不是另建一个绑到同一 modelId 的角色。

## Plugin

Plugin 只有一个运行面：`onResponse`，在每一轮 Response 结束后按注册顺序串行调用。

一次调用只处理一个 session：输入是这条 session 的 `SessionFile`，不是整条 Trajectory。

EventPlugin 用 `produce` 声明它能写入的事件。构造 `onResponse` 时，
可以通过 `pluginRequired` 声明对事件扩展的依赖。下面的插件依赖 `Review`。

```ts
import { EventExtension, EventExtensionKit } from "@trajs/core";
import * as EventPlugin from "@trajs/harness/EventPlugin";
import { empty, pluginRequired, register } from "@trajs/harness/Harness";
import { Effect } from "effect";

const Review = new EventExtension.EventExtension({
  packageName: "demo",
  id: "review",
  dataSchema: EventExtension.UserInput.dataSchema,
});

const consumer = EventPlugin.make("demo", "consumer", EventExtensionKit.empty, {
  onResponse: Effect.gen(function* () {
    const ext = yield* pluginRequired(Review);
    return () => Effect.log(ext.tag).pipe(Effect.as({}));
  }),
});

const provider = EventPlugin.make("demo", "provider", EventExtensionKit.make(Review), {
  onResponse: Effect.succeed(() => Effect.succeed({ events: [Review.make({ data: {} })] })),
});

const pending = empty.pipe(register(consumer));
const ready = pending.pipe(register(provider));

type Pending = Effect.Services<typeof pending>; // PluginRequired<typeof Review>
type Ready = Effect.Services<typeof ready>; // never
```

连续调用 `register` 时，Harness 先合并所有插件的 `produce`，再按注册顺序构造 handler。
因此提供方也可以先注册。拿到扩展只说明可以读取它的定义，当前 session 里可能还没有相应事件。

extension 是支持 `.pipe` 的普通类实例，不是 Service；`pluginRequired(Review)` 才把这份声明变成插件依赖的 Service key。

`produce` 的 toolkit 里的工具由这个 Plugin 执行。
作者写 `onResponse` 时先 `yield` 那个 toolkit 拿到可执行的工具，
而工具 handler 由 harness 在 yield Plugin 时提供；
Plugin 把这份 context 绑定到返回值上，所以 harness 调 `onResponse` 时它已无额外需求。

Plugin 负责生产 Event Part，代表发生了某种事件。

- 如果包含 patch：代表对 Prompt.Prompt 进行映射，修改了过往的历史。不触发 loop；
- 如果包含 prompt：代表 Event 产生了对 Agent 可见的新的输入。触发 loop；
  - 如果只有 prompt、既没有 data 也没有 patch：代表这是用户输入，推入新的 prompt 并触发下一轮 loop；

为了保证并发一致性，所有的 Plugin 采取类似于中间件的形式：
每一轮 Response 结束后按注册顺序顺次调用 `onResponse`，并追加它返回的 Part；
第 k 个 Plugin 看到的是本轮此前所有 Plugin 追加之后的结果。

`onResponse` 可以持有状态，但状态必须能从输入视图重建；
状态只是折叠结果的缓存，所以同一条 Trajectory 重放会得到同样的 Part。

## Metric

Metric 代表对当前执行的测量。
推入 metric 数据，不触发 loop。

Metric 的生产者看不到 Metric Part，所以它的输出不会回流成它自己的输入。
`onResponse` 看得到 Metric Part：指标要影响行为，只能经由 `onResponse`。
可见范围是本轮开始时的那条截止线，所以本轮落地的指标从下一轮起才生效。
Metric 的失败记为 Failure 数据，而不是流错误，一个指标失败不中止其余指标。

## Agent Loop

Agent Loop 有一个初始 user-input event；
Model 生成 response；
串行调用 Plugin 的 `onResponse`；
根据是否触发下一轮 loop 决定是否输入给 Model。

整个过程中 Metric 的生产者独立运行并向 Trajectory 追加 Metric Part。

`onResponse` 拿到的是一个冻结的视图：
截止线是本轮 Response，视图是截止线之前的日志，加上本轮此前 Plugin 追加的 Part；
本轮期间落地的 Metric Part 不在视图里，所以 Metric 何时落地不影响这一轮的输入。
