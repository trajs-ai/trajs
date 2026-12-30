# @trajs/tokenize

`Tokenize.plugin` estimates the current session prompt after each event or response.
The metric attaches to that part’s UUID. An event applies its patch before it adds
input, so removing messages can reduce the count. Existing metrics are skipped.

```ts
import type { Trajectory } from "@trajs/core";
import { MetricPluginKit } from "@trajs/harness";
import { Tokenize, Tokenizer } from "@trajs/tokenize";
import { Console, Effect, Layer, Stream } from "effect";

const live = Layer.merge(
  Tokenize.layer({ media: "openai" }),
  Tokenizer.layerOpenAi({ model: "gpt-4o" }),
);

const report = (trajectory: Trajectory.UnknownTrajectory) =>
  Effect.gen(function* () {
    const produce = yield* MetricPluginKit.make(Tokenize.plugin);

    yield* produce(trajectory).pipe(
      Stream.runForEach(({ attach, data }) => Console.log(attach, data)),
    );
  }).pipe(Effect.provide(live));
```

On success, `data.tokens` is the sum of `text`, `reasoning`, `toolCall`, `toolResult`
and `media`. System messages count as text. Tool calls contribute their name and
JSON parameters. Tool results contribute their ID and payload. Each text fragment
is tokenized separately. Estimates exclude provider framing. A tokenizer failure
produces a `Failure` with the underlying `AiError`.

Use `Tokenizer.layerAnthropic` for the published Claude vocabulary or supply an
Effect AI `Tokenizer` service. The optional `media` setting selects OpenAI tiles
(`"openai"`), OpenAI patches (`"openai-patch"`) or Anthropic patches
(`"anthropic"`). Images default to 85 tokens when no rule or dimensions are
available. Other files cost 100 tokens. Remote images are never fetched.
