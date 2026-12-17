<script module lang="ts">
  import { commandErrorOf, sendReport } from "./api";

  type ReportDraft = Omit<Parameters<typeof sendReport>[0], "screen">;
  type Phase =
    | { kind: "editing" }
    | { kind: "sending" }
    | { kind: "failed" }
    | { kind: "refused"; message: string }
    | { kind: "sent" };

  function emptyReportDraft(): ReportDraft {
    return { kind: "problem", text: "", model: "" };
  }

  function failureOf(err: unknown): Phase {
    const error = commandErrorOf(err);
    if (error.kind === "invalid") {
      return { kind: "refused", message: error.message };
    }
    return { kind: "failed" };
  }

  export class ReportForm {
    #draft = $state.raw<ReportDraft>(emptyReportDraft());
    #phase = $state.raw<Phase>({ kind: "editing" });

    get draft(): ReportDraft {
      return this.#draft;
    }

    get phase(): Phase {
      return this.#phase;
    }

    edit(change: Partial<ReportDraft>): void {
      if (this.#phase.kind === "sending") return;
      this.#draft = { ...this.#draft, ...change };
    }

    async send(screen: string): Promise<void> {
      if (this.#phase.kind === "sending") return;
      this.#phase = { kind: "sending" };
      try {
        await sendReport({ ...this.#draft, screen });
        this.#draft = emptyReportDraft();
        this.#phase = { kind: "sent" };
      } catch (err) {
        this.#phase = failureOf(err);
      }
    }

    leave(): void {
      if (this.#phase.kind !== "sending") this.#phase = { kind: "editing" };
    }
  }
</script>

<script lang="ts">
  import type { AppInfo, ReportKind } from "./bindings/ipc";
  import { appInfo, logWarning } from "./api";
  import Segmented from "./Segmented.svelte";

  let {
    screen,
    form = new ReportForm(),
    ondone,
  }: { screen: string; form?: ReportForm; ondone: () => void } = $props();

  const BUTTON_LABELS: Record<Phase["kind"], string> = {
    editing: "送出",
    sending: "送出中",
    failed: "再試一次",
    refused: "送出",
    sent: "完成",
  };
  const KINDS: { id: ReportKind; name: string }[] = [
    { id: "problem", name: "問題回報" },
    { id: "suggestion", name: "功能建議" },
  ];
  const PROMPTS: Record<ReportKind, { label: string; placeholder: string }> = {
    problem: {
      label: "發生什麼事？你原本想做什麼？",
      placeholder: "例：1 路在東山里顯示 4 分，車 10 分後才到。",
    },
    suggestion: {
      label: "你想要什麼？用在什麼情況？",
      placeholder: "例：希望公車快到站時，手機可以提醒我。",
    },
  };
  const FIELD_ROWS = 5;
  const RETRY_NOTE = "送不出去，內容還在，稍後再試一次";
  const uid = $props.id();

  let info = $state<AppInfo | null>(null);

  appInfo().then(
    (answer) => (info = answer),
    (err: unknown) => void logWarning(String(err)),
  );

  const hint = $derived(
    `送出後會傳給開發者，並附上 App 版本 ${info?.version ?? "…"} 和目前畫面「${screen}」。App 不會讀取你的手機資訊或位置；手機型號只有你自己填了才會送出。`,
  );
  const draft = $derived(form.draft);
  const phase = $derived(form.phase);
  const sending = $derived(phase.kind === "sending");
  const prompt = $derived(PROMPTS[draft.kind]);
  const buttonLabel = $derived(BUTTON_LABELS[phase.kind]);
  const canPress = $derived(
    phase.kind === "sent" || (draft.text.trim() !== "" && !sending),
  );
  const note = $derived.by(() => {
    if (phase.kind === "failed") return RETRY_NOTE;
    if (phase.kind === "refused") return phase.message;
    return null;
  });
</script>

<div class="report">
  {#if phase.kind === "sent"}
    <p class="body">已送出，謝謝你。</p>
  {:else}
    {#if note}
      <span class="tb-note is-doubt" role="note">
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
        </svg>
        {note}
      </span>
    {/if}
    <Segmented
      label="回報類型"
      options={KINDS}
      chosen={draft.kind}
      onchoose={(kind) => form.edit({ kind })}
    />
    <div class="entry">
      <label class="body" for="{uid}-text">{prompt.label}</label>
      <textarea
        id="{uid}-text"
        class="body"
        rows={FIELD_ROWS}
        maxlength={info?.reportMaxChars}
        placeholder={prompt.placeholder}
        readonly={sending}
        value={draft.text}
        oninput={(e) => form.edit({ text: e.currentTarget.value })}></textarea>
    </div>
    <div class="entry">
      <label class="body" for="{uid}-model">手機型號（選填）</label>
      <input
        id="{uid}-model"
        class="body"
        type="text"
        autocomplete="off"
        maxlength={info?.reportModelMaxChars}
        placeholder="例：品牌和型號（設定 › 關於手機）"
        readonly={sending}
        value={draft.model}
        oninput={(e) => form.edit({ model: e.currentTarget.value })}
      />
    </div>
    <p class="tb-hint">{hint}</p>
  {/if}
  <button
    class="tb-btn is-primary"
    type="button"
    disabled={!canPress}
    onclick={phase.kind === "sent" ? ondone : () => form.send(screen)}
  >
    {buttonLabel}
  </button>
</div>

<style>
  .report {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding: 0 var(--space-4);
  }
  p {
    margin: 0;
  }
  .entry {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  label {
    color: var(--ink);
    font-weight: 500;
  }
  textarea,
  input {
    width: 100%;
    padding: var(--space-3);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--ink);
  }
  textarea {
    resize: none;
  }
  input {
    min-height: var(--target-min);
  }
  textarea::placeholder,
  input::placeholder {
    color: var(--ink-muted);
  }
  textarea:focus-visible,
  input:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }
</style>
