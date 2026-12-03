const { SlashCommandBuilder } = require("discord.js");

// Keep /v as a slash command. All management commands use the "." prefix.
const commands = [
  new SlashCommandBuilder().setName("v").setDescription("Owner-only one-time verification")
].map(c => c.toJSON());

module.exports = { commands };
