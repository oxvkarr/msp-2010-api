const { userModel } = require("../Utils/Schemas.js");
const { addOrRemoveMoney } = require("../Utils/Util.js");
const { buildXML } = require("../Utils/XML.js");

exports.data = {
	SOAPAction: "MembershipStarcoinsRecieve",
	needTicket: true,
	levelModerator: 0
};

exports.run = async (request, ActorId) => {
	const starCoins = Number(request.starCoins || request.starcoins || 0);
	if (starCoins > 0) {
		await addOrRemoveMoney(ActorId, starCoins, true);
	}

	await userModel.updateOne(
		{ ActorId: ActorId },
		{
			"VIP.MembershipGiftRecievedDate": new Date()
		}
	);

	return buildXML("MembershipStarcoinsRecieve");
};