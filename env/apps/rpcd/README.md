# @trajs/env-rpcd

The WebSocket endpoint `/run` serves `RpcCommandEnv` for one-shot commands.
Use `/process` with `RpcProcessEnv` for scoped interactive processes.
Both use Effect RPC schema binary serialization.
