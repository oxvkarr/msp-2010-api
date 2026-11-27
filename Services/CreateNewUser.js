const { pbkdf2Sync } = require("crypto");
const { uploadDefaultImg } = require("../Utils/BlobManager.js");
const {
	userModel,
	idModel,
	clothModel,
	eyeModel,
	noseModel,
	ticketModel,
	mouthModel
} = require("../Utils/Schemas.js");
const { getIPData } = require("../Utils/IPUtils.js");
const { buildLevel, formatDate, getNewId } = require("../Utils/Util.js");
const { buildXML } = require("../Utils/XML.js");
const { setValue } = require("../Utils/Globals.js");
const { setError } = require("../Utils/ErrorManager.js");
const { run } = require("./LogChat.js");
const { generateTicket } = require("../Utils/Ticket.js");
const { connection } = require("mongoose");

exports.data = {
	SOAPAction: "CreateNewUser",
	needTicket: false,
	levelModerator: 0
};

exports.run = async (request, _, IP) => {
	if (connection.readyState !== 1) return { statuscode: 503 };
	if (!request.actor || typeof request.actor.Name !== "string" ||
		!request.actor.Name.trim() || !(request.actor.Password || request.password))
		return { statuscode: 400 };
	if (!process.env.CUSTOMCONNSTR_SaltDB) return { statuscode: 503 };

	for (let i in request.actor) {
		if (isNaN(request.actor[i] && typeof request.actor[i] !== "string"))
			request.actor[i] = "";
	}

	const name = request.actor.Name.toString().trim();
	const password = request.actor.Password || request.password || "";
	const isMongoReady = connection.readyState === 1;

	const query = isMongoReady
		? await userModel
				.findOne({ Name: name })
				.collation({ locale: "en", strength: 2 })
		: null;

	// ExtrasId : 3, 4, 274, 275, 279, 416, 417, 425

	if (new RegExp("\\bDeleted User\\b").test(name) || query)
		return buildXML("CreateNewUser", {
			ActorId: -2,
			Name: "",
			Level: buildLevel(0),
			SkinSWF: request.actor.SkinSWF,
			SkinColor: request.actor.SkinColor,
			NoseId: request.actor.NoseId,
			EyeId: request.actor.EyeId,
			MouthId: request.actor.MouthId,
			Money: 0,
			EyeColors: request.actor.EyeColors,
			MouthColors: request.actor.MouthColors,
			Fame: 0,
			Fortune: 0,
			FriendCount: 0,
			Password: request.actor.Password,
			ProfileText: "",
			Created: formatDate(new Date()),
			LastLogin: formatDate(new Date()),
			Email: "",
			Moderator: 0,
			ProfileDisplays: 0,
			FavoriteMovie: "",
			FavoriteActor: "",
			FavoriteActress: "",
			FavoriteSinger: "",
			FavoriteSong: "",
			IsExtra: 0,
			HasUnreadMessages: 0,
			Wallpaper: "wall0302.jpg",
			Floor: "n02-1.jpg",
			InvitedByActorId: -1,
			PollTaken: 0,
			ValueOfGiftsReceived: 0,
			ValueOfGiftsGiven: 0,
			NumberOfGiftsGiven: 0,
			NumberOfGiftsReceived: 0,
			NumberOfAutographsReceived: 0,
			NumberOfAutographsGiven: 0,
			TimeOfLastAutographGiven: formatDate(new Date(0)),
			FacebookId: "",
			BoyfriendId: 0,
			BoyfriendStatus: 0,
			MembershipPurchasedDate: formatDate(new Date(0)),
			MembershipTimeoutDate: formatDate(new Date(0)),
			MembershipGiftRecievedDate: formatDate(new Date(0)),
			BehaviourStatus: 0,
			LockedUntil: formatDate(new Date(0)),
			LockedText: "",
			BadWordCount: 0,
			PurchaseTimeoutDate: formatDate(new Date(0)),
			EmailValidated: 0,
			RetentionStatus: 0,
			GiftStatus: 0,
			MarketingNextStepLogins: 1,
			MarketingStep: 1,
			TotalVipDays: 0,
			RecyclePoints: 0,
			EmailSettings: 0,
			RoomLikes: 0,
			TimeOfLastAutographGivenStr: formatDate(new Date(0)),
			BoyFriend: {},
			RoomActorLikes: []
		});

	let ActorId = (await getNewId("actor_id")) + 100;

	let hash = pbkdf2Sync(
		`MSPRETRO,${password}`,
		process.env.CUSTOMCONNSTR_SaltDB,
		1000,
		64,
		"sha512"
	).toString("hex");

	let SkinId;
	if (request.actor.SkinSWF === "femaleskin") SkinId = 1;
	else SkinId = 2;

	if (isMongoReady) {
		const collected = collectCreateUserClothes(request.clothes);
		if (collected.length) {
			for (const clothe of collected) {
				await makeClothesRellId(clothe, ActorId);
			}
		} else {
			// Seed default starter clothes for the new user.
			const defaults = await clothModel.find({
				RegNewUser: 1,
				IsHidden: 0,
				SkinId: { $in: [0, SkinId] }
			});
			const byCategory = {};
			for (const c of defaults) {
				if (!byCategory[c.ClothesCategoryId]) byCategory[c.ClothesCategoryId] = c;
			}
			for (const cat of [1, 2, 3, 10]) {
				const c = byCategory[cat];
				if (!c) continue;
				await makeClothesRellId({ ClothesId: c.ClothesId, Color: c.ColorScheme || "" }, ActorId);
			}
		}
	}

	if (isMongoReady && !(await noseModel.findOne({
			NoseId: request.actor.NoseId,
			IsHidden: 0,
			SkinId: { $in: [0, SkinId] }
		}))
	)
		console.warn(`[CreateNewUser] Nose ${request.actor.NoseId} not found, continuing`);
	if (isMongoReady && !(await eyeModel.findOne({
			EyeId: request.actor.EyeId,
			IsHidden: 0,
			SkinId: { $in: [0, SkinId] }
		}))
	)
		console.warn(`[CreateNewUser] Eye ${request.actor.EyeId} not found, continuing`);
	if (isMongoReady && !(await mouthModel.findOne({
			MouthId: request.actor.MouthId,
			IsHidden: 0,
			SkinId: { $in: [0, SkinId] }
		}))
	)
		console.warn(`[CreateNewUser] Mouth ${request.actor.MouthId} not found, continuing`);

	const user = new userModel({
		ActorId: ActorId,
		LevelModerator: 0,
		Name: name,
		LastName: "",
		Password: hash,
		BlockedIpAsInt: 0,
		Email: {
			Email: "",
			FirstEmail: "",
			Token: "",
			EmailValidated: 0,
			MoneyReceived: 0,
			EmailSettings: 0
		},
		Clinic: {
			SkinSWF: request.actor.SkinSWF,
			SkinColor: request.actor.SkinColor,
			NoseId: request.actor.NoseId,
			EyeId: request.actor.EyeId,
			MouthId: request.actor.MouthId,
			EyeColors: request.actor.EyeColors,
			MouthColors: request.actor.MouthColors
		},
		Progression: {
			Money: 25000,
			Fame: 0,
			Fortune: 0
		},
		Favorites: {
			FavoriteMovie: "",
			FavoriteActor: "",
			FavoriteActress: "",
			FavoriteSinger: "",
			FavoriteSong: ""
		},
		Profile: {
			ProfileText: "",
			ProfileDisplays: [],
			Created: new Date(),
			LastLogin: new Date()
		},
		Room: {
			RoomActorLikes: [],
			Wallpaper: "wall0302.jpg",
			Floor: "n02-1.jpg"
		},
		Autographs: {
			NumberOfAutographsReceived: 0,
			NumberOfAutographsGiven: 0,
			TimeOfLastAutographGiven: new Date(0)
		},
		Gifts: {
			ValueOfGiftsReceived: 0,
			ValueOfGiftsGiven: 0
		},
		VIP: {
			MembershipPurchasedDate: new Date(0),
			MembershipTimeoutDate: new Date(0),
			MembershipGiftRecievedDate: new Date(0),
			PurchaseTimeoutDate: new Date(0),
			TotalVipDays: 0
		},
		Extra: {
			IsExtra: 0,
			GiftStatus: 2,
			BadWordCount: 0,
			HasUnreadMessages: 0,
			AwardMoney: 0,
			InvitedByActorId: request.actor.InvitedByActorId,
			RetentionStatus: 0,
			MarketingNextStepLogins: 1,
			MarketingStep: 1,
			RecyclePoints: 0,
			FacebookId: ""
		},
		Mood: {
			FigureAnimation: "stand",
			FaceAnimation: "neutral",
			MouthAnimation: "none",
			TextLine: ""
		},
		DiscordId: ""
	});
	if (isMongoReady) await user.save();

	let pathImg = "../DefaultAssets/boy_head.jpg";
	if (SkinId == 1) pathImg = "../DefaultAssets/girl_head.jpg";

	const shardDir = Math.floor(ActorId / 10000);

	await uploadDefaultImg(
		pathImg,
		`/entity-snapshots/moviestar/${shardDir}/${ActorId}.jpg`
	);
	await uploadDefaultImg(
		"../DefaultAssets/room.jpg",
		`/entity-snapshots/room/${shardDir}/${ActorId}.jpg`
	);

	let dateLogin = new Date();
	let dateTicket = new Date(dateLogin);
	dateTicket.setHours(dateTicket.getHours() + 72);
	dateTicket = dateTicket.getTime();

	const ticket = generateTicket(ActorId, password, IP);
	setValue(`${ActorId}-LEVEL`, 0);
	setValue(`${ActorId}-PASSWORD`, password);

	let IPId = 0;
	if (isMongoReady) {
		try {
			({ IPId } = await getIPData(IP));
		} catch (error) {
			console.error(`[CreateNewUser] IP lookup failed for ${IP}`);
			console.error(error);
		}
	}

	if (isMongoReady) {
		const saveTicket = new ticketModel({
			ActorId: ActorId,
			// Ticket: ticket,
			Date: dateTicket,
			Disable: false,
			IPId: IPId
		});
		await saveTicket.save();
	}

	try {
		await run(
			{
				roomId: -1,
				actorId: user.ActorId,
				message:
					"User login at: " +
					formatDate(new Date(), false) +
					", status: " +
					(user.BlockedIpAsInt == 0 ? "Success" : "Blocked")
			},
			user.ActorId,
			IP
		);
	} catch (error) {
		console.error("[CreateNewUser] LogChat failed");
		console.error(error);
	}

	return buildXML(
		"CreateNewUser",
		{
			ActorId: ActorId,
			Name: name,
			Level: buildLevel(0),
			SkinSWF: request.actor.SkinSWF,
			SkinColor: request.actor.SkinColor,
			NoseId: request.actor.NoseId,
			EyeId: request.actor.EyeId,
			MouthId: request.actor.MouthId,
			Money: 0,
			EyeColors: request.actor.EyeColors,
			MouthColors: request.actor.MouthColors,
			Fame: 0,
			Fortune: 0,
			FriendCount: 0,
			Password: request.actor.Password,
			ProfileText: "",
			Created: formatDate(new Date()),
			LastLogin: formatDate(new Date()),
			Email: "",
			Moderator: 0,
			ProfileDisplays: 0,
			FavoriteMovie: "",
			FavoriteActor: "",
			FavoriteActress: "",
			FavoriteSinger: "",
			FavoriteSong: "",
			IsExtra: 0,
			HasUnreadMessages: 0,
			Wallpaper: "wall0302.jpg",
			Floor: "n02-1.jpg",
			InvitedByActorId: -1,
			PollTaken: 0,
			ValueOfGiftsReceived: 0,
			ValueOfGiftsGiven: 0,
			NumberOfGiftsGiven: 0,
			NumberOfGiftsReceived: 0,
			NumberOfAutographsReceived: 0,
			NumberOfAutographsGiven: 0,
			TimeOfLastAutographGiven: formatDate(new Date(0)),
			FacebookId: "",
			BoyfriendId: 0,
			BoyfriendStatus: 0,
			MembershipPurchasedDate: formatDate(new Date(0)),
			MembershipTimeoutDate: formatDate(new Date(0)),
			MembershipGiftRecievedDate: formatDate(new Date(0)),
			BehaviourStatus: 0,
			LockedUntil: formatDate(new Date(0)),
			LockedText: "",
			BadWordCount: 0,
			PurchaseTimeoutDate: formatDate(new Date(0)),
			EmailValidated: 0,
			RetentionStatus: 0,
			GiftStatus: 0,
			MarketingNextStepLogins: 1,
			MarketingStep: 1,
			TotalVipDays: 0,
			RecyclePoints: 0,
			EmailSettings: 0,
			RoomLikes: 0,
			TimeOfLastAutographGivenStr: formatDate(new Date(0)),
			BoyFriend: {},
			RoomActorLikes: []
		},
		ticket
	);
};

