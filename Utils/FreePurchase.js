const { userModel, mailModel } = require("./Schemas.js");
const { getNewId } = require("./Util.js");
const VIP_DAYS = Object.freeze({ "1000": 7, "2000": 7, "3000": 14, "6000": 30, "14000": 90 });

exports.grantFreePurchase = async (actorId, rawKey) => {
  const key = String(rawKey);
  if (!Object.prototype.hasOwnProperty.call(VIP_DAYS, key)) return { ok: false, message: "Unknown VIP product" };
  const vipDays = VIP_DAYS[key];
  const until = new Date(Date.now() + vipDays * 86400000);
  // The database performs the permission check and date update atomically.
  const updated = await userModel.findOneAndUpdate(
    { ActorId: actorId, LevelModerator: { $gte: 1 } },
    { $max: { "VIP.MembershipTimeoutDate": until } },
    { new: true }
  );
  if (!updated) return { ok: false, message: "Moderator access required" };
  try {
    const mailId = (await getNewId("mail_id")) + 1;
    await new mailModel({ MailId: mailId, FromActorId: 0, ToActorId: actorId,
      Subject: "[System]: VIP", Message: "Your moderator VIP has been activated.",
      wDate: new Date(), Status: 1 }).save();
    await userModel.updateOne({ ActorId: actorId }, { $set: { "Extra.HasUnreadMessages": 1 } });
  } catch (e) { console.error("[FreePurchase] notification failed", e.message); }
  return { ok: true, vipDays };
};
