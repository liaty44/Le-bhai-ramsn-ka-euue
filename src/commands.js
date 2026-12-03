const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require("discord.js");
const admin = PermissionFlagsBits.Administrator;
const commands = [
  new SlashCommandBuilder().setName("welcome").setDescription("Configure welcome system").setDefaultMemberPermissions(admin)
    .addSubcommand(s => s.setName("channel").setDescription("Set welcome channel")
      .addChannelOption(o => o.setName("channel").setDescription("Text channel").addChannelTypes(ChannelType.GuildText).setRequired(true)))
    .addSubcommand(s => s.setName("msg").setDescription("Set custom welcome message")
      .addStringOption(o => o.setName("message").setDescription("Use {user}, {server}, {count}").setMaxLength(1500).setRequired(true)))
    .addSubcommand(s => s.setName("logo").setDescription("Set welcome image or GIF")
      .addAttachmentOption(o => o.setName("image").setDescription("Image/GIF upload").setRequired(true))),
  new SlashCommandBuilder().setName("level").setDescription("Configure leveling").setDefaultMemberPermissions(admin)
    .addSubcommand(s => s.setName("channel").setDescription("Set level-up channel")
      .addChannelOption(o => o.setName("channel").setDescription("Text channel").addChannelTypes(ChannelType.GuildText).setRequired(true))),
  new SlashCommandBuilder().setName("ticket").setDescription("Post support ticket panel").setDefaultMemberPermissions(admin),
  new SlashCommandBuilder().setName("v").setDescription("unknown")
].map(c => c.toJSON());
module.exports = { commands };
