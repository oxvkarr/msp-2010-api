const { hasReceipt } = require("../Utils/FreePurchase.js");
const { buildXML } = require("../Utils/XML.js");
exports.data = { SOAPAction: "VerifyBokuTransaction", needTicket: true, levelModerator: 0 };
exports.run = async (request, actorId) => {
  const transactionId = String(request.transactionId || "");
  const found = await hasReceipt(actorId, transactionId);
  return buildXML("VerifyBokuTransaction", { transactionId, resultCode: found ? "0" : "1",
    resultMessage: found ? "Free package credited" : "Unknown transaction" });
};
