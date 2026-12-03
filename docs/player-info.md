# Reading player information from the launcher

For overlays, telemetry tools, bots or your own API running **on the player's
PC**. Describes HeavyMP Launcher 1.0.5 with HeavyMP Server 1.1.1.

## 1. Local status

While the game session is running, the launcher serves its status on the local
machine only, as Server-Sent Events:

```
GET http://127.0.0.1:34062/events
```

Each event is `data: {json}`. Useful fields:

| Field | Meaning |
| --- | --- |
| `connected` | `true` once the server accepted the player |
| `id` | Session ID, new at every connection |
| `name` | Player name |
| `server` | Joined server: `host`, `port`, `room`, `url` |
| `serverVersion` | Version announced by the server |
| `pingMs` | Round trip to the server, or `null` |
| `telemetry` | `true` while ETS2 telemetry is being received |

The status holds other data (chat, nearby players): read only what you need.
At most 8 listeners. There is no CORS header, so a web page from another origin
cannot read it: use a local program.

`server` is the server being joined (check `connected` before relying on it):

```json
"server": { "host": "mp.example.org", "port": 443, "room": "HeavyMP", "url": "https://mp.example.org" }
```

## 2. Ask that server about the player

1. Read `connected`, `id` and `server.url` from the local status.
2. Call `GET <url>/players?limit=500&offset=0` and keep the entry whose `id`
   equals yours. Page with `offset` on large servers.
3. Read the server name with `GET <url>/manager/api/public/v1/server`.

[`examples/my-player.mjs`](examples/my-player.mjs) does this:

```sh
node my-player.mjs
```

```json
{
  "connected": true,
  "server": { "name": "My HeavyMP Server", "id": "community", "address": "https://server.example.org" },
  "player": {
    "id": "6462beb5-924d-46fb-b282-e64dde1303c9",
    "name": "Alice",
    "inGame": true,
    "paused": false,
    "position": { "x": 1200.5, "y": 10.2, "z": -3400.1, "heading": 0.25 },
    "truck": { "brand": "scania", "model": "s_2016" },
    "trailerCount": 1
  }
}
```

(Values are illustrative.) `position` and `truck` can be `null`.
`"player": null` means the server does not list this session (yet).

## Good to know

- Only query `/players` every few seconds.
- The server does not provide a SteamID, and a name is not proof of identity.
- `/players` is public: anyone with the server address can read names and
  positions. If your tool sends data elsewhere, ask the player first.
- A product built with HeavyMP must say **Built with HeavyMP -
  https://heavymp.com** (see [LICENSE](../LICENSE)).
