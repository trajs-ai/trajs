import { Context, Effect, Formatter, Schema } from "effect";

const Port = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65535 }));

const isPort = Schema.is(Port);

export interface PublicServiceEnv {
  readonly getHostUrl: (port: number) => Effect.Effect<URL, PublicServiceError>;
}

export const PublicServiceEnv = Context.Service<PublicServiceEnv, PublicServiceEnv>(
  "@trajs/env/PublicServiceEnv",
);

class PublicServiceInvalidPort extends Schema.TaggedError<
  PublicServiceInvalidPort,
  { readonly brand: unique symbol }
>()("PublicServiceInvalidPort", {
  // oxlint-disable-next-line effecttsgo/schema-number -- Keep NaN and infinities in rejected input.
  port: Schema.Number,
}) {
  override get message(): string {
    return `Invalid port: ${this.port}`;
  }
}

class PublicServiceReservedPort extends Schema.TaggedError<
  PublicServiceReservedPort,
  { readonly brand: unique symbol }
>()("PublicServiceReservedPort", {
  port: Port,
}) {
  override get message(): string {
    return `Port ${this.port} is reserved`;
  }
}

class PublicServiceNotExposed extends Schema.TaggedError<
  PublicServiceNotExposed,
  { readonly brand: unique symbol }
>()("PublicServiceNotExposed", {
  port: Port,
}) {
  override get message(): string {
    return `Port ${this.port} is not exposed`;
  }
}

class PublicServicePermissionDenied extends Schema.TaggedError<
  PublicServicePermissionDenied,
  { readonly brand: unique symbol }
>()("PublicServicePermissionDenied", {
  port: Port,
}) {
  override get message(): string {
    return `Permission denied for port ${this.port}`;
  }
}

class PublicServiceFailed extends Schema.TaggedError<
  PublicServiceFailed,
  { readonly brand: unique symbol }
>()("PublicServiceFailed", {
  port: Port,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `Failed to resolve the host URL for port ${this.port}: ${Formatter.format(this.cause)}`;
  }
}

const Reason = Schema.Union([
  PublicServiceInvalidPort,
  PublicServiceReservedPort,
  PublicServiceNotExposed,
  PublicServicePermissionDenied,
  PublicServiceFailed,
]);

export class PublicServiceError extends Schema.TaggedError<
  PublicServiceError,
  { readonly brand: unique symbol }
>()("PublicServiceError", {
  reason: Reason,
}) {
  static readonly invalidPort = (port: number) =>
    new PublicServiceError({ reason: new PublicServiceInvalidPort({ port }) });

  static readonly reservedPort = (port: number) =>
    new PublicServiceError({ reason: new PublicServiceReservedPort({ port }) });

  static readonly notExposed = (port: number) =>
    new PublicServiceError({ reason: new PublicServiceNotExposed({ port }) });

  static readonly permissionDenied = (port: number) =>
    new PublicServiceError({ reason: new PublicServicePermissionDenied({ port }) });

  static readonly failed = (port: number, cause: unknown) =>
    new PublicServiceError({ reason: new PublicServiceFailed({ port, cause }) });

  override get message(): string {
    return this.reason.message;
  }
}

const decodeUrl = Schema.decodeEffect(Schema.URLFromString);

export const make = (
  resolve: (port: number) => Effect.Effect<string, PublicServiceError>,
): PublicServiceEnv => ({
  getHostUrl: (port) => {
    if (!isPort(port)) return Effect.fail(PublicServiceError.invalidPort(port));

    return resolve(port).pipe(
      Effect.flatMap((url) =>
        decodeUrl(url).pipe(Effect.mapError((cause) => PublicServiceError.failed(port, cause))),
      ),
    );
  },
});

export const getHostUrl = (
  port: number,
): Effect.Effect<URL, PublicServiceError, PublicServiceEnv> =>
  isPort(port)
    ? PublicServiceEnv.use((host) => host.getHostUrl(port))
    : Effect.fail(PublicServiceError.invalidPort(port));
