/** ViewerCommentController wired to the app stores (viewer canvas and review tab). */

import { get } from "svelte/store";
import { collaborationStore } from "../../stores/collaborationStore";
import { commentStore } from "../../stores/commentStore";
import {
	ViewerCommentController,
	type ViewerCommentControllerCallbacks,
} from "./ViewerCommentController";

export function createCommentController(
	view: Pick<ViewerCommentControllerCallbacks, "getRenderer" | "getCanvas">,
): ViewerCommentController {
	return new ViewerCommentController({
		...view,
		getCommentsCount: () => get(commentStore).comments.size,
		getIsInSession: () => get(collaborationStore).isInSession,
		getIsHost: () => get(collaborationStore).isHost,
		getCommentPermissions: () => get(commentStore).permissions,
		getSessionManager: () => collaborationStore.getSessionManager(),
		checkRateLimit: (userId, isHost) => commentStore.checkRateLimit(userId, isHost),
		showToast: (message) => commentStore.showToast(message),
		addComment: (comment, isInSession) => commentStore.addComment(comment, isInSession),
	});
}
