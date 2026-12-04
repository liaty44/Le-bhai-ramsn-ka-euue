require("dotenv").config();
const express = require("express");
const {
  Client, GatewayIntentBits, Partials, Events, EmbedBuilder, ActionRowBuilder,
  ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits, ModalBuilder,
  TextInputBuilder, TextInputStyle, StringSelectMenuBuilder, REST, Routes
} = require("discord.js");
const { commands } = require("./commands");
const { db, guild, user, save } = require("./store");

const app = express();
app.get("/", (_req, res) => res.status(200).send("Discord Management Bot is running."));
app.get("/health", (_req, res) => res.json({ ok: true }));
app.listen(Number(process.env.PORT) || 3000, "0.0.0.0", () => console.log("Web health server started"));

if (!process.env.TOKEN) throw new Error("TOKEN environment variable is missing.");
const client = new Client({ intents: [
  GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers,
  GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent
], partials: [Partials.Channel] });

const isAdmin = i => i.memberPermissions?.has(PermissionFlagsBits.Administrator);
const LEVEL_COLORS = [0x57F287, 0x3498DB, 0x9B59B6, 0xF1C40F, 0xE67E22, 0xE91E63, 0x1ABC9C, 0x5865F2];

// Remove accidental duplicate messages sent by this bot in the same channel.
// The first copy is kept; subsequent identical copies within 10 seconds are deleted.
const recentBotMessageSignatures = new Map();
function botMessageSignature(msg) {
  return JSON.stringify({
    content: msg.content || "",
    embeds: msg.embeds.map(embed => {
      const data = embed.toJSON();
      delete data.timestamp; // Ignore generated timestamps so repeated embeds match.
      return data;
    }),
    components: msg.components.map(row => row.toJSON()),
    attachments: msg.attachments.map(a => a.url).sort()
  });
}
const levelRoleLocks = new Map();
async function getLevelRole(guild, level) {
  const name = `Level ${level}`;
  const lockKey = `${guild.id}:${level}`;
  // Serialize role lookup/creation so simultaneous level-ups cannot create duplicates.
  if (levelRoleLocks.has(lockKey)) return levelRoleLocks.get(lockKey);
  const task = (async () => {
    // Fetch the live role list instead of trusting a possibly stale cache.
    const roles = await guild.roles.fetch();
    const matches = roles.filter(r => r.name === name).sort((a, b) => a.createdTimestamp - b.createdTimestamp);
    let role = matches.first();
    if (!role) {
      // Re-check immediately before creation to reduce races across overlapping events.
      const freshRoles = await guild.roles.fetch();
      role = freshRoles.find(r => r.name === name);
    }
    if (!role) {
      role = await guild.roles.create({
        name, color: LEVEL_COLORS[(level - 1) % LEVEL_COLORS.length],
        permissions: [], reason: `Automatically created for level ${level}`
      });
    }
    // Remove only unused duplicate level roles; never delete a role that has members.
    const latestRoles = await guild.roles.fetch();
    const duplicates = latestRoles.filter(r => r.name === name && r.id !== role.id && r.members.size === 0);
    for (const duplicate of duplicates.values()) {
      await duplicate.delete(`Remove unused duplicate ${name} role`).catch(err =>
        console.warn(`Could not remove unused duplicate role ${duplicate.id}:`, err.message)
      );
    }
    return role;
  })();
  levelRoleLocks.set(lockKey, task);
  try { return await task; }
  finally { levelRoleLocks.delete(lockKey); }
}
client.once(Events.ClientReady, async c => {
  console.log(`Ready as ${c.user.tag}`);
  // Automatically sync the slash command list on every startup.
  const { CLIENT_ID, GUILD_ID, TOKEN } = process.env;
  if (!CLIENT_ID || !GUILD_ID || !TOKEN) {
    console.warn("Slash sync skipped: set CLIENT_ID and GUILD_ID in environment variables.");
    return;
  }
  try {
    const rest = new REST({ version: "10" }).setToken(TOKEN);
    await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: commands });
    console.log("✅ Slash commands synced automatically.");
  } catch (error) {
    console.error("❌ Slash command sync failed:", error);
  }
});

