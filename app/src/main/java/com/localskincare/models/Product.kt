package com.localskincare.models

data class Product(
    val id: String,
    val name: String,
    val description: String,
    val category: String,
    val priceEtb: Int,
    val rating: Float,
    val reviewCount: Int,
    val imageUrl: String,
    val imageTone: ProductImageTone,
    val badge: String? = null,
    val isBestSeller: Boolean = false,
    val availableQuantity: Int = 12,
    val longDescription: String = description,
)

enum class ProductImageTone {
    Sage,
    Sand,
    Clay,
    Cream,
}
