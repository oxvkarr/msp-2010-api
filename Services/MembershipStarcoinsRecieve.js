const { setError } = require("../Utils/ErrorManager.js");
exports.data = { SOAPAction: "MembershipStarcoinsRecieve", needTicket: true, levelModerator: 0 };
exports.run = async () => {
  // A client-provided amount is not proof of an earned reward.
  await setError("This reward is temporarily unavailable.");
  return { statuscode: 500 };
};
