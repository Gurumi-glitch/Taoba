<script lang="ts">
  import { hold } from "./back.svelte";
  import type { Need } from "./locationAccess";

  let {
    need,
    returnTo,
    onanswer,
  }: {
    need: Need;
    returnTo: HTMLElement;
    onanswer: (go: boolean) => void;
  } = $props();

  const ASK_TITLE = "開啟定位，看你附近的站牌";
  const ASK_BODY = "開啟後，地圖會移到你所在的地方，附近會列出離你最近的站牌。";
  const PRIVACY = "位置只用來向公車網站查附近的站牌，不會傳給開發者。";
  const WORDS = {
    "device-off": {
      title: ASK_TITLE,
      body: ASK_BODY,
      hint: `按「開啟定位」會打開手機的定位設定，打開後回到桃吧！就好。${PRIVACY}`,
      ok: "開啟定位",
    },
    ask: {
      title: ASK_TITLE,
      body: ASK_BODY,
      hint: `按「開啟定位」後，手機會問你要不要讓桃吧！使用位置。${PRIVACY}`,
      ok: "開啟定位",
    },
    coarse: {
      title: "開啟精確位置",
      body: "現在只有大約位置，附近的站牌可能不準。",
      hint: `按「開啟精確位置」後，手機會問你要不要讓桃吧！使用精確位置。${PRIVACY}`,
      ok: "開啟精確位置",
    },
    blocked: {
      title: "手機設定關掉了位置權限",
      body: "手機不會再問一次。要用定位，請到手機的 設定 › 應用程式 › 桃吧！ › 權限，打開位置。",
      hint: "打開後回到桃吧！，再按一次「回到我的位置」。",
      ok: "開啟設定",
    },
  } satisfies Record<
    Need,
    { title: string; body: string; hint: string; ok: string }
  >;

  const words = $derived(WORDS[need]);
  let title: HTMLElement;
  let cancel: HTMLButtonElement;
  let confirm: HTMLButtonElement;

  $effect(() => {
    title.focus();
    const release = hold(() => onanswer(false));
    return () => {
      release();
      returnTo.focus();
    };
  });

  function keepTabInside(e: KeyboardEvent): void {
    if (e.key !== "Tab") return;
    const from = e.shiftKey ? cancel : confirm;
    const to = e.shiftKey ? confirm : cancel;
    if (document.activeElement !== from && document.activeElement !== title)
      return;
    e.preventDefault();
    to.focus();
  }

  function onscrim(e: MouseEvent): void {
    if (e.target === e.currentTarget) onanswer(false);
  }
</script>

<svelte:window onkeydown={keepTabInside} />

<div class="tb-scrim" role="presentation" onclick={onscrim}>
  <div
    class="tb-dialog"
    role="dialog"
    aria-modal="true"
    aria-labelledby="location-dialog-title"
  >
    <h2
      id="location-dialog-title"
      class="title"
      tabindex="-1"
      bind:this={title}
    >
      {words.title}
    </h2>
    <p class="body">{words.body}</p>
    <p class="tb-hint">{words.hint}</p>
    <div class="tb-dialog-actions">
      <button
        class="tb-btn is-text"
        type="button"
        bind:this={cancel}
        onclick={() => onanswer(false)}
      >
        取消
      </button>
      <button
        class="tb-btn is-primary"
        type="button"
        bind:this={confirm}
        onclick={() => onanswer(true)}
      >
        {words.ok}
      </button>
    </div>
  </div>
</div>
