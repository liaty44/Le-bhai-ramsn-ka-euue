# Discord Management Bot

Features:
- `/welcome channel`, `/welcome msg`, `/welcome logo`: administrator-only welcome configuration.
- Automatic welcome embeds with member mention, custom text, and image/GIF.
- `/level channel`: administrator-only level announcement configuration.
- Message XP with a 60-second cooldown; level-ups are plain text with a member mention.
- `/ticket`: posts a Support panel. Members can have one open ticket at a time.
- Private ticket channels with administrator-only Add Member and Close Ticket controls.
- `/v`: owner-ID-only one-time code verification; creates/assigns a non-administrator `Verified` role.
- Express health endpoint for Render Web Service.

## Setup
Requires Node.js 20+. Copy `.env.example` to `.env`, fill values, then:
1. `npm install`
2. `npm run register`
3. `npm start`

Invite the bot using `bot` and `applications.commands` scopes. Give it Manage Channels, Manage Roles, View Channels, Send Messages, Embed Links, Attach Files and Read Message History permissions. Enable **Server Members Intent** and **Message Content Intent** in the Discord Developer Portal.

## Render
Push this folder to GitHub. In Render use **New + → Blueprint** and select the repository. Set the environment variables shown in `.env.example`. The Blueprint configures a persistent disk at `/opt/render/project/src/data`. The web process listens on Render's `PORT`.

If deploying manually, build command is `npm install`, start command is `npm start`, and attach a persistent disk at `/opt/render/project/src/data`.

Run `npm run register` once with `TOKEN`, `CLIENT_ID`, and `GUILD_ID` configured to register guild slash commands.

## One-time verification
`/v` is restricted to `OWNER_ID`. It opens a private code modal. A correct code creates or assigns a `Verified` role with **no Administrator permission**, then permanently marks the one-time code as used in the persistent JSON store. The code cannot be reused. The role is not automatically deleted server-wide when a member leaves; Discord automatically removes that member's role membership when they leave or are banned. This avoids deleting a role that may be assigned to other members.

## Security
Never commit `.env`, share your bot token, or expose your verification code. This bot does not grant Administrator privileges through `/v`. You can assign Administrator manually through Discord's role settings if needed.
