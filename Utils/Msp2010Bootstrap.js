const fs = require("fs");
const path = require("path");
const { connection } = require("mongoose");
const {
	userModel,
	idModel,
	clothModel,
	eyeModel,
	noseModel,
	mouthModel,
	collectionIdModel
} = require("./Schemas.js");
const { getNewId } = require("./Util.js");

const seedDir = path.join(__dirname, "..", "seed", "msp2010");
const readJson = name => {
	try {
		return JSON.parse(fs.readFileSync(path.join(seedDir, `${name}.json`), "utf8"));
	} catch (e) {
		console.error("[bootstrap] cannot read seed", name, e.message);
		return [];
	}
};

const stripSwf = v => String(v || "").replace(/\.swf$/i, "");

const upsertSeeds = async () => {
	if (connection.readyState !== 1) return;
	const collections = [
		[clothModel, "clothes"],
		[eyeModel, "eyes"],
		[noseModel, "noses"],
		[mouthModel, "mouths"]
	];
	for (const [model, name] of collections) {
		const docs = readJson(name);
		for (const doc of docs) {
			if (name === "clothes" && doc.Filename) doc.Filename = stripSwf(doc.Filename);
			const { BuyBy, ...rest } = doc;
			await model.updateOne(
				{ [Object.keys(doc).includes("ClothesId") ? "ClothesId" : Object.keys(doc).includes("EyeId") ? "EyeId" : Object.keys(doc).includes("NoseId") ? "NoseId" : "MouthId"]: doc.ClothesId || doc.EyeId || doc.NoseId || doc.MouthId },
				{ $setOnInsert: { ...rest, ...(name === "clothes" ? { BuyBy: Array.isArray(BuyBy) ? BuyBy : [] } : {}) } },
				{ upsert: true }
			);
		}
		console.log(`[bootstrap] ${name}: ${docs.length} upserted`);
	}

};

const promoteModerators = async () => {
	if (connection.readyState !== 1) return;
	const names = (process.env.MODERATOR_NAMES || "")
		.split(",")
		.map(s => s.trim())
		.filter(Boolean);

	let promoted = [];
	if (names.length) {
		for (const n of names) {
			const res = await userModel.updateMany(
				{ Name: { $regex: new RegExp(`^${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") } },
				{ $set: { LevelModerator: 3 } }
			);
			if (res.modifiedCount) promoted.push(n);
		}
	}

	if (promoted.length) console.log("[bootstrap] promoted moderators:", promoted.join(", "));
};

const seedDefaultClothesForUsers = async () => {
	if (connection.readyState !== 1) return;
	const clothes = await clothModel.find({ RegNewUser: 1, IsHidden: 0 });
	const users = await userModel.find({});
	let created = 0;
	for (const user of users) {
		const wearing = await idModel.countDocuments({
			ActorId: user.ActorId,
			IsWearing: { $in: [1, true] },
			IsRecycled: 0
		});
		if (wearing > 0) continue;

		const skinId = user.Clinic && user.Clinic.SkinSWF === "femaleskin" ? 1 : 2;
		const categories = [1, 2, 3, 10];
		for (const cat of categories) {
			const cloth = clothes.find(c => c.ClothesCategoryId === cat && (c.SkinId === 0 || c.SkinId === skinId));
			if (!cloth) continue;
			try {
				let rellId = (await getNewId("rell_clothes_id")) + 1;
				const rell = new idModel({
					ActorId: user.ActorId,
					ClothesRellId: rellId,
					ClothId: cloth.ClothesId,
					Colors: cloth.ColorScheme || "",
					x: 0,
					y: 0,
					IsWearing: 1,
					IsRecycled: 0
				});
				await rell.save();
				created++;
			} catch (e) {
				console.error("[bootstrap] seed clothes failed", e.message);
			}
		}
	}
	if (created) console.log("[bootstrap] seeded default clothes relations:", created);
};

// Earlier startup code could reset counters. Raise them to existing IDs, never lower them.
const repairIdCounters = async () => {
  for (const [model, field, sequence] of [
    [userModel, "ActorId", "actor_id"],
    [idModel, "ClothesRellId", "rell_clothes_id"]
  ]) {
    const highest = await model.findOne({ [field]: { $type: "number" } }).sort({ [field]: -1 }).select(field).lean();
    const value = highest ? Number(highest[field]) : 0;
    if (!Number.isSafeInteger(value) || value < 0) throw new Error("Invalid existing ID");
    await collectionIdModel.updateOne({ _id: sequence }, { $max: { sequence_value: value } }, { upsert: true });
  }
};

exports.ensureMsp2010Data = async () => {
	if (connection.readyState !== 1) {
		console.log("[bootstrap] Mongo not ready, skipping");
		return;
	}
	await repairIdCounters();
	try {
		await upsertSeeds();
	} catch (e) {
		console.error("[bootstrap] upsertSeeds failed", e);
	}
	try {
		await promoteModerators();
	} catch (e) {
		console.error("[bootstrap] promoteModerators failed", e);
	}
};