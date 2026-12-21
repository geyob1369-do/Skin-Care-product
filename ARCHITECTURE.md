# Luma Skin Care Android app

This project uses a single Android application module (Kotlin + Jetpack Compose)
connected to the existing Node.js, Express and PostgreSQL backend in `backend/`.
The client scope covers the Compose shell, five bottom tabs, a live product
catalog, product details, customer accounts, a server-persisted cart, checkout
and order history.

## Package responsibilities

- `core`: `AppContainer` manual dependency graph (OkHttp client, API client,
  repositories, application scope), form validation and shared design tokens.
- `core.theme`: the Material 3 palette and typography.
- `data.local`: `SessionStore` keeps the session token and customer profile in
  one AES-GCM encrypted blob in app-private SharedPreferences, using an Android
  Keystore key (`luma_secure_session.xml`).
- `data.remote`: `ApiClient` (OkHttp + kotlinx.serialization), DTOs, mappers,
  `ApiException` and API service interfaces with HTTP implementations
  (`AuthApi`, `CatalogApi`, `CartApi`, `OrderApi`). The error envelope
  `{ "error": { "status", "message" } }` is turned into `ApiException`.
- `data.repository`: `AuthRepository`, `CatalogRepository`, `CartRepository`
  and `OrderRepository`. They own session and cart state, loading/error results,
  and call `AuthRepository.handleApiFailure` on authenticated `401` responses to
  clear the session and cart state.
- `navigation`: route definitions, the Compose navigation host and tab behavior.
- `presentation`: screen-level composables and their view models
  (`CatalogViewModel`, `SessionViewModel`, `CartViewModel`, `OrdersViewModel`,
  `OrderDetailsViewModel`, `CheckoutViewModel`), grouped by destination.
- `models`: product, category, customer, cart and order models populated from
  API responses.
- `ui.components`, `ui.formatting`: shared layout, image loading, brand mark,
  bottom navigation and ETB/date formatting.

## Data and session flow

- No mock catalog, mock profile or local cart state remains. The backend API is
  the single source of truth for products, categories, carts, orders and stock.
- Home loads featured products (`GET /api/products/featured?limit=4`), best
  sellers (`GET /api/products?sort=rating_desc&limit=10`) and categories
  (`GET /api/categories`). Search uses the debounced `GET /api/products?search=`
  query. Category screens request `GET /api/products?category=<categoryId>` and
  product details request `GET /api/products/:id`. Loading, empty and error
  states are shown for each request.
- Registration and login call `POST /api/auth/register` and
  `POST /api/auth/login`. The token and profile are persisted through
  `SessionStore`. At startup the cached session is restored and validated with
  `GET /api/users/me`. Logout clears the stored session and cart state.
- Cart screens use the persistent server cart (`GET /api/cart`,
  `POST /api/cart/items`, `PATCH /api/cart/items/:itemId`,
  `DELETE /api/cart/items/:itemId`). The server response replaces local cart
  state, so the bag badge and totals stay synchronized with the backend.
- Checkout calls `POST /api/orders/checkout`. A failed request keeps the cart
  and the form data intact. A successful checkout clears the server cart,
  removes the finished checkout screen from the Cart tab stack, refreshes the
  bag in the background and opens the new order's details.
- Orders list (`GET /api/orders`), order details (`GET /api/orders/:id`) and
  customer cancellation (`POST /api/orders/:id/cancel`) show real order data and
  statuses. Payment choices are not part of the Android app yet; pending orders
  say so and can be cancelled while unpaid.
- The app never connects to PostgreSQL directly and stores no database or JWT
  secrets in source code.

## Navigation behavior

The five bottom tabs (Home, Categories, Cart, Orders, Profile) use a single
`NavHost`. Category catalogs, product details, checkout and order details are
pushed onto the owning tab's stack, so Android system back and the detail screen
back button return to the previous screen. The bag badge reads
`CartRepository.state` at the navigation host level. Route mapping keeps
Checkout under the Cart tab and Order details under the Orders tab. Sign-in and
registration live in the Profile tab; Cart, Orders and Checkout show a sign-in
card when signed out.

## Android networking configuration

- Base URL comes from `BuildConfig.API_BASE_URL` in `app/build.gradle.kts`
  (no secrets in source). Default: `http://10.0.2.2:5000/`, the Android
  emulator alias for the host machine.
- Emulator: start the backend with `cd backend && npm start`, then run the app
  in an emulator. `10.0.2.2` reaches the host's port 5000.
- Physical device on the same Wi-Fi network: find the computer's LAN IPv4
  address and build with
  `./gradlew :app:assembleDebug -PapiBaseUrl=http://<host-lan-ip>:5000/`.
  The backend (`app.listen(config.port)`) accepts connections on all interfaces
  in a normal Node.js setup; allow inbound TCP port 5000 in the host firewall
  (for example, the Windows Defender Firewall prompt for Node.js on a private
  network).
- USB-connected physical device alternative (also works when the backend is
  bound to loopback only): run `adb reverse tcp:5000 tcp:5000` and build with
  `-PapiBaseUrl=http://127.0.0.1:5000/`.
- Local development uses cleartext HTTP, so the manifest sets
  `android:usesCleartextTraffic="true"`. Production builds must use an HTTPS
  endpoint and should turn cleartext off.

## Build setup

The Android project uses Android Gradle Plugin 8.13.2, Gradle 8.13, Kotlin
2.2.21, Java 17, and Android SDK 36. Compose dependencies are aligned with the
stable Compose BOM 2025.12.00; Navigation Compose 2.9.8 is kept on the stable
2.9 line for compatibility with AGP 8.13 and API 36. Coil 3.4.0 loads remote
images. OkHttp 4.12.0 and kotlinx-serialization-json 1.9.0 handle networking and
JSON with the Kotlin serialization plugin; lifecycle-viewmodel-compose 2.9.4
scopes the screen view models. Dependency injection is manual:
`LumaApplication` creates one `AppContainer` for the process. Build the debug
APK with `./gradlew :app:assembleDebug` (output:
`app/build/outputs/apk/debug/app-debug.apk`).
