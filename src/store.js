const fs = require("node:fs");
const path = require("node:path");
const dir = path.join(__dirname, "..", "data");
const file = path.join(dir, "store.json");
function load() {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); }
  catch { return { guilds: {}, users: {}, tickets: {}, ticketClaims: {}, ownerVerifyUsed: false }; }
}
const db = load();
if (typeof db.ownerVerifyUsed !== "boolean") db.ownerVerifyUsed = false;
if (!db.ticketClaims || typeof db.ticketClaims !== "object") db.ticketClaims = {};
function save() {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(db, null, 2));
}
function guild(id) { db.guilds[id] ||= {}; return db.guilds[id]; }
function user(guildId, userId) {
  const key = `${guildId}:${userId}`;
  db.users[key] ||= { xp: 0, level: 0, lastXpAt: 0 };
  return db.users[key];
}
function ticket(guildId, userId) { return db.tickets[`${guildId}:${userId}`] || null; }
function setTicket(guildId, userId, channelId) { db.tickets[`${guildId}:${userId}`] = channelId; save(); }
function clearTicket(guildId, userId) { delete db.tickets[`${guildId}:${userId}`]; save(); }
module.exports = { db, save, guild, user, ticket, setTicket, clearTicket };
