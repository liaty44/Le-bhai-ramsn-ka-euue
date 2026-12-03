require("dotenv").config();
const express = require("express");
const {
  Client, GatewayIntentBits, Partials, Events, EmbedBuilder, ActionRowBuilder,
  ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits, ModalBuilder,
  TextInputBuilder, TextInputStyle, REST, Routes
} = require("discord.js");
const { commands } = require("./commands");
const { db, guild, user, ticket, setTicket, clearTicket, save } = require("./store");

const app = express();
app.get("/", (_req, res) => res.status(200).send("Discord Management Bot is running."));
app.get("/health", (_req, res) => res.json({ ok: true }));
app.listen(Number(process.env.PORT) || 3000, "0.0.0.0", () => console.log("Web health server started"));

if (!process.env.TOKEN) throw new Error("TOKEN environment variable is missing.");
const client = new Client({ intents: [
  GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers,
  GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent
], partials: [Partials.Channel] });

const supportText = [
  "• ᴄʀᴇᴀᴛᴇ ᴀ ᴛɪᴄᴋᴇᴛ ғᴏʀ ᴀɴʏ sᴜᴘᴘᴏʀᴛ ᴏʀ ʜᴇʟᴘ ʏᴏᴜ ɴᴇᴇᴅ.",
  "",
  "• ᴘʟᴇᴀsᴇ ᴇxᴘʟᴀɪɴ ʏᴏᴜʀ ɪssᴜᴇ ᴄʟᴇᴀʀʟʏ sᴏ ᴏᴜʀ sᴛᴀғғ ᴄᴀɴ ʜᴇʟᴘ ʏᴏᴜ ᴀs ǫᴜɪᴄᴋʟʏ ᴀs ᴘᴏssɪʙʟᴇ.",
  "",
  "• ᴅᴏ ɴᴏᴛ ᴄʀᴇᴀᴛᴇ ᴛɪᴄᴋᴇᴛs ғᴏʀ ᴊᴜsᴛ ᴄʜᴀᴛᴛɪɴɢ ᴏʀ ᴜɴɴᴇᴄᴇssᴀʀʏ ʀᴇǫᴜᴇsᴛs.",
  "",
  "• ᴛʜᴀɴᴋ ʏᴏᴜ ғᴏʀ ᴄᴏɴᴛᴀᴄᴛɪɴɢ ᴏᴜʀ sᴜᴘᴘᴏʀᴛ ᴛᴇᴀᴍ."
].join("\n");
const isAdmin = i => i.memberPermissions?.has(PermissionFlagsBits.Administrator);
const needXp = level => 100 + level * 50;
function ticketButtons(claimedBy = null) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("ticket_claim")
      .setLabel(claimedBy ? `Claimed by ${claimedBy}` : "Claim Ticket")
      .setEmoji("🙋")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(Boolean(claimedBy)),
    new ButtonBuilder().setCustomId("ticket_add").setLabel("Add Member").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("ticket_close").setLabel("Close Ticket").setStyle(ButtonStyle.Danger)
  );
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
  if (!cfg.welcomeChannel) return;
  const ch = await member.guild.channels.fetch(cfg.welcomeChannel).catch(() => null);
  if (!ch?.isTextBased()) return;
  let body = (cfg.welcomeMessage || "Welcome {user} to {server}! You are member #{count}.")
    .replaceAll("{user}", `<@${member.id}>`).replaceAll("{server}", member.guild.name)
    .replaceAll("{count}", String(member.guild.memberCount));
  if (!body.includes(`<@${member.id}>`)) body = `<@${member.id}> ${body}`;
  const embed = new EmbedBuilder().setColor(0x5865F2).setTitle(`WELCOME TO ${member.guild.name}`)
    .setDescription(body).setThumbnail(member.user.displayAvatarURL({ size: 256 })).setTimestamp();
  if (cfg.welcomeLogo) embed.setImage(cfg.welcomeLogo);
  await ch.send({ embeds: [embed], allowedMentions: { users: [member.id] } }).catch(console.error);
});

