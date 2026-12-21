package com.localskincare.models

/** A line in the customer's persistent backend cart. */
data class CartItem(
    val id: Int,
    val productId: Int,
    val productName: String,
    val imageUrl: String?,
    val unitPrice: Double,
    val quantity: Int,
    val subtotal: Double,
    val stockQuantity: Int,
    val isAvailable: Boolean,
)

/** The customer's cart as returned by `GET /api/cart`. */
data class Cart(
    val id: Int? = null,
    val items: List<CartItem> = emptyList(),
    val totalItems: Int = 0,
    val subtotal: Double = 0.0,
) {
    companion object {
        val Empty = Cart()
    }
}
