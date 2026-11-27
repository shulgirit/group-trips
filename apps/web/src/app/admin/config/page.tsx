"use client";

import { api } from "@together/backend/api";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { Button, Card, DataTable, errorText, Field, fmtDateTime, inputClass, Loading, Notice, PageHeader } from "@/components/admin/ui";

/** Remote config the apps read at runtime (config.get). Public by design: never put secrets here. */
export default function ConfigPage() {
  const rows = useQuery(api.admin.listConfig, {});
  const setConfig = useMutation(api.admin.setConfig);
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);

  const edit = (row: { key: string; value: unknown }) => {
    setKey(row.key);
    setValue(JSON.stringify(row.value, null, 2));
    setError("");
    setSaved("");
  };

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setSaved("");
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      setError("Value must be valid JSON (strings in double quotes).");
      return;
    }
    setBusy(true);
    try {
      await setConfig({ key: key.trim(), value: parsed });
      setSaved(`Saved ${key.trim()}.`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="App config" subtitle="Values the apps read at runtime (banners, flags, defaults). Readable by anyone: never store secrets here." />
      <div className="grid gap-4 lg:grid-cols-5">
        <Card title="Keys" className="lg:col-span-3" pad={false}>
          {!rows ? (
            <Loading />
          ) : (
            <DataTable
              rows={rows}
              rowKey={(row) => row.key}
              initialSort={{ key: "key", dir: "asc" }}
              columns={[
                { key: "key", label: "Key", sort: (row) => row.key, render: (row) => <code className="text-xs">{row.key}</code> },
                { key: "value", label: "Value", className: "max-w-sm", render: (row) => <code className="line-clamp-3 break-all text-xs text-ink-700">{JSON.stringify(row.value)}</code> },
                { key: "at", label: "Updated", sort: (row) => row.updatedAt, render: (row) => <span className="whitespace-nowrap">{fmtDateTime(row.updatedAt)}</span> },
                { key: "e", label: "", render: (row) => <Button variant="ghost" onClick={() => edit(row)}>Edit</Button> },
              ]}
              empty="No config keys yet."
            />
          )}
        </Card>
        <Card title={key && rows?.some((row) => row.key === key) ? `Edit ${key}` : "New key"} className="lg:col-span-2">
          <form className="space-y-3" onSubmit={save}>
            <Field label="Key" hint="lowercase letters, digits, . _ - (e.g. banner.he)">
              <input className={inputClass} value={key} onChange={(event) => setKey(event.target.value)} spellCheck={false} />
            </Field>
            <Field label="Value (JSON)">
              <textarea className={`${inputClass} h-48 py-1.5 font-mono text-xs`} value={value} onChange={(event) => setValue(event.target.value)} spellCheck={false} />
            </Field>
            {error && <Notice tone="red">{error}</Notice>}
            {saved && <Notice>{saved}</Notice>}
            <div className="flex justify-end gap-2">
              <Button
                onClick={() => {
                  setKey("");
                  setValue("");
                  setError("");
                  setSaved("");
                }}
              >
                Clear
              </Button>
              <Button type="submit" variant="primary" busy={busy} disabled={!key.trim() || !value.trim()}>
                Save
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </>
  );
}
