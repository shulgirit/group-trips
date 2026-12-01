import { afterEach, describe, expect, it, vi } from "vitest";
import { autocompleteDestination, destinationFromOutline, findDestination } from "../src/destination";

afterEach(() => vi.unstubAllGlobals());

describe("autocompleteDestination", () => {
  it("sends at most 5 primary types and falls back to an unfiltered search", async () => {
    process.env.GOOGLE_MAPS_SERVER_API_KEY = "test";
    const bodies: { includedPrimaryTypes?: string[] }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        bodies.push(body);
        const suggestions = body.includedPrimaryTypes
          ? []
          : [{ placePrediction: { placeId: "p1", structuredFormat: { mainText: { text: "Sardinia" }, secondaryText: { text: "Italy" } } } }];
        return new Response(JSON.stringify({ suggestions }), { status: 200 });
      })
    );
    const result = await autocompleteDestination("Sardin");
    expect(bodies[0].includedPrimaryTypes!.length).toBeLessThanOrEqual(5);
    expect(bodies[1].includedPrimaryTypes).toBeUndefined();
    expect(result).toEqual([{ placeId: "p1", label: "Sardinia", secondary: "Italy" }]);
  });
});

describe("findDestination: Google hiccups never lose a plan", () => {
  const place = { location: { latitude: 51.5, longitude: -0.12 }, displayName: { text: "London" }, addressComponents: [{ shortText: "GB", types: ["country"] }] };

  it("retries a 503 and resolves the stop", async () => {
    process.env.GOOGLE_MAPS_SERVER_API_KEY = "test";
    let autocompleteCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes(":autocomplete")) {
          autocompleteCalls++;
          if (autocompleteCalls === 1) return new Response("backend error", { status: 503 });
          return new Response(JSON.stringify({ suggestions: [{ placePrediction: { placeId: "london" } }] }), { status: 200 });
        }
        if (url.includes("/places/london")) return new Response(JSON.stringify(place), { status: 200 });
        return new Response("{}", { status: 404 });
      })
    );
    const found = await findDestination("London", "United Kingdom");
    expect(autocompleteCalls).toBe(2);
    expect(found).toMatchObject({ placeId: "london", lat: 51.5, country: "GB", timezone: "Europe/London", currency: "GBP" });
  });

  it("falls back to a text search when autocomplete finds nothing", async () => {
    process.env.GOOGLE_MAPS_SERVER_API_KEY = "test";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes(":autocomplete")) return new Response(JSON.stringify({ suggestions: [] }), { status: 200 });
        if (url.includes(":searchText")) return new Response(JSON.stringify({ places: [{ id: "london" }] }), { status: 200 });
        if (url.includes("/places/london")) return new Response(JSON.stringify(place), { status: 200 });
        return new Response("{}", { status: 404 });
      })
    );
    expect(await findDestination("London", "United Kingdom")).toMatchObject({ placeId: "london" });
  });

  it("returns null when Google refuses (billing, key), and the outline's coordinates make the stop", async () => {
    process.env.GOOGLE_MAPS_SERVER_API_KEY = "test";
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"error":{"status":"PERMISSION_DENIED"}}', { status: 403 })));
    expect(await findDestination("London", "United Kingdom")).toBeNull();
    expect(destinationFromOutline({ label: "לונדון", country: "בריטניה", countryCode: "GB", lat: 51.5, lng: -0.12 })).toMatchObject({
      label: "לונדון",
      placeId: "",
      lat: 51.5,
      country: "GB",
      timezone: "Europe/London",
      currency: "GBP",
      coverImage: null,
    });
    expect(destinationFromOutline({ label: "X", country: "", lat: null, lng: null })).toBeNull();
    expect(destinationFromOutline({ label: "X", country: "", lat: 0, lng: 0 })).toBeNull();
  });
});
