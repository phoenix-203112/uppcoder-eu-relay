# uppcoder-eu-relay

Temporary EU relay test node deployed on Uppcoder (Spark free plan).
A Node supervisor downloads sing-box (pinned version, SHA-256 verified)
and runs it as a VLESS-over-WebSocket inbound. The UUID and WS path are
supplied through environment variables on the stack; nothing secret is
in this repository.