async function makeClothesRellId(clothe, ActorId) {
	if (!clothe || typeof clothe !== "object") return;
	const clothesId = Number(
		clothe.ClothesId ||
		clothe._ClothesId ||
		(clothe.Cloth && (clothe.Cloth.ClothesId || clothe.Cloth._ClothesId))
	);
	if (!clothesId) return;
	if (
		!(await clothModel.findOne({
			ClothesId: clothesId,
			RegNewUser: 1
		}))
	)
		return;

	let rellId = (await getNewId("rell_clothes_id")) + 1;

	const rell = new idModel({
		ActorId: ActorId,
		ClothesRellId: rellId,
		ClothId: clothesId,
		Colors: clothe.Color || clothe._Color || clothe.ColorScheme || "",
		x: 0,
		y: 0,
		IsWearing: 1,
		IsRecycled: 0
	});
	await rell.save();
}

function collectCreateUserClothes(clothes) {
	if (!clothes || typeof clothes === "number") return [];
	if (Array.isArray(clothes)) return clothes;
	const candidates = [
		clothes.ActorClothesRel2,
		clothes.ActorClothesRel,
		clothes._ActorClothesRel2,
		clothes._ActorClothesRel
	].filter(Boolean);
	const result = [];
	for (const candidate of candidates) {
		if (Array.isArray(candidate)) result.push(...candidate);
		else if (typeof candidate === "object") result.push(candidate);
	}
	return result;
}
