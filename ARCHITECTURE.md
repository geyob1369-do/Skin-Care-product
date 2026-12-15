# Luma Skin Care Android foundation

This project uses a single Android application module. The current client scope includes the Compose shell, five root destinations, a local product catalog, product details, and an app-scoped cart.

## Package responsibilities

- `core`: app composition and shared design tokens.
- `core.theme`: the Material 3 palette and typography.
- `navigation`: route definitions, the Compose navigation host, and tab navigation behavior.
- `presentation`: screen-level composables grouped by destination; `presentation.cart.CartState` owns saveable app-scoped cart quantities.
- `presentation.products.components`: reusable product cards shared by Home and filtered catalogs.
- `ui.components`: reusable screen layout, image loading, brand mark, and bottom navigation components.
- `ui.formatting`: shared ETB formatting.
- `data.mock`: the single local `mockProductCatalog`, category definitions, and replaceable public image URLs. There are no backend calls.
- `models`: product and category models shared across Home, catalog, details, and Cart.
- `domain`: reserved for real use cases and repository contracts as store behavior is added.

## Navigation behavior

The five bottom tabs use a single `NavHost`. Category catalogs and product details are pushed onto that stack, so Android system back and the detail screen back button return to the previous screen. A single saveable `CartState` is owned by the navigation host and passed to Home, catalog, details, and Cart; cart quantities survive screen changes and configuration recreation.

## Build setup

The workspace did not contain an existing Android project or Gradle configuration. The starter therefore uses Android Gradle Plugin 8.13.2, Gradle 8.13, Kotlin 2.2.21, Java 17, and the Android SDK 36 already present on the development machine. Compose dependencies are aligned with the stable Compose BOM 2025.12.00; Navigation Compose 2.9.8 is kept on the stable 2.9 line for compatibility with AGP 8.13 and API 36. Coil 3.4.0 adds remote image loading with Compose integration and OkHttp networking.
