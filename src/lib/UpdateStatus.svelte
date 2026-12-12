<script lang="ts" module>
  export const SOURCE_NAME = "桃園市政府公車動態系統";
  export const SOURCE = `資料來源：${SOURCE_NAME}`;
</script>

<script lang="ts">
  import type { CommandError } from "./bindings/ipc";
  import { dataAge, freshnessOf } from "./EtaCell.svelte";
  import { secondsSince } from "./liveAnswer.svelte";
  import { MS_PER_SECOND } from "./units";

  const EBUS_LIVE_CACHE_MS = 20_000;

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

  const ageS = $derived(secondsSince({ at: updatedAt, now }));
  const ageMs = $derived(ageS * MS_PER_SECOND);
  const fresh = $derived(freshnessOf(ageMs) === "fresh");
  const failed = $derived(error !== null && (updatedAt === 0 || !fresh));
  let answeredFor = $state<number | null>(null);
  const age = $derived(
    answeredFor === updatedAt && ageMs < EBUS_LIVE_CACHE_MS
      ? "剛更新過"
      : `${ageS} 秒前更新`,
  );
  const shown = $derived(`顯示 ${dataAge(ageS)}`);
  const failure = $derived(
    updatedAt === 0 || error?.kind === "formatChanged"
      ? (error?.message ?? "")
      : `更新失敗，${shown}`,
  );
  const staleLine = $derived(shown + (loading ? "，更新中" : ""));

  function refresh(): void {
    if (ageMs < EBUS_LIVE_CACHE_MS) answeredFor = updatedAt;
    else onretry?.();
  }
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
  <button class="tb-status is-failed" type="button" onclick={() => onretry?.()}>
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path
        d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"
      ></path>
      <path d="M12 9v4"></path>
      <path d="M12 17h.01"></path>
    </svg><span>{failure}</span><span class="tb-src">立即更新</span>
  </button>
{:else if updatedAt === 0}
  <div class="tb-status is-loading" aria-busy="true">
    {@render refreshIcon()}<span>更新中</span><span class="tb-src">
      {SOURCE}
    </span>
  </div>
{:else if !fresh}
  <button
    class="tb-status is-stale"
    class:is-loading={loading}
    type="button"
    aria-busy={loading}
    onclick={refresh}
  >
    {@render refreshIcon()}<span>{staleLine}</span>
  </button>
{:else}
  <button class="tb-status" type="button" onclick={refresh}>
    {@render refreshIcon()}<span>{age}</span><span class="tb-src">
      {SOURCE}
    </span>
  </button>
{/if}
