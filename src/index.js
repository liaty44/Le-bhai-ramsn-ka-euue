require("dotenv").config();
const express = require("express");
const {
  Client, GatewayIntentBits, Partials, Events, EmbedBuilder, ActionRowBuilder,
  ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits, ModalBuilder,
  TextInputBuilder, TextInputStyle
} = require("discord.js");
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
function ticketButtons() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("ticket_add").setLabel("Add Member").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("ticket_close").setLabel("Close Ticket").setStyle(ButtonStyle.Danger)
  );
}
client.once(Events.ClientReady, c => console.log(`Ready as ${c.user.tag}`));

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

client.on(Events.InteractionCreate, async i => {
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
      const old = ticket(i.guildId, i.user.id);
      if (old) {
        const existing = await i.guild.channels.fetch(old).catch(() => null);
        if (existing) return i.reply({ content: `You already have an open ticket: ${existing}`, ephemeral: true });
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
      setTicket(i.guildId, i.user.id, ch.id);
      const embed = new EmbedBuilder().setColor(0x2B2D31).setTitle("🎫 Ticket Created")
        .setDescription(`Hello <@${i.user.id}>! Please explain your issue. Staff will assist you soon.`);
      await ch.send({ content: `<@${i.user.id}>`, embeds: [embed], components: [ticketButtons()] });
      return i.reply({ content: `✅ Ticket created: ${ch}`, ephemeral: true });
    }

    if (i.isButton() && ["ticket_add", "ticket_close"].includes(i.customId)) {
      if (!isAdmin(i)) return i.reply({ content: "❌ Only administrators can manage tickets.", ephemeral: true });
      const entry = Object.entries(db.tickets).find(([, id]) => id === i.channelId);
      if (!entry) return i.reply({ content: "This is not an active ticket.", ephemeral: true });
      const ownerId = entry[0].split(":")[1];
      if (i.customId === "ticket_add") {
        const modal = new ModalBuilder().setCustomId(`ticket_add:${ownerId}`).setTitle("Add Member");
        const input = new TextInputBuilder().setCustomId("member_id").setLabel("Discord member ID")
          .setStyle(TextInputStyle.Short).setRequired(true);
        modal.addComponents(new ActionRowBuilder().addComponents(input));
        return i.showModal(modal);
      }
      await i.reply({ content: "🔒 Ticket closed by an administrator. Deleting channel shortly." });
      clearTicket(i.guildId, ownerId);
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

client.login(process.env.TOKEN);
