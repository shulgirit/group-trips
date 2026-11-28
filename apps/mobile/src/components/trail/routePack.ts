import AsyncStorage from "@react-native-async-storage/async-storage";
import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import type { RoutePack } from "@together/shared/route/index";
import { useQuery } from "convex/react";
import { useEffect, useState } from "react";

/**
 * The route pack of an expedition trip (segments, names, regions, the drawn line), fetched from the server once per
 * pack version and kept on the device: in memory for the session and in AsyncStorage across launches, keyed by the
 * pack id (the stored copy is used only while its version matches the one the trip's state names).
 */

const memory = new Map<string, RoutePack>();
const storageKey = (id: string) => `routePack:${id}`;

async function readStored(id: string): Promise<RoutePack | null> {
  try {
    const raw = await AsyncStorage.getItem(storageKey(id));
    return raw ? (JSON.parse(raw) as RoutePack) : null;
  } catch {
    return null;
  }
}

function store(pack: RoutePack) {
  memory.set(pack.id, pack);
  try {
    AsyncStorage.setItem(storageKey(pack.id), JSON.stringify(pack)).catch(() => undefined);
  } catch {
    // storage unavailable: memory only
  }
}

/** undefined while loading; the pack once it matches `ref` (the id + version the trip's state names). */
export function useRoutePack(tripId: Id<"trips">, ref: { id: string; version: string } | null | undefined): RoutePack | undefined {
  const id = ref?.id;
  const version = ref?.version;
  const fresh = (pack: RoutePack | null | undefined) => (pack && pack.id === id && pack.version === version ? pack : null);
  const [stored, setStored] = useState<{ id: string; pack: RoutePack | null } | null>(null);

  // Read the device copy once per pack id (unless memory already has this version)
  useEffect(() => {
    if (!id || fresh(memory.get(id))) return;
    let live = true;
    void readStored(id).then((pack) => {
      if (!live) return;
      if (pack) memory.set(pack.id, pack);
      setStored({ id, pack });
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, version]);

  const local = fresh(memory.get(id ?? "")) ?? fresh(stored?.id === id ? stored?.pack : null);
  const storageRead = Boolean(id && (local || stored?.id === id));
  const result = useQuery(api.trail.pack, id && storageRead && !local ? { tripId } : "skip");

  useEffect(() => {
    if (result && !result.unchanged) store(result.pack);
  }, [result]);

  if (local) return local;
  if (result && !result.unchanged && fresh(result.pack)) return result.pack;
  return undefined;
}
