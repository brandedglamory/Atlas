# SA Threads commerce and AI security review

Date: 2026-12-17  
Pinned source: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`

Status: static review only. No app build, checkout, payment, Gemini request, image upload or deployment was run.

## Source completeness and buildability

The pinned project has a React/TypeScript app shell, but it is not a complete buildable web application:

- No root `package.json`, lockfile, Vite config or TypeScript config was found at the expected paths.
- `index.html` defines an import map and a React root element but does not load `index.tsx` with a module script.
- `App.tsx` imports `Header`, `ProductList`, `CartView`, `CheckoutModal`, `ProductDetailModal`, `RecommendedProducts`, `ChatBot`, `Footer` and `Toast` from `components`.
- The pinned `components` directory contains only a one-byte `dummy` file; none of those imported components exists.
- The hooks directory contains only `useCart.ts` and a dummy file; the services directory contains `geminiService.ts` and a dummy file.

The app cannot compile from this pinned tree. The catalog correctly marks it as structural-only and not certified.

## Product and commerce claims

- `constants.ts` hardcodes 12 products, brand labels, ZAR-looking price values, Unsplash image URLs and descriptions.
- There is no inventory API, SKU/variant/size model, stock count, supplier source, verified product image, authenticity record, or price provenance.
- `useCart.ts` stores cart state only in browser `localStorage`; there is no server-side cart or order persistence.
- The checkout component imported by `App.tsx` is absent. No payment-provider SDK, server checkout route, webhook, payment reconciliation, refund, tax/shipping calculation or order database was found in the pinned project path.
- The app's `handleOrderPlaced` callback only clears the local cart and closes the checkout state. This is not proof of an order or payment.
- No real product inventory or checkout is established. The project must not accept payment or claim products are available/authentic based on these hardcoded entries.

## AI privacy and credential boundary

`services/geminiService.ts` creates a Google Gemini client directly in frontend code using `process.env.API_KEY`. This is not a safe place for a reusable provider secret: any key injected into a browser bundle can be extracted by users.

The client sends the user's search query and the full product list to Gemini for smart search; it sends the cart's product details and full catalog for recommendations; and it converts uploaded images to base64 and sends them with the catalog for visual search. No server-side proxy, user authentication, tenant authorization, rate limit, explicit consent or data-retention contract was found.

The current tree does not establish whether a live Gemini key is configured. No key was read or tested. Do not add a real provider key to make this prototype work.

## Required remediation before reuse

1. Restore the missing component source from its owner or obtain explicit approval to rebuild it; do not fabricate missing code and label it recovered.
2. Add a valid package manifest, lockfile, Vite/TypeScript configuration, and an explicit module script in `index.html`; require a reproducible build and tests.
3. Move all Gemini calls behind an authenticated server-side proxy. Keep provider credentials in server secrets only.
4. Define a data-minimization and consent contract for sending search text, cart contents and uploaded images to an external AI provider. Add retention and deletion controls.
5. Replace hardcoded sample products with a verified catalog containing SKU, variants/sizes, stock, seller/supplier, authentic-product evidence, currency, tax and price provenance.
6. Implement server-side cart/order state and a real payment provider flow with signed webhooks, idempotency, reconciliation, refunds and audit evidence. Never clear the cart or show success until the server confirms a verified order/payment state.
7. Add authentication, authorization, rate limits, abuse controls, CSRF protection where applicable, input validation, privacy-safe logs and tenant isolation.
8. Complete South African consumer, tax, privacy/POPIA, shipping, returns, supplier and brand authorization reviews before public commerce.
9. Add tests for AI proxy auth, prompt/output validation, image upload limits, payment webhook signature/idempotency, duplicate orders, stock races and refund handling.

## ATLAS disposition

SA Threads remains **UI prototype only / blocked from commerce**. It is not a functioning e-commerce store, its AI provider key pattern is not production-safe, and its checkout/inventory components are missing. Do not connect it to live payments, inventory, customer accounts or ATLAS production services.
