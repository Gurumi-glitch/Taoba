import { expect, test } from "vitest";
import { Listed } from "./listed.svelte";

type Pending = {
  promise: Promise<string[]>;
  resolve: (list: string[]) => void;
  reject: (err: unknown) => void;
};

function pending(): Pending {
  let resolve!: Pending["resolve"];
  let reject!: Pending["reject"];
  const promise = new Promise<string[]>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const OFFLINE = { kind: "offline", message: "沒有網路連線" };

test("a slow earlier load that fails after a newer one landed leaves the newer list", async () => {
  const listed = new Listed<string>();
  const older = pending();
  const newer = pending();
  listed.load(() => older.promise);
  listed.load(() => newer.promise);

  newer.resolve(["1", "T105"]);
  await newer.promise;
  older.reject(OFFLINE);
  await older.promise.catch(() => {});

  expect(listed.error).toBeNull();
  expect(listed.list).toEqual(["1", "T105"]);
});

test("a slow earlier load that lands after a newer one failed leaves the newer error", async () => {
  const listed = new Listed<string>();
  const older = pending();
  const newer = pending();
  listed.load(() => older.promise);
  listed.load(() => newer.promise);

  newer.reject(OFFLINE);
  await newer.promise.catch(() => {});
  older.resolve(["1"]);
  await older.promise;

  expect(listed.error).toBe("沒有網路連線");
  expect(listed.list).toBeNull();
});
