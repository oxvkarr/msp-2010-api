const { idModel } = require("../Utils/Schemas.js");
const { buildXML } = require("../Utils/XML.js");

exports.data = {
	SOAPAction: "UpdateClothesNew",
	needTicket: true,
	levelModerator: 0
};

exports.run = async (request, ActorId) => {
	const raw = request.newWearingItems;
	const rels = typeof raw === "number" ? [] : raw && raw.ActorClothesRel2;
	if (!Array.isArray(rels) && (!rels || typeof rels !== "object"))
		return { statuscode: 400 };
	const items = Array.isArray(rels) ? rels : [rels];
	const ids = items.map(item => Number(item.ActorClothesRelId));
	if (ids.some(id => !Number.isSafeInteger(id) || id <= 0) || new Set(ids).size !== ids.length)
		return { statuscode: 400 };
	if (ids.length && await idModel.countDocuments({ ActorId, ClothesRellId: { $in: ids }, IsRecycled: 0 }) !== ids.length)
		return { statuscode: 400 };
	await idModel.updateMany({ ActorId, IsWearing: 1 }, { $set: { IsWearing: 0 } });
	if (ids.length) await idModel.updateMany({ ActorId, ClothesRellId: { $in: ids } }, { $set: { IsWearing: 1 } });

	return buildXML("UpdateClothesNew");
};
