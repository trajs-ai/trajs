# @trajs/env-rpcd

The root WebSocket `/` serves `command.*`, `shell.*`, `process.*` and `pty.*`
over one Effect RPC connection with schema binary serialization. `command.run`
and `shell.run` return output and exit status on that connection.

`process.spawn` and `pty.open` each require a ticket from a separate `/socket`
WebSocket on the same port. The data transport is still pending, so both
methods report unavailability before starting a command.
