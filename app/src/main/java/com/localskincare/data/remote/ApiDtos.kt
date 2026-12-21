package com.localskincare.data.remote

import kotlinx.serialization.Serializable

// Error envelope: { "error": { "status": 400, "message": "..." } }
@Serializable
data class ApiErrorEnvelope(val error: ApiErrorBody)

@Serializable
data class ApiErrorBody(val status: Int = 0, val message: String = "")

// Catalog
@Serializable
data class CategoryDto(
    val id: Int,
    val name: String,
    val description: String? = null,
    val imageUrl: String? = null,
)

@Serializable
data class CategoriesResponseDto(val categories: List<CategoryDto> = emptyList())

@Serializable
data class ProductCategoryDto(val id: Int, val name: String)

@Serializable
data class ProductImageDto(
    val id: Int,
    val imageUrl: String,
    val isPrimary: Boolean = false,
)

@Serializable
data class ProductDto(
    val id: Int,
    val slug: String,
    val name: String,
    val description: String? = null,
    val price: Double,
    val stockQuantity: Int = 0,
    val rating: Double = 0.0,
    val isAvailable: Boolean = true,
    val category: ProductCategoryDto,
    val images: List<ProductImageDto> = emptyList(),
    val imageUrl: String? = null,
)

@Serializable
data class PaginationDto(
    val page: Int = 1,
    val limit: Int = 10,
    val total: Int = 0,
    val totalPages: Int = 0,
)

@Serializable
data class ProductsResponseDto(
    val products: List<ProductDto> = emptyList(),
    val pagination: PaginationDto = PaginationDto(),
)

@Serializable
data class FeaturedResponseDto(val products: List<ProductDto> = emptyList())

@Serializable
data class ProductResponseDto(val product: ProductDto)

// Authentication and profile
@Serializable
data class CustomerDto(
    val id: Int,
    val fullName: String,
    val email: String,
    val phone: String? = null,
    val createdAt: String? = null,
    val updatedAt: String? = null,
)

@Serializable
data class AuthResponseDto(
    val customer: CustomerDto,
    val token: String,
    val tokenType: String = "Bearer",
    val expiresIn: String? = null,
)

@Serializable
data class CustomerResponseDto(val customer: CustomerDto)

@Serializable
data class RegisterRequestDto(
    val fullName: String,
    val email: String,
    val phone: String? = null,
    val password: String,
)

@Serializable
data class LoginRequestDto(
    val email: String,
    val password: String,
)

// Cart
@Serializable
data class CartItemDto(
    val id: Int,
    val productId: Int,
    val productName: String,
    val imageUrl: String? = null,
    val unitPrice: Double,
    val quantity: Int,
    val subtotal: Double,
    val stockQuantity: Int = 0,
    val isAvailable: Boolean = true,
)

@Serializable
data class CartDto(
    val id: Int? = null,
    val items: List<CartItemDto> = emptyList(),
    val totalItems: Int = 0,
    val subtotal: Double = 0.0,
)

@Serializable
data class CartResponseDto(val cart: CartDto)

@Serializable
data class AddCartItemRequestDto(val productId: Int, val quantity: Int)

@Serializable
data class UpdateCartItemRequestDto(val quantity: Int)

// Orders
@Serializable
data class DeliveryRequestDto(
    val recipientName: String,
    val phone: String,
    val region: String,
    val city: String,
    val subcity: String,
    val woreda: String,
    val address: String,
    val instructions: String? = null,
)

@Serializable
data class CheckoutRequestDto(val delivery: DeliveryRequestDto)

@Serializable
data class DeliveryDto(
    val recipientName: String,
    val phone: String,
    val region: String? = null,
    val city: String? = null,
    val subcity: String? = null,
    val woreda: String? = null,
    val address: String,
    val instructions: String? = null,
)

@Serializable
data class OrderItemDto(
    val id: Int,
    val productId: Int? = null,
    val productName: String,
    val unitPrice: Double,
    val quantity: Int,
    val lineSubtotal: Double,
)

@Serializable
data class OrderDto(
    val id: Int,
    val orderReference: String,
    val status: String,
    val currency: String = "ETB",
    val subtotal: Double,
    val deliveryFee: Double,
    val total: Double,
    val createdAt: String,
    val updatedAt: String? = null,
    val cancelledAt: String? = null,
    val delivery: DeliveryDto? = null,
    val items: List<OrderItemDto> = emptyList(),
)

@Serializable
data class OrderResponseDto(val order: OrderDto)

@Serializable
data class OrdersResponseDto(
    val orders: List<OrderDto> = emptyList(),
    val pagination: PaginationDto = PaginationDto(),
)