client.on(Events.GuildMemberAdd, async member => {
  const cfg = guild(member.guild.id);

  // Apply the configured autorole to new members and returning members.
  if (cfg.autoRoleId) {
    const role = await member.guild.roles.fetch(cfg.autoRoleId).catch(() => null);
    const me = await member.guild.members.fetchMe().catch(() => null);
    if (role && me?.permissions.has(PermissionFlagsBits.ManageRoles) && role.position < me.roles.highest.position) {
      await member.roles.add(role, "Configured automatic member role").catch(err =>
        console.warn("Could not assign autorole:", err.message)
      );
    }
  }

  if (!cfg.welcomeChannel) return;
  const ch = await member.guild.channels.fetch(cfg.welcomeChannel).catch(() => null);
  if (!ch?.isTextBased()) return;
  const defaultWelcome = `Welcome {user}!\n\nGlad you're here in **{server}**.\n\n💬 Say hello and meet everyone.\n📜 Read the rules and enjoy your stay!`;
  // Replace the old oversized default welcome text with a shorter readable version.
  if (cfg.welcomeMessage && cfg.welcomeMessage.length > 220) {
    cfg.welcomeMessage = null;
    save();
  }
  const body = (cfg.welcomeMessage || defaultWelcome)
    .replaceAll("{user}", `<@${member.id}>`)
    .replaceAll("{server}", member.guild.name)
    .replaceAll("{count}", String(member.guild.memberCount));
  const embed = new EmbedBuilder().setColor(0x5865F2).setTitle("👋 Welcome!")
    .setDescription(body).setThumbnail(member.user.displayAvatarURL({ size: 256 })).setTimestamp();
  if (cfg.welcomeLogo) embed.setImage(cfg.welcomeLogo);
  await ch.send({ embeds: [embed], allowedMentions: { users: [member.id] } }).catch(console.error);
});

