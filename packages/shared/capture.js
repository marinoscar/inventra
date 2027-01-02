// The limits of one capture, read by the API and the web app.

/** Photos one capture takes. */
exports.MAX_PHOTOS = 40;
/** Photos of a `several` capture that are looked at together, in one job. */
exports.GROUP_SIZE = 5;
/** Things one group of photos may give. */
exports.MAX_GROUP_PROPOSALS = 40;
/** Things one capture may give, over all its groups. */
exports.MAX_PROPOSALS = 200;
/** Photos sent to the model in one request; the rest of one thing's photos are kept, not read. */
exports.MAX_MODEL_PHOTOS = 10;
