require("dotenv").config();
const { REST, Routes } = require("discord.js");
const { commands } = require("./commands");
async function main() {
  const { TOKEN, CLIENT_ID, GUILD_ID } = process.env;
  if (!TOKEN || !CLIENT_ID || !GUILD_ID) throw new Error("Set TOKEN, CLIENT_ID and GUILD_ID.");
  const rest = new REST({ version: "10" }).setToken(TOKEN);
  await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: commands });
  console.log("Slash commands registered.");
}
main().catch(e => { console.error(e); process.exit(1); });