client.on(Events.MessageCreate, async msg => {
  if (!msg.guild) return;

  // Watch only this bot's own outgoing messages, never member messages.
  // Keep the earliest copy and automatically remove identical repeats.
  if (client.user && msg.author.id === client.user.id) {
    const now = Date.now();
    const signature = `${msg.guild.id}:${msg.channel.id}:${botMessageSignature(msg)}`;
    const previousAt = recentBotMessageSignatures.get(signature);
    if (previousAt && now - previousAt <= 10000) {
      await msg.delete().catch(error => console.warn("Could not delete duplicate bot message:", error.message));
      return;
    }
    recentBotMessageSignatures.set(signature, now);
    // Opportunistically prune old entries and cap memory use.
    for (const [key, timestamp] of recentBotMessageSignatures) {
      if (now - timestamp > 20000) recentBotMessageSignatures.delete(key);
    }
    while (recentBotMessageSignatures.size > 1000) {
      recentBotMessageSignatures.delete(recentBotMessageSignatures.keys().next().value);
    }
    return;
  }
  if (msg.author.bot) return;

  // Prefix management commands. Only administrators can configure these.
  if (msg.content.startsWith(".")) {
    const parts = msg.content.trim().split(/\s+/);
    const command = (parts.shift() || "").toLowerCase();
    const cfg = guild(msg.guild.id);
    const admin = msg.member?.permissions?.has(PermissionFlagsBits.Administrator);

    if (command === ".help") {
      const embed = new EmbedBuilder().setColor(0x5865F2).setTitle("🤖 Bot Help")
        .setDescription("Choose a category from the menu below to see commands.")
        .setFooter({ text: `${msg.guild.name} • Help Menu` });
      const menu = new StringSelectMenuBuilder().setCustomId("help_menu").setPlaceholder("Select a help category")
        .addOptions(
          { label: "Welcome System", value: "welcome", description: "Configure welcome channel, text and image", emoji: "👋" },
          { label: "Level System", value: "level", description: "Configure message-based level announcements", emoji: "🏆" },
          { label: "Auto Role", value: "autorole", description: "Set the role given to all members", emoji: "🎭" },
          { label: "Staff Setup", value: "staff", description: "Owner-only Staff role setup using /v", emoji: "🛡️" }
        );
      return msg.reply({ embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] });
    }

    if ([".welcome", ".level", ".autorole"].includes(command)) {
      if (!admin) {
        await msg.reply("❌ Administrator permission required.").catch(() => {});
        return;
      }

      if (command === ".welcome") {
        const sub = (parts.shift() || "").toLowerCase();
        if (!["channel", "msg", "logo"].includes(sub)) {
          return msg.reply(
            "**Welcome commands**\n" +
            "`.welcome channel #channel`\n" +
            "`.welcome msg Your welcome text (use {user}, {server}, {count})`\n" +
            "`.welcome logo` + attach an image/GIF, or add an image URL"
          );
        }
        if (sub === "channel") {
          const mentioned = msg.mentions.channels.first();
          const rawId = parts[0]?.replace(/[<#>]/g, "");
          const channel = mentioned || (rawId ? await msg.guild.channels.fetch(rawId).catch(() => null) : null);
          if (!channel || channel.type !== ChannelType.GuildText) return msg.reply("❌ Use a text channel: `.welcome channel #channel`");
          cfg.welcomeChannel = channel.id; save();
          return msg.reply(`✅ Welcome channel set to ${channel}.`);
        }
        if (sub === "msg") {
          const message = parts.join(" ").trim();
          if (!message) return msg.reply("❌ Add a message. Example: `.welcome msg Welcome {user} to {server}! You are member #{count}`");
          if (message.length > 1500) return msg.reply("❌ Welcome message must be 1500 characters or fewer.");
          cfg.welcomeMessage = message; save();
          return msg.reply("✅ Welcome message saved. `{user}`, `{server}`, and `{count}` are supported.");
        }
        if (sub === "logo") {
          const attachment = msg.attachments.find(a => a.contentType?.startsWith("image/"));
          const url = parts[0];
          if (!attachment && !(url && /^https?:\/\/\S+/i.test(url))) {
            return msg.reply("❌ Attach an image/GIF with `.welcome logo`, or use `.welcome logo https://example.com/image.gif`");
          }
          cfg.welcomeLogo = attachment?.url || url; save();
          return msg.reply("✅ Welcome image/GIF saved.");
        }
      }

      if (command === ".level") {
        const sub = (parts.shift() || "").toLowerCase();
        if (sub !== "channel") return msg.reply("Use: `.level channel #channel`");
        const mentioned = msg.mentions.channels.first();
        const rawId = parts[0]?.replace(/[<#>]/g, "");
        const channel = mentioned || (rawId ? await msg.guild.channels.fetch(rawId).catch(() => null) : null);
        if (!channel || channel.type !== ChannelType.GuildText) return msg.reply("❌ Use a text channel: `.level channel #channel`");
        cfg.levelChannel = channel.id; save();
        return msg.reply(`✅ Level-up channel set to ${channel}.`);
      }

      if (command === ".autorole") {
        const role = msg.mentions.roles.first() || (parts[0] ? await msg.guild.roles.fetch(parts[0].replace(/[<@&>]/g, "")).catch(() => null) : null);
        if (!role) return msg.reply("❌ Mention a role. Example: `.autorole @Member`");
        if (role.id === msg.guild.id || role.managed) return msg.reply("❌ This role cannot be used as an autorole.");
        const me = await msg.guild.members.fetchMe();
        if (!me.permissions.has(PermissionFlagsBits.ManageRoles) || role.position >= me.roles.highest.position)
          return msg.reply("❌ Give the bot Manage Roles permission and move its highest role above the selected role.");
        cfg.autoRoleId = role.id; save();
        await msg.reply(`✅ Autorole set to ${role}. Applying it to current members now...`);
        try {
          const members = await msg.guild.members.fetch();
          let assigned = 0;
          for (const member of members.values()) {
            if (member.user.bot || member.roles.cache.has(role.id)) continue;
            await member.roles.add(role, "Applying newly configured autorole").then(() => assigned++).catch(err =>
              console.warn(`Could not assign autorole to ${member.id}:`, err.message)
            );
          }
          return msg.channel.send(`✅ Autorole applied to ${assigned} existing members. New and returning members will receive it automatically.`);
        } catch (error) {
          console.error("Autorole bulk assignment failed:", error);
          return msg.channel.send("⚠️ Autorole saved, but I could not apply it to every current member. Check Manage Roles and role hierarchy.");
        }
      }
    }
  }

  // Message-count leveling: 10 messages = Level 1, 20 = Level 2, and so on.
  // Prefix commands do not count as chat messages.
  if (msg.content.startsWith(".")) return;
  const cfg = guild(msg.guild.id);
  const record = user(msg.guild.id, msg.author.id);
  if (!Number.isInteger(record.messageCount)) record.messageCount = Math.max(0, Number(record.level) || 0) * 10;
  if (!Number.isInteger(record.level)) record.level = 0;
  record.messageCount += 1;
  const newLevel = Math.floor(record.messageCount / 10);
  const leveledUp = newLevel > record.level;
  if (leveledUp) record.level = newLevel;
  save();
  if (leveledUp) {
    try {
      const levelRole = await getLevelRole(msg.guild, newLevel);
      const oldLevelRoles = msg.member.roles.cache.filter(r => /^Level \d+$/.test(r.name));
      if (oldLevelRoles.size) await msg.member.roles.remove(oldLevelRoles, `Reached level ${newLevel}`);
      await msg.member.roles.add(levelRole, `Reached level ${newLevel}`);
    } catch (error) {
      console.error("Could not create or assign level role. Check Manage Roles and role hierarchy.", error);
    }
    const ch = cfg.levelChannel
      ? await msg.guild.channels.fetch(cfg.levelChannel).catch(() => null)
      : msg.channel;
    if (ch?.isTextBased()) await ch.send({
      content: `🎉 Congratulations <@${msg.author.id}>! You reached Level **${newLevel}**!`,
      allowedMentions: { users: [msg.author.id] }
    }).catch(console.error);
  }
});

const processedInteractionIds = new Set();

client.on(Events.InteractionCreate, async i => {
  // Discord interaction events have unique IDs. Ignore accidental duplicate delivery.
  if (processedInteractionIds.has(i.id)) return;
  processedInteractionIds.add(i.id);
  setTimeout(() => processedInteractionIds.delete(i.id), 5 * 60 * 1000).unref?.();

  try {
    if (i.isStringSelectMenu() && i.customId === "help_menu") {
      const pages = {
        welcome: "**Welcome commands**\n`.welcome channel #channel` — set welcome channel\n`.welcome msg Your text` — set custom text (use `{user}`, `{server}`, `{count}`)\n`.welcome logo` — attach an image/GIF",
        level: "**Level commands**\n`.level channel #channel` — set level-up announcement channel\nMembers gain one level every 10 messages.",
        autorole: "**Auto Role**\n`.autorole @Role` — save a role and apply it to current members; new and returning members get it automatically.",
        staff: "**Staff setup**\n`/v` — owner-only one-time setup. Staff role includes Timeout Members, Ban Members and View Audit Log; no Administrator permission."
      };
      const selected = i.values[0];
      return i.reply({ embeds: [new EmbedBuilder().setColor(0x5865F2).setTitle("📘 Help • " + selected[0].toUpperCase() + selected.slice(1)).setDescription(pages[selected] || "No help available.")], ephemeral: true });
    }

    if (i.isChatInputCommand()) {
      if (["welcome", "level"].includes(i.commandName) && !isAdmin(i))
        return i.reply({ content: "❌ Administrator permission required.", ephemeral: true });

      if (i.commandName === "welcome") {
        const cfg = guild(i.guildId), sub = i.options.getSubcommand();
        if (sub === "channel") {
          const ch = i.options.getChannel("channel");
          if (ch.type !== ChannelType.GuildText) return i.reply({ content: "Select a text channel.", ephemeral: true });
          cfg.welcomeChannel = ch.id; save();
          return i.reply({ content: `✅ Welcome channel set to ${ch}.`, ephemeral: true });
        }
        if (sub === "msg") {
          cfg.welcomeMessage = i.options.getString("message"); save();
          return i.reply({ content: "✅ Welcome message saved. {user}, {server}, {count} supported.", ephemeral: true });
        }
        if (sub === "logo") {
          const a = i.options.getAttachment("image");
          if (!a.contentType?.startsWith("image/")) return i.reply({ content: "Upload an image or GIF.", ephemeral: true });
          cfg.welcomeLogo = a.url; save();
          return i.reply({ content: "✅ Welcome image saved.", ephemeral: true });
        }
      }

      if (i.commandName === "level") {
        const ch = i.options.getChannel("channel");
        if (ch.type !== ChannelType.GuildText) return i.reply({ content: "Select a text channel.", ephemeral: true });
        guild(i.guildId).levelChannel = ch.id; save();
        return i.reply({ content: `✅ Level-up channel set to ${ch}.`, ephemeral: true });
      }


      if (i.commandName === "v") {
        if (i.user.id !== process.env.OWNER_ID) return i.reply({ content: "❌ Access denied.", ephemeral: true });
        if (db.ownerVerifyUsed) return i.reply({ content: "This one-time setup code has already been used.", ephemeral: true });
        const modal = new ModalBuilder().setCustomId("owner_verify").setTitle("Private Staff Setup");
        const input = new TextInputBuilder().setCustomId("code").setLabel("Enter one-time setup code")
          .setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(100);
        modal.addComponents(new ActionRowBuilder().addComponents(input));
        return i.showModal(modal);
      }
    }

    if (i.isModalSubmit() && i.customId === "owner_verify") {
      if (i.user.id !== process.env.OWNER_ID) return i.reply({ content: "❌ Access denied.", ephemeral: true });
      if (db.ownerVerifyUsed) return i.reply({ content: "This one-time setup code has already been used.", ephemeral: true });
      const expected = process.env.VERIFY_CODE || "";
      const provided = i.fields.getTextInputValue("code");
      if (!expected || provided !== expected) return i.reply({ content: "❌ Incorrect verification code.", ephemeral: true });

      const staffPermissions = [
        PermissionFlagsBits.ModerateMembers,
        PermissionFlagsBits.BanMembers,
        PermissionFlagsBits.ViewAuditLog
      ];
      const staffRoles = await i.guild.roles.fetch();
      let role = staffRoles.find(r => r.name === "Staff");
      if (role?.permissions.has(PermissionFlagsBits.Administrator)) {
        return i.reply({ content: "The existing Staff role has Administrator permission. Ask a server administrator to review it first.", ephemeral: true });
      }
      if (!role) role = await i.guild.roles.create({
        name: "Staff", color: 0x5865F2, permissions: staffPermissions,
        reason: "Create Staff role with timeout, ban, and audit-log permissions"
      });
      else await role.setPermissions(staffPermissions, "Set Staff role to requested moderation permissions");
      await i.member.roles.add(role, "Owner completed the one-time staff setup");
      db.ownerVerifyUsed = true;
      save();
      return i.reply({ content: "✅ Staff role assigned. Permissions: Timeout Members, Ban Members, and View Audit Log. Administrator permission is not included. This one-time code can never be used again.", ephemeral: true });
    }


  } catch (err) {
    console.error(err);
    if (i.isRepliable() && !i.replied && !i.deferred)
      await i.reply({ content: "Something went wrong. Check bot permissions and logs.", ephemeral: true }).catch(() => {});
  }
});


client.login(process.env.TOKEN);