client.on(Events.MessageCreate, async msg => {
  if (!msg.guild || msg.author.bot) return;

  // Prefix management commands. Only administrators can configure these.
  if (msg.content.startsWith(".")) {
    const parts = msg.content.trim().split(/\s+/);
    const command = (parts.shift() || "").toLowerCase();
    const cfg = guild(msg.guild.id);
    const admin = msg.member?.permissions?.has(PermissionFlagsBits.Administrator);

    if ([".welcome", ".level", ".ticket"].includes(command)) {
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

      if (command === ".ticket") {
        const embed = new EmbedBuilder().setColor(0x5865F2).setTitle("SUPPORT")
          .setDescription(supportText).setFooter({ text: `${msg.guild.name} • Support Center` });
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId("ticket_open").setLabel("Open").setEmoji("🎫").setStyle(ButtonStyle.Danger)
        );
        return msg.channel.send({ embeds: [embed], components: [row] });
      }
    }
  }

  // Message XP / leveling
  const cfg = guild(msg.guild.id);
  if (!cfg.levelChannel) return;
  const record = user(msg.guild.id, msg.author.id);
  if (Date.now() - record.lastXpAt < 60000) return;
  record.lastXpAt = Date.now();
  record.xp += 15 + Math.floor(Math.random() * 11);
  let up = false;
  while (record.xp >= needXp(record.level)) { record.xp -= needXp(record.level); record.level++; up = true; }
  save();
  if (up) {
    const ch = await msg.guild.channels.fetch(cfg.levelChannel).catch(() => null);
    if (ch?.isTextBased()) await ch.send({
      content: `🎉 Congratulations <@${msg.author.id}>! You reached Level **${record.level}**!`,
      allowedMentions: { users: [msg.author.id] }
    }).catch(console.error);
  }
});

const processedInteractionIds = new Set();
const pendingTicketOpens = new Set();

