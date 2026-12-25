/**
 * SHIM: local stand-in for `effect/internal/dateTime`, which `effect` does not
 * export. The Arrow readers use two of its constructors; here they are built
 * with the public `DateTime` API.
 *
 * @internal
 */
import * as DateTime from "effect/DateTime"

/** @internal */
export const makeUtc = (epochMillis: number): DateTime.Utc => DateTime.makeUnsafe(epochMillis)

/** @internal */
export const makeZonedProto = (epochMillis: number, zone: DateTime.TimeZone): DateTime.Zoned =>
  DateTime.setZone(DateTime.makeUnsafe(epochMillis), zone)
