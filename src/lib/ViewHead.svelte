<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Layout } from "./MapView.svelte";

  const DESKTOP_BACK_LABEL = "返回";

  let {
    backLabel,
    layout = "phone",
    onback,
    title,
    caption = "",
    lead,
    trail,
  }: {
    backLabel: string;
    layout?: Layout;
    onback?: () => void;
    title: string;
    caption?: string;
    lead?: Snippet;
    trail?: Snippet;
  } = $props();

  const desktop = $derived(layout === "desktop");
  const label = $derived(desktop ? DESKTOP_BACK_LABEL : backLabel);
  const hint = $derived(desktop ? `${DESKTOP_BACK_LABEL}（Esc）` : undefined);
</script>

<div class="tb-viewhead" class:no-back={!onback} class:desktop>
  {#if onback}
    <button
      class="tb-iconbtn"
      type="button"
      aria-label={label}
      title={hint}
      onclick={onback}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="m15 18-6-6 6-6"></path>
      </svg>
    </button>
  {/if}
  {@render lead?.()}
  <div class="text">
    {#if title}
      <h1 class="title">{title}</h1>
      {#if caption}
        <div class="caption muted">{caption}</div>
      {/if}
    {/if}
  </div>
  {@render trail?.()}
</div>

<style>
  .tb-viewhead.desktop {
    padding-top: var(--space-2);
  }
  .no-back {
    padding: var(--space-2) var(--space-4);
  }
  .text {
    flex: 1;
    min-width: 0;
    padding-left: var(--space-1);
  }
  h1 {
    margin: 0;
  }
  .muted {
    color: var(--ink-muted);
  }
</style>
