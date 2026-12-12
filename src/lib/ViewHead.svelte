<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    backLabel,
    onback,
    title,
    caption = "",
    lead,
  }: {
    backLabel: string;
    onback?: () => void;
    title: string;
    caption?: string;
    lead?: Snippet;
  } = $props();
</script>

<div class="tb-viewhead" class:no-back={!onback}>
  {#if onback}
    <button
      class="tb-iconbtn"
      type="button"
      aria-label={backLabel}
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
  {#if title}
    <div class="text">
      <h1 class="title">{title}</h1>
      {#if caption}
        <div class="caption muted">{caption}</div>
      {/if}
    </div>
  {/if}
</div>

<style>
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
