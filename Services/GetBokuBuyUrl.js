const { grantFreePurchase } = require("../Utils/FreePurchase.js");
const { setError } = require("../Utils/ErrorManager.js");
const { buildXML } = require("../Utils/XML.js");
exports.data = { SOAPAction: "GetBokuBuyUrl", needTicket: true, levelModerator: 0 };
exports.run = async (request, actorId) => {
  const result = await grantFreePurchase(actorId, (request && (request.key || request.Key)) || "");
  if (!result.ok) {
    await setError(result.message);
    return { statuscode: 500 };
  }
  return buildXML("GetBokuBuyUrl", { transactionId: result.transactionId, buyUrl: "about:blank", resultCode: "0", resultMessage: result.message });
};
