package com.localskincare.models

/** Order summary from `GET /api/orders`. */
data class OrderSummary(
    val id: Int,
    val orderReference: String,
    val status: String,
    val currency: String,
    val subtotal: Double,
    val deliveryFee: Double,
    val total: Double,
    val createdAt: String,
)

data class OrderItem(
    val id: Int,
    val productId: Int?,
    val productName: String,
    val unitPrice: Double,
    val quantity: Int,
    val lineSubtotal: Double,
)

data class DeliveryDetails(
    val recipientName: String,
    val phone: String,
    val region: String?,
    val city: String?,
    val subcity: String?,
    val woreda: String?,
    val address: String,
    val instructions: String?,
)

/** Full order from `GET /api/orders/:id` and checkout. */
data class OrderDetail(
    val id: Int,
    val orderReference: String,
    val status: String,
    val currency: String,
    val subtotal: Double,
    val deliveryFee: Double,
    val total: Double,
    val createdAt: String,
    val updatedAt: String?,
    val cancelledAt: String?,
    val delivery: DeliveryDetails,
    val items: List<OrderItem>,
)

/** Delivery form values sent to `POST /api/orders/checkout`. */
data class DeliveryInput(
    val recipientName: String,
    val phone: String,
    val region: String,
    val city: String,
    val subcity: String,
    val woreda: String,
    val address: String,
    val instructions: String?,
)

/** One page of a paginated API response. */
data class PageResult<T>(
    val items: List<T>,
    val page: Int,
    val limit: Int,
    val total: Int,
    val totalPages: Int,
)
