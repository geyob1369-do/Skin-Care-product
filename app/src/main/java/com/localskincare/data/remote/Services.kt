package com.localskincare.data.remote

// API service interfaces. Every path matches an existing backend route.

interface AuthApi {
    suspend fun register(request: RegisterRequestDto): AuthResponseDto
    suspend fun login(request: LoginRequestDto): AuthResponseDto
    suspend fun me(): CustomerResponseDto
}

class HttpAuthApi(private val client: ApiClient) : AuthApi {
    override suspend fun register(request: RegisterRequestDto): AuthResponseDto =
        client.postJson("/api/auth/register", encodeJson(request))

    override suspend fun login(request: LoginRequestDto): AuthResponseDto =
        client.postJson("/api/auth/login", encodeJson(request))

    override suspend fun me(): CustomerResponseDto =
        client.getJson("/api/users/me")
}

interface CatalogApi {
    suspend fun categories(): CategoriesResponseDto
    suspend fun products(
        page: Int = 1,
        limit: Int = 12,
        category: String? = null,
        search: String? = null,
        sort: String? = null,
    ): ProductsResponseDto

    suspend fun featured(limit: Int = 4): FeaturedResponseDto
    suspend fun product(id: Int): ProductResponseDto
}

class HttpCatalogApi(private val client: ApiClient) : CatalogApi {
    override suspend fun categories(): CategoriesResponseDto =
        client.getJson("/api/categories")

    override suspend fun products(
        page: Int,
        limit: Int,
        category: String?,
        search: String?,
        sort: String?,
    ): ProductsResponseDto = client.getJson(
        "/api/products",
        buildMap {
            put("page", page.toString())
            put("limit", limit.toString())
            if (!category.isNullOrBlank()) put("category", category)
            if (!search.isNullOrBlank()) put("search", search)
            if (!sort.isNullOrBlank()) put("sort", sort)
        },
    )

    override suspend fun featured(limit: Int): FeaturedResponseDto =
        client.getJson("/api/products/featured", mapOf("limit" to limit.toString()))

    override suspend fun product(id: Int): ProductResponseDto =
        client.getJson("/api/products/$id")
}

interface CartApi {
    suspend fun cart(): CartResponseDto
    suspend fun addItem(productId: Int, quantity: Int): CartResponseDto
    suspend fun updateItem(itemId: Int, quantity: Int): CartResponseDto
    suspend fun removeItem(itemId: Int): CartResponseDto
    suspend fun clear(): CartResponseDto
}

class HttpCartApi(private val client: ApiClient) : CartApi {
    override suspend fun cart(): CartResponseDto =
        client.getJson("/api/cart")

    override suspend fun addItem(productId: Int, quantity: Int): CartResponseDto =
        client.postJson(
            "/api/cart/items",
            encodeJson(AddCartItemRequestDto(productId = productId, quantity = quantity)),
        )

    override suspend fun updateItem(itemId: Int, quantity: Int): CartResponseDto =
        client.patchJson(
            "/api/cart/items/$itemId",
            encodeJson(UpdateCartItemRequestDto(quantity = quantity)),
        )

    override suspend fun removeItem(itemId: Int): CartResponseDto =
        client.deleteJson("/api/cart/items/$itemId")

    override suspend fun clear(): CartResponseDto =
        client.deleteJson("/api/cart")
}

interface OrderApi {
    suspend fun checkout(request: CheckoutRequestDto): OrderResponseDto
    suspend fun orders(page: Int, limit: Int): OrdersResponseDto
    suspend fun order(id: Int): OrderResponseDto
    suspend fun cancelOrder(id: Int): OrderResponseDto
}

class HttpOrderApi(private val client: ApiClient) : OrderApi {
    override suspend fun checkout(request: CheckoutRequestDto): OrderResponseDto =
        client.postJson("/api/orders/checkout", encodeJson(request))

    override suspend fun orders(page: Int, limit: Int): OrdersResponseDto =
        client.getJson(
            "/api/orders",
            mapOf("page" to page.toString(), "limit" to limit.toString()),
        )

    override suspend fun order(id: Int): OrderResponseDto =
        client.getJson("/api/orders/$id")

    override suspend fun cancelOrder(id: Int): OrderResponseDto =
        client.postJson("/api/orders/$id/cancel", "{}")
}
