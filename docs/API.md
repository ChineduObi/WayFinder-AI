# API

Built so far: `POST /api/sessions` and `POST /api/trips/plan/manual`. The other endpoints in SPEC section 6 and 11 are not built yet; each is added here with its phase.

## Authentication

There are no accounts. An anonymous session is the user. `POST /api/sessions` sets the `wayfinder_session` cookie, which scripts can't read, and every other endpoint needs it. The database stores only a hash of it. A session ends after 30 days without use, and everything it owns is deleted.

Anyone holding the cookie is that user, and clearing cookies loses access to saved data.

## Rules for every endpoint

- Bodies are JSON with `Content-Type: application/json`, at most 10 KB. Unknown fields are rejected.
- Every response has an `X-Request-Id` header.
- `source` says where facts came from: `provider` (Google Maps) or `simulated` (made-up demo data). Clients must label simulated data.
- `null` means unknown, not zero or false.

Errors always have this shape:

```json
{
  "code": "place_not_found",
  "message": "No match for the destination. Try a fuller address.",
  "retryable": false,
  "requestId": "0b0f6a57-6f0e-4b4e-9d0e-0a3c8f3b0a51"
}
```

| Status | Code | Meaning |
|---|---|---|
| 400 | `invalid_json` | The body isn't valid JSON |
| 400 | `invalid_request` | A field is missing or wrong. The message names it |
| 400 | `unknown_place_ref` | The ref is unknown, expired or from another session |
| 401 | `session_required` | No session, or it has expired |
| 404 | `not_found` | No such endpoint |
| 413 | `request_too_large` | The body is over 10 KB |
| 422 | `place_not_found` | Nothing matches the typed place |
| 422 | `no_route` | No driving route between the places |
| 500 | `internal_error` | A fault on the server. Retryable |
| 502 | `maps_unavailable` | The maps service refused the request or sent a bad reply |
| 503 | `maps_unavailable` | The maps service is down or slow. Retryable |

## POST /api/sessions

Starts a session, or keeps the current one if it is still valid. No body. Returns `204` and sets the cookie.

## POST /api/trips/plan/manual

Plans a drive between two places without the model. Nothing is saved.

```json
{
  "origin": { "kind": "text", "text": "Signal Hill" },
  "destination": { "kind": "text", "text": "the mall" }
}
```

| Field | Allowed |
|---|---|
| `origin`, `destination` | `{ "kind": "text", "text" }`: 1 to 200 characters |
| `origin`, `destination` | `{ "kind": "ref", "ref" }`: a ref from an earlier response, valid for 30 minutes in the same session. A server restart clears refs |
| `origin` only | `{ "kind": "device", "latitude", "longitude" }`: latitude -90 to 90, longitude -180 to 180 |

If a place has several matches, the response asks. Send the request again with one ref per question, and the refs under `resolved` for the rest:

```json
{
  "status": "clarification",
  "source": "simulated",
  "questions": [
    {
      "about": "destination",
      "choices": [
        { "ref": "q0Zk3v6mT1uXy9bNcD2eFg", "label": "Avalon Mall (simulated)", "address": "48 Kenmount Rd, St. John's" },
        { "ref": "Hh4Jj5Kk6Ll7Mm8Nn9Pp0Q", "label": "Village Shopping Centre (simulated)", "address": "430 Topsail Rd, St. John's" }
      ]
    }
  ],
  "resolved": [
    {
      "about": "origin",
      "place": { "ref": "Zz1Yy2Xx3Ww4Vv5Uu6Tt7S", "label": "Signal Hill (simulated)", "address": "230 Signal Hill Rd, St. John's" }
    }
  ]
}
```

Otherwise it returns the route:

```json
{
  "status": "route",
  "source": "simulated",
  "origin": { "ref": "Zz1Yy2Xx3Ww4Vv5Uu6Tt7S", "label": null, "address": null },
  "destination": { "ref": "q0Zk3v6mT1uXy9bNcD2eFg", "label": null, "address": null },
  "durationMinutes": 12,
  "distanceMeters": 7400,
  "departAt": "2026-12-28T17:30:00.000Z",
  "arriveAt": "2026-12-28T17:42:00.000Z",
  "trafficAware": false,
  "encodedPolyline": null
}
```

- `label` and `address` are `null` when the request used a ref or the device's location, because the server doesn't keep them.
- `durationMinutes` is rounded up. Times are UTC and assume leaving now.
- `trafficAware` is `false` when the times don't include current traffic.
