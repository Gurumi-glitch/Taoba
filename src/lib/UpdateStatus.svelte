<!--
  One line per list: how old the data is and where it comes from or, once
  updates have failed for over 60 s, why they fail and 立即更新.
-->
<script lang="ts" module>
  export const SOURCE = "資料來源：桃園市政府公車動態系統";
</script>

<script lang="ts">
  import type { CommandError } from "./bindings/ipc";
  import { freshnessOf } from "./EtaCell.svelte";

  let {
    updatedAt,
    now,
    error = null,
    onretry,
  }: {
    /** When the data last arrived, in ms since the epoch; 0 before that. */
    updatedAt: number;
    now: number;
    /** Why the last update failed; `null` after a success. */
    error?: CommandError | null;
    onretry?: () => void;
  } = $props();

  const ageMs = $derived(Math.max(0, now - updatedAt));
  const failed = $derived(
    error !== null && (updatedAt === 0 || freshnessOf(ageMs) !== "fresh"),
  );
  const age = $derived(`${Math.floor(ageMs / 1000)} 秒前更新`);
  const shownAge = $derived(
    updatedAt === 0
      ? null
      : `顯示 ${Math.floor(ageMs / 60_000)} 分鐘前的資料` +
          (error?.kind === "formatChanged" ? " · 不會自動重試" : ""),
  );
</script>

{#if failed}
  <div class="tb-status is-failed">
    <span class="cause">
      <span>{error?.message}</span>
      {#if shownAge}
        <span class="caption">{shownAge}</span>
      {/if}
    </span>
    <button class="tb-btn is-text" type="button" onclick={() => onretry?.()}>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" /><path
          d="M21 3v5h-5"
        /><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" /><path
          d="M8 16H3v5"
        />
      </svg>立即更新
    </button>
  </div>
{:else}
  <div class="tb-status">
    <span>{age}</span><span>{SOURCE}</span>
  </div>
{/if}

<style>
  .cause {
    display: flex;
    flex-direction: column;
  }
</style>
