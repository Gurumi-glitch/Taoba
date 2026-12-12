<script lang="ts" module>
  export const SOURCE = "資料來源：桃園市政府公車動態系統";
</script>

<script lang="ts">
  import type { CommandError } from "./bindings/ipc";
  import { dataAge, freshnessOf } from "./EtaCell.svelte";
  import { MS_PER_SECOND } from "./units";

  let {
    updatedAt,
    now,
    error = null,
    loading = false,
    onretry,
  }: {
    updatedAt: number;
    now: number;
    error?: CommandError | null;
    loading?: boolean;
    onretry?: () => void;
  } = $props();

  const ageS = $derived(
    Math.floor(Math.max(0, now - updatedAt) / MS_PER_SECOND),
  );
  const fresh = $derived(freshnessOf(ageS * MS_PER_SECOND) === "fresh");
  const failed = $derived(error !== null && (updatedAt === 0 || !fresh));
  const age = $derived(`${ageS} 秒前更新`);
  const shown = $derived(`顯示 ${dataAge(ageS)}`);
  const shownAge = $derived(
    updatedAt === 0
      ? null
      : shown + (error?.kind === "formatChanged" ? " · 不會自動重試" : ""),
  );
  const staleLine = $derived(shown + (loading ? "，更新中" : ""));
</script>

{#snippet refreshIcon()}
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
  </svg>
{/snippet}

{#if failed}
  <div class="tb-status is-failed">
    <span class="cause">
      <span>{error?.message}</span>
      {#if shownAge}
        <span class="caption">{shownAge}</span>
      {/if}
    </span>
    <button class="tb-btn is-text" type="button" onclick={() => onretry?.()}>
      {@render refreshIcon()}立即更新
    </button>
  </div>
{:else if updatedAt === 0}
  <div class="tb-status is-loading">
    {@render refreshIcon()}<span>更新中</span><span class="tb-src">
      {SOURCE}
    </span>
  </div>
{:else if !fresh}
  <div class="tb-status is-stale" class:is-loading={loading}>
    {#if loading}
      {@render refreshIcon()}
    {/if}
    <span>{staleLine}</span>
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
