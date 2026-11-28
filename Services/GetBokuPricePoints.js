const { productKeys } = require("../Utils/FreePurchase.js");
const { buildXML } = require("../Utils/XML.js");
exports.data = { SOAPAction: "GetBokuPricePoints", needTicket: false, levelModerator: 0 };
exports.run = async () => buildXML("GetBokuPricePoints", {
  country: "PL", currency: "PLN", currencySymbol: "zł", currencySymbolOrientation: "R",
  keyPriceArray: { KeyPrice: productKeys.map(key => ({ key, price: 0 })) }
});
