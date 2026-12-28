import type { FoundPlace, MapsProvider } from "./provider.js";

/** Made-up data for development and tests. Always labelled as simulated. */

const PLACES: (FoundPlace & { matches: string[] })[] = [
  {
    placeId: "fake-avalon-mall",
    name: "Avalon Mall (simulated)",
    address: "48 Kenmount Rd, St. John's",
    matches: ["avalon mall", "mall"],
  },
  {
    placeId: "fake-village-mall",
    name: "Village Shopping Centre (simulated)",
    address: "430 Topsail Rd, St. John's",
    matches: ["village", "mall"],
  },
  {
    placeId: "fake-signal-hill",
    name: "Signal Hill (simulated)",
    address: "230 Signal Hill Rd, St. John's",
    matches: ["signal hill"],
  },
  {
    placeId: "fake-airport",
    name: "St. John's International Airport (simulated)",
    address: "100 World Pkwy, St. John's",
    matches: ["airport"],
  },
];

export function createFakeMaps(): MapsProvider {
  return {
    source: "simulated",
    findPlaces: (text, _near, limit) => {
      const wanted = text.toLowerCase().replace(/^the /, "");
      return Promise.resolve(
        PLACES.filter((place) => place.matches.includes(wanted))
          .slice(0, limit)
          .map(({ placeId, name, address }) => ({ placeId, name, address })),
      );
    },
    computeRoute: () =>
      Promise.resolve({
        durationSeconds: 11 * 60 + 20,
        distanceMeters: 7400,
        trafficAware: false,
        encodedPolyline: null,
      }),
  };
}
