"use client";

import { useCallback, useState } from "react";
import { errorText, Notice } from "./ui";

/** Runs one admin mutation at a time with busy / error / "saved" state for the surrounding UI. */
export function useRun() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const run = useCallback(async <R,>(key: string, fn: () => Promise<R>, success?: string): Promise<R | undefined> => {
    setBusy(key);
    setError("");
    setDone("");
    try {
      const result = await fn();
      if (success) setDone(success);
      return result;
    } catch (err) {
      setError(errorText(err));
      return undefined;
    } finally {
      setBusy(null);
    }
  }, []);
  const status =
    error || done ? (
      <div className="mb-3">
        <Notice tone={error ? "red" : "gray"}>{error || done}</Notice>
      </div>
    ) : null;
  return { run, busy, error, setError, status };
}
