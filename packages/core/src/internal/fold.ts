import { Predicate, Stream } from "effect";
import { Response, Tool } from "effect/ai";

type Metadata = Response.ProviderMetadata;

type TextAssembly = {
  text: string;
  metadata: Metadata;
};

type ToolAssembly = {
  name: string;
  params: string;
  providerExecuted: boolean;
  metadata: Metadata;
};

type State = {
  readonly text: Map<string, TextAssembly>;
  readonly reasoning: Map<string, TextAssembly>;
  readonly tools: Map<string, ToolAssembly>;
};

const initialState = (): State => ({
  text: new Map(),
  reasoning: new Map(),
  tools: new Map(),
});

const mergeMetadata = (left: Metadata, right: Metadata): Metadata => {
  const metadata = { ...left };

  for (const [key, value] of Object.entries(right)) {
    const previous = metadata[key];

    metadata[key] =
      Predicate.isObject(previous) && Predicate.isObject(value)
        ? Object.assign({}, previous, value)
        : value;
  }

  return metadata;
};

const textPart = <Tools extends Record<string, Tool.Any>>(
  type: "text" | "reasoning",
  assembly: TextAssembly,
): Response.Part<Tools, "deferred"> =>
  Response.makePart(type, {
    text: assembly.text,
    metadata: assembly.metadata,
  });

const partialText = <Tools extends Record<string, Tool.Any>>(
  state: State,
): ReadonlyArray<Response.Part<Tools, "deferred">> => {
  const parts: Array<Response.Part<Tools, "deferred">> = [];

  for (const assembly of state.text.values()) {
    if (assembly.text.length > 0) parts.push(textPart<Tools>("text", assembly));
  }

  return parts;
};

export const foldResponses = <Tools extends Record<string, Tool.Any>, E, R>(
  stream: Stream.Stream<Response.AllParts<Tools>, E, R>,
): Stream.Stream<Response.Part<Tools, "deferred">, E, R> => {
  return stream.pipe(
    Stream.mapAccum(
      initialState,
      (state, part): readonly [State, ReadonlyArray<Response.Part<Tools, "deferred">>] => {
        switch (part.type) {
          case "text-start":
            state.text.set(part.id, { text: "", metadata: part.metadata });

            return [state, []];

          case "text-delta": {
            const assembly = state.text.get(part.id);

            if (assembly === undefined) return [state, []];

            assembly.text += part.delta;
            assembly.metadata = mergeMetadata(assembly.metadata, part.metadata);

            return [state, []];
          }

          case "text-end": {
            const assembly = state.text.get(part.id);

            if (assembly === undefined) return [state, []];

            state.text.delete(part.id);
            assembly.metadata = mergeMetadata(assembly.metadata, part.metadata);

            return [state, [textPart<Tools>("text", assembly)]];
          }

          case "reasoning-start":
            state.reasoning.set(part.id, { text: "", metadata: part.metadata });

            return [state, []];

          case "reasoning-delta": {
            const assembly = state.reasoning.get(part.id);

            if (assembly === undefined) return [state, []];

            assembly.text += part.delta;
            assembly.metadata = mergeMetadata(assembly.metadata, part.metadata);

            return [state, []];
          }

          case "reasoning-end": {
            const assembly = state.reasoning.get(part.id);

            if (assembly === undefined) return [state, []];

            state.reasoning.delete(part.id);
            assembly.metadata = mergeMetadata(assembly.metadata, part.metadata);

            return [state, [textPart<Tools>("reasoning", assembly)]];
          }

          case "tool-params-start":
            state.tools.set(part.id, {
              name: part.name,
              params: "",
              providerExecuted: part.providerExecuted,
              metadata: part.metadata,
            });

            return [state, []];

          case "tool-params-delta": {
            const assembly = state.tools.get(part.id);

            if (assembly === undefined) return [state, []];

            assembly.params += part.delta;
            assembly.metadata = mergeMetadata(assembly.metadata, part.metadata);

            return [state, []];
          }

          case "tool-params-end": {
            const assembly = state.tools.get(part.id);

            if (assembly === undefined) return [state, []];

            state.tools.delete(part.id);
            assembly.metadata = mergeMetadata(assembly.metadata, part.metadata);

            let params: unknown;

            try {
              params = JSON.parse(assembly.params);
            } catch {
              params = assembly.params;
            }

            return [
              state,
              [
                Response.makePart("tool-call", {
                  id: part.id,
                  name: assembly.name,
                  params,
                  providerExecuted: assembly.providerExecuted,
                  metadata: assembly.metadata,
                }),
              ],
            ];
          }

          case "error":
            return [state, []];

          default:
            return [state, [part]];
        }
      },
      { onHalt: partialText<Tools> },
    ),
  );
};
