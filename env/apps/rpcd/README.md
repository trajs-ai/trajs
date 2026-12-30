# @trajs/env-rpcd

The WebSocket endpoint `/run` serves one-shot commands. All control endpoints
use Effect RPC with schema binary serialization.

`/process` and `/pty` expose the session control APIs. Both require a ticket
from a separate data socket. The data transport is pending, so `spawn` and
`open` currently report unavailability before starting a command.
