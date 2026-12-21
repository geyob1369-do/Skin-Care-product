package com.localskincare.models

/** A product from the backend catalog. */
data class Product(
    val id: Int,
    val slug: String,
    val name: String,
    val description: String,
    val categoryId: Int,
    val category: String,
    val priceEtb: Double,
    val rating: Float,
    val imageUrl: String?,
    val imageTone: ProductImageTone,
    val availableQuantity: Int,
    val isAvailable: Boolean = true,
) {
    val isPurchasable: Boolean
        get() = isAvailable && availableQuantity > 0
}

enum class ProductImageTone {
    Sage,
    Sand,
    Clay,
    Cream,
}
