import { Context, Effect, Formatter, Schema } from "effect";

const Port = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65535 }));

const isPort = Schema.is(Port);

export interface PortEnv {
  readonly getUrl: (port: number) => Effect.Effect<URL, PortError>;
}

export const PortEnv = Context.Service<PortEnv, PortEnv>("@trajs/env/PortEnv");

class PortInvalid extends Schema.TaggedError<PortInvalid, { readonly brand: unique symbol }>()(
  "PortInvalid",
  {
    // oxlint-disable-next-line effecttsgo/schema-number -- Keep NaN and infinities in rejected input.
    port: Schema.Number,
  },
) {
  override get message(): string {
    return `Invalid port: ${this.port}`;
  }
}

class PortReserved extends Schema.TaggedError<PortReserved, { readonly brand: unique symbol }>()(
  "PortReserved",
  {
    port: Port,
  },
) {
  override get message(): string {
    return `Port ${this.port} is reserved`;
  }
}

class PortNotExposed extends Schema.TaggedError<
  PortNotExposed,
  { readonly brand: unique symbol }
>()("PortNotExposed", {
  port: Port,
}) {
  override get message(): string {
    return `Port ${this.port} is not exposed`;
  }
}

class PortPermissionDenied extends Schema.TaggedError<
  PortPermissionDenied,
  { readonly brand: unique symbol }
>()("PortPermissionDenied", {
  port: Port,
}) {
  override get message(): string {
    return `Permission denied for port ${this.port}`;
  }
}

class PortFailed extends Schema.TaggedError<PortFailed, { readonly brand: unique symbol }>()(
  "PortFailed",
  {
    port: Port,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Failed to resolve the URL for port ${this.port}: ${Formatter.format(this.cause)}`;
  }
}

const Reason = Schema.Union([
  PortInvalid,
  PortReserved,
  PortNotExposed,
  PortPermissionDenied,
  PortFailed,
]);

export class PortError extends Schema.TaggedError<PortError, { readonly brand: unique symbol }>()(
  "PortError",
  {
    reason: Reason,
  },
) {
  static readonly invalidPort = (port: number) =>
    new PortError({ reason: new PortInvalid({ port }) });

  static readonly reservedPort = (port: number) =>
    new PortError({ reason: new PortReserved({ port }) });

  static readonly notExposed = (port: number) =>
    new PortError({ reason: new PortNotExposed({ port }) });

  static readonly permissionDenied = (port: number) =>
    new PortError({ reason: new PortPermissionDenied({ port }) });

  static readonly failed = (port: number, cause: unknown) =>
    new PortError({ reason: new PortFailed({ port, cause }) });

  override get message(): string {
    return this.reason.message;
  }
}

const decodeUrl = Schema.decodeEffect(Schema.URLFromString);

export const make = (resolve: (port: number) => Effect.Effect<string, PortError>): PortEnv => ({
  getUrl: (port) => {
    if (!isPort(port)) return Effect.fail(PortError.invalidPort(port));

    return resolve(port).pipe(
      Effect.flatMap((url) =>
        decodeUrl(url).pipe(Effect.mapError((cause) => PortError.failed(port, cause))),
      ),
    );
  },
});

export const getUrl = (port: number): Effect.Effect<URL, PortError, PortEnv> =>
  isPort(port)
    ? PortEnv.use((host) => host.getUrl(port))
    : Effect.fail(PortError.invalidPort(port));
