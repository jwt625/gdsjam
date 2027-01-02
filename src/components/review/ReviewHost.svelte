<script lang="ts">
/** Mount point in App: installs the review integration (tab, file handler, drag-drop, link). */
import { onMount } from "svelte";
import { installReviewIntegration } from "./reviewIntegration";

onMount(() => installReviewIntegration());
</script>