client.on(Events.InteractionCreate, async i => {
  // Discord interaction events have unique IDs. Ignore accidental duplicate delivery.
  if (processedInteractionIds.has(i.id)) return;
  processedInteractionIds.add(i.id);
  setTimeout(() => processedInteractionIds.delete(i.id), 5 * 60 * 1000).unref?.();

  try {
    if (i.isChatInputCommand()) {
      if (["welcome", "level", "ticket"].includes(i.commandName) && !isAdmin(i))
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

      if (i.commandName === "ticket") {
        const embed = new EmbedBuilder().setColor(0x5865F2).setTitle("SUPPORT")
          .setDescription(supportText).setFooter({ text: `${i.guild.name} • Support Center` });
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId("ticket_open").setLabel("Open").setEmoji("🎫").setStyle(ButtonStyle.Danger)
        );
        return i.reply({ embeds: [embed], components: [row] });
      }

      if (i.commandName === "v") {
        if (i.user.id !== process.env.OWNER_ID) return i.reply({ content: "❌ Access denied.", ephemeral: true });
        if (db.ownerVerifyUsed) return i.reply({ content: "This one-time verification has already been used.", ephemeral: true });
        const modal = new ModalBuilder().setCustomId("owner_verify").setTitle("Private Verification");
        const input = new TextInputBuilder().setCustomId("code").setLabel("Enter one-time verification code")
          .setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(100);
        modal.addComponents(new ActionRowBuilder().addComponents(input));
        return i.showModal(modal);
      }
    }

    if (i.isModalSubmit() && i.customId === "owner_verify") {
      if (i.user.id !== process.env.OWNER_ID) return i.reply({ content: "❌ Access denied.", ephemeral: true });
      if (db.ownerVerifyUsed) return i.reply({ content: "This one-time verification has already been used.", ephemeral: true });
      const expected = process.env.VERIFY_CODE || "";
      const provided = i.fields.getTextInputValue("code");
      if (!expected || provided !== expected) return i.reply({ content: "❌ Incorrect verification code.", ephemeral: true });

      let role = i.guild.roles.cache.find(r => r.name === "Verified");
      if (role?.permissions.has(PermissionFlagsBits.Administrator)) {
        return i.reply({ content: "The existing Verified role has Administrator permission. Ask a server administrator to review it before verification.", ephemeral: true });
      }
      if (!role) role = await i.guild.roles.create({
        name: "Verified", color: 0x57F287, permissions: [],
        reason: "Create standard one-time verification role"
      });
      await i.member.roles.add(role);
      db.ownerVerifyUsed = true;
      save();
      return i.reply({ content: "✅ Verification complete. Your standard Verified role has been assigned. This code can never be used again.", ephemeral: true });
    }

    if (i.isButton() && i.customId === "ticket_open") {
      const lockKey = `${i.guildId}:${i.user.id}`;
      if (pendingTicketOpens.has(lockKey)) {
        return i.reply({ content: "⏳ Your ticket is already being created. Please wait.", ephemeral: true });
      }
      pendingTicketOpens.add(lockKey);
      await i.deferReply({ ephemeral: true });
      try {
        const old = ticket(i.guildId, i.user.id);
        if (old) {
          const existing = await i.guild.channels.fetch(old).catch(() => null);
          if (existing) return i.editReply({ content: `You already have an open ticket: ${existing}` });
          clearTicket(i.guildId, i.user.id);
        }
        const username = i.user.username.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 18) || "member";
        const ch = await i.guild.channels.create({
          name: `ticket-${username}`, type: ChannelType.GuildText,
          permissionOverwrites: [
            { id: i.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
            { id: i.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] },
            { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ReadMessageHistory] }
          ]
        });
        // Save ownership immediately, before sending any channel message.
        setTicket(i.guildId, i.user.id, ch.id);
        const embed = new EmbedBuilder().setColor(0x2B2D31).setTitle("🎫 Ticket Created")
          .setDescription(`Hello <@${i.user.id}>! Please explain your issue. Staff will assist you soon.`);
        await ch.send({ content: `<@${i.user.id}>`, embeds: [embed], components: [ticketButtons()] });
        return i.editReply({ content: `✅ Ticket created: ${ch}` });
      } finally {
        pendingTicketOpens.delete(lockKey);
      }
    }

    if (i.isButton() && ["ticket_claim", "ticket_add", "ticket_close"].includes(i.customId)) {
      if (!isAdmin(i)) return i.reply({ content: "❌ Only administrators can manage tickets.", ephemeral: true });
      const entry = Object.entries(db.tickets).find(([, id]) => id === i.channelId);
      if (!entry) return i.reply({ content: "This is not an active ticket.", ephemeral: true });
      const ownerId = entry[0].split(":")[1];
      if (i.customId === "ticket_claim") {
        const claimKey = `${i.guildId}:${i.channelId}`;
        const alreadyClaimed = db.ticketClaims[claimKey];
        if (alreadyClaimed) {
          const claimant = await i.guild.members.fetch(alreadyClaimed).catch(() => null);
          return i.reply({ content: `This ticket is already claimed by ${claimant || "another staff member"}.`, ephemeral: true });
        }
        db.ticketClaims[claimKey] = i.user.id;
        save();
        const message = i.message;
        const claimedLabel = i.member?.displayName || i.user.username;
        await message.edit({ components: [ticketButtons(claimedLabel)] });
        return i.reply({ content: `✅ You claimed this ticket.`, ephemeral: true });
      }
      if (i.customId === "ticket_add") {
        const modal = new ModalBuilder().setCustomId(`ticket_add:${ownerId}`).setTitle("Add Member");
        const input = new TextInputBuilder().setCustomId("member_id").setLabel("Discord member ID")
          .setStyle(TextInputStyle.Short).setRequired(true);
        modal.addComponents(new ActionRowBuilder().addComponents(input));
        return i.showModal(modal);
      }
      await i.reply({ content: "🔒 Ticket closed by an administrator. Deleting channel shortly." });
      clearTicket(i.guildId, ownerId);
      delete db.ticketClaims[`${i.guildId}:${i.channelId}`];
      save();
      setTimeout(() => i.channel?.delete("Closed by administrator").catch(() => {}), 2500);
    }

    if (i.isModalSubmit() && i.customId.startsWith("ticket_add:")) {
      if (!isAdmin(i)) return i.reply({ content: "❌ Administrator permission required.", ephemeral: true });
      const id = i.fields.getTextInputValue("member_id").trim();
      const member = await i.guild.members.fetch(id).catch(() => null);
      if (!member) return i.reply({ content: "Member not found. Check the ID.", ephemeral: true });
      await i.channel.permissionOverwrites.edit(member.id, {
        ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true
      });
      return i.reply({ content: `✅ Added ${member} to this ticket.` });
    }
  } catch (err) {
    console.error(err);
    if (i.isRepliable() && !i.replied && !i.deferred)
      await i.reply({ content: "Something went wrong. Check bot permissions and logs.", ephemeral: true }).catch(() => {});
  }
});

client.on(Events.ChannelDelete, channel => {
  const entry = Object.entries(db.tickets).find(([, channelId]) => channelId === channel.id);
  if (entry) {
    const ownerId = entry[0].split(":")[1];
    const guildId = entry[0].split(":")[0];
    clearTicket(guildId, ownerId);
  }
  for (const key of Object.keys(db.ticketClaims)) {
    if (key.endsWith(`:${channel.id}`)) delete db.ticketClaims[key];
  }
  save();
});

client.login(process.env.TOKEN);
