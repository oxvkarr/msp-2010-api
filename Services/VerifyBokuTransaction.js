const { setError } = require("../Utils/ErrorManager.js");
exports.data = { SOAPAction: "VerifyBokuTransaction", needTicket: true, levelModerator: 0 };
exports.run = async () => {
  await setError("Payment verification is unavailable.");
  return { statuscode: 500 };
};
