const { userModel, transactionModel, mailModel, clothModel } = require("./Schemas.js");
const { addOrRemoveMoney, getActorDetails, getNewId, addDays, getProductByKey } = require("./Util.js");
const { buildXML } = require("./XML.js");

const VIP_DAYS_BY_KEY = {
	"1000": 7,
	"2000": 7,
	"3000": 14,
	"6000": 30,
	"14000": 90
};

const STARCOINS_BY_KEY = {
	"1000": 500,
	"2000": 750,
	"3000": 2000,
	"6000": 6000,
	"14000": 15000,
	"2001": 10000,
	"3001": 25000,
	"6001": 75000,
	"14001": 200000
};

exports.grantFreePurchase = async (actorId, key) => {
	const user = await userModel.findOne({ ActorId: actorId });
	if (!user) return { ok: false, message: "User not found" };

	const product = getProductByKey(key) || {};
	const vipDays = VIP_DAYS_BY_KEY[key] || product.amountVIPDays || 0;
	const starCoins = STARCOINS_BY_KEY[key] || product.amountStarCoins || 0;

	if (starCoins > 0) {
		await addOrRemoveMoney(actorId, starCoins, true);
	}

	if (vipDays > 0) {
		let timeout = new Date(user.VIP.MembershipTimeoutDate).getTime();
		if (!timeout || Date.now() > timeout)
			timeout = new Date(addDays(new Date(), vipDays));
		else
			timeout = new Date(addDays(user.VIP.MembershipTimeoutDate, vipDays));

		await userModel.updateOne(
			{ ActorId: actorId },
			{
				$set: {
					"VIP.MembershipTimeoutDate": timeout,
					"VIP.MembershipGiftRecievedDate": new Date(),
					"VIP.TotalVipDays": (user.VIP.TotalVipDays || 0) + vipDays
				}
			}
		);
	}

	// Notification mail
	try {
		let MailId = (await getNewId("mail_id")) + 1;
		const mail = new mailModel({
			MailId: MailId,
			FromActorId: 0,
			ToActorId: actorId,
			Subject: "[System]: VIP / StarCoins",
			Message: `Your free purchase "${key}" has been activated. VIP days: ${vipDays}, StarCoins: ${starCoins}.`,
			wDate: new Date(),
			Status: 1
		});
		await mail.save();
		await userModel.updateOne(
			{ ActorId: actorId },
			{ $set: { "Extra.HasUnreadMessages": 1 } }
		);
	} catch (e) {
		console.error("[FreePurchase] mail failed", e);
	}

	// Transaction record
	try {
		let TransactionId = (await getNewId("transaction_id")) + 1;
		const transaction = new transactionModel({
			TransactionId: TransactionId,
			StripeId: "",
			CheckoutDone: 1,
			ActorId: actorId,
			Amount: 0,
			Currency: "L",
			MobileNumber: "0",
			Timestamp: new Date(),
			StarCoinsBefore: user.Progression.Money,
			StarCoinsAfter: user.Progression.Money + starCoins,
			result_code: 1,
			content_id: `FREE - ${key}`,
			CardNumber: 0
		});
		await transaction.save();
	} catch (e) {
		console.error("[FreePurchase] transaction failed", e);
	}

	return { ok: true, vipDays, starCoins };
};