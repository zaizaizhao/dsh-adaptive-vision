# dsh-adaptive-vision-client

Web Client plugin for `dsh-adaptive-vision`. Its browser entry registers image intake, a durable authorization projection, and user/steering message renderers that present authorized asset references as images.

`package.json` declares `dsh.client`; `./client` is emitted as a DSH lazy-CJS browser module. It consumes only the public `dsh-adaptive-vision-host/protocol` interface at build time and does not import Host storage, routing, or subagent implementation.

End users normally install the `dsh-adaptive-vision` Bundle instead of installing this package directly.
