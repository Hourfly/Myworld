# NextOTP supplier adapter contract

MyWorld NextOTP aggregates wholesale SMS activation inventory behind a single customer catalogue. Supplier identities, credentials, and wholesale costs are server-side only.

## Current adapter support

- `5sim`: native 5SIM price-feed adapter. The API key is stored as the Supabase Edge Function secret `FIVESIM_API_KEY`.
- `generic_rest`: compatible HTTPS offers-feed adapter. Each supplier connection has its own URL, authentication header configuration, and secret-name reference. The credential itself must be stored as a Supabase Edge Function secret.

The registry and customer offer aggregator are in Supabase Edge Functions:
- `nextotp-provider`: administrator-only supplier connection management and health checks.
- `nextotp-customer`: customer-safe catalogue aggregation and retail price calculation.

## Generic REST offers endpoint

The configured endpoint must return either a JSON array or an object with an `offers` or `data` array.

Example:

```json
{
  "offers": [
    {
      "service": "whatsapp",
      "product": "whatsapp",
      "country": "usa",
      "country_iso2": "US",
      "number_type": "standard",
      "available_count": 18,
      "price_usd": 0.42,
      "currency": "USD"
    },
    {
      "service": "telegram",
      "country": "united kingdom",
      "country_iso2": "GB",
      "number_type": "standard",
      "available_count": 7,
      "price_usd": 0.31,
      "currency": "USD"
    }
  ]
}
```

Required per offer:
- `service`: canonical platform/service identifier (for example `whatsapp`, `telegram`, `facebook`).
- `country`: supplier country slug or readable country name.
- `price_usd` (or `cost_usd`): wholesale unit cost in USD.
- `available_count` (or `stock` or `count`): positive available quantity.
- `currency`: must be `USD` for this adapter version.

Optional fields:
- `country_iso2`: ISO 3166-1 alpha-2 country code.
- `number_type` or `operator`: customer-useful number type.
- `product`: supplier's service product name.

The adapter intentionally rejects non-USD feed prices rather than guessing exchange rates or silently converting them.

## Authentication

The connection workspace accepts:
- HTTPS base URL
- relative offers endpoint path (for example `/v1/offers`)
- authentication header name (default `Authorization`)
- authentication prefix (default `Bearer `)
- Supabase secret name (for example `PROVIDER_TWO_API_KEY`)

After saving a connection, add the matching secret to the Supabase project's Edge Function secrets. Never paste a supplier key into the customer website, source control, or a public chat. Then run the administrator connection test. Only connections with a successful test are included in the live offer feed.

## Aggregation and retail prices

- Only positive-stock offers are eligible.
- Offers are grouped by canonical service and country.
- The cheapest eligible wholesale offer wins; higher stock breaks exact-cost ties.
- Customer NGN prices are calculated server-side using the configured USD/NGN rate and retail markup.
- Supplier product IDs, supplier names, and wholesale cost values are removed from the customer response.

## Important purchase limitation

This adapter version supports live offer discovery and health checks. It does **not** implement the supplier-specific purchase, SMS polling, cancellation, or refund methods. Customer checkout remains disabled until each connected supplier has a purchase adapter and the wallet/order transaction pipeline has been implemented and tested. Do not enable resale or collect customer funds based on an offers feed alone.
