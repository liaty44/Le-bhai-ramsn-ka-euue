# Discord Management Bot

## Commands

Management commands use the `.` prefix and are administrator-only:

- `.welcome` — show welcome command help
- `.welcome channel #channel` — set the welcome channel
- `.welcome msg Welcome {user} to {server}! Member #{count}` — set the welcome text
- `.welcome logo` — attach an image/GIF to the command, or use `.welcome logo https://example.com/image.gif`
- `.level channel #channel` — set the level-up announcement channel
- `.ticket` — post the support ticket panel

Only `/v` remains a slash command. It is restricted to `OWNER_ID` and uses the one-time verification code to assign a standard `Verified` role with no Administrator permission.

## Setup
Requires Node.js 20+. Copy `.env.example` to `.env`, fill values, then:
1. `npm install`
2. `npm run register`
3. `npm start`

On every bot startup, the bot automatically syncs the slash command list (currently only `/v`) to the server in `GUILD_ID`. Prefix commands do not need slash-command registration.

Invite the bot using `bot` and `applications.commands` scopes. Give it Manage Channels, Manage Roles, View Channels, Send Messages, Embed Links, Attach Files and Read Message History permissions. Enable **Server Members Intent** and **Message Content Intent** in the Discord Developer Portal. Message Content Intent is required for prefix commands.

## Render
Push this folder to GitHub. In Render use **New + → Blueprint** and select the repository. Set the environment variables shown in `.env.example`. The Blueprint configures a persistent disk at `/opt/render/project/src/data`. The web process listens on Render's `PORT`.

If deploying manually, build command is `npm install`, start command is `npm start`, and attach a persistent disk at `/opt/render/project/src/data`.

No manual slash sync command is needed. Make sure `TOKEN`, `CLIENT_ID`, and `GUILD_ID` are set; startup syncs `/v` automatically.

## One-time verification
`/v` is restricted to `OWNER_ID`. It opens a private code modal. A correct code creates or assigns a `Verified` role with **no Administrator permission**, then permanently marks the one-time code as used in the persistent JSON store. The code cannot be reused. Discord removes a member's role membership when they leave or are banned.

## Security
Never commit `.env`, share your bot token, or expose your verification code. This bot does not grant Administrator privileges through `/v`.
