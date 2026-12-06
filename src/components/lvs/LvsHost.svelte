<script lang="ts">
/**
 * Mount point in App: installs the LVS integration (session, side-panel tab, file handler,
 * drag-drop) and shows the docked LVS pane left of the viewer while the LVS view is open.
 */
import { onMount } from "svelte";
import LvsDock from "./LvsDock.svelte";
import { installLvsIntegration, lvsSession } from "./lvsIntegration";

interface Props {
	/** False hides the pane (fullscreen, code editor, embed without side panel); the session stays. */
	visible?: boolean;
}

const { visible = true }: Props = $props();

const session = lvsSession();
onMount(() => installLvsIntegration());
</script>

{#if visible && $session.viewOpen && $session.index}
	<LvsDock index={$session.index} issues={$session.issues} onExit={() => session.closeView()} />
{/if}
