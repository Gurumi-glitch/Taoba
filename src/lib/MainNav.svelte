<script lang="ts" module>
  export type Tab = "nearby" | "wait" | "favorites";

  export const TAB_NAMES: Record<Tab, string> = {
    nearby: "附近",
    wait: "候車",
    favorites: "最愛",
  };
</script>

<script lang="ts">
  import type { Layout } from "./MapView.svelte";

  let {
    tab,
    layout,
    waiting,
    onshow,
  }: {
    tab: Tab | null;
    layout: Layout;
    waiting: boolean;
    onshow: (tab: Tab) => void;
  } = $props();

  const TABS: Tab[] = ["nearby", "wait", "favorites"];
  const NAV_LABEL = "主選單";
  const WAITING_NAME = `${TAB_NAMES.wait}，等候中`;

  function hasDot(id: Tab): boolean {
    return waiting && id === "wait" && tab !== "wait";
  }
</script>

{#snippet icon(id: Tab)}
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    {#if id === "nearby"}
      <path
        d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"
      ></path>
      <circle cx="12" cy="10" r="3"></circle>
    {:else if id === "wait"}
      <path d="M4 6 2 7"></path>
      <path d="M10 6h4"></path>
      <path d="m22 7-2-1"></path>
      <rect width="16" height="16" x="4" y="3" rx="2"></rect>
      <path d="M4 11h16"></path>
      <path d="M8 15h.01"></path>
      <path d="M16 15h.01"></path>
      <path d="M6 19v2"></path>
      <path d="M18 21v-2"></path>
    {:else}
      <path
        d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"
      ></path>
    {/if}
  </svg>
{/snippet}

{#if layout === "desktop"}
  <div class="tb-tabs" role="tablist" aria-label={NAV_LABEL}>
    {#each TABS as id (id)}
      <button
        class="tb-tab"
        class:is-active={tab === id}
        type="button"
        role="tab"
        aria-selected={tab === id}
        aria-label={hasDot(id) ? WAITING_NAME : undefined}
        onclick={() => onshow(id)}
      >
        <span class="named">
          {TAB_NAMES[id]}
          {#if hasDot(id)}
            <span class="dot"></span>
          {/if}
        </span>
      </button>
    {/each}
  </div>
{:else}
  <nav class="tb-bottom-safe nav" aria-label={NAV_LABEL}>
    {#each TABS as id (id)}
      <button
        class="item"
        class:active={tab === id}
        type="button"
        aria-current={tab === id ? "page" : undefined}
        aria-label={hasDot(id) ? WAITING_NAME : undefined}
        onclick={() => onshow(id)}
      >
        <span class="pill">
          <span class="named">
            {@render icon(id)}
            {#if hasDot(id)}
              <span class="dot"></span>
            {/if}
          </span>
        </span>
        {TAB_NAMES[id]}
      </button>
    {/each}
  </nav>
{/if}

<style>
  .nav {
    display: grid;
    flex: none;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    align-content: center;
    min-height: 64px;
    background: var(--surface);
    border-top: 1px solid var(--line);
  }
  .item {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    min-height: 56px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--ink-muted);
    font: inherit;
    font-size: 14px;
    line-height: 20px;
    font-weight: 500;
    cursor: pointer;
  }
  .item.active {
    color: var(--brand);
    font-weight: 700;
  }
  .pill {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 58px;
    height: 30px;
    border-radius: var(--radius-round);
  }
  .active .pill {
    background: color-mix(in srgb, var(--brand) 18%, transparent);
  }
  .pill svg {
    width: 22px;
    height: 22px;
  }
  .named {
    position: relative;
    display: inline-flex;
  }
  .dot {
    position: absolute;
    top: -2px;
    right: -3px;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-round);
    background: var(--brand);
    box-shadow: 0 0 0 2px var(--surface);
  }
</style>
