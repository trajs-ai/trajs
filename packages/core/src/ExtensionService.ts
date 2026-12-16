import { Context, Effect } from "effect";

import * as ExtensionKits from "#/ExtensionKits.ts";
import * as SessionFile from "#/SessionFile.ts";

export interface ExtensionService<Kits extends ExtensionKits.Any> {
  readonly cast: <E, R>(
    session: SessionFile.UnknownSessionFile<E, R>,
  ) => SessionFile.SessionFile<Kits, E, R>;
}

export const make = <const Services extends ReadonlyArray<ExtensionKits.Service>>(
  ...services: Services
): Effect.Effect<
  ExtensionService<ExtensionKits.KitsOf<Services>>,
  never,
  Context.Service.Identifier<Services[number]>
> =>
  Effect.context<Context.Service.Identifier<Services[number]>>().pipe(
    Effect.map(() => {
      const extkits = ExtensionKits.fromServices(...services);

      return {
        cast: <E, R>(session: SessionFile.UnknownSessionFile<E, R>) =>
          SessionFile.castKits(session, extkits),
      };
    }),
  );
