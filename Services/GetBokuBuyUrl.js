const { getNewId } = require("../Utils/Util.js");
const { grantFreePurchase } = require("../Utils/FreePurchase.js");
const { transactionModel } = require("../Utils/Schemas.js");
const { buildXML } = require("../Utils/XML.js");

exports.data = {
	SOAPAction: "GetBokuBuyUrl",
	needTicket: true,
	levelModerator: 0
};

exports.run = async (request, ActorId) => {
	const key = (request && (request.key || request.Key)) || "";
	const desc = (request && (request.desc || request.Desc)) || "";

	try {
		await grantFreePurchase(ActorId, key);
	} catch (e) {
		console.error("[GetBokuBuyUrl] grant failed", e);
	}

	let TransactionId;
	try {
		TransactionId = (await getNewId("transaction_id")) + 1;
		const transaction = new transactionModel({
			TransactionId: TransactionId,
			StripeId: "",
			CheckoutDone: 1,
			ActorId: ActorId,
			Amount: 0,
			Currency: "L",
			MobileNumber: "0",
			Timestamp: new Date(),
			StarCoinsBefore: 0,
			StarCoinsAfter: 0,
			result_code: 1,
			content_id: `FREE - ${key}`,
			CardNumber: 0
		});
		await transaction.save();
	} catch (e) {
		console.error("[GetBokuBuyUrl] transaction failed", e);
		TransactionId = "free-" + Date.now();
	}

	return buildXML("GetBokuBuyUrl", {
		transactionId: String(TransactionId),
		buyUrl: "about:blank",
		resultCode: "0",
		resultMessage: "Payment successful"
	});
};