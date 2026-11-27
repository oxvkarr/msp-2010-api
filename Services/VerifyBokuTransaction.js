const { buildXML } = require("../Utils/XML.js");

exports.data = {
	SOAPAction: "VerifyBokuTransaction",
	needTicket: true,
	levelModerator: 0
};

exports.run = async (request, ActorId) => {
	const transactionId = (request && (request.transactionId || request.TransactionId)) || "";

	return buildXML("VerifyBokuTransaction", {
		transactionId: String(transactionId),
		resultCode: "0",
		resultMessage: "Payment successful"
	});
};