const { uploadDefaultImg } = require("../Utils/BlobManager.js");
const { movieModel, userModel } = require("../Utils/Schemas.js");
const { createTodo, getNewId } = require("../Utils/Util.js");
const { buildXML } = require("../Utils/XML.js");

exports.data = {
	SOAPAction: "SaveMovie",
	needTicket: true,
	levelModerator: 0
};

exports.run = async (request, ActorId) => {
	const movie = request?.movie;
	if (!movie || movie.MovieId == null || movie.MovieId === "" || !Number.isSafeInteger(Number(movie.MovieId)) || Number(movie.MovieId) < 0)
		return { statuscode: 400 };
	const suppliedActors = movie.MovieActorRels?.MovieActorRel;
	const actors = suppliedActors == null || suppliedActors === ""
		? []
		: Array.isArray(suppliedActors) ? suppliedActors : [suppliedActors];
	if (!(await isMovieActorSecure(actors))) return { statuscode: 400 };

	if (movie.MovieId != 0) {
		const result = await movieModel.updateOne(
			{ MovieId: movie.MovieId, ActorId, State: 0 },
			{
				Name: movie.Name,
				MovieData: movie.MovieData,
				ActorClothesData: movie.ActorClothesData,
				MovieActorRels: actors,
				Scenes: movie.Scenes
			}
		);

		if (!(result.matchedCount ?? result.n)) return { statuscode: 404 };
		return buildXML("SaveMovie", movie.MovieId);
	} else {
		const MovieId = (await getNewId("movie_id")) + 1;
		const shardDir = Math.floor(MovieId / 10000);

		await uploadDefaultImg(
			"../DefaultAssets/movie.jpg",
			`/movie-snapshots/${shardDir}/${MovieId}.jpg`
		);

		const draft = new movieModel({
			MovieId: MovieId,
			Name: movie.Name,
			ActorId: ActorId,
			Guid: movie.Guid,
			State: 0,
			WatchedTotalCount: 0,
			WatchedActorCount: 0,
			RatedCount: 0,
			RatedTotalScore: 0,
			CreatedDate: new Date(),
			PublishedDate: new Date(0),
			AverageRating: 0,
			StarCoinsEarned: 0,
			MovieData: movie.MovieData,
			Complexity: movie.Complexity, // Complexity should be used to calculate the fame
			CompetitionDate: new Date(0),
			CompetitionId: 0,
			CompetitionVotes: [],
			ActorClothesData: movie.ActorClothesData,
			MovieActorRels: actors,
			Scenes: movie.Scenes,
			ActorWatched: []
		});
		await draft.save();

		await createTodo(ActorId, 0, false, MovieId, ActorId, 0, 0, 0);

		return buildXML("SaveMovie", MovieId);
	}
};

async function isMovieActorSecure(MovieActorRels) {
	// we should check if the actor is VIP or not, since the actor limit ins't the same (non VIP: 6, VIP: 8)
	if (MovieActorRels.length > 8) return false;

	const ids = MovieActorRels.map(actor => Number(actor?.ActorId));
	if (ids.some(id => !Number.isSafeInteger(id) || id < 1) || new Set(ids).size !== ids.length)
		return false;
	if (!ids.length) return true;
	return (await userModel.countDocuments({ ActorId: { $in: ids } })) === ids.length;
}
