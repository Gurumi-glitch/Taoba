<script lang="ts">
  import { appInfo } from "./api";
  import { NLSC_OPEN_MAX_ZOOM } from "./basemap";
  import { SOURCE } from "./UpdateStatus.svelte";

  const NLSC_ATTRIBUTION = [
    "內政部國土測繪中心 2025 臺灣通用電子地圖(不含等高線，比例尺小於一萬八千分之一)",
    "此開放資料依政府資料開放授權條款 (Open Government Data License) 進行公眾釋出，使用者於遵守本條款各項規定之前提下，得利用之。",
    "政府資料開放授權條款：https://data.gov.tw/license",
    `放大超過 ${NLSC_OPEN_MAX_ZOOM} 級的地圖取自內政部國土測繪中心 臺灣通用電子地圖 EMAP16`,
  ];
</script>

<section class="about">
  <h1 class="title">關於</h1>
  <dl class="body">
    <dt>版本</dt>
    <dd>
      {#await appInfo()}
        …
      {:then info}
        {info.version}
      {:catch}
        無法讀取版本
      {/await}
    </dd>
  </dl>
  <p class="caption">{SOURCE}</p>
  <h2 class="heading">地圖</h2>
  {#each NLSC_ATTRIBUTION as line (line)}
    <p class="caption muted">{line}</p>
  {/each}
</section>

<style>
  .about {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-4);
  }
  h1,
  h2,
  p,
  dd {
    margin: 0;
  }
  dl {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: var(--space-1) var(--space-3);
    margin: 0;
  }
  dt,
  .muted {
    color: var(--ink-muted);
  }
  .muted {
    overflow-wrap: anywhere;
  }
</style>
