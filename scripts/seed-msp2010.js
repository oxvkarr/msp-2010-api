require("dotenv").config();

const path = require("path");
const fs = require("fs");
const { connect, disconnect } = require("mongoose");
const {
	clothModel,
	eyeModel,
	noseModel,
	mouthModel,
	collectionIdModel
} = require("../Utils/Schemas.js");

const seedDir = path.join(__dirname, "..", "seed", "msp2010");

const readJson = name => {
	const file = path.join(seedDir, `${name}.json`);
	return JSON.parse(fs.readFileSync(file, "utf8"));
};

const run = async () => {
	const uri = process.env.CUSTOMCONNSTR_URIMongoDB;
	if (!uri) {
		console.error("Missing CUSTOMCONNSTR_URIMongoDB.");
		process.exit(1);
	}

	await connect(uri);

	const collections = [
		[clothModel, "clothes", "ClothesId"],
		[eyeModel, "eyes", "EyeId"],
		[noseModel, "noses", "NoseId"],
		[mouthModel, "mouths", "MouthId"]
	];

	for (const [model, name, key] of collections) {
		const docs = readJson(name);
		if (docs.length) await model.bulkWrite(docs.map(doc => ({ updateOne: {
			filter: { [key]: doc[key] }, update: { $setOnInsert: doc }, upsert: true
		} })));
		console.log(`[seed:msp2010] ${name}: ${docs.length}`);
	}

	const ids = readJson("ids");
	for (const item of ids) {
		await collectionIdModel.updateOne(
			{ _id: item._id },
			{ $setOnInsert: { sequence_value: item.sequence_value } },
			{ upsert: true }
		);
	}
	console.log(`[seed:msp2010] ids: ${ids.length}`);

	await disconnect();
};

run().catch(async err => {
	console.error(err.stack || err.message);
	await disconnect().catch(() => {});
	process.exitCode = 1;
});
