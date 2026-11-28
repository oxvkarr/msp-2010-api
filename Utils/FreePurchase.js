const { randomBytes } = require("crypto");
const { userModel, mailModel } = require("./Schemas.js");
const { getNewId } = require("./Util.js");

const packages = new Map([
  ["1000", [7, 500]], ["2000", [7, 750]], ["3000", [14, 2000]],
  ["6000", [30, 6000]], ["14000", [90, 15000]], ["2001", [0, 1000]],
  ["3001", [0, 2500]], ["6001", [0, 7500]], ["14001", [0, 20000]]
]);
exports.productKeys = [...packages.keys()];
exports.grantFreePurchase = async (actorId, key) => {
  const product = packages.get(String(key));
  if (!product) return { ok: false, message: "Unknown shop package" };
  const [days, coins] = product;
  const transactionId = randomBytes(16).toString("hex");
  const update = {
    $inc: { "Progression.Money": coins },
    $push: { FreeShopReceipts: { $each: [transactionId], $slice: -100 } }
  };
  if (days) update.$max = { "VIP.MembershipTimeoutDate": new Date(Date.now() + days * 86400000) };
  const result = await userModel.collection.updateOne({ ActorId: Number(actorId) }, update);
  if (!(result.matchedCount || (result.result && result.result.n))) return { ok: false, message: "Account unavailable" };
  const message = (days ? "VIP: " + days + " days. " : "") + "+" + coins + " StarCoins";
  try {
    const mailId = (await getNewId("mail_id")) + 1;
    await new mailModel({ MailId: mailId, FromActorId: 0, ToActorId: actorId,
      Subject: "Free shop", Message: message, wDate: new Date(), Status: 1 }).save();
    await userModel.updateOne({ ActorId: actorId }, { $set: { "Extra.HasUnreadMessages": 1 } });
  } catch (error) { console.error("[FreePurchase] notification failed", error.message); }
  return { ok: true, transactionId, message };
};
exports.hasReceipt = async (actorId, id) => typeof id === "string" && /^[a-f0-9]{32}$/.test(id) &&
  Boolean(await userModel.collection.findOne({ ActorId: Number(actorId), FreeShopReceipts: id }, { projection: { _id: 1 } }));
