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
				{ $set: rest, $setOnInsert: { BuyBy: Array.isArray(BuyBy) ? BuyBy : [] } },
				{ upsert: true }
			);
		}
		console.log(`[bootstrap] ${name}: ${docs.length} upserted`);
	}

	// ids
	const ids = readJson("ids");
	for (const item of ids) {
		await collectionIdModel.updateOne(
			{ _id: item._id },
			{ $set: { sequence_value: item.sequence_value } },
			{ upsert: true }
		);
	}
	if (ids.length) console.log(`[bootstrap] ids: ${ids.length}`);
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

	const anyMod = await userModel.findOne({ LevelModerator: { $gte: 1 } });
	if (!anyMod) {
		const oldest = await userModel.find({}).sort({ "Profile.Created": 1, ActorId: 1 }).limit(1);
		if (oldest.length) {
			await userModel.updateOne({ ActorId: oldest[0].ActorId }, { $set: { LevelModerator: 3 } });
			promoted.push(oldest[0].Name || String(oldest[0].ActorId));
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

exports.ensureMsp2010Data = async () => {
	if (connection.readyState !== 1) {
		console.log("[bootstrap] Mongo not ready, skipping");
		return;
	}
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
	try {
		await seedDefaultClothesForUsers();
	} catch (e) {
		console.error("[bootstrap] seedDefaultClothesForUsers failed", e);
	}
};