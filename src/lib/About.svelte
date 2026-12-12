<script lang="ts">
  import { appInfo } from "./api";
  import { NLSC_CREDIT, NLSC_OPEN_MAX_ZOOM } from "./basemap";
  import { SOURCE_NAME } from "./UpdateStatus.svelte";

  const NLSC_ATTRIBUTION = [
    "內政部國土測繪中心 2025 臺灣通用電子地圖(不含等高線，比例尺小於一萬八千分之一)",
    "此開放資料依政府資料開放授權條款 (Open Government Data License) 進行公眾釋出，使用者於遵守本條款各項規定之前提下，得利用之。",
    "政府資料開放授權條款：https://data.gov.tw/license",
    `放大超過 ${NLSC_OPEN_MAX_ZOOM} 級的地圖取自內政部國土測繪中心 臺灣通用電子地圖 EMAP16`,
  ];
</script>

<h2 class="tb-section">關於</h2>
<div class="tb-kv">
  <span>版本</span>
  <span>
    {#await appInfo()}
      …
    {:then info}
      {info.version}
    {:catch}
      無法讀取版本
    {/await}
  </span>
</div>
<div class="tb-kv"><span>公車資料</span><span>{SOURCE_NAME}</span></div>
<div class="tb-kv"><span>地圖</span><span>{NLSC_CREDIT}</span></div>
<div class="tb-kv"><span>用途</span><span>僅供個人、非商業使用</span></div>
<div class="licence">
  {#each NLSC_ATTRIBUTION as line (line)}
    <p class="tb-hint">{line}</p>
  {/each}
</div>

<style>
  h2 {
    margin: 0;
  }
  .licence {
    padding: var(--space-1) var(--space-4) var(--space-4);
  }
  .licence p {
    overflow-wrap: anywhere;
  }
</style>
