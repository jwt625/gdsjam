<script lang="ts">
/**
 * Mount point in App: installs the LVS integration (session, side-panel tab, file handler,
 * drag-drop, layout source in the URL, linked-view restore). The LVS view itself lives in the
 * side panel's LVS tab, so fullscreen, the code editor and embed mode without the side panel
 * hide it with the panel.
 */
import { onMount } from "svelte";
import { installLvsIntegration } from "./lvsIntegration";

onMount(() => installLvsIntegration());
</script>
