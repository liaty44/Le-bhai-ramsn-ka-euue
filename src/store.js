const fs = require("node:fs");
const path = require("node:path");
const dir = path.join(__dirname, "..", "data");
const file = path.join(dir, "store.json");
function load() {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); }
  catch { return { guilds: {}, users: {}, ownerVerifyUsed: false }; }
}
const db = load();
if (typeof db.ownerVerifyUsed !== "boolean") db.ownerVerifyUsed = false;
function save() {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(db, null, 2));
}
function guild(id) { db.guilds[id] ||= {}; return db.guilds[id]; }
function user(guildId, userId) {
  const key = `${guildId}:${userId}`;
  db.users[key] ||= { messageCount: 0, level: 0 };
  return db.users[key];
}
module.exports = { db, save, guild, user };
